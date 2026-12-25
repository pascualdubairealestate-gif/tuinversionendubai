<?php
/* CRM · Conector de Claude — inicio de sesión (OAuth 2.1). Rutas /crm/oauth/… en el .htaccess de la raíz. */
require __DIR__ . '/conector-lib.php';
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');
header('X-Frame-Options: DENY');
header("Content-Security-Policy: frame-ancestors 'none'");
header('Referrer-Policy: no-referrer');

$e = $_GET['e'] ?? '';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
function oerr($code, $desc, $status = 400) { json_out(['error' => $code, 'error_description' => $desc], $status); }
function str_in(array $a, $k) { return is_string($a[$k] ?? null) ? $a[$k] : ''; }

if ($e === 'recurso') {
  json_out(['resource' => con_url(), 'authorization_servers' => [con_site()], 'scopes_supported' => [CON_SCOPE], 'bearer_methods_supported' => ['header'], 'resource_name' => 'CRM · Referidores']);
}
if ($e === 'servidor') {
  $b = con_site() . '/crm/oauth/';
  json_out([
    'issuer' => con_site(), 'authorization_endpoint' => $b . 'autorizar', 'token_endpoint' => $b . 'token', 'registration_endpoint' => $b . 'registro',
    'response_types_supported' => ['code'], 'grant_types_supported' => ['authorization_code', 'refresh_token'],
    'code_challenge_methods_supported' => ['S256'], 'token_endpoint_auth_methods_supported' => ['none'], 'scopes_supported' => [CON_SCOPE],
  ]);
}
if (!is_setup()) oerr('temporarily_unavailable', 'El CRM no está activado', 503);

/* ---------- Registro automático de Claude ---------- */
if ($e === 'registro') {
  if ($method !== 'POST') oerr('invalid_request', 'Usa POST', 405);
  if (!rate('con-reg', 60, 3600)) oerr('temporarily_unavailable', 'Demasiados registros', 429);
  $b = json_decode((string) file_get_contents('php://input', false, null, 0, 16384), true);
  $uris = is_array($b) && is_array($b['redirect_uris'] ?? null) ? array_values($b['redirect_uris']) : [];
  if (!$uris || array_filter($uris, function ($u) { return !in_array($u, CON_CALLBACKS, true); })) oerr('invalid_redirect_uri', 'Solo se admite la dirección de retorno de Claude');
  $id = 'c' . bin2hex(random_bytes(12));
  $ok = con_store(function (&$d) use ($id, $uris) {
    if (count($d['clientes']) >= 200) return false;
    $d['clientes'][$id] = ['uris' => $uris, 'creado' => time()];
    return true;
  });
  if (!$ok) oerr('temporarily_unavailable', 'Demasiados registros pendientes', 503);
  json_out(['client_id' => $id, 'client_id_issued_at' => time(), 'client_name' => 'Claude', 'redirect_uris' => $uris, 'grant_types' => ['authorization_code', 'refresh_token'], 'response_types' => ['code'], 'token_endpoint_auth_method' => 'none', 'scope' => CON_SCOPE], 201);
}

/* ---------- Canje de códigos y renovación ---------- */
if ($e === 'token') {
  if ($method !== 'POST') oerr('invalid_request', 'Usa POST', 405);
  $g = str_in($_POST, 'grant_type'); $client = str_in($_POST, 'client_id');
  $res = str_in($_POST, 'resource');
  if ($res !== '' && rtrim($res, '/') !== con_url()) oerr('invalid_target', 'Recurso desconocido');
  $v = config()['v'] ?? '';
  if ($g === 'authorization_code') {
    $h = con_hash(str_in($_POST, 'code')); $uri = str_in($_POST, 'redirect_uri'); $ver = str_in($_POST, 'code_verifier');
    $out = con_store(function (&$d) use ($h, $client, $uri, $ver, $v) {
      $c = $d['codigos'][$h] ?? null;
      unset($d['codigos'][$h]); // un solo uso, aunque falle
      if (!$c || $c['cliente'] !== $client || $c['uri'] !== $uri || !hash_equals($v, $c['v'])) return null;
      if (!preg_match('/^[A-Za-z0-9._~-]{43,128}$/', $ver)) return null;
      $ch = rtrim(strtr(base64_encode(hash('sha256', $ver, true)), '+/', '-_'), '=');
      return hash_equals($c['reto'], $ch) ? con_issue($d, $client) : null;
    });
  } elseif ($g === 'refresh_token') {
    $h = con_hash(str_in($_POST, 'refresh_token'));
    $out = con_store(function (&$d) use ($h, $client, $v) {
      $r = $d['refrescos'][$h] ?? null;
      if (!$r || $r['cliente'] !== $client || !hash_equals($v, $r['v'])) return null;
      unset($d['refrescos'][$h]);
      return con_issue($d, $client);
    });
  } else oerr('unsupported_grant_type', 'Tipo no admitido');
  if (!$out) oerr('invalid_grant', 'Código o token no válido o caducado');
  header('Pragma: no-cache');
  json_out($out);
}

/* ---------- Pantalla de permiso (siempre pide la contraseña del propietario) ---------- */
if ($e !== 'autorizar') { http_response_code(404); exit; }
$in = $method === 'POST' ? $_POST : $_GET;
$client = str_in($in, 'client_id'); $uri = str_in($in, 'redirect_uri'); $state = str_in($in, 'state');
$reto = str_in($in, 'code_challenge'); $res = str_in($in, 'resource');
$c = store_read('conector', [])['clientes'][$client] ?? null;
$bad = ''; $error = '';
if (!$c || !in_array($uri, $c['uris'], true) || !in_array($uri, CON_CALLBACKS, true)) $bad = 'Esta solicitud no es válida o ha caducado. Vuelve a Claude y pulsa «Conectar» otra vez.';
elseif (str_in($in, 'response_type') !== 'code' || str_in($in, 'code_challenge_method') !== 'S256' || !preg_match('/^[A-Za-z0-9_-]{43}$/', $reto) || ($res !== '' && rtrim($res, '/') !== con_url()) || strlen($state) > 4000) $bad = 'A la solicitud de Claude le falta algún dato. Vuelve a Claude y pulsa «Conectar» otra vez.';

if (!$bad && $method === 'POST') {
  $back = function (array $q) use ($uri, $state) {
    if ($state !== '') $q['state'] = $state;
    header('Location: ' . $uri . '?' . http_build_query($q, '', '&', PHP_QUERY_RFC3986), true, 303);
    exit;
  };
  if (str_in($_POST, 'decision') === 'no') $back(['error' => 'access_denied']);
  if (!rate('login', 8, 900, false)) $error = 'Demasiados intentos. Espera 15 minutos.';
  elseif (!password_verify(str_in($_POST, 'password'), config()['hash'])) { rate('login', 8, 900); $error = 'Contraseña incorrecta. Tiene que ser la tuya de propietario, no la de un usuario o invitado.'; }
  else {
    $code = con_token();
    con_store(function (&$d) use ($code, $client, $uri, $reto) {
      $d['codigos'][con_hash($code)] = ['cliente' => $client, 'uri' => $uri, 'reto' => $reto, 'v' => config()['v'] ?? '', 'exp' => time() + CON_CODE_TTL];
    });
    $back(['code' => $code]);
  }
}
if ($bad) http_response_code(400);
?><!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Conectar Claude · CRM</title>
  <link rel="stylesheet" href="/crm/app.css" />
</head>
<body>
  <main class="auth">
    <form class="auth-card" method="post" action="/crm/oauth/autorizar">
      <div class="brand"><span class="logo">PV</span><span>CRM <em>Tu inversión en Dubái</em></span></div>
      <?php if ($bad): ?>
        <h1>No se puede conectar</h1>
        <p class="muted"><?= h($bad) ?></p>
      <?php else: ?>
        <h1>Conectar Claude</h1>
        <p class="muted">Claude (<?= h(parse_url($uri, PHP_URL_HOST)) ?>) podrá <b>ver, añadir y actualizar</b> agencias en Referidores. No podrá borrar, enviar correos ni ver tus contactos, ventas o documentos.</p>
        <p class="muted">Sigue solo si acabas de pulsar «Conectar» en tu cuenta de Claude.</p>
        <?php foreach (['client_id' => $client, 'redirect_uri' => $uri, 'state' => $state, 'code_challenge' => $reto, 'code_challenge_method' => 'S256', 'response_type' => 'code', 'resource' => $res] as $k => $val): ?>
        <input type="hidden" name="<?= $k ?>" value="<?= h($val) ?>" />
        <?php endforeach; ?>
        <label>Tu contraseña del CRM<input type="password" name="password" required autofocus autocomplete="current-password" /></label>
        <?php if ($error): ?><p class="err" role="alert"><?= h($error) ?></p><?php endif; ?>
        <button class="btn primary" type="submit" name="decision" value="si">Permitir</button>
        <button class="btn ghost" type="submit" name="decision" value="no" formnovalidate>Cancelar</button>
      <?php endif; ?>
    </form>
  </main>
</body>
</html>

<?php
/* CRM · API. Pública solo `lead` (formularios de la web); el resto exige sesión + token CSRF. */
require __DIR__ . '/lib.php';

$action = $_GET['action'] ?? '';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

function body() {
  static $b = null;
  if ($b === null) {
    $raw = (string) file_get_contents('php://input', false, null, 0, 65536);
    $b = json_decode($raw, true);
    if (!is_array($b)) $b = $_POST ?: [];
  }
  return $b;
}

function require_auth($write = true) {
  if (!authed()) json_out(['error' => 'auth'], 401);
  if ($write && is_guest()) json_out(['error' => 'Modo invitado: puedes verlo todo, pero no modificar nada.'], 403);
  if ($write && !can_write()) json_out(['error' => 'Tu acceso es de solo lectura.'], 403);
  if ($write) {
    $t = $_SERVER['HTTP_X_CSRF'] ?? '';
    if (!$t || !hash_equals(csrf(), $t)) json_out(['error' => 'csrf'], 403);
  }
}

// Solo para ti (Ajustes, correo desde tu buzón, reenvío a la agencia…)
function require_owner($write = true) {
  require_auth($write);
  if (!is_owner()) json_out(['error' => 'Solo Pascual puede hacer esto.'], 403);
}

/* ---------- Calendario de seguimientos para suscribirse desde Google Calendar ---------- */
// Público pero con clave secreta en la URL (la que se ve en Ajustes); sin ella, 404.
if ($action === 'feed') {
  $key = (string) ($_GET['k'] ?? '');
  $real = config()['feed_key'] ?? '';
  if (!$real || !hash_equals($real, $key)) { http_response_code(404); exit; }
  $esc = function ($t) { return str_replace(["\\", ';', ',', "\r", "\n"], ['\\\\', '\\;', '\\,', '', '\\n'], (string) $t); };
  $fold = function ($line) {
    $out = ''; while (strlen($line) > 74) { $cut = 74; while ($cut > 0 && (ord($line[$cut]) & 0xC0) === 0x80) $cut--; $out .= substr($line, 0, $cut) . "\r\n "; $line = substr($line, $cut); }
    return $out . $line . "\r\n";
  };
  $host = $_SERVER['HTTP_HOST'] ?? 'crm';
  $stamp = gmdate('Ymd\THis\Z');
  $o = $fold('BEGIN:VCALENDAR') . $fold('VERSION:2.0') . $fold('PRODID:-//Tu inversion en Dubai//CRM//ES') . $fold('CALSCALE:GREGORIAN') .
    $fold('X-WR-CALNAME:CRM · Seguimientos') . $fold('X-WR-TIMEZONE:Asia/Dubai') . $fold('REFRESH-INTERVAL;VALUE=DURATION:PT1H') . $fold('X-PUBLISHED-TTL:PT1H');
  foreach (store_read('leads', []) as $l) {
    $d = $l['seguimiento'] ?? '';
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $d) || ($l['etapa'] ?? '') === 'discarded') continue;
    $name = trim(($l['nombre'] ?? '') ?: ($l['email'] ?? 'Contacto'));
    $acc = trim($l['proxima_accion'] ?? '');
    $notes = array_values(array_filter($l['actividad'] ?? [], function ($a) { return ($a['tipo'] ?? '') === 'nota'; }));
    $last = $notes ? end($notes)['texto'] : '';
    $desc = implode("\n", array_filter([
      $acc ? "Próxima acción: $acc" : '', ($l['telefono'] ?? '') ? 'Tel: ' . $l['telefono'] : '', ($l['email'] ?? '') ? 'Email: ' . $l['email'] : '',
      ($l['proyecto'] ?? '') ? 'Proyecto: ' . $l['proyecto'] : '', 'Etapa: ' . (STAGES[$l['etapa'] ?? ''] ?? ''), $last ? "Última nota: $last" : '',
      'https://' . $host . crm_base(),
    ]));
    $next = date('Ymd', strtotime($d . ' +1 day'));
    $h = $l['hora'] ?? '';
    // Con hora: evento de 10 minutos a esa hora (hora local de tu Google Calendar). Sin hora: todo el día.
    $when = preg_match('/^\d{2}:\d{2}$/', $h)
      ? $fold('DTSTART:' . str_replace('-', '', $d) . 'T' . str_replace(':', '', $h) . '00') . $fold('DTEND:' . date('Ymd\THis', strtotime("$d $h +10 minutes")))
      : $fold('DTSTART;VALUE=DATE:' . str_replace('-', '', $d)) . $fold('DTEND;VALUE=DATE:' . $next);
    $o .= $fold('BEGIN:VEVENT') . $fold('UID:' . $l['id'] . '-seguimiento@' . $host) . $fold('DTSTAMP:' . $stamp) .
      $fold('LAST-MODIFIED:' . gmdate('Ymd\THis\Z', strtotime($l['actualizado'] ?? 'now'))) . $when .
      $fold('SUMMARY:' . $esc(mb_strtoupper($name, 'UTF-8') . ($acc ? ' — ' . $acc : ' — Seguimiento'))) .
      $fold('DESCRIPTION:' . $esc($desc)) . $fold('TRANSP:TRANSPARENT') . $fold('END:VEVENT');
  }
  $o .= $fold('END:VCALENDAR');
  header('Content-Type: text/calendar; charset=utf-8');
  header('Content-Disposition: inline; filename="crm-seguimientos.ics"');
  header('Cache-Control: no-cache, max-age=0');
  echo $o;
  exit;
}

/* ---------- Entrada pública: formularios de la web ---------- */
if ($action === 'lead') {
  // Permite enviar datos desde páginas del propio dominio (con o sin www / tilde).
  $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
  if (preg_match('#^https://([a-z0-9-]+\.)?(tuinversionendubai\.com|xn--tuinversinendubai-oyb\.com)$#i', $origin)) {
    header("Access-Control-Allow-Origin: $origin");
    header('Vary: Origin');
    header('Access-Control-Allow-Methods: POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type');
  }
  if ($method === 'OPTIONS') { http_response_code(204); exit; }
  if ($method !== 'POST') json_out(['error' => 'method'], 405);
  $b = body();
  if (!empty($b['web'])) json_out(['ok' => true]); // honeypot: bots
  $email = strtolower(cut($b['email'] ?? '', 160));
  $tel = cut($b['telefono'] ?? '', 40);
  if (!filter_var($email, FILTER_VALIDATE_EMAIL) && strlen(phone_digits($tel)) < 7) json_out(['error' => 'datos'], 422);
  if (!rate('lead', 20, 3600) || !rate('lead10', 5, 600)) json_out(['error' => 'rate'], 429);

  $form = cut($b['formulario'] ?? 'web', 30);
  $campana = $form === 'solicitud' || $form === 'registro'; // formularios para anuncios: el origen sale del enlace
  $origen = $campana ? 'Formulario' : 'Web';
  $formTag = ['guia' => 'guía', 'newsletter' => 'boletín', 'consultoria' => 'consultoría', 'dossier' => 'dossier', 'solicitud' => 'formulario', 'registro' => 'registro proyecto'][$form] ?? 'web';
  // Formulario /solicitud/: si el enlace lleva ?utm_source=instagram (o meta, youtube…), ese es el origen.
  if ($campana) {
    $src = strtolower((string) ($b['utm_source'] ?? ''));
    if (preg_match('/insta|^ig$|meta|facebook|^fb$/', $src)) $origen = 'Meta'; // Instagram y Facebook son de Meta
    elseif (strpos($src, 'youtube') !== false || $src === 'yt') $origen = 'YouTube';
  }
  $utm = [];
  foreach (['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'fbclid'] as $k) {
    if (!empty($b[$k])) $utm[$k] = cut($b[$k], 200);
  }

  $res = with_lock('leads', function () use ($b, $email, $tel, $form, $origen, $utm, $formTag) {
    $leads = store_read('leads', []);
    $idx = null;
    foreach ($leads as $i => $l) {
      if (($email && $l['email'] === $email) || (strlen(phone_digits($tel)) >= 7 && phone_digits($l['telefono']) === phone_digits($tel))) { $idx = $i; break; }
    }
    $isNew = $idx === null;
    $lead = $isNew ? blank_lead() : $leads[$idx];
    // Completa solo los campos vacíos: no pisa lo que ya editaste a mano.
    foreach (['nombre', 'telefono', 'presupuesto', 'objetivo', 'proyecto'] as $f) {
      $v = cut($b[$f] ?? '', FIELDS[$f]);
      if ($v !== '' && ($lead[$f] ?? '') === '') $lead[$f] = $v;
    }
    if ($email && !$lead['email']) $lead['email'] = $email;
    if ($isNew) { $lead['origen'] = $origen; $lead['utm'] = $utm; }
    if ($form === 'newsletter') $lead['boletin'] = true;
    $tags = array_filter(array_map('trim', explode(',', $lead['etiquetas'] ?? '')));
    $tag = $formTag;
    if (!in_array($tag, $tags, true)) $tags[] = $tag;
    $lead['etiquetas'] = cut(implode(', ', $tags), FIELDS['etiquetas']);
    $txt = ($isNew ? 'Nuevo lead desde ' : 'Ha vuelto a escribir: ') . $origen . ($form !== 'solicitud' && $formTag !== 'web' ? ' · ' . $formTag : '');
    if (!empty($b['proyecto'])) $txt .= ' (' . cut($b['proyecto'], 120) . ')';
    if (!empty($b['mensaje'])) $txt .= "\n«" . cut($b['mensaje'], 2000) . '»';
    if ($utm) $txt .= "\nCampaña: " . implode(' · ', $utm);
    activity($lead, $txt, 'web');
    $lead['actualizado'] = now_iso();
    $lead['nuevo'] = true;
    if ($isNew) $leads[] = $lead; else $leads[$idx] = $lead;
    store_write('leads', $leads);
    return [$lead, $txt];
  });

  $notify = config()['notify'] ?? '';
  if ($notify && function_exists('mail')) {
    [$lead, $txt] = $res;
    $host = preg_replace('/[^a-z0-9.-]/i', '', $_SERVER['HTTP_HOST'] ?? 'localhost');
    $host = preg_replace('/^www\./', '', $host);
    $msg = "Nombre: {$lead['nombre']}\nEmail: {$lead['email']}\nTeléfono: {$lead['telefono']}\n\n$txt\n\nAbrir CRM: https://$host/crm/";
    $subj = '=?UTF-8?B?' . base64_encode('Nuevo lead: ' . ($lead['nombre'] ?: $lead['email'])) . '?=';
    @mail($notify, $subj, $msg, "From: CRM <noreply@$host>\r\nContent-Type: text/plain; charset=UTF-8");
  }
  // Se contesta YA al visitante. El correo de la guía y el reenvío al CRM de la agencia van después, sin hacerle esperar.
  $docKey = '';
  if (($form === 'dossier' || $form === 'registro') && stripos((string) ($b['proyecto'] ?? ''), 'Ardee Views') !== false) $docKey = 'ardee-views';
  $sendMail = ($form === 'guia' || $docKey) && filter_var($email, FILTER_VALIDATE_EMAIL) && rate('guiamail', 5, 3600);
  $fwd = agencia_on() ? agencia_payload($b) : null;
  $resp = $sendMail ? ['ok' => true, 'guia' => 'email'] : ['ok' => true];
  if (!$sendMail && !$fwd) json_out($resp);
  http_response_code(200);
  header('Content-Type: application/json; charset=utf-8');
  header('Cache-Control: no-store');
  echo json_encode($resp);
  $bg = true;
  if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
  elseif (function_exists('litespeed_finish_request')) litespeed_finish_request();
  else { @ob_end_flush(); flush(); $bg = false; }
  ignore_user_abort(true);
  @set_time_limit(90);
  if ($sendMail) {
      $err = $docKey ? send_project_doc($docKey, $email, $res[0]['nombre'] ?? '') : send_guide($email, $res[0]['nombre'] ?? '');
      $que = $docKey ? 'Presentación de ' . PROJECT_DOCS[$docKey]['nombre'] : 'Guía';
      $id = $res[0]['id'];
      with_lock('leads', function () use ($id, $err, $que, $docKey) {
        $leads = store_read('leads', []);
        foreach ($leads as $i => $l) if ($l['id'] === $id) {
          activity($leads[$i], $err === '' ? '📎 ' . $que . ' enviada por email' . ($docKey ? ' (enlace de descarga)' : ' (PDF adjunto)') : '⚠ No se pudo enviar por email (' . $que . '): ' . $err, 'sistema');
          store_write('leads', $leads);
        }
      });
  }
  if ($fwd) {
    $leadId = $res[0]['id'];
    if ($bg) agencia_flush(5); // primero, lo que quedó pendiente de antes
    if ($bg && agencia_cupo()) {
      $code = agencia_send($fwd);
      if (agencia_retry_code($code)) agencia_queue($fwd, $leadId);
      else agencia_log($fwd['formulario'], $code, $leadId);
      agencia_note($leadId, $code);
    } else agencia_queue($fwd, $leadId); // sin forma de no hacer esperar al visitante, o cupo lleno: se manda después
  }
  exit;
}

/* ---------- Panel ---------- */
if ($action === 'state') {
  require_auth(false);
  $cfg = config();
  if (empty($cfg['feed_key'])) {
    $cfg = with_lock('config', function () { $c = config(); if (empty($c['feed_key'])) { $c['feed_key'] = bin2hex(random_bytes(16)); store_write('config', $c); } return $c; });
  }
  if (empty($cfg['origenes_v2'])) {
    with_lock('leads', function () { $ls = store_read('leads', []); foreach ($ls as &$l) if (isset($l['origen']) && $l['origen'] !== '') $l['origen'] = origen_nuevo($l['origen']); unset($l); store_write('leads', $ls); });
    $cfg = with_lock('config', function () {
      $c = config();
      foreach ($c['users'] ?? [] as $i => $u) $c['users'][$i]['ocultar'] = array_values(array_unique(array_map('origen_nuevo', (array) ($u['ocultar'] ?? []))));
      $c['origenes_v2'] = 1; store_write('config', $c); return $c;
    });
  }
  // «Manual» pasó a llamarse «Directo»: renombra los contactos antiguos.
  if (in_array('Manual', array_column(store_read('leads', []), 'origen'), true)) {
    with_lock('leads', function () { $ls = store_read('leads', []); foreach ($ls as &$l) if (($l['origen'] ?? '') === 'Manual') $l['origen'] = 'Directo'; unset($l); store_write('leads', $ls); });
  }
  $g = is_guest() || !is_owner(); // invitado o usuario: sin datos privados de Ajustes
  $usr = current_user();
  $alog = store_read('agencia_log', []);
  $agencia = $g ? null : ['on' => !empty($cfg['agencia_clave']), 'cola' => count(store_read('agencia_cola', [])), 'ultimo' => $alog[0] ?? null,
    'clave' => !empty($cfg['agencia_clave']) ? '••••' . substr($cfg['agencia_clave'], -4) : ''];
  json_out(['agencia' => $agencia, 'invitado' => is_guest(), 'guest_on' => !$g && !empty($cfg['guest_hash']),
    'usuario' => $usr ? ['nombre' => $usr['nombre'], 'editar' => !empty($usr['editar']), 'origenes' => allowed_origins()] : null, 'usuarios' => $g ? [] : public_users()] + array_merge(['leads' => visible_leads(), 'ventas' => visible_sales(), 'hitos' => HITOS, 'stages' => STAGES, 'notify' => $cfg['notify'] ?? '', 'ics' => $cfg['ics'] ?? '', 'feed' => $cfg['feed_key'] ?? '', 'colores' => $cfg['colores'] ?? null, 'evcolores' => (object) store_read('evcolores', []), 'smtp' => $cfg['smtp_user'] ?? '', 'smtp_name' => $cfg['smtp_name'] ?? '', 'smtp_host' => $cfg['smtp_host'] ?? 'smtp.gmail.com', 'smtp_port' => (int) ($cfg['smtp_port'] ?? 465), 'csrf' => csrf()], $g ? ['notify' => '', 'ics' => !empty($cfg['ics']) ? 'oculto' : '', 'feed' => '', 'smtp' => '', 'smtp_name' => '', 'smtp_host' => 'smtp.gmail.com', 'smtp_port' => 465] : []));
}

if ($action === 'save' && $method === 'POST') {
  require_auth();
  $b = body();
  $patch = is_array($b['patch'] ?? null) ? $b['patch'] : [];
  $id = (string) ($b['id'] ?? '');
  // Un usuario solo puede poner orígenes que él ve (si no, el contacto le desaparecería)
  $allowed = allowed_origins();
  if ($allowed !== null && array_key_exists('origen', $patch) && !in_array((string) $patch['origen'], $allowed, true)) unset($patch['origen']);
  $lead = with_lock('leads', function () use ($id, $patch, $allowed) {
    $leads = store_read('leads', []);
    foreach ($leads as $i => $l) {
      if ($l['id'] === $id) {
        if (!lead_visible($l)) return null;
        $leads[$i] = apply_patch($l, $patch);
        unset($leads[$i]['nuevo']);
        store_write('leads', $leads);
        return $leads[$i];
      }
    }
    if ($id !== '') return null;
    $l = blank_lead();
    $l['origen'] = $allowed === null || in_array('Directo', $allowed, true) ? 'Directo' : ($allowed[0] ?? 'Directo');
    $l = apply_patch($l, $patch);
    activity($l, 'Lead creado a mano');
    $leads[] = $l;
    store_write('leads', $leads);
    return $l;
  });
  if (!$lead) json_out(['error' => 'no existe'], 404);
  json_out(['lead' => $lead]);
}

if ($action === 'seen' && $method === 'POST') {
  require_auth();
  $id = (string) (body()['id'] ?? '');
  with_lock('leads', function () use ($id) {
    $leads = store_read('leads', []);
    foreach ($leads as $i => $l) if ($l['id'] === $id && !empty($l['nuevo']) && lead_visible($l)) { unset($leads[$i]['nuevo']); store_write('leads', $leads); }
  });
  json_out(['ok' => true]);
}

if ($action === 'delete' && $method === 'POST') {
  require_auth();
  $id = (string) (body()['id'] ?? '');
  with_lock('leads', function () use ($id) {
    $leads = store_read('leads', []);
    store_write('leads', array_values(array_filter($leads, function ($l) use ($id) { return $l['id'] !== $id || !lead_visible($l); })));
  });
  json_out(['ok' => true]);
}

if ($action === 'settings' && $method === 'POST') {
  require_owner();
  $b = body();
  $res = with_lock('config', function () use ($b) {
    $cfg = config();
    if (array_key_exists('notify', $b)) {
      $n = cut($b['notify'], 160);
      if ($n !== '' && !filter_var($n, FILTER_VALIDATE_EMAIL)) return ['error' => 'Email de aviso no válido'];
      $cfg['notify'] = $n;
    }
    if (array_key_exists('ics', $b)) {
      $u = trim((string) $b['ics']);
      $u = preg_replace('#^webcal://#i', 'https://', $u);
      if ($u !== '' && !preg_match('#^https://[^\s]+$#i', $u)) return ['error' => 'La dirección de Google Calendar debe empezar por https://'];
      $cfg['ics'] = cut($u, 600);
    }
    if (array_key_exists('smtp_user', $b)) {
      $u = strtolower(cut($b['smtp_user'], 160));
      if ($u !== '' && !filter_var($u, FILTER_VALIDATE_EMAIL)) return ['error' => 'El Gmail no es válido'];
      $cfg['smtp_user'] = $u;
      $cfg['smtp_name'] = cut($b['smtp_name'] ?? '', 80);
      $hosts = ['google' => ['smtp.gmail.com', 465], 'hostinger' => ['smtp.hostinger.com', 465], 'outlook' => ['smtp.office365.com', 587]];
      $prov = (string) ($b['smtp_prov'] ?? 'google');
      if ($prov === 'otro') {
        $h = strtolower(cut($b['smtp_host'] ?? '', 120)); $port = (int) ($b['smtp_port'] ?? 465);
        if (!preg_match('/^[a-z0-9.-]+\.[a-z]{2,}$/', $h) || !in_array($port, [465, 587], true)) return ['error' => 'Servidor SMTP no válido (ej. smtp.tudominio.com, puerto 465 o 587)'];
        $cfg['smtp_host'] = $h; $cfg['smtp_port'] = $port;
      } else {
        $hp = $hosts[$prov] ?? $hosts['google'];
        $cfg['smtp_host'] = $hp[0]; $cfg['smtp_port'] = $hp[1];
      }
      $p = (string) ($b['smtp_pass'] ?? '');
      if ($cfg['smtp_host'] === 'smtp.gmail.com') {
        $p = preg_replace('/\s+/', '', $p); // Google la muestra con espacios
        if ($p !== '' && !preg_match('/^[a-zA-Z]{16}$/', $p)) return ['error' => 'Con Google, la contraseña de aplicación son 16 letras (4 grupos de 4). No es tu contraseña de Google ni la del CRM'];
        $p = strtolower($p);
      }
      if ($p !== '') $cfg['smtp_pass'] = cut($p, 128);
      if ($u === '') unset($cfg['smtp_pass']);
    }
    if (!empty($b['feed_reset'])) $cfg['feed_key'] = bin2hex(random_bytes(16));
    if (isset($b['colores']) && is_array($b['colores'])) {
      $pal = ['rojo', 'naranja', 'amarillo', 'verde', 'azul', 'morado', 'rosa', 'gris'];
      $rules = [];
      foreach (array_slice($b['colores'], 0, 30) as $r) {
        $w = cut($r['p'] ?? '', 200); $c = (string) ($r['c'] ?? '');
        if ($w !== '' && in_array($c, $pal, true)) $rules[] = ['p' => $w, 'c' => $c];
      }
      $cfg['colores'] = $rules;
    }
    // CRM de la agencia: la clave se guarda aquí y nunca se devuelve a la pantalla
    if (!empty($b['agencia_clave'])) {
      $k = trim((string) $b['agencia_clave']);
      if (strlen($k) < 16 || preg_match('~\s~', $k)) return ['error' => 'Esa clave no parece correcta: cópiala entera, sin espacios'];
      $cfg['agencia_clave'] = $k;
    }
    if (!empty($b['agencia_off'])) unset($cfg['agencia_clave']);
    // Usuarios con acceso propio
    if (!empty($b['user_add']) && is_array($b['user_add'])) {
      $n = cut($b['user_add']['nombre'] ?? '', 60); $p = (string) ($b['user_add']['pass'] ?? '');
      if (mb_strlen($n) < 2) return ['error' => 'Escribe el nombre de la persona'];
      if (strlen($p) < 8) return ['error' => 'La contraseña necesita al menos 8 caracteres'];
      if (password_taken($p)) return ['error' => 'Esa contraseña ya la usa otro acceso: elige otra'];
      $ver = array_slice(array_values(array_unique(array_filter(array_map(function ($o) { return cut($o, 40); }, (array) ($b['user_add']['ver'] ?? []))))), 0, 20);
      if (!$ver) return ['error' => 'Marca al menos un origen que pueda ver'];
      $cfg['users'] = $cfg['users'] ?? [];
      $cfg['users'][] = ['id' => 'u' . bin2hex(random_bytes(6)), 'nombre' => $n, 'hash' => password_hash($p, PASSWORD_DEFAULT), 'v' => bin2hex(random_bytes(8)),
        'editar' => !empty($b['user_add']['editar']), 'ver' => $ver, 'creado' => now_iso()];
    }
    if (!empty($b['user_upd']) && is_array($b['user_upd'])) {
      $uid = (string) ($b['user_upd']['id'] ?? '');
      foreach ($cfg['users'] ?? [] as $i => $u) if ($u['id'] === $uid) {
        if (array_key_exists('pass', $b['user_upd']) && (string) $b['user_upd']['pass'] !== '') {
          $p = (string) $b['user_upd']['pass'];
          if (strlen($p) < 8) return ['error' => 'La contraseña necesita al menos 8 caracteres'];
          if (password_taken($p, $uid)) return ['error' => 'Esa contraseña ya la usa otro acceso: elige otra'];
          $cfg['users'][$i]['hash'] = password_hash($p, PASSWORD_DEFAULT);
        }
        if (array_key_exists('editar', $b['user_upd'])) $cfg['users'][$i]['editar'] = !empty($b['user_upd']['editar']);
        if (array_key_exists('ver', $b['user_upd'])) {
          $ver = array_slice(array_values(array_unique(array_filter(array_map(function ($o) { return cut($o, 40); }, (array) $b['user_upd']['ver'])))), 0, 20);
          if (!$ver) return ['error' => 'Marca al menos un origen que pueda ver'];
          $cfg['users'][$i]['ver'] = $ver; unset($cfg['users'][$i]['ocultar']);
        }
        $cfg['users'][$i]['v'] = bin2hex(random_bytes(8)); // cierra su sesión para que entre con lo nuevo
      }
    }
    if (!empty($b['user_del'])) {
      $uid = (string) $b['user_del'];
      $cfg['users'] = array_values(array_filter($cfg['users'] ?? [], function ($u) use ($uid) { return $u['id'] !== $uid; }));
    }
    // Acceso de invitado (solo lectura)
    if (!empty($b['guest_pass'])) {
      $g = (string) $b['guest_pass'];
      if (strlen($g) < 8) return ['error' => 'La contraseña de invitado necesita al menos 8 caracteres'];
      if (password_verify($g, $cfg['hash'])) return ['error' => 'La contraseña de invitado no puede ser la misma que la tuya'];
      foreach ($cfg['users'] ?? [] as $u) if (password_verify($g, $u['hash'])) return ['error' => 'Esa contraseña ya la usa otro acceso: elige otra'];
      $cfg['guest_hash'] = password_hash($g, PASSWORD_DEFAULT);
      $cfg['gv'] = bin2hex(random_bytes(8)); // cierra las sesiones de invitado anteriores
    }
    if (!empty($b['guest_off'])) { unset($cfg['guest_hash']); $cfg['gv'] = bin2hex(random_bytes(8)); }
    if (!empty($b['nueva'])) {
      if (!password_verify((string) ($b['actual'] ?? ''), $cfg['hash'])) return ['error' => 'La contraseña actual no es correcta'];
      if (!empty($cfg['guest_hash']) && password_verify((string) $b['nueva'], $cfg['guest_hash'])) return ['error' => 'Tu contraseña no puede ser la misma que la de invitado'];
      foreach ($cfg['users'] ?? [] as $u) if (password_verify((string) $b['nueva'], $u['hash'])) return ['error' => 'Esa contraseña ya la usa otro acceso: elige otra'];
      if (strlen((string) $b['nueva']) < 10) return ['error' => 'La nueva contraseña necesita al menos 10 caracteres'];
      $cfg['hash'] = password_hash((string) $b['nueva'], PASSWORD_DEFAULT);
      $cfg['v'] = bin2hex(random_bytes(8)); // cierra las demás sesiones
    }
    store_write('config', $cfg);
    return ['ok' => true];
  });
  if (!empty($res['ok']) && !empty($b['nueva'])) login_session();
  json_out($res + ['csrf' => csrf(), 'feed' => config()['feed_key'] ?? '', 'guest_on' => !empty(config()['guest_hash']), 'usuarios' => public_users()], empty($res['ok']) ? 422 : 200);
}

if ($action === 'agencia_flush' && $method === 'POST') {
  require_owner();
  @set_time_limit(120);
  $n = agencia_flush(15);
  $alog = store_read('agencia_log', []);
  json_out(['enviados' => $n, 'cola' => count(store_read('agencia_cola', [])), 'ultimo' => $alog[0] ?? null]);
}

if ($action === 'export') {
  require_auth(false);
  $leads = visible_leads();
  $fmt = $_GET['fmt'] ?? 'csv';
  $stamp = date('Y-m-d');
  if ($fmt === 'json') {
    header('Content-Type: application/json; charset=utf-8');
    header("Content-Disposition: attachment; filename=\"crm-copia-$stamp.json\"");
    echo json_encode(['contactos' => $leads, 'ventas' => visible_sales(), 'busquedas' => store_read('prospectos', []), 'referidores' => store_read('referidores', [])], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    exit;
  }
  $onlyNl = ($_GET['solo'] ?? '') === 'boletin';
  header('Content-Type: text/csv; charset=utf-8');
  header('Content-Disposition: attachment; filename="' . ($onlyNl ? 'boletin' : 'leads') . "-$stamp.csv\"");
  $out = fopen('php://output', 'w');
  fwrite($out, "\xEF\xBB\xBF"); // BOM para que Excel lea los acentos
  $cols = ['nombre', 'email', 'telefono', 'pais', 'etapa', 'origen', 'presupuesto', 'objetivo', 'proyecto', 'valor', 'proxima_accion', 'seguimiento', 'etiquetas', 'boletin', 'creado'];
  fputcsv($out, $cols, ';');
  foreach ($leads as $l) {
    if ($onlyNl && empty($l['boletin'])) continue;
    $row = [];
    foreach ($cols as $c) {
      $v = $c === 'etapa' ? (STAGES[$l['etapa']] ?? $l['etapa']) : ($c === 'boletin' ? (!empty($l['boletin']) ? 'sí' : 'no') : (string) ($l[$c] ?? ''));
      if ($v !== '' && strpos('=+-@', $v[0]) !== false) $v = "'" . $v; // evita fórmulas en Excel
      $row[] = $v;
    }
    fputcsv($out, $row, ';');
  }
  exit;
}

/* ---------- Calendario (Google Calendar vía iCal privado) ---------- */
if ($action === 'calendar') {
  require_auth(false);
  $url = config()['ics'] ?? '';
  if (!$url) json_out(['eventos' => [], 'conectado' => false]);
  $tz = ics_tz((string) ($_GET['tz'] ?? 'UTC'));
  $from = DateTime::createFromFormat('Y-m-d H:i:s', ($_GET['from'] ?? '') . ' 00:00:00', $tz) ?: new DateTime('today -1 day', $tz);
  $to = DateTime::createFromFormat('Y-m-d H:i:s', ($_GET['to'] ?? '') . ' 23:59:59', $tz) ?: new DateTime('+45 days', $tz);
  if ($to->getTimestamp() - $from->getTimestamp() > 400 * 86400) json_out(['error' => 'rango'], 422);
  $src = ics_source($url, !empty($_GET['fresh']));
  if ($src === null) json_out(['eventos' => [], 'conectado' => true, 'error' => 'No se pudo leer tu Google Calendar. Revisa la dirección iCal en Ajustes.']);
  [$raw, $t, $stale] = $src;
  json_out(['eventos' => ics_events($raw, $from->getTimestamp(), $to->getTimestamp(), $tz), 'conectado' => true, 'leido' => date('c', $t),
    'aviso' => $stale ? 'Google Calendar no responde ahora: ves la copia de las ' . (new DateTime('@' . $t))->setTimezone($tz)->format('H:i') . '.' : '']);
}

/* ---------- Plantillas de correo ---------- */
if ($action === 'templates') {
  require_auth(false);
  $list = store_read('plantillas', default_templates());
  // Una sola vez: añade la plantilla de Meta a las listas guardadas antes de que existiera.
  // Una sola vez: añade la plantilla «Leads que no hemos podido contactar»
  if (empty(config()['tpl_sincontacto'])) {
    with_lock('config', function () { $c = config(); $c['tpl_sincontacto'] = 1; store_write('config', $c); });
    if (!in_array('tsincontacto', array_column($list, 'id'), true)) { array_unshift($list, SINCONTACTO_TEMPLATE); store_write('plantillas', $list); }
  }
  if (empty(config()['tpl_meta'])) {
    with_lock('config', function () { $c = config(); $c['tpl_meta'] = 1; store_write('config', $c); });
    if (!in_array('tmeta', array_column($list, 'id'), true)) { $list[] = META_TEMPLATE; store_write('plantillas', $list); }
  }
  json_out(['plantillas' => $list]);
}

if ($action === 'tpl_save' && $method === 'POST') {
  require_auth();
  $b = body();
  $list = with_lock('plantillas', function () use ($b) {
    $list = store_read('plantillas', default_templates());
    $t = ['id' => cut($b['id'] ?? '', 20) ?: 't' . bin2hex(random_bytes(4)), 'nombre' => cut($b['nombre'] ?? '', 120) ?: 'Sin nombre', 'asunto' => cut($b['asunto'] ?? '', 200), 'cuerpo' => cut($b['cuerpo'] ?? '', 8000),
      'imagen' => preg_match('#^(https://|/)[^\s"<>]+$#', cut($b['imagen'] ?? '', 300)) ? cut($b['imagen'], 300) : '', 'boton' => !empty($b['boton'])];
    $found = false;
    foreach ($list as $i => $x) if ($x['id'] === $t['id']) { $list[$i] = $t; $found = true; }
    if (!empty($b['borrar'])) $list = array_values(array_filter($list, function ($x) use ($t) { return $x['id'] !== $t['id']; }));
    elseif (!$found) $list[] = $t;
    store_write('plantillas', $list);
    return $list;
  });
  json_out(['plantillas' => $list]);
}

/* ---------- Enviar correo desde el CRM ---------- */
if ($action === 'mail_send' && $method === 'POST') {
  require_owner();
  $b = body();
  $cfg = config();
  $to = strtolower(cut($b['to'] ?? '', 160));
  if ($to === 'yo') $to = $cfg['smtp_user'] ?? '';
  if (!filter_var($to, FILTER_VALIDATE_EMAIL)) json_out(['error' => 'Email del destinatario no válido'], 422);
  $subject = cut($b['asunto'] ?? '', 200);
  $html = (string) ($b['html'] ?? '');
  $text = cut($b['texto'] ?? '', 20000);
  if ($subject === '' || ($html === '' && $text === '')) json_out(['error' => 'Falta el asunto o el mensaje'], 422);
  if (strlen($html) > 200000) json_out(['error' => 'Mensaje demasiado largo'], 422);
  if (!rate('mail', 300, 86400)) json_out(['error' => 'Límite diario de envíos alcanzado'], 429);
  $err = smtp_send($cfg, $to, $subject, $html ?: nl2br(htmlspecialchars($text)), $text ?: strip_tags($html));
  if ($err !== '') json_out(['error' => $err], 502);
  $lead = null;
  $id = (string) ($b['lead'] ?? '');
  if ($id !== '') {
    $lead = with_lock('leads', function () use ($id, $subject) {
      $leads = store_read('leads', []);
      foreach ($leads as $i => $l) if ($l['id'] === $id) {
        activity($leads[$i], '✉ Email enviado: ' . $subject, 'nota');
        $leads[$i]['actualizado'] = now_iso();
        store_write('leads', $leads);
        return $leads[$i];
      }
      return null;
    });
  }
  json_out(['ok' => true, 'lead' => $lead]);
}

/* ---------- Enviar a un contacto la guía, una presentación o un documento ---------- */
if ($action === 'send_doc' && $method === 'POST') {
  require_owner();
  $b = body();
  $id = (string) ($b['lead'] ?? '');
  $que = (string) ($b['que'] ?? '');
  $lead = null;
  foreach (store_read('leads', []) as $l) if ($l['id'] === $id) $lead = $l;
  if (!$lead) json_out(['error' => 'no existe'], 404);
  $to = strtolower(trim((string) ($lead['email'] ?? '')));
  if (!filter_var($to, FILTER_VALIDATE_EMAIL)) json_out(['error' => 'Este contacto no tiene un email válido'], 422);
  if (!rate('mail', 300, 86400)) json_out(['error' => 'Límite diario de envíos alcanzado'], 429);
  @set_time_limit(90);
  $nombre = $lead['nombre'] ?? '';
  if ($que === 'guia') { $err = send_guide($to, $nombre); $label = 'Guía «' . GUIDE_TITLE . '»'; }
  elseif (strpos($que, 'proj:') === 0 && isset(PROJECT_DOCS[substr($que, 5)])) { $k = substr($que, 5); $err = send_project_doc($k, $to, $nombre); $label = 'Presentación de ' . PROJECT_DOCS[$k]['nombre']; }
  elseif (strpos($que, 'doc:') === 0) {
    $doc = null;
    foreach (store_read('docs', []) as $x) if ($x['id'] === substr($que, 4)) $doc = $x;
    if (!$doc) json_out(['error' => 'No se encuentra el documento'], 404);
    $err = send_file_doc($doc, $to, $nombre, cut($b['mensaje'] ?? '', 3000));
    $label = $doc['nombre'];
  } else json_out(['error' => 'Elige qué quieres enviar'], 422);
  $lead = with_lock('leads', function () use ($id, $err, $label, $to) {
    $leads = store_read('leads', []);
    foreach ($leads as $i => $l) if ($l['id'] === $id) {
      activity($leads[$i], $err === '' ? '📎 Enviado por email a ' . $to . ': ' . $label : '⚠ No se pudo enviar por email (' . $label . '): ' . $err, $err === '' ? 'nota' : 'sistema');
      $leads[$i]['actualizado'] = now_iso();
      store_write('leads', $leads);
      return $leads[$i];
    }
    return null;
  });
  if ($err !== '') json_out(['error' => $err, 'lead' => $lead], 502);
  json_out(['ok' => true, 'lead' => $lead]);
}

/* ---------- Color elegido a mano para un evento de Google (todas sus repeticiones) ---------- */
if ($action === 'ev_color' && $method === 'POST') {
  require_auth();
  $b = body();
  $k = (string) ($b['serie'] ?? '');
  $c = (string) ($b['color'] ?? '');
  if (!preg_match('/^[0-9a-f]{12}$/', $k)) json_out(['error' => 'Evento no válido'], 422);
  $map = with_lock('evcolores', function () use ($k, $c) {
    $m = store_read('evcolores', []);
    if (in_array($c, ['rojo', 'naranja', 'amarillo', 'verde', 'azul', 'morado', 'rosa', 'gris'], true)) $m[$k] = $c; else unset($m[$k]);
    if (count($m) > 2000) $m = array_slice($m, -2000, null, true);
    store_write('evcolores', $m);
    return $m;
  });
  json_out(['evcolores' => (object) $map]);
}

/* ---------- Ventas ---------- */
if ($action === 'sale_save' && $method === 'POST') {
  require_auth();
  $b = body();
  $id = (string) ($b['id'] ?? '');
  $d = is_array($b['data'] ?? null) ? $b['data'] : [];
  $res = with_lock('ventas', function () use ($b, $id, $d) {
    $list = store_read('ventas', []);
    if (!empty($b['borrar'])) {
      $list = array_values(array_filter($list, function ($v) use ($id) { return $v['id'] !== $id || lead_id_hidden($v['lead'] ?? ''); }));
      store_write('ventas', $list);
      return ['ok' => true];
    }
    $idx = null;
    foreach ($list as $i => $v) if ($v['id'] === $id) $idx = $i;
    if ($idx !== null && lead_id_hidden($list[$idx]['lead'] ?? '')) return null;
    if (lead_id_hidden((string) ($d['lead'] ?? ''))) return null;
    if ($id !== '' && $idx === null) return null;
    $v = $idx === null ? ['id' => 'v' . substr(new_id(), 1), 'creado' => now_iso(), 'hitos' => []] : $list[$idx];
    foreach (SALE_FIELDS as $f => $max) if (array_key_exists($f, $d)) $v[$f] = cut($d[$f], $max);
    if (!in_array($v['inicio'] ?? '', ['eoi', 'reserva'], true)) $v['inicio'] = 'eoi';
    if (isset($d['hitos']) && is_array($d['hitos'])) {
      $h = [];
      foreach (HITOS as $k => $label) {
        $f = cut($d['hitos'][$k] ?? '', 10);
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $f)) $h[$k] = $f;
      }
      $v['hitos'] = $h;
    }
    $v['actualizado'] = now_iso();
    if ($idx === null) $list[] = $v; else $list[$idx] = $v;
    store_write('ventas', $list);
    return ['venta' => $v];
  });
  if (!$res) json_out(['error' => 'no existe'], 404);
  json_out($res);
}

/* ---------- Documentos ---------- */
if ($action === 'docs') {
  require_auth(false);
  $folders = store_read('carpetas', DEFAULT_FOLDERS);
  if ($folders === ['OQOODs', 'SPAs', 'DUBANA', 'GUÍAS']) $folders = DEFAULT_FOLDERS; // orden antiguo → nuevo
  // Documentos subidos antes de existir el precio: lo intenta sacar del nombre una sola vez.
  $docs = with_lock('docs', function () {
    $d = store_read('docs', []); $changed = false;
    foreach ($d as $i => $x) if (!array_key_exists('precio', $x)) { $d[$i]['precio'] = price_from_name($x['nombre']); $changed = true; }
    if ($changed) store_write('docs', $d);
    return $d;
  });
  json_out(['docs' => visible_docs($docs), 'carpetas' => $folders]);
}

if ($action === 'upload' && $method === 'POST') {
  require_auth();
  $f = $_FILES['file'] ?? null;
  if (!$f || $f['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) {
    json_out(['error' => ($f && in_array($f['error'], [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true)) ? 'Archivo demasiado grande' : 'No se pudo subir el archivo'], 422);
  }
  if (lead_id_hidden(cut($_POST['lead'] ?? '', 40))) json_out(['error' => 'no existe'], 404);
  $name = cut(basename(str_replace('\\', '/', $f['name'])), 160);
  $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
  if (!in_array($ext, DOC_EXT, true)) json_out(['error' => 'Tipo de archivo no permitido (.' . $ext . ')'], 422);
  if ($f['size'] > DOC_MAX) json_out(['error' => 'Máximo 25 MB por archivo'], 422);
  $id = 'd' . bin2hex(random_bytes(8));
  if (!move_uploaded_file($f['tmp_name'], docs_dir() . '/' . $id)) json_out(['error' => 'No se pudo guardar'], 500);
  $doc = ['id' => $id, 'nombre' => $name, 'ext' => $ext, 'tamano' => (int) $f['size'], 'lead' => cut($_POST['lead'] ?? '', 40), 'carpeta' => cut($_POST['carpeta'] ?? '', 60), 'precio' => price_from_name($name), 'creado' => now_iso()];
  with_lock('docs', function () use ($doc) { $d = store_read('docs', []); $d[] = $doc; store_write('docs', $d); });
  json_out(['doc' => $doc]);
}

// Carpetas de documentos: guarda la lista; los documentos de una carpeta borrada pasan a «Sin carpeta».
if ($action === 'folders_save' && $method === 'POST') {
  require_auth();
  $in = body()['carpetas'] ?? [];
  $list = [];
  foreach (is_array($in) ? $in : [] as $n) {
    $n = cut($n, 60);
    if ($n !== '' && !in_array($n, $list, true) && count($list) < 60) $list[] = $n;
  }
  store_write('carpetas', $list);
  $docs = with_lock('docs', function () use ($list) {
    $d = store_read('docs', []);
    foreach ($d as $i => $x) if (!empty($x['carpeta']) && !in_array($x['carpeta'], $list, true)) $d[$i]['carpeta'] = '';
    store_write('docs', $d);
    return $d;
  });
  json_out(['carpetas' => $list, 'docs' => visible_docs($docs)]);
}

if ($action === 'doc_update' && $method === 'POST') {
  require_auth();
  $b = body();
  $id = (string) ($b['id'] ?? '');
  $list = with_lock('docs', function () use ($b, $id) {
    $d = store_read('docs', []);
    foreach ($d as $i => $x) {
      if ($x['id'] !== $id || lead_id_hidden($x['lead'] ?? '')) continue;
      if (array_key_exists('lead', $b) && lead_id_hidden((string) $b['lead'])) continue;
      if (!empty($b['borrar'])) { @unlink(docs_dir() . '/' . $x['id']); unset($d[$i]); }
      else {
        if (array_key_exists('lead', $b)) $d[$i]['lead'] = cut($b['lead'], 40);
        if (array_key_exists('carpeta', $b)) $d[$i]['carpeta'] = cut($b['carpeta'], 60);
        if (array_key_exists('precio', $b)) $d[$i]['precio'] = substr(preg_replace('/\D/', '', (string) $b['precio']), 0, 15);
      }
    }
    $d = array_values($d);
    store_write('docs', $d);
    return $d;
  });
  json_out(['docs' => visible_docs($list)]);
}

if ($action === 'doc') {
  require_auth(false);
  $id = (string) ($_GET['id'] ?? '');
  foreach (store_read('docs', []) as $x) {
    if ($x['id'] !== $id || !preg_match('/^d[0-9a-f]{16}$/', $id) || lead_id_hidden($x['lead'] ?? '')) continue;
    $path = docs_dir() . '/' . $id;
    if (!is_file($path)) break;
    $types = ['pdf' => 'application/pdf', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp', 'mp4' => 'video/mp4', 'txt' => 'text/plain; charset=utf-8'];
    $inline = isset($types[$x['ext']]) && empty($_GET['dl']);
    header('Content-Type: ' . ($types[$x['ext']] ?? 'application/octet-stream'));
    header('X-Content-Type-Options: nosniff');
    header("Content-Security-Policy: default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox");
    header('Content-Length: ' . filesize($path));
    header('Content-Disposition: ' . ($inline ? 'inline' : 'attachment') . "; filename*=UTF-8''" . rawurlencode($x['nombre']));
    header('Cache-Control: private, no-store');
    readfile($path);
    exit;
  }
  http_response_code(404);
  exit('No encontrado');
}

/* ---------- Búsquedas potenciales (personas encontradas con Claude en LinkedIn) ---------- */
const PROS_FIELDS = ['nombre' => 120, 'cargo' => 160, 'empresa' => 160, 'pais' => 80, 'ciudad' => 80, 'linkedin' => 300, 'instagram' => 300, 'usuario' => 80, 'red' => 20, 'telefono' => 40, 'email' => 160, 'resumen' => 3000, 'mensaje' => 3000, 'asunto' => 160, 'notas' => 2000];
const PROS_ESTADOS = ['pendiente', 'contactado', 'respondio', 'descartado'];

function pros_clean(array $in, array $base = []) {
  $p = $base;
  foreach (PROS_FIELDS as $f => $max) if (array_key_exists($f, $in)) $p[$f] = cut(is_scalar($in[$f]) ? (string) $in[$f] : '', $max);
  if (isset($in['estado']) && in_array($in['estado'], PROS_ESTADOS, true)) $p['estado'] = $in['estado'];
  if (!empty($p['email'])) $p['email'] = strtolower($p['email']);
  if (!empty($p['linkedin']) && !preg_match('~^https?://~i', $p['linkedin'])) $p['linkedin'] = 'https://' . ltrim($p['linkedin'], '/');
  // Instagram: acepta @usuario, usuario o la URL del perfil.
  if (!empty($p['usuario'])) $p['usuario'] = '@' . ltrim(trim($p['usuario']), '@');
  if (!empty($p['instagram']) && !preg_match('~^https?://~i', $p['instagram'])) {
    $u = ltrim(trim($p['instagram']), '@/');
    $p['instagram'] = stripos($u, 'instagram.com') !== false ? 'https://' . $u : 'https://www.instagram.com/' . $u . '/';
  }
  if (empty($p['instagram']) && !empty($p['usuario'])) $p['instagram'] = 'https://www.instagram.com/' . ltrim($p['usuario'], '@') . '/';
  if (empty($p['usuario']) && !empty($p['instagram']) && preg_match('~instagram\.com/([A-Za-z0-9._]+)~i', $p['instagram'], $m)) $p['usuario'] = '@' . $m[1];
  $red = strtolower($p['red'] ?? '');
  if (!in_array($red, ['linkedin', 'instagram'], true)) $red = !empty($p['instagram']) && empty($p['linkedin']) ? 'instagram' : 'linkedin';
  $p['red'] = $red;
  return $p;
}
function pros_key(array $p) {
  if (!empty($p['linkedin'])) return 'in:' . strtolower(rtrim(preg_replace('~^https?://(www\.)?~i', '', $p['linkedin']), '/'));
  if (!empty($p['usuario'])) return 'ig:' . strtolower(ltrim($p['usuario'], '@'));
  if (!empty($p['email'])) return 'em:' . $p['email'];
  return 'nm:' . strtolower(($p['nombre'] ?? '') . '|' . ($p['empresa'] ?? ''));
}

if ($action === 'prospects') {
  require_auth(false);
  json_out(['prospectos' => store_read('prospectos', [])]);
}

if ($action === 'prospect_save' && $method === 'POST') {
  require_auth();
  $b = body();
  $id = (string) ($b['id'] ?? '');
  $in = is_array($b['p'] ?? null) ? $b['p'] : [];
  $list = with_lock('prospectos', function () use ($id, $in, $b) {
    $list = store_read('prospectos', []);
    foreach ($list as $i => $p) if ($p['id'] === $id) {
      $prev = $p['estado'] ?? 'pendiente';
      $list[$i] = pros_clean($in, $p);
      if (($list[$i]['estado'] ?? '') === 'contactado' && $prev === 'pendiente') $list[$i]['contactado'] = now_iso();
      if (!empty($b['via'])) $list[$i]['via'] = cut($b['via'], 20);
      $list[$i]['actualizado'] = now_iso();
      store_write('prospectos', $list);
      return $list;
    }
    if ($id !== '') return null;
    $p = pros_clean($in, ['id' => 'p' . substr(new_id(), 1), 'estado' => 'pendiente', 'creado' => now_iso()]);
    if (trim($p['nombre'] ?? '') === '') return false;
    array_unshift($list, $p);
    store_write('prospectos', $list);
    return $list;
  });
  if ($list === null) json_out(['error' => 'no existe'], 404);
  if ($list === false) json_out(['error' => 'Falta el nombre'], 422);
  json_out(['prospectos' => $list]);
}

if ($action === 'prospect_import' && $method === 'POST') {
  require_auth();
  $items = body()['items'] ?? [];
  if (!is_array($items) || !$items) json_out(['error' => 'No hay perfiles para importar'], 422);
  $res = with_lock('prospectos', function () use ($items) {
    $list = store_read('prospectos', []);
    $idx = [];
    foreach ($list as $i => $p) $idx[pros_key($p)] = $i;
    $nuevos = 0; $act = 0;
    foreach (array_slice($items, 0, 200) as $it) {
      if (!is_array($it)) continue;
      $p = pros_clean($it);
      if (trim($p['nombre'] ?? '') === '') continue;
      $k = pros_key($p);
      if (isset($idx[$k])) {
        // Ya estaba: completa lo que falte y actualiza resumen y mensaje si aún no le has escrito.
        $old = $list[$idx[$k]];
        foreach ($p as $f => $v) if ($v !== '' && (($old[$f] ?? '') === '' || (($old['estado'] ?? '') === 'pendiente' && in_array($f, ['resumen', 'mensaje', 'asunto'], true)))) $old[$f] = $v;
        $old['actualizado'] = now_iso();
        $list[$idx[$k]] = $old; $act++;
      } else {
        $p += ['id' => 'p' . substr(new_id(), 1), 'estado' => 'pendiente', 'creado' => now_iso()];
        array_unshift($list, $p);
        $idx = []; foreach ($list as $i => $x) $idx[pros_key($x)] = $i;
        $nuevos++;
      }
    }
    store_write('prospectos', $list);
    return [$list, $nuevos, $act];
  });
  json_out(['prospectos' => $res[0], 'nuevos' => $res[1], 'actualizados' => $res[2]]);
}

if ($action === 'prospect_delete' && $method === 'POST') {
  require_auth();
  $id = (string) (body()['id'] ?? '');
  $list = with_lock('prospectos', function () use ($id) {
    $list = array_values(array_filter(store_read('prospectos', []), function ($p) use ($id) { return $p['id'] !== $id; }));
    store_write('prospectos', $list);
    return $list;
  });
  json_out(['prospectos' => $list]);
}

// Pasa una búsqueda a Contactos (origen LinkedIn o Instagram) con el resumen como nota.
if ($action === 'prospect_lead' && $method === 'POST') {
  require_auth();
  $id = (string) (body()['id'] ?? '');
  $pros = null;
  foreach (store_read('prospectos', []) as $p) if ($p['id'] === $id) $pros = $p;
  if (!$pros) json_out(['error' => 'no existe'], 404);
  $lead = with_lock('leads', function () use ($pros) {
    $leads = store_read('leads', []);
    foreach ($leads as $l) {
      if (!empty($pros['lead']) && $l['id'] === $pros['lead']) return $l;
      if (!empty($pros['email']) && $l['email'] === $pros['email']) return $l;
      if (strlen(phone_digits($pros['telefono'] ?? '')) >= 7 && phone_digits($l['telefono']) === phone_digits($pros['telefono'])) return $l;
    }
    $l = blank_lead();
    $ig = ($pros['red'] ?? '') === 'instagram';
    $l['origen'] = $ig ? 'Meta' : 'Directo'; // Instagram es Meta; LinkedIn cuenta como contacto directo
    $l = apply_patch($l, ['nombre' => $pros['nombre'] ?? '', 'email' => $pros['email'] ?? '', 'telefono' => $pros['telefono'] ?? '', 'pais' => $pros['pais'] ?? '', 'etiquetas' => $ig ? 'instagram' : 'linkedin']);
    $txt = 'Desde Búsquedas potenciales' . (!empty($pros['cargo']) || !empty($pros['empresa']) ? ': ' . trim(($pros['cargo'] ?? '') . ' · ' . ($pros['empresa'] ?? ''), ' ·') : '');
    if (!empty($pros['linkedin'])) $txt .= "\n" . $pros['linkedin'];
    if (!empty($pros['instagram'])) $txt .= "\n" . $pros['instagram'];
    if (!empty($pros['resumen'])) $txt .= "\n\n" . $pros['resumen'];
    activity($l, $txt, 'nota');
    $leads[] = $l;
    store_write('leads', $leads);
    return $l;
  });
  $list = with_lock('prospectos', function () use ($id, $lead) {
    $list = store_read('prospectos', []);
    foreach ($list as $i => $p) if ($p['id'] === $id) { $list[$i]['lead'] = $lead['id']; }
    store_write('prospectos', $list);
    return $list;
  });
  json_out(['prospectos' => $list, 'lead' => lead_visible($lead) ? $lead : null, 'leads' => visible_leads()]);
}

/* ---------- Referidores: agencias inmobiliarias hispanohablantes que nos refieren clientes ---------- */
const REF_FIELDS = ['agencia' => 160, 'contacto' => 120, 'telefono' => 40, 'email' => 160, 'ciudad' => 80, 'pais' => 80, 'web' => 300, 'maps' => 500, 'notas' => 3000, 'proxima' => 160, 'seguimiento' => 10];
const REF_STAGES = ['frio' => 'En frío', 'contactado' => 'Contactado', 'interesado' => 'Interesado', 'llamada' => 'Llamada realizada', 'firmado' => 'Colaboración firmada', 'refiriendo' => 'Refiriendo clientes', 'descartado' => 'Descartado'];

function ref_clean(array $in, array $base = []) {
  $r = $base;
  foreach (REF_FIELDS as $f => $max) if (array_key_exists($f, $in)) $r[$f] = cut(is_scalar($in[$f]) ? (string) $in[$f] : '', $max);
  if (array_key_exists('whatsapp', $in)) $r['whatsapp'] = truthy($in['whatsapp']);
  if (!empty($r['email'])) $r['email'] = strtolower($r['email']);
  foreach (['web', 'maps'] as $u) if (!empty($r[$u]) && !preg_match('~^https?://~i', $r[$u])) $r[$u] = 'https://' . ltrim($r[$u], '/');
  if (isset($r['seguimiento']) && $r['seguimiento'] !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $r['seguimiento'])) $r['seguimiento'] = '';
  return $r;
}
function ref_key(array $r) {
  if (strlen(phone_digits($r['telefono'] ?? '')) >= 7) return 't:' . substr(phone_digits($r['telefono']), -9);
  if (!empty($r['email'])) return 'e:' . $r['email'];
  return 'n:' . strtolower(trim(($r['agencia'] ?? '') . '|' . ($r['ciudad'] ?? '')));
}
function ref_new_id() { return 'r' . substr(new_id(), 1); }

if ($action === 'refs') {
  require_auth(false);
  json_out(['referidores' => store_read('referidores', []), 'etapas' => REF_STAGES]);
}

if ($action === 'ref_save' && $method === 'POST') {
  require_auth();
  $b = body();
  $id = (string) ($b['id'] ?? '');
  $in = is_array($b['r'] ?? null) ? $b['r'] : [];
  $res = with_lock('referidores', function () use ($id, $in) {
    $list = store_read('referidores', []);
    $idx = null;
    foreach ($list as $i => $r) if ($r['id'] === $id) $idx = $i;
    if ($id !== '' && $idx === null) return null;
    $r = $idx === null ? ['id' => ref_new_id(), 'etapa' => 'frio', 'actividad' => [], 'creado' => now_iso()] : $list[$idx];
    $r = ref_clean($in, $r);
    if (trim($r['agencia'] ?? '') === '') return false;
    if (isset($in['etapa']) && isset(REF_STAGES[$in['etapa']]) && $in['etapa'] !== $r['etapa']) {
      activity($r, 'Etapa: ' . (REF_STAGES[$r['etapa']] ?? '—') . ' → ' . REF_STAGES[$in['etapa']], 'etapa');
      $r['etapa'] = $in['etapa'];
      if ($in['etapa'] === 'contactado' && empty($r['contactado'])) $r['contactado'] = now_iso();
    }
    if (!empty($in['nota'])) activity($r, cut($in['nota'], 3000), 'nota');
    if ($idx === null) activity($r, 'Referidor creado', 'sistema');
    $r['actualizado'] = now_iso();
    if ($idx === null) $list[] = $r; else $list[$idx] = $r;
    store_write('referidores', $list);
    return $r;
  });
  if ($res === null) json_out(['error' => 'no existe'], 404);
  if ($res === false) json_out(['error' => 'Falta el nombre de la agencia'], 422);
  json_out(['referidor' => $res]);
}

if ($action === 'ref_import' && $method === 'POST') {
  require_auth();
  $items = body()['items'] ?? [];
  if (!is_array($items) || !$items) json_out(['error' => 'No hay agencias para importar'], 422);
  $res = with_lock('referidores', function () use ($items) {
    $list = store_read('referidores', []);
    $idx = [];
    foreach ($list as $i => $r) $idx[ref_key($r)] = $i;
    $nuevos = 0; $act = 0;
    foreach (array_slice($items, 0, 200) as $it) {
      if (!is_array($it)) continue;
      if (empty($it['agencia']) && !empty($it['nombre'])) $it['agencia'] = $it['nombre'];
      $r = ref_clean($it);
      if (trim($r['agencia'] ?? '') === '') continue;
      $k = ref_key($r);
      if (isset($idx[$k])) {
        $old = $list[$idx[$k]];
        foreach ($r as $f => $v) if ($v !== '' && $v !== false && (($old[$f] ?? '') === '' || !isset($old[$f]))) $old[$f] = $v;
        $old['actualizado'] = now_iso();
        $list[$idx[$k]] = $old; $act++;
      } else {
        $r += ['id' => ref_new_id(), 'etapa' => 'frio', 'actividad' => [], 'creado' => now_iso()];
        activity($r, 'Importado desde Claude (Google Maps)', 'sistema');
        $list[] = $r; $idx[$k] = count($list) - 1; $nuevos++;
      }
    }
    store_write('referidores', $list);
    return [$list, $nuevos, $act];
  });
  json_out(['referidores' => $res[0], 'nuevos' => $res[1], 'actualizados' => $res[2]]);
}

if ($action === 'ref_delete' && $method === 'POST') {
  require_auth();
  $id = (string) (body()['id'] ?? '');
  $list = with_lock('referidores', function () use ($id) {
    $list = array_values(array_filter(store_read('referidores', []), function ($r) use ($id) { return $r['id'] !== $id; }));
    store_write('referidores', $list);
    return $list;
  });
  json_out(['referidores' => $list]);
}

json_out(['error' => 'acción desconocida'], 404);

<?php
/* ============================================================================
   CRM · Conector de Claude — autorización OAuth 2.1 (PKCE) y utilidades.
   Los códigos y tokens se guardan solo como huella SHA-256, fuera de la web.
   Cambiar la contraseña del CRM desconecta a Claude al instante.
   ============================================================================ */
if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) { http_response_code(404); exit; }
require_once __DIR__ . '/lib.php';

const CON_CALLBACKS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];
const CON_SCOPE = 'referidores';
const CON_CODE_TTL = 300;
const CON_ACCESS_TTL = 3600;
const CON_REFRESH_TTL = 60 * 86400;
const CON_CLIENT_TTL = 86400; // registros que nunca llegaron a conectarse

function con_site() {
  // Dominio fijo: no se construye con la cabecera Host. CRM_SITE solo se usa en pruebas locales.
  return rtrim(getenv('CRM_SITE') ?: 'https://tuinversionendubai.com', '/');
}
function con_url() { return con_site() . '/crm/conector'; }
function con_hash($t) { return hash('sha256', (string) $t); }
function con_token() { return rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '='); }

// Lee y modifica el almacén del conector; antes quita lo caducado.
function con_store(callable $fn) {
  return with_lock('conector', function () use ($fn) {
    $d = store_read('conector', []) + ['clientes' => [], 'codigos' => [], 'accesos' => [], 'refrescos' => []];
    $before = $d;
    $now = time();
    foreach (['codigos', 'accesos', 'refrescos'] as $k) {
      $d[$k] = array_filter($d[$k], function ($x) use ($now) { return ($x['exp'] ?? 0) > $now; });
    }
    $used = array_column(array_merge(array_values($d['codigos']), array_values($d['refrescos'])), 'cliente');
    $d['clientes'] = array_filter($d['clientes'], function ($c, $id) use ($now, $used) {
      return $c['creado'] > $now - CON_CLIENT_TTL || in_array((string) $id, $used, true);
    }, ARRAY_FILTER_USE_BOTH);
    $r = $fn($d);
    if ($d !== $before) store_write('conector', $d);
    return $r;
  });
}

function con_issue(array &$d, $client) {
  $a = con_token(); $r = con_token(); $now = time(); $v = config()['v'] ?? '';
  $d['accesos'][con_hash($a)] = ['cliente' => $client, 'v' => $v, 'exp' => $now + CON_ACCESS_TTL];
  $d['refrescos'][con_hash($r)] = ['cliente' => $client, 'v' => $v, 'exp' => $now + CON_REFRESH_TTL];
  return ['access_token' => $a, 'token_type' => 'Bearer', 'expires_in' => CON_ACCESS_TTL, 'refresh_token' => $r, 'scope' => CON_SCOPE];
}

function con_bearer() {
  $h = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
  if ($h === '' && function_exists('getallheaders')) {
    foreach (getallheaders() as $k => $v) if (strtolower($k) === 'authorization') $h = $v;
  }
  return preg_match('/^Bearer\s+([A-Za-z0-9_-]{20,200})$/i', trim($h), $m) ? $m[1] : '';
}

function con_authorized() {
  $t = con_bearer();
  if ($t === '') return false;
  $x = store_read('conector', [])['accesos'][con_hash($t)] ?? null;
  $v = config()['v'] ?? '';
  return $x && $x['exp'] > time() && $v !== '' && hash_equals($v, (string) $x['v']);
}

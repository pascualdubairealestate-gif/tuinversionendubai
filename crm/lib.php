<?php
/* ============================================================================
   CRM · Tu inversión en Dubái — almacenamiento, sesión y utilidades.
   Sin base de datos: ficheros JSON protegidos (cabecera PHP que corta la
   ejecución) guardados FUERA de public_html para que sobrevivan a cada deploy.
   ============================================================================ */
if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) { http_response_code(404); exit; }

const STAGES = [
  'lead'        => 'Lead',
  'qualified'   => 'Cualificado',
  'opportunity' => 'Oportunidad',
  'customer'    => 'Cliente',
  'nurturing'   => 'Luchándolo',
  'discarded'   => 'Perdido o Descartado',
];
const FIELDS = [
  'nombre' => 120, 'email' => 160, 'telefono' => 40, 'pais' => 60, 'origen' => 60,
  'presupuesto' => 60, 'objetivo' => 80, 'proyecto' => 120, 'valor' => 20,
  'proxima_accion' => 200, 'seguimiento' => 10, 'hora' => 5, 'etiquetas' => 200,
];
// Ventas: datos de la operación y sus hitos, en orden (cada hito guarda la fecha en que se cumplió).
const SALE_FIELDS = [
  'lead' => 40, 'proyecto' => 120, 'unidad' => 60, 'promotor' => 80,
  'precio' => 20, 'comision' => 20, 'inicio' => 10, 'notas' => 2000,
];
const HITOS = [
  'inicio'  => 'EOI / Reserva',
  'booking' => 'Booking form',
  'spa'     => 'SPA firmado',
  'oqood'   => 'Oqood registrado',
  'factura' => 'Factura enviada',
  'cobrada' => 'Comisión recibida',
  'pagado'  => 'Pagado',
];
// SHA-256 de la clave de instalación (un solo uso, se entregó por privado).
const SETUP_KEY_HASH = 'c2005a8bdcd61388aa3f5633b8dc5d987884fa217882d3a17b61987f46fcf27d';
const GUARD = "<?php http_response_code(404); exit; ?>\n";

function crm_dir() {
  static $dir = null;
  if ($dir) return $dir;
  // 1) Fuera de la web: /home/uXXX/domains/tudominio.com/crm-data
  $out = dirname(__DIR__, 2) . '/crm-data';
  if (!@is_dir($out)) crm_migrate($out);
  if ((@is_dir($out) || @mkdir($out, 0700, true)) && @is_writable($out)) return $dir = $out;
  // 2) Respaldo: carpeta protegida dentro de /crm
  $in = __DIR__ . '/data';
  if (!is_dir($in)) @mkdir($in, 0700, true);
  if (!is_file("$in/.htaccess")) {
    @file_put_contents("$in/.htaccess", "<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Deny from all\n</IfModule>\n");
  }
  if (!is_file("$in/index.html")) @file_put_contents("$in/index.html", '');
  return $dir = $in;
}

// Si la web cambia de dominio en Hostinger, la carpeta del CRM se queda en la del dominio anterior
// (/home/uXXX/domains/<dominio anterior>/crm-data). La primera vez se trae aquí, con todo dentro.
function crm_migrate($out) {
  $found = [];
  foreach (@glob(dirname($out, 2) . '/*/crm-data', GLOB_ONLYDIR) ?: [] as $d) {
    if (realpath($d) !== realpath(dirname($out)) . '/crm-data' && is_file("$d/leads.php")) $found[] = $d;
  }
  if (count($found) !== 1) return; // ninguna o varias candidatas: no se toca nada
  if (@rename($found[0], $out)) return;
  $copy = function ($from, $to) use (&$copy) {
    @mkdir($to, 0700, true);
    foreach (scandir($from) ?: [] as $f) {
      if ($f === '.' || $f === '..') continue;
      is_dir("$from/$f") ? $copy("$from/$f", "$to/$f") : @copy("$from/$f", "$to/$f");
    }
  };
  $copy($found[0], $out);
}

function store_read($name, $default = []) {
  $f = crm_dir() . "/$name.php";
  if (!is_file($f)) return $default;
  $data = json_decode(substr((string) file_get_contents($f), strlen(GUARD)), true);
  return is_array($data) ? $data : $default;
}

function store_write($name, $data) {
  $f = crm_dir() . "/$name.php";
  $tmp = crm_dir() . "/.$name-" . bin2hex(random_bytes(4)) . '.php';
  $json = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
  if ($json === false || file_put_contents($tmp, GUARD . $json, LOCK_EX) === false) {
    throw new RuntimeException('No se pudo guardar');
  }
  rename($tmp, $f);
}

// Exclusión mutua para leer-modificar-escribir. Un candado por fichero: no anidar el mismo.
function with_lock($name, callable $fn) {
  $h = fopen(crm_dir() . "/.$name.lock", 'c');
  flock($h, LOCK_EX);
  try { return $fn(); } finally { flock($h, LOCK_UN); fclose($h); }
}

/* ---------- Sesión ---------- */
function crm_base() {
  return rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/crm/x')), '/') . '/';
}

function crm_session() {
  if (session_status() === PHP_SESSION_ACTIVE) return;
  $days = 30 * 86400;
  $path = crm_dir() . '/sessions';
  if (!is_dir($path)) @mkdir($path, 0700, true);
  if (is_writable($path)) session_save_path($path);
  ini_set('session.gc_maxlifetime', (string) $days);
  ini_set('session.use_strict_mode', '1');
  session_name('pvcrm');
  session_set_cookie_params([
    'lifetime' => $days, 'path' => crm_base(), 'httponly' => true, 'samesite' => 'Strict',
    'secure' => (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https'),
  ]);
  session_start();
}

function config() { return store_read('config', []); }
function is_setup() { return !empty(config()['hash']); }

function authed() {
  crm_session();
  $cfg = config();
  if (empty($_SESSION['ok'])) return false;
  // Usuario con su propia contraseña: su sesión depende de su versión (si cambias su contraseña o lo borras, se cierra).
  if (!empty($_SESSION['uid'])) { $u = current_user(); return $u && !empty($u['v']) && hash_equals($u['v'], (string) ($_SESSION['v'] ?? '')); }
  // Invitado: su sesión depende de la contraseña de invitado (si la cambias o la quitas, se cierra).
  $key = !empty($_SESSION['guest']) ? ($cfg['gv'] ?? '') : ($cfg['v'] ?? '');
  if (!empty($_SESSION['guest']) && empty($cfg['guest_hash'])) return false;
  return $key !== '' && hash_equals($key, (string) ($_SESSION['v'] ?? ''));
}
function is_guest() { crm_session(); return !empty($_SESSION['guest']); }

/* ---------- Usuarios (accesos con nombre y contraseña propia) ---------- */
function users() { $u = config()['users'] ?? []; return is_array($u) ? $u : []; }
function current_user() {
  crm_session();
  $id = (string) ($_SESSION['uid'] ?? '');
  if ($id === '') return null;
  foreach (users() as $u) if (($u['id'] ?? '') === $id) return $u;
  return null;
}
function is_owner() { crm_session(); return empty($_SESSION['guest']) && empty($_SESSION['uid']); }
function can_write() { if (is_guest()) return false; $u = current_user(); return !$u || !empty($u['editar']); }
// Orígenes que este usuario no puede ver (p. ej. «Referido»)
// Qué contactos ve un usuario: «ver» = solo estos orígenes (los demás, y los que no tienen origen, quedan ocultos).
// «ocultar» = todos menos estos (accesos antiguos). Sin ninguno de los dos: ve todos.
function user_scope() {
  $u = current_user();
  if (!$u) return null;
  $ver = array_values(array_filter((array) ($u['ver'] ?? []), 'is_string'));
  $oc = array_values(array_filter((array) ($u['ocultar'] ?? []), 'is_string'));
  return ($ver || $oc) ? ['ver' => $ver, 'oc' => $oc] : null;
}
// Orígenes que puede ver (y poner) el usuario actual; null = todos
function allowed_origins() {
  $s = user_scope();
  if (!$s) return null;
  return $s['ver'] ?: array_values(array_diff(ORIGENES, $s['oc']));
}
function lead_visible($l) {
  $s = user_scope();
  if (!$s) return true;
  $o = (string) ($l['origen'] ?? '');
  return $s['ver'] ? in_array($o, $s['ver'], true) : !in_array($o, $s['oc'], true);
}
function visible_leads() { return array_values(array_filter(store_read('leads', []), 'lead_visible')); }
function hidden_lead_ids() {
  if (!user_scope()) return [];
  $ids = [];
  foreach (store_read('leads', []) as $l) if (!lead_visible($l)) $ids[] = $l['id'];
  return $ids;
}
function visible_sales() { $h = hidden_lead_ids(); return array_values(array_filter(store_read('ventas', []), function ($v) use ($h) { return !in_array($v['lead'] ?? '', $h, true); })); }
function visible_docs(array $docs) { $h = hidden_lead_ids(); return array_values(array_filter($docs, function ($d) use ($h) { return !in_array($d['lead'] ?? '', $h, true); })); }
function lead_id_hidden($id) { return $id !== '' && in_array($id, hidden_lead_ids(), true); }
function public_users() {
  return array_map(function ($u) { return ['id' => $u['id'], 'nombre' => $u['nombre'], 'editar' => !empty($u['editar']), 'ver' => array_values((array) ($u['ver'] ?? [])), 'ocultar' => array_values((array) ($u['ocultar'] ?? [])), 'creado' => $u['creado'] ?? '']; }, users());
}
// ¿Esta contraseña ya la usa otra persona? (cada acceso necesita la suya)
function password_taken($pass, $exceptId = '') {
  $cfg = config();
  if (!empty($cfg['hash']) && password_verify($pass, $cfg['hash'])) return true;
  if (!empty($cfg['guest_hash']) && password_verify($pass, $cfg['guest_hash'])) return true;
  foreach (users() as $u) if ($u['id'] !== $exceptId && password_verify($pass, $u['hash'])) return true;
  return false;
}

function login_session($guest = false, $user = null) {
  crm_session();
  session_regenerate_id(true);
  $_SESSION['ok'] = 1;
  $_SESSION['guest'] = $guest ? 1 : 0;
  $_SESSION['uid'] = $user ? $user['id'] : '';
  $_SESSION['v'] = $user ? $user['v'] : ($guest ? config()['gv'] : config()['v']);
  $_SESSION['csrf'] = bin2hex(random_bytes(16));
}

function csrf() { crm_session(); return $_SESSION['csrf'] ?? ''; }

/* ---------- Límite de intentos por IP ---------- */
function rate($bucket, $max, $window, $add = true) {
  $key = $bucket . ':' . substr(hash('sha256', ($_SERVER['REMOTE_ADDR'] ?? '0') . 'pv'), 0, 20);
  return with_lock('rate', function () use ($key, $max, $window, $add) {
    $now = time();
    $all = store_read('rate', []);
    foreach ($all as $k => $hits) {
      $all[$k] = array_values(array_filter($hits, function ($t) use ($now) { return $t > $now - 86400; }));
      if (!$all[$k]) unset($all[$k]);
    }
    $recent = array_filter($all[$key] ?? [], function ($t) use ($now, $window) { return $t > $now - $window; });
    $ok = count($recent) < $max;
    if ($ok && $add) $all[$key][] = $now;
    store_write('rate', $all);
    return $ok;
  });
}

/* ---------- Leads ---------- */
function cut($s, $n) {
  $s = trim(is_scalar($s) ? (string) $s : '');
  return function_exists('mb_substr') ? mb_substr($s, 0, $n) : substr($s, 0, $n);
}

function new_id() { return 'l' . base_convert((string) time(), 10, 36) . bin2hex(random_bytes(3)); }
function now_iso() { return gmdate('c'); }

function activity(array &$lead, $texto, $tipo = 'sistema') {
  $lead['actividad'][] = ['fecha' => now_iso(), 'tipo' => $tipo, 'texto' => cut($texto, 4000)];
}

// Aplica un parche de campos editables; registra los cambios de etapa.
function apply_patch(array $lead, array $patch) {
  foreach (FIELDS as $f => $max) {
    if (array_key_exists($f, $patch)) $lead[$f] = cut($patch[$f], $max);
  }
  if (array_key_exists('boletin', $patch)) $lead['boletin'] = (bool) $patch['boletin'];
  if (!preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', (string) ($lead['hora'] ?? ''))) $lead['hora'] = ''; // hora del seguimiento (HH:MM)
  if (isset($patch['etapa']) && isset(STAGES[$patch['etapa']]) && $patch['etapa'] !== ($lead['etapa'] ?? '')) {
    $from = STAGES[$lead['etapa'] ?? 'lead'] ?? '—';
    if (!empty($lead['etapa'])) activity($lead, "Etapa: $from → " . STAGES[$patch['etapa']], 'etapa');
    $lead['etapa'] = $patch['etapa'];
  }
  if (!empty($patch['nota'])) activity($lead, $patch['nota'], 'nota');
  $lead['email'] = strtolower($lead['email'] ?? '');
  $lead['actualizado'] = now_iso();
  return $lead;
}

function blank_lead() {
  $l = array_fill_keys(array_keys(FIELDS), '');
  return $l + ['id' => new_id(), 'etapa' => 'lead', 'boletin' => false, 'actividad' => [], 'utm' => [], 'creado' => now_iso(), 'actualizado' => now_iso()];
}

function phone_digits($p) { return preg_replace('/\D+/', '', (string) $p); }

function json_out($data, $code = 200) {
  http_response_code($code);
  header('Content-Type: application/json; charset=utf-8');
  header('Cache-Control: no-store');
  echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  exit;
}

function h($s) { return htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8'); }

/* ---------- Documentos ---------- */
const DOC_EXT = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'jpg', 'jpeg', 'png', 'webp', 'heic', 'txt', 'csv', 'zip', 'mp4', 'mov'];
// Intenta sacar el precio del nombre del archivo: "Unit 1204 - AED 1,250,000.pdf", "1.2M", "850000"… ('' si no hay).
function price_from_name($name) {
  $n = pathinfo($name, PATHINFO_FILENAME);
  $best = 0;
  if (preg_match_all('/(\d+(?:[.,]\d+)?)\s*(?:m|mn|mill(?:ones?|ion)?)\b/i', $n, $m)) {
    foreach ($m[1] as $x) $best = max($best, (int) round((float) str_replace(',', '.', $x) * 1000000));
  }
  if (preg_match_all('/(?<![\d.,])\d{1,3}(?:[.,]\d{3})+(?![\d])|\d{5,}/', $n, $m)) {
    foreach ($m[0] as $x) $best = max($best, (int) preg_replace('/\D/', '', $x));
  }
  return $best >= 10000 ? (string) $best : '';
}
const DEFAULT_FOLDERS = ['DUBANA', 'GUÍAS', 'OQOODs', 'SPAs'];
const DOC_MAX = 25 * 1024 * 1024;
function docs_dir() {
  $d = crm_dir() . '/docs';
  if (!is_dir($d)) @mkdir($d, 0700, true);
  return $d;
}

/* ---------- Plantillas de correo ---------- */
// Plantilla con diseño para leads de Meta que no contestan por WhatsApp (foto + botón de WhatsApp).
// Plantilla «Leads que no hemos podido contactar» (firma Isabel, botón a su WhatsApp)
const SINCONTACTO_TEMPLATE = [
  'id' => 'tsincontacto', 'nombre' => 'Leads que no hemos podido contactar', 'asunto' => '¿Hablamos de tu inversión en Dubái?',
  'cuerpo' => "Hola {nombre}:\n\nSomos **Tu Inversión en Dubái**. Hemos intentado contactar contigo al recibir tu interés rellenando nuestro formulario, pero no hemos podido localizarte, así que te escribimos por aquí.\n\nSeguramente sientas que invertir en tu país ya no te compensa por los **impuestos**, la **baja rentabilidad** y la **falta de seguridad jurídica**. Por eso, Dubái puede ser una alternativa muy interesante.\n\n[foto]\n\nLo esencial, en un minuto:\n· **10–20 % de entrada** en obra nueva; el resto, lo pagas a plazos.\n· **0 % de impuesto** sobre la renta personal en Emiratos.\n· **Tras comprar seguimos contigo:** alquiler, mantenimiento, reventa, Golden Visa...\n\nSomos un **equipo de agentes registrados en Dubái**, que trabaja de la mano con las principales promotoras de Emiratos.\n\n¿Te viene bien una llamada de 20 minutos esta semana? Vemos tu presupuesto y tu objetivo, y te decimos con sinceridad si Dubái encaja contigo. **Sin compromiso.**\n\nPuedes responder a este correo o escribirnos por WhatsApp: https://wa.me/971502497869?text=Hola%2C%20he%20recibido%20vuestro%20correo%20y%20me%20interesa%20invertir%20en%20Dub%C3%A1i.%20%C2%BFCu%C3%A1ndo%20podemos%20hablar%3F\n\nUn saludo,\nIsabel López Dueñas\nTu Inversión en Dubái.\nConsultor inmobiliario en Dubái · RERA #97799\n\nSi no quieres recibir más correos, responde «baja».",
  'imagen' => '/assets/img/email-downtown.jpg', 'boton' => true,
];
const AGENCIAS_CORTO_TEMPLATE = [
  'id' => 'tagcorto', 'nombre' => 'AGENCIAS CORTO PASCUAL', 'asunto' => 'Colaboración con {agencia}', 'imagen' => '', 'boton' => false, 'simple' => true,
  'cuerpo' => "Hola, equipo de {agencia}:\n\nSoy Pascual, consultor inmobiliario en Dubái. Trabajo con inversores de habla hispana y busco agencias de confianza con las que colaborar.\n\nLa idea es sencilla: si alguno de tus clientes quiere invertir en Dubái, nosotros le acompañamos aquí y tu agencia cobra una comisión por referirlo.\n\n¿Eres tú quien lleva los proyectos internacionales, o me dices con quién hablar?\n\nUn saludo,\nJose Pascual Vidal Rubert\nTu Inversión en Dubái · RERA #97799\n\nSi prefieres que no te escriba más, responde «baja».",
];
const AGENCIAS_RECORD_TEMPLATE = [
  'id' => 'tagrecord', 'nombre' => 'AGENCIAS RECORDATORIO PASCUAL', 'asunto' => '¿Te llegó mi correo?', 'imagen' => '', 'boton' => false, 'simple' => true,
  'cuerpo' => "Hola, equipo de {agencia}:\n\nTe escribí hace unos días y no sé si te llegó, porque a veces estos correos acaban en spam.\n\nTe proponía colaborar: si alguno de tus clientes quiere invertir en Dubái, nosotros le acompañamos aquí y tu agencia cobra una comisión por referirlo.\n\n¿Quieres que te cuente cómo funciona?\n\nUn saludo,\nJose Pascual Vidal Rubert\nTu Inversión en Dubái · RERA #97799\n\nSi prefieres que no te escriba más, responde «baja».",
];
const COLAB_TEMPLATE = [
  'id' => 'tcolab', 'nombre' => 'Colaboradores: agencias inmobiliarias', 'asunto' => 'Colaboración con {agencia} · Tu Inversión en Dubái',
  'cuerpo' => "Hola, equipo de {agencia}:\n\nEscribimos a la persona que lleva la dirección o los proyectos internacionales de {agencia}. Si eres tú, queremos proponerte una colaboración.\n\nTienes algo que cuesta años conseguir y que no se puede comprar: **la confianza de tus clientes**. Nosotros tenemos algo que también se gana con tiempo: **el conocimiento del terreno en Emiratos Árabes Unidos**.\n\nEs probable que alguno de tus clientes ya esté pensando en invertir fuera de su país. La cuestión es si lo hará con {agencia} o con otra agencia.\n\n[foto]\n\nLo esencial, en un minuto:\n· **Una nueva vía de ingresos.** Firmamos un acuerdo de referidos y {agencia} comisiona por ofrecer obra nueva en Dubái a su cartera.\n· **Un equipo que conoce el mercado.** Compra, venta y alquiler, tanto anual como vacacional, donde gestionamos más de 90 activos.\n· **Una red que ya funciona.** En diciembre de 2026 pagamos más de 250.000 USD a colaboradores de distintas partes del mundo.\n\nEn **Tu Inversión en Dubái** estamos ampliando nuestra red de colaboradores internacionales. **No necesitas ser experto en Dubái:** tú aportas la confianza y nosotros, el conocimiento del mercado.\n\n¿Agendamos una reunión de **20-30 minutos**? Nos conocemos, te contamos cómo trabajamos y vemos si hay sinergias para empezar. **Sin compromiso.**\n\nResponde a este correo con el día y la hora que mejor te vengan, o escríbeme por WhatsApp: https://wa.me/971507963006\n\nY si este tema lo lleva otra persona, ¿se lo puedes reenviar? Te lo agradecemos.\n\nUn saludo,\nJose Pascual Vidal Rubert\nTu Inversión en Dubái\nConsultor inmobiliario en Dubái · RERA #97799\n\nSi no quieres recibir más correos, responde «baja».",
  'imagen' => '/assets/img/email-colaboradores.jpg', 'boton' => false,
];
const META_TEMPLATE = [
  'id' => 'tmeta', 'nombre' => 'Leads Meta sin respuesta por WhatsApp', 'asunto' => '{nombre}, te escribí por WhatsApp',
  'cuerpo' => "Hola {nombre},\n\nSoy Pascual Vidal. Hace unos días te interesaste por invertir en Dubái y te escribí por WhatsApp. Puede que el mensaje se perdiera, así que te escribo por aquí.\n\nLo esencial, en un minuto:\n· 10–20 % de entrada en obra nueva; el resto, en plazos.\n· 0 % de impuesto sobre la renta personal en Emiratos.\n· Después de comprar sigo contigo: alquiler, mantenimiento, reventa y Golden Visa.\n\n¿Te viene bien una llamada de 20 minutos esta semana? Vemos tu presupuesto y tu objetivo, y te digo con sinceridad si Dubái encaja contigo. Sin compromiso.\n\nPuedes responder a este correo o escribirme por WhatsApp: https://wa.me/message/QI3A7Q5BXFTCA1\n\nY si ahora no es el momento, respóndeme «más adelante» y te escribo en unos meses.\n\nUn abrazo,\nPascual Vidal\nConsultor inmobiliario en Dubái · RERA #97799\n\nSi no quieres recibir más correos, respóndeme «baja».",
  'imagen' => '/assets/img/email-dubai.jpg', 'boton' => true,
];
function default_templates() {
  return [
    ['id' => 't1', 'nombre' => 'Bienvenida tras descargar la guía', 'asunto' => 'Tu guía para invertir en Dubái', 'cuerpo' => "Hola {nombre},\n\nGracias por descargarte la guía. Espero que te ayude a ver con claridad cómo funciona la compra en Dubái.\n\nSi quieres, te dedico 20 minutos por videollamada para ver tu caso concreto: presupuesto, objetivo y qué zonas encajan contigo.\n\nUn abrazo,\nPascual Vidal\nTu inversión en Dubái"],
    ['id' => 't2', 'nombre' => 'Seguimiento tras la llamada', 'asunto' => 'Resumen de nuestra llamada', 'cuerpo' => "Hola {nombre},\n\nGracias por la llamada de hoy. Te resumo lo que hablamos y los siguientes pasos:\n\n· \n· \n\nCualquier duda, escríbeme por aquí o por WhatsApp.\n\nUn abrazo,\nPascual"],
    ['id' => 't3', 'nombre' => 'Envío de dossier', 'asunto' => 'Dossier de {proyecto}', 'cuerpo' => "Hola {nombre},\n\nTe adjunto el dossier de {proyecto} con planos, precios y plan de pagos.\n\nSi te encaja, te preparo una simulación de rentabilidad con números reales.\n\nUn abrazo,\nPascual"],
    META_TEMPLATE,
    COLAB_TEMPLATE,
    AGENCIAS_CORTO_TEMPLATE,
    AGENCIAS_RECORD_TEMPLATE,
  ];
}

/* ---------- Google Calendar (dirección secreta iCal) ---------- */
function http_get($url) {
  if (function_exists('curl_init')) {
    $c = curl_init($url);
    curl_setopt_array($c, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_MAXREDIRS => 3, CURLOPT_TIMEOUT => 12, CURLOPT_PROTOCOLS => CURLPROTO_HTTPS]);
    $body = curl_exec($c);
    $code = curl_getinfo($c, CURLINFO_HTTP_CODE);
    curl_close($c);
    return ($body !== false && $code < 400) ? $body : null;
  }
  $body = @file_get_contents($url, false, stream_context_create(['http' => ['timeout' => 12]]));
  return $body === false ? null : $body;
}

// Descarga el iCal de Google con una copia de 60 s (o sin copia si $fresh).
// Devuelve [contenido, momento de la descarga, si es una copia antigua porque Google no respondió] o null.
function ics_source($url, $fresh = false) {
  $cache = store_read('icscache', []);
  $mine = ($cache['url'] ?? '') === $url;
  if ($mine && !$fresh && time() - ($cache['t'] ?? 0) < 60) return [$cache['body'], $cache['t'], false];
  $body = http_get($url);
  if ($body === null || strpos($body, 'BEGIN:VCALENDAR') === false) return $mine && !empty($cache['body']) ? [$cache['body'], $cache['t'], true] : null;
  store_write('icscache', ['url' => $url, 't' => time(), 'body' => $body]);
  return [$body, time(), false];
}

function ics_tz($name) {
  try { return new DateTimeZone($name ?: 'UTC'); } catch (Exception $e) { return new DateTimeZone('UTC'); }
}

// Devuelve [DateTime, allDay] o null.
function ics_time($val, $params, DateTimeZone $local) {
  if (preg_match('/^(\d{4})(\d{2})(\d{2})$/', $val, $m)) return [new DateTime("$m[1]-$m[2]-$m[3] 00:00:00", $local), true];
  if (preg_match('/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/', $val, $m)) {
    $tz = $m[7] ? new DateTimeZone('UTC') : (isset($params['TZID']) ? ics_tz(trim($params['TZID'], '"')) : $local);
    return [new DateTime("$m[1]-$m[2]-$m[3] $m[4]:$m[5]:$m[6]", $tz), false];
  }
  return null;
}

function ics_text($s) { return str_replace(['\\n', '\\N', '\\,', '\;', '\\\\'], ["\n", "\n", ',', ';', '\\'], $s); }

// Expande una regla RRULE (DAILY/WEEKLY/MONTHLY/YEARLY con INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY).
function ics_occurrences(DateTime $start, $rule, $toTs) {
  $r = [];
  foreach (explode(';', $rule) as $p) { $kv = explode('=', $p, 2); if (count($kv) === 2) $r[strtoupper($kv[0])] = $kv[1]; }
  $freq = $r['FREQ'] ?? '';
  $int = max(1, (int) ($r['INTERVAL'] ?? 1));
  $count = isset($r['COUNT']) ? (int) $r['COUNT'] : 0;
  $until = null;
  if (!empty($r['UNTIL'])) { $u = ics_time($r['UNTIL'], [], new DateTimeZone('UTC')); if ($u) $until = $u[0]->getTimestamp() + ($u[1] ? 86399 : 0); }
  $days = ['MO' => 1, 'TU' => 2, 'WE' => 3, 'TH' => 4, 'FR' => 5, 'SA' => 6, 'SU' => 7];
  $byday = [];
  foreach (array_filter(explode(',', $r['BYDAY'] ?? '')) as $d) {
    if (preg_match('/^([+-]?\d+)?(MO|TU|WE|TH|FR|SA|SU)$/', $d, $m)) $byday[] = [(int) ($m[1] ?? 0), $days[$m[2]]];
  }
  $bymd = array_map('intval', array_filter(explode(',', $r['BYMONTHDAY'] ?? '')));
  $H = (int) $start->format('G'); $I = (int) $start->format('i'); $Sx = (int) $start->format('s');
  $out = []; $n = 0; $t0 = $start->getTimestamp();
  for ($p = 0; $p < 3000; $p++) {
    $cands = [];
    if ($freq === 'DAILY') {
      $d = clone $start; $d->modify('+' . ($p * $int) . ' day'); $cands[] = $d;
    } elseif ($freq === 'WEEKLY') {
      $wk = clone $start; $wk->modify('+' . ($p * $int) . ' week');
      $mon = clone $wk; $mon->modify('-' . ((int) $wk->format('N') - 1) . ' day');
      foreach ($byday ?: [[0, (int) $start->format('N')]] as $bd) { $d = clone $mon; $d->modify('+' . ($bd[1] - 1) . ' day'); $d->setTime($H, $I, $Sx); $cands[] = $d; }
    } elseif ($freq === 'MONTHLY' || $freq === 'YEARLY') {
      $base = clone $start; $base->modify('first day of this month');
      $base->modify('+' . ($p * $int * ($freq === 'YEARLY' ? 12 : 1)) . ' month');
      $y = (int) $base->format('Y'); $mo = (int) $base->format('n'); $dim = (int) $base->format('t');
      if ($byday) {
        foreach ($byday as $bd) {
          $hits = [];
          for ($dd = 1; $dd <= $dim; $dd++) { $x = clone $base; $x->setDate($y, $mo, $dd); if ((int) $x->format('N') === $bd[1]) $hits[] = $dd; }
          $sel = $bd[0] > 0 ? [$hits[$bd[0] - 1] ?? null] : ($bd[0] < 0 ? [$hits[count($hits) + $bd[0]] ?? null] : $hits);
          foreach (array_filter($sel) as $dd) { $x = clone $base; $x->setDate($y, $mo, $dd); $x->setTime($H, $I, $Sx); $cands[] = $x; }
        }
      } else {
        foreach ($bymd ?: [(int) $start->format('j')] as $dd) {
          if ($dd < 0) $dd = $dim + $dd + 1;
          if ($dd < 1 || $dd > $dim) continue;
          $x = clone $base; $x->setDate($y, $mo, $dd); $x->setTime($H, $I, $Sx); $cands[] = $x;
        }
      }
    } else {
      return [$start];
    }
    usort($cands, function ($a, $b) { return $a <=> $b; });
    foreach ($cands as $c) {
      $ts = $c->getTimestamp();
      if ($ts < $t0) continue;
      if ($until !== null && $ts > $until) return $out;
      if ($count && ++$n > $count) return $out;
      if ($ts > $toTs) return $out;
      $out[] = $c;
    }
  }
  return $out;
}

function ics_events($raw, $fromTs, $toTs, DateTimeZone $local) {
  $raw = preg_replace("/\r?\n[ \t]/", '', str_replace("\r\n", "\n", $raw));
  $events = []; $cur = null;
  foreach (explode("\n", $raw) as $line) {
    if ($line === 'BEGIN:VEVENT') { $cur = ['EXDATE' => []]; continue; }
    if ($line === 'END:VEVENT') { if ($cur) $events[] = $cur; $cur = null; continue; }
    if ($cur === null || !preg_match('/^([A-Z-]+)((?:;[^:]*)?):(.*)$/', $line, $m)) continue;
    $params = [];
    foreach (array_filter(explode(';', $m[2])) as $pp) { $kv = explode('=', $pp, 2); if (count($kv) === 2) $params[strtoupper($kv[0])] = $kv[1]; }
    if ($m[1] === 'EXDATE') { foreach (explode(',', $m[3]) as $x) $cur['EXDATE'][] = [$x, $params]; }
    elseif (!isset($cur[$m[1]])) $cur[$m[1]] = [$m[3], $params];
  }
  $overrides = []; $out = [];
  foreach ($events as $e) {
    if (isset($e['RECURRENCE-ID'])) { $t = ics_time($e['RECURRENCE-ID'][0], $e['RECURRENCE-ID'][1], $local); if ($t) $overrides[($e['UID'][0] ?? '') . '|' . $t[0]->getTimestamp()] = 1; }
  }
  foreach ($events as $e) {
    if (!isset($e['DTSTART']) || strtoupper($e['STATUS'][0] ?? '') === 'CANCELLED') continue;
    $s = ics_time($e['DTSTART'][0], $e['DTSTART'][1], $local);
    if (!$s) continue;
    [$start, $allDay] = $s;
    $end = isset($e['DTEND']) ? ics_time($e['DTEND'][0], $e['DTEND'][1], $local) : null;
    $dur = $end ? max(0, $end[0]->getTimestamp() - $start->getTimestamp()) : ($allDay ? 86400 : 3600);
    $uid = $e['UID'][0] ?? '';
    $ex = [];
    foreach ($e['EXDATE'] as $x) { $t = ics_time($x[0], $x[1], $local); if ($t) $ex[$t[0]->getTimestamp()] = 1; }
    $list = (isset($e['RRULE']) && !isset($e['RECURRENCE-ID'])) ? ics_occurrences($start, $e['RRULE'][0], $toTs) : [$start];
    foreach ($list as $o) {
      $ts = $o->getTimestamp();
      if ($ts + $dur < $fromTs || $ts > $toTs || isset($ex[$ts])) continue;
      if (isset($e['RRULE']) && !isset($e['RECURRENCE-ID']) && isset($overrides["$uid|$ts"])) continue;
      $endTs = $ts + $dur;
      $out[] = [
        'id' => substr(md5($uid . $ts), 0, 12),
        'serie' => substr(md5($uid ?: ($e['SUMMARY'][0] ?? '') . $ts), 0, 12), // mismo valor en todas las repeticiones
        'titulo' => cut(ics_text($e['SUMMARY'][0] ?? '(Sin título)'), 200),
        'inicio' => $allDay ? $o->format('Y-m-d') : $o->format('c'),
        'fin' => $allDay ? (new DateTime('@' . ($endTs - 1)))->setTimezone($local)->format('Y-m-d') : date('c', $endTs),
        'todoElDia' => $allDay,
        'lugar' => cut(ics_text($e['LOCATION'][0] ?? ''), 200),
        'nota' => cut(ics_text($e['DESCRIPTION'][0] ?? ''), 600),
      ];
    }
  }
  usort($out, function ($a, $b) { return strcmp($a['inicio'], $b['inicio']); });
  return $out;
}

/* ---------- Envío de correo por SMTP (Gmail con contraseña de aplicación) ---------- */
function smtp_header($s) { return '=?UTF-8?B?' . base64_encode($s) . '?='; }

// Cuerpo MIME: texto + HTML y, si hay, adjuntos [[ruta, nombre, tipo]]. Devuelve [cabecera Content-Type, cuerpo].
function mime_body($html, $text, array $attachments = []) {
  $alt = 'a' . bin2hex(random_bytes(8));
  $body = "--$alt\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($text)) .
    "--$alt\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($html)) .
    "--$alt--\r\n";
  if (!$attachments) return ["multipart/alternative; boundary=\"$alt\"", $body];
  $mix = 'm' . bin2hex(random_bytes(8));
  $out = "--$mix\r\nContent-Type: multipart/alternative; boundary=\"$alt\"\r\n\r\n" . $body;
  foreach ($attachments as $a) {
    [$path, $name, $type] = $a;
    $out .= "--$mix\r\nContent-Type: $type; name=\"$name\"\r\nContent-Transfer-Encoding: base64\r\n" .
      "Content-Disposition: attachment; filename=\"$name\"\r\n\r\n" . chunk_split(base64_encode((string) file_get_contents($path)));
  }
  return ["multipart/mixed; boundary=\"$mix\"", $out . "--$mix--\r\n"];
}

// Envía un correo HTML + texto (y adjuntos). Devuelve '' si salió bien o el motivo del fallo.
function smtp_send(array $cfg, $to, $subject, $html, $text, array $attachments = []) {
  $user = $cfg['smtp_user'] ?? ''; $pass = $cfg['smtp_pass'] ?? '';
  if (!$user || !$pass) return 'Configura tu correo en Ajustes';
  $host = $cfg['smtp_host'] ?? 'smtp.gmail.com'; $port = (int) ($cfg['smtp_port'] ?? 465);
  $tls = $port === 587; // 587 = STARTTLS (Outlook); 465 = SSL directo (Gmail, Hostinger)
  $ctx = stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true, 'peer_name' => $host]]);
  $fp = @stream_socket_client(($tls ? 'tcp' : 'ssl') . "://$host:$port", $errno, $errstr, 15, STREAM_CLIENT_CONNECT, $ctx);
  if (!$fp) return "No se pudo conectar con $host ($errstr)";
  stream_set_timeout($fp, 20);
  $read = function () use ($fp) {
    $all = '';
    while (($line = fgets($fp, 1024)) !== false) { $all .= $line; if (strlen($line) < 4 || $line[3] === ' ') break; }
    return $all;
  };
  $cmd = function ($c, $ok) use ($fp, $read) {
    if ($c !== null) fwrite($fp, $c . "\r\n");
    $r = $read();
    if ((int) substr($r, 0, 3) !== $ok) throw new RuntimeException(trim($r) ?: 'sin respuesta');
    return $r;
  };
  try {
    $cmd(null, 220);
    $cmd('EHLO ' . ($_SERVER['HTTP_HOST'] ?? 'localhost'), 250);
    if ($tls) {
      $cmd('STARTTLS', 220);
      if (!stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT | STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT)) throw new RuntimeException('No se pudo cifrar la conexión');
      $cmd('EHLO ' . ($_SERVER['HTTP_HOST'] ?? 'localhost'), 250);
    }
    $cmd('AUTH LOGIN', 334);
    $cmd(base64_encode($user), 334);
    try { $cmd(base64_encode($pass), 235); }
    catch (RuntimeException $e) {
      $m = $e->getMessage();
      $g = $host === 'smtp.gmail.com';
      if ($g && strpos($m, '5.7.9') !== false) throw new RuntimeException('Google pide una contraseña de aplicación (16 letras), no tu contraseña normal');
      if ($g && strpos($m, '5.7.8') !== false) throw new RuntimeException("Google no acepta $user con esa contraseña de aplicación. Si tu correo no es de Google (Gmail/Workspace), elige otro proveedor en Ajustes");
      throw new RuntimeException("$host rechazó el usuario o la contraseña de $user: " . substr($m, 0, 140));
    }
    $cmd("MAIL FROM:<$user>", 250);
    $cmd("RCPT TO:<$to>", 250);
    $cmd('DATA', 354);
    [$ctype, $mbody] = mime_body($html, $text, $attachments);
    $name = $cfg['smtp_name'] ?? '';
    $msg = 'From: ' . ($name ? smtp_header($name) . " <$user>" : $user) . "\r\n" .
      "To: <$to>\r\nSubject: " . smtp_header($subject) . "\r\nDate: " . date('r') . "\r\n" .
      'Message-ID: <' . bin2hex(random_bytes(12)) . '@' . substr(strrchr($user, '@'), 1) . ">\r\n" .
      "MIME-Version: 1.0\r\nContent-Type: $ctype\r\n\r\n" . $mbody;
    $cmd($msg . "\r\n.", 250);
    @fwrite($fp, "QUIT\r\n");
    fclose($fp);
    return '';
  } catch (RuntimeException $e) {
    @fclose($fp);
    return $e->getMessage();
  }
}

/* ---------- Guía gratuita por correo ---------- */
const GUIDE_PDF = 'guia-10-pasos-invertir-dubai.pdf';
const GUIDE_TITLE = 'Los 10 pasos para realizar tu inversión con éxito en Dubái';

// Envía la guía en PDF a quien la pide en la web. Usa el correo del CRM (Ajustes) y, si no hay, el correo del hosting.
function send_guide($to, $nombre) {
  $pdf = dirname(__DIR__) . '/assets/' . GUIDE_PDF;
  if (!is_file($pdf)) return 'No se encuentra el PDF de la guía';
  $cfg = config();
  $host = preg_replace('/^www\./', '', preg_replace('/[^a-z0-9.-]/i', '', preg_replace('/:\d+$/', '', $_SERVER['HTTP_HOST'] ?? 'localhost')));
  $site = "https://$host";
  $hola = $nombre ? 'Hola ' . htmlspecialchars(strtok($nombre, ' '), ENT_QUOTES, 'UTF-8') . ',' : 'Hola,';
  $wa = 'https://wa.me/message/QI3A7Q5BXFTCA1';
  $f = 'font-family:Helvetica,Arial,sans-serif;';
  $html = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f4f0;"><tr><td align="center" style="padding:12px;">' .
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;"><tr><td style="padding:28px;' . $f . 'font-size:16px;line-height:1.6;color:#0b1424;">' .
    "<p style=\"margin:0 0 14px;\">$hola</p>" .
    '<p style="margin:0 0 14px;">Aquí tienes tu guía gratuita <b>«' . GUIDE_TITLE . '»</b>. Va adjunta a este correo en PDF.</p>' .
    '<p style="margin:0 0 18px;">Te lleva por los diez pasos de una compra en Dubái: el agente, la estrategia, la reserva, los planes de pago, el contrato, la obra, la entrega de llaves y el alquiler.</p>' .
    '<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:999px;background:#f7931e;">' .
    '<a href="' . $site . '/assets/' . GUIDE_PDF . '?v=' . filemtime($pdf) . '" style="display:inline-block;padding:12px 24px;' . $f . 'font-size:15px;font-weight:bold;color:#0b1424;text-decoration:none;">Descargar la guía</a></td></tr></table>' .
    '<p style="margin:20px 0 14px;">Cuando la leas, si quieres que veamos tu caso concreto, te dedico una llamada de 20 minutos sin compromiso. Solo tienes que responder a este correo o <a href="' . $wa . '" style="color:#c76a00;">escribirme por WhatsApp</a>.</p>' .
    '<p style="margin:0;">Un abrazo,<br><b>Pascual Vidal</b><br><span style="color:#5a6474;font-size:13px;">Consultor inmobiliario en Dubái · RERA #97799</span></p>' .
    '</td></tr></table>' .
    '<p style="margin:12px 0 0;' . $f . 'font-size:12px;color:#8a919c;">Recibes este correo porque pediste la guía en ' . $host . '. Si no quieres recibir más correos, responde «baja».</p>' .
    '</td></tr></table>';
  $text = ($nombre ? 'Hola ' . strtok($nombre, ' ') . ',' : 'Hola,') . "\n\nAquí tienes tu guía gratuita «" . GUIDE_TITLE . "». Va adjunta en PDF y también puedes descargarla aquí: $site/assets/" . GUIDE_PDF .
    "\n\nSi quieres que veamos tu caso, te dedico una llamada de 20 minutos sin compromiso: responde a este correo o escríbeme por WhatsApp: $wa\n\nUn abrazo,\nPascual Vidal\nConsultor inmobiliario en Dubái · RERA #97799\n\nSi no quieres recibir más correos, responde «baja».";
  $subject = 'Tu guía: ' . GUIDE_TITLE;
  $att = [[$pdf, GUIDE_PDF, 'application/pdf']];
  if (!empty($cfg['smtp_user']) && !empty($cfg['smtp_pass'])) return smtp_send($cfg, $to, $subject, $html, $text, $att);
  if (!function_exists('mail')) return 'El servidor no permite enviar correos';
  [$ctype, $body] = mime_body($html, $text, $att);
  $from = "noreply@$host";
  $headers = 'From: ' . smtp_header('Pascual Vidal') . " <$from>\r\nReply-To: " . (($cfg['notify'] ?? '') ?: $from) . "\r\nMIME-Version: 1.0\r\nContent-Type: $ctype";
  return @mail($to, smtp_header($subject), $body, $headers, "-f$from") ? '' : 'El servidor no pudo enviar el correo';
}

/* ---------- Presentación de proyecto por correo (Ardee Views) ---------- */
// La presentación pesa ~25 MB: demasiado para adjuntarla (Gmail admite 25 MB y el adjunto crece un 35 %),
// así que el correo lleva enlaces de descarga a la presentación y a los planos.
const PROJECT_DOCS = [
  'ardee-views' => [
    'nombre' => 'Ardee Views · Al Marjan Island',
    'pdf' => 'docs/ardee-views-presentacion.pdf',
    'planos' => 'docs/ardee-views-planos.pdf',
    'landing' => '/al-marjan-island/',
  ],
];

function send_project_doc($key, $to, $nombre) {
  $d = PROJECT_DOCS[$key] ?? null;
  if (!$d) return 'Proyecto desconocido';
  $pdf = dirname(__DIR__) . '/assets/' . $d['pdf'];
  if (!is_file($pdf)) return 'No se encuentra la presentación';
  $cfg = config();
  $host = preg_replace('/^www\./', '', preg_replace('/[^a-z0-9.-]/i', '', preg_replace('/:\d+$/', '', $_SERVER['HTTP_HOST'] ?? 'localhost')));
  $site = "https://$host";
  $first = $nombre ? strtok($nombre, ' ') : '';
  $hola = $first ? 'Hola ' . htmlspecialchars($first, ENT_QUOTES, 'UTF-8') . ',' : 'Hola,';
  $wa = 'https://wa.me/message/QI3A7Q5BXFTCA1';
  $f = 'font-family:Helvetica,Arial,sans-serif;';
  $pres = $site . '/assets/' . $d['pdf'] . '?v=' . filemtime($pdf);
  $plan = $site . '/assets/' . $d['planos'];
  $btn = function ($href, $label, $bg, $color) use ($f) {
    return '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 10px;"><tr><td style="border-radius:999px;background:' . $bg . ';">' .
      '<a href="' . $href . '" style="display:inline-block;padding:12px 24px;' . $f . 'font-size:15px;font-weight:bold;color:' . $color . ';text-decoration:none;">' . $label . '</a></td></tr></table>';
  };
  $html = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f4f0;"><tr><td align="center" style="padding:12px;">' .
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;"><tr><td style="padding:28px;' . $f . 'font-size:16px;line-height:1.6;color:#0b1424;">' .
    "<p style=\"margin:0 0 14px;\">$hola</p>" .
    '<p style="margin:0 0 14px;">Gracias por tu interés en <b>' . $d['nombre'] . '</b>. Aquí tienes la presentación completa del proyecto: el destino, Ardee Downtown, las residencias, los planos, los precios y el plan de pagos 50/50.</p>' .
    $btn($pres, 'Descargar la presentación (PDF)', '#f7931e', '#0b1424') .
    $btn($plan, 'Ver todos los planos', '#0b1424', '#ffffff') .
    '<p style="margin:18px 0 14px;">La primera torre está vendida, pero estoy consiguiendo unidades que quedan libres por cancelación, y la segunda torre se puede reservar con una expresión de interés de 30.000 AED. Si me dices tu presupuesto y la tipología que buscas, te paso la disponibilidad real.</p>' .
    '<p style="margin:0 0 14px;">Responde a este correo o <a href="' . $wa . '" style="color:#c76a00;">escríbeme por WhatsApp</a>.</p>' .
    '<p style="margin:0;">Un abrazo,<br><b>Pascual Vidal</b><br><span style="color:#5a6474;font-size:13px;">Consultor inmobiliario en Dubái · RERA #97799</span></p>' .
    '</td></tr></table>' .
    '<p style="margin:12px 0 0;' . $f . 'font-size:12px;color:#8a919c;">Recibes este correo porque pediste información de ' . $d['nombre'] . ' en ' . $host . '. Si no quieres recibir más correos, responde «baja».</p>' .
    '</td></tr></table>';
  $text = ($first ? "Hola $first," : 'Hola,') . "\n\nGracias por tu interés en " . $d['nombre'] . ". Aquí tienes la presentación completa del proyecto:\n$pres\n\nTodos los planos:\n$plan\n\n" .
    "La primera torre está vendida, pero estoy consiguiendo unidades por cancelación, y la segunda torre se puede reservar con una expresión de interés de 30.000 AED. Dime tu presupuesto y la tipología que buscas y te paso la disponibilidad real.\n\n" .
    "Responde a este correo o escríbeme por WhatsApp: $wa\n\nUn abrazo,\nPascual Vidal\nConsultor inmobiliario en Dubái · RERA #97799\n\nSi no quieres recibir más correos, responde «baja».";
  $subject = 'Presentación de ' . $d['nombre'];
  if (!empty($cfg['smtp_user']) && !empty($cfg['smtp_pass'])) return smtp_send($cfg, $to, $subject, $html, $text);
  if (!function_exists('mail')) return 'El servidor no permite enviar correos';
  [$ctype, $body] = mime_body($html, $text);
  $from = "noreply@$host";
  $headers = 'From: ' . smtp_header('Pascual Vidal') . " <$from>\r\nReply-To: " . (($cfg['notify'] ?? '') ?: $from) . "\r\nMIME-Version: 1.0\r\nContent-Type: $ctype";
  return @mail($to, smtp_header($subject), $body, $headers, "-f$from") ? '' : 'El servidor no pudo enviar el correo';
}

/* ---------- Reenvío de los formularios de la web al CRM de la agencia ---------- */
// La clave se guarda en Ajustes (fichero de datos fuera de la web), nunca en el JavaScript ni en GitHub.
const AGENCIA_URL = 'https://hayeintzsvnxifcyxgab.supabase.co/functions/v1/web-agente-entrada';
const AGENCIA_FORMS = ['newsletter', 'guia', 'consultoria', 'dossier'];
const AGENCIA_ESPERAS = [0, 2, 10]; // 3 intentos: solo se reintenta con 408, 429, 5xx o sin respuesta

function agencia_url() { return getenv('CRM_AGENCIA_URL') ?: AGENCIA_URL; } // la variable solo sirve para pruebas
function agencia_on() { return !empty(config()['agencia_clave']); }
function client_ip() { return (string) ($_SERVER['REMOTE_ADDR'] ?? ''); }

function truthy($v) {
  if ($v === true || $v === 1) return true;
  return in_array(strtolower(trim((string) $v)), ['true', 'on', '1', 'si', 'sí', 'yes'], true);
}

// Prepara el JSON para la agencia con los campos que acepta y sus límites. null = no se reenvía.
function agencia_payload(array $b) {
  if (!empty($b['web'])) return null;                       // campo trampa: robot
  if (!truthy($b['consentimiento'] ?? '')) return null;     // sin consentimiento no guardan nada
  $form = (string) ($b['formulario'] ?? '');
  $msgExtra = '';
  if ($form === 'solicitud') { $form = 'consultoria'; $msgExtra = 'Formulario «Solicitar información» (/solicitud/)'; }
  if (!in_array($form, AGENCIA_FORMS, true)) return null;
  $lim = ['nombre' => 120, 'email' => 200, 'telefono' => 40, 'presupuesto' => 80, 'objetivo' => 120, 'proyecto' => 120, 'mensaje' => 2000,
    'pagina' => 500, 'fecha' => 40, 'utm_source' => 150, 'utm_medium' => 150, 'utm_campaign' => 150, 'utm_term' => 150, 'utm_content' => 150,
    'gclid' => 300, 'fbclid' => 300, 'consentimiento_texto' => 500, 'consentimiento_version' => 40];
  $p = ['formulario' => $form, 'consentimiento' => true, 'web' => ''];
  foreach ($lim as $k => $max) {
    $v = trim(is_scalar($b[$k] ?? null) ? (string) $b[$k] : '');
    if ($v !== '') $p[$k] = mb_substr($v, 0, $max);
  }
  if ($msgExtra) $p['mensaje'] = mb_substr($msgExtra . (isset($p['mensaje']) ? "\n" . $p['mensaje'] : ''), 0, 2000);
  if (!isset($p['consentimiento_texto'])) $p['consentimiento_texto'] = 'Acepto la política de privacidad y recibir comunicaciones.';
  // Correo: sin espacios ni ? & % / : (si no cumple, se manda solo con el teléfono)
  if (isset($p['email']) && (!filter_var($p['email'], FILTER_VALIDATE_EMAIL) || preg_match('~[\s?&%/:]~', $p['email']))) unset($p['email']);
  if (empty($p['email']) && strlen(phone_digits($p['telefono'] ?? '')) < 7) return null; // hace falta teléfono o correo
  $p['ip_visitante'] = mb_substr(client_ip(), 0, 64);       // la pone el servidor, nunca el formulario
  return $p;
}

// Un envío. Devuelve el código HTTP (0 = sin respuesta).
function agencia_post(array $p, $clave) {
  $json = json_encode($p, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  $hdr = ['Content-Type: application/json', 'x-web-agente-clave: ' . $clave];
  if (function_exists('curl_init')) {
    $ch = curl_init(agencia_url());
    curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $json, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10, CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_HTTPHEADER => $hdr]);
    curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    return $code;
  }
  $ctx = stream_context_create(['http' => ['method' => 'POST', 'header' => implode("\r\n", $hdr), 'content' => $json, 'timeout' => 10, 'ignore_errors' => true]]);
  $r = @file_get_contents(agencia_url(), false, $ctx);
  return ($r !== false && isset($http_response_header[0]) && preg_match('~\s(\d{3})\s?~', $http_response_header[0], $m)) ? (int) $m[1] : 0;
}
function agencia_retry_code($c) { return $c === 0 || $c === 408 || $c === 429 || $c >= 500; }

// Envía con reintentos (2 y 10 s). $esperar = false: un solo intento (para vaciar la cola sin bloquear).
function agencia_send(array $p, $esperar = true) {
  $clave = config()['agencia_clave'] ?? '';
  if ($clave === '') return -1;
  $code = 0;
  foreach ($esperar ? AGENCIA_ESPERAS : [0] as $s) {
    if ($s) sleep($s);
    $code = agencia_post($p, $clave);
    if (!agencia_retry_code($code)) break;
  }
  return $code;
}

function agencia_log($form, $code, $leadId) {
  with_lock('agencia', function () use ($form, $code, $leadId) {
    $log = store_read('agencia_log', []);
    array_unshift($log, ['fecha' => now_iso(), 'formulario' => $form, 'codigo' => $code, 'lead' => $leadId]);
    store_write('agencia_log', array_slice($log, 0, 30));
  });
}
function agencia_note($leadId, $code) {
  if (!$leadId) return;
  $txt = $code === 200 ? '↗ Enviado al CRM de la agencia' : (agencia_retry_code($code) ? '⏳ CRM de la agencia sin respuesta (' . $code . '): queda en cola para reenviarlo' : '⚠ El CRM de la agencia no lo aceptó (' . $code . ')');
  with_lock('leads', function () use ($leadId, $txt) {
    $leads = store_read('leads', []);
    foreach ($leads as $i => $l) if ($l['id'] === $leadId) { activity($leads[$i], $txt, 'sistema'); store_write('leads', $leads); }
  });
}
function agencia_queue(array $p, $leadId) {
  with_lock('agencia', function () use ($p, $leadId) {
    $q = store_read('agencia_cola', []);
    $q[] = ['p' => $p, 'lead' => $leadId, 'desde' => now_iso(), 'intentos' => 0];
    store_write('agencia_cola', array_slice($q, -200));
  });
}
// Reintenta la cola (un intento por formulario). Se llama al abrir el CRM y tras cada formulario nuevo.
function agencia_flush($max = 10) {
  if (!agencia_on()) return 0;
  $q = with_lock('agencia', function () { $q = store_read('agencia_cola', []); store_write('agencia_cola', []); return $q; });
  if (!$q) return 0;
  $keep = []; $n = 0;
  foreach ($q as $item) {
    if ($n >= $max) { $keep[] = $item; continue; }
    $n++;
    $code = agencia_send($item['p'], false);
    $item['intentos']++;
    if (agencia_retry_code($code) && $item['intentos'] < 20) { $keep[] = $item; continue; }
    agencia_log($item['p']['formulario'], $code, $item['lead']);
    agencia_note($item['lead'], $code);
  }
  if ($keep) with_lock('agencia', function () use ($keep) { store_write('agencia_cola', array_merge($keep, store_read('agencia_cola', []))); });
  return $n;
}
// Freno global: como mucho 25 reenvíos por minuto y 400 al día (por debajo del cupo de la agencia).
function agencia_cupo() {
  return with_lock('agencia', function () {
    $r = store_read('agencia_cupo', ['m' => '', 'nm' => 0, 'd' => '', 'nd' => 0]);
    $m = gmdate('YmdHi'); $d = gmdate('Ymd');
    if ($r['m'] !== $m) { $r['m'] = $m; $r['nm'] = 0; }
    if ($r['d'] !== $d) { $r['d'] = $d; $r['nd'] = 0; }
    if ($r['nm'] >= 25 || $r['nd'] >= 400) return false;
    $r['nm']++; $r['nd']++;
    store_write('agencia_cupo', $r);
    return true;
  });
}

/* ---------- Orígenes: Web, Formulario, Meta, YouTube, Referido (Edu) y Directo (amigos) ---------- */
const ORIGENES = ['Web', 'Formulario', 'Meta', 'YouTube', 'Referido', 'Directo'];
function origen_nuevo($o) {
  $o = trim((string) $o);
  if (in_array($o, ORIGENES, true)) return $o;
  if (stripos($o, 'Web') === 0) return 'Web';
  if (in_array($o, ['Instagram', 'Facebook'], true)) return 'Meta';
  return 'Directo'; // LinkedIn, Otro, Evento, Llamada, WhatsApp, Manual…
}

/* ---------- Enviar a un contacto un documento de «Documentos» (adjunto) ---------- */
const DOC_MAIL_MAX = 15 * 1024 * 1024; // por encima, muchos correos lo rechazan

function doc_mime($ext) {
  $m = ['pdf' => 'application/pdf', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp', 'heic' => 'image/heic',
    'doc' => 'application/msword', 'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'xls' => 'application/vnd.ms-excel', 'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'ppt' => 'application/vnd.ms-powerpoint', 'pptx' => 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'txt' => 'text/plain', 'csv' => 'text/csv', 'zip' => 'application/zip', 'mp4' => 'video/mp4', 'mov' => 'video/quicktime'];
  return $m[strtolower($ext)] ?? 'application/octet-stream';
}

// Envía por el buzón de Ajustes (SMTP) y, si no hay, por el correo del hosting. '' = enviado.
function deliver_mail($to, $subject, $html, $text, array $att = []) {
  $cfg = config();
  if (!empty($cfg['smtp_user']) && !empty($cfg['smtp_pass'])) return smtp_send($cfg, $to, $subject, $html, $text, $att);
  if (!function_exists('mail')) return 'El servidor no permite enviar correos';
  $host = preg_replace('/^www\./', '', preg_replace('/[^a-z0-9.-]/i', '', preg_replace('/:\d+$/', '', $_SERVER['HTTP_HOST'] ?? 'localhost')));
  [$ctype, $body] = mime_body($html, $text, $att);
  $from = "noreply@$host";
  $headers = 'From: ' . smtp_header('Pascual Vidal') . " <$from>\r\nReply-To: " . (($cfg['notify'] ?? '') ?: $from) . "\r\nMIME-Version: 1.0\r\nContent-Type: $ctype";
  return @mail($to, smtp_header($subject), $body, $headers, "-f$from") ? '' : 'El servidor no pudo enviar el correo';
}

function send_file_doc(array $doc, $to, $nombre, $mensaje = '') {
  $path = docs_dir() . '/' . $doc['id'];
  if (!is_file($path)) return 'No se encuentra el archivo';
  if (filesize($path) > DOC_MAIL_MAX) return 'El archivo pesa más de 15 MB y no se puede adjuntar';
  $first = $nombre ? strtok($nombre, ' ') : '';
  $e = function ($s) { return htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8'); };
  $wa = 'https://wa.me/message/QI3A7Q5BXFTCA1';
  $f = 'font-family:Helvetica,Arial,sans-serif;';
  $titulo = preg_replace('/\.[a-z0-9]+$/i', '', $doc['nombre']);
  $cuerpo = trim($mensaje) !== '' ? $mensaje : "Te adjunto «" . $titulo . "», como te comenté. Si tienes cualquier duda, me dices y lo vemos.";
  $html = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f4f0;"><tr><td align="center" style="padding:12px;">' .
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;"><tr><td style="padding:28px;' . $f . 'font-size:16px;line-height:1.6;color:#0b1424;">' .
    '<p style="margin:0 0 14px;">' . ($first ? 'Hola ' . $e($first) . ',' : 'Hola,') . '</p>' .
    '<p style="margin:0 0 14px;">' . nl2br($e($cuerpo)) . '</p>' .
    '<p style="margin:0 0 18px;color:#5a6474;font-size:14px;">📎 Adjunto: <b>' . $e($doc['nombre']) . '</b></p>' .
    '<p style="margin:0 0 14px;">Puedes responder a este correo o <a href="' . $wa . '" style="color:#c76a00;">escribirme por WhatsApp</a>.</p>' .
    '<p style="margin:0;">Un abrazo,<br><b>Pascual Vidal</b><br><span style="color:#5a6474;font-size:13px;">Consultor inmobiliario en Dubái · RERA #97799</span></p>' .
    '</td></tr></table></td></tr></table>';
  $text = ($first ? "Hola $first," : 'Hola,') . "\n\n$cuerpo\n\nAdjunto: " . $doc['nombre'] . "\n\nPuedes responder a este correo o escribirme por WhatsApp: $wa\n\nUn abrazo,\nPascual Vidal\nConsultor inmobiliario en Dubái · RERA #97799";
  return deliver_mail($to, $titulo, $html, $text, [[$path, $doc['nombre'], doc_mime($doc['ext'] ?? '')]]);
}

/* ---------- Referidores: agencias inmobiliarias hispanohablantes que nos refieren clientes ---------- */
const REF_FIELDS = ['agencia' => 160, 'contacto' => 120, 'telefono' => 40, 'email' => 160, 'ciudad' => 80, 'pais' => 80, 'web' => 300, 'maps' => 500, 'notas' => 3000, 'proxima' => 160, 'seguimiento' => 10];
const REF_STAGES = ['frio' => 'En frío', 'contactado' => '1er correo enviado', 'recordatorio' => '2º correo enviado', 'tercero' => '3er correo enviado', 'interesado' => 'Ha contestado', 'llamada' => 'Llamada realizada', 'firmado' => 'Colaboración firmada', 'refiriendo' => 'Refiriendo clientes', 'descartado' => 'Descartado'];

// Una sola vez: todas las agencias en «Contactado» vuelven a «En frío» (los primeros correos llegaron a spam)
function refs_reset_frio() {
  if (!empty(config()['refs_frio_v1'])) return;
  with_lock('config', function () { $c = config(); $c['refs_frio_v1'] = 1; store_write('config', $c); });
  with_lock('referidores', function () {
    $list = store_read('referidores', []);
    foreach ($list as $i => $r) if (($r['etapa'] ?? 'frio') === 'contactado') {
      activity($list[$i], 'Etapa: Contactado → En frío (reinicio: se vuelven a enviar los correos cortos)', 'etapa');
      $list[$i]['etapa'] = 'frio';
    }
    store_write('referidores', $list);
  });
}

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

// Crea ($id = '') o modifica un referidor. null = no existe · false = falta el nombre de la agencia
function ref_store($id, array $in) {
  return with_lock('referidores', function () use ($id, $in) {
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
}

// Añade agencias sin duplicar; si ya existe, solo rellena los campos vacíos. Devuelve [lista, nuevas, actualizadas]
function refs_import(array $items) {
  return with_lock('referidores', function () use ($items) {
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
}

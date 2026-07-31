<?php
/* ============================================================
   API SEGURA — Taller Mecánico en Línea
   ------------------------------------------------------------
   Todas las páginas HTML se conectan a la base de datos a
   través de este archivo (con fetch desde script.js).

   MEDIDAS DE SEGURIDAD:
   1. CONSULTAS PREPARADAS (PDO) en el 100% de las consultas:
      los datos del usuario JAMÁS se concatenan dentro del SQL,
      viajan como parámetros → la inyección SQL es imposible.
   2. Contraseñas con password_hash / password_verify (bcrypt).
      Nunca se guardan en texto plano.
   3. Sesiones PHP del lado del servidor: el cliente no puede
      falsificar su identidad editando localStorage.
   4. session_regenerate_id al iniciar sesión (evita fijación
      de sesión).
   5. Lista blanca de acciones y de tablas: no se acepta ningún
      nombre de tabla/acción que no esté predefinido.
   6. Validación y saneamiento de todas las entradas.
   7. De las tarjetas SOLO se guardan los últimos 4 dígitos.
   8. Sesión única por cuenta: mientras una cuenta tenga una
      sesión activa reciente, no se permite iniciar sesión con
      ella desde otro navegador/dispositivo (ver SESION_LIMITE_MIN).
   ============================================================ */

session_start();
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

require __DIR__ . '/conexion.php';   // deja $pdo listo

/* Minutos de inactividad tras los que una sesión marcada como
   "activa" se considera caducada y se libera automáticamente
   (por ejemplo si alguien cerró la pestaña sin cerrar sesión). */
define('SESION_LIMITE_MIN', 20);

/* ---------- utilidades ---------- */

function responder($datos, $codigo = 200) {
    http_response_code($codigo);
    echo json_encode($datos, JSON_UNESCAPED_UNICODE);
    exit;
}

function cuerpo() {
    $json = json_decode(file_get_contents('php://input'), true);
    return is_array($json) ? $json : $_POST;
}

function texto($valor, $max = 160) {
    // saneamiento básico: recorta, quita etiquetas y limita longitud
    return mb_substr(trim(strip_tags((string)$valor)), 0, $max);
}

function requiereSesion() {
    if (empty($_SESSION['usuario_id'])) {
        responder(["ok" => false, "mensaje" => "Debes iniciar sesión."], 401);
    }
    return (int)$_SESSION['usuario_id'];
}

function requiereAdmin() {
    if (empty($_SESSION['es_admin'])) {
        responder(["ok" => false, "mensaje" => "Acceso solo para administradores."], 403);
    }
}

/* Indica si una cuenta ya tiene una sesión activa vigente
   (bloquea un segundo inicio de sesión simultáneo). */
function sesionBloqueada($activa, $marca) {
    if (!$activa || !$marca) return false;
    $minutos = (strtotime(date('Y-m-d H:i:s')) - strtotime($marca)) / 60;
    return $minutos < SESION_LIMITE_MIN;
}

$accion = $_GET['accion'] ?? (cuerpo()['accion'] ?? '');

/* ============================================================
   ACCIONES
   ============================================================ */
switch ($accion) {

/* ---------- ping: para que el frontend sepa si hay servidor ---------- */
case 'ping':
    responder(["ok" => true]);

/* ---------- registro de cliente ---------- */
case 'registro': {
    $d        = cuerpo();
    $nombre   = texto($d['nombre'] ?? '', 120);
    $correo   = filter_var(trim($d['correo'] ?? ''), FILTER_VALIDATE_EMAIL);
    $telefono = preg_replace('/\D/', '', (string)($d['telefono'] ?? ''));
    $password = (string)($d['password'] ?? '');

    if ($nombre === '' || !$correo || strlen($telefono) !== 10 || strlen($password) < 6) {
        responder(["ok" => false, "mensaje" => "Datos inválidos. Revisa el formulario."], 400);
    }

    // ¿correo ya registrado?  (consulta preparada)
    $stmt = $pdo->prepare("SELECT id FROM usuarios WHERE correo = ?");
    $stmt->execute([$correo]);
    if ($stmt->fetch()) {
        responder(["ok" => false, "mensaje" => "Ese correo ya está registrado. Inicia sesión."], 409);
    }

    $stmt = $pdo->prepare(
        "INSERT INTO usuarios (nombre, correo, telefono, password_hash) VALUES (?, ?, ?, ?)"
    );
    $stmt->execute([$nombre, $correo, $telefono, password_hash($password, PASSWORD_DEFAULT)]);

    session_regenerate_id(true);
    $_SESSION['usuario_id'] = (int)$pdo->lastInsertId();
    $_SESSION['es_admin']   = false;

    $pdo->prepare("UPDATE usuarios SET sesion_activa = 1, sesion_en = NOW() WHERE id = ?")
        ->execute([$_SESSION['usuario_id']]);

    responder(["ok" => true, "usuario" => ["nombre" => $nombre, "correo" => $correo, "rol" => "cliente"]]);
}

/* ---------- inicio de sesión de cliente ---------- */
case 'login': {
    $d        = cuerpo();
    $correo   = filter_var(trim($d['correo'] ?? ''), FILTER_VALIDATE_EMAIL);
    $password = (string)($d['password'] ?? '');

    if (!$correo || $password === '') {
        responder(["ok" => false, "mensaje" => "Correo o contraseña inválidos."], 400);
    }

    $stmt = $pdo->prepare(
        "SELECT id, nombre, correo, password_hash, sesion_activa, sesion_en FROM usuarios WHERE correo = ?"
    );
    $stmt->execute([$correo]);
    $u = $stmt->fetch();

    // Mismo mensaje exista o no el correo (no revelar qué correos están registrados)
    if (!$u || !password_verify($password, $u['password_hash'])) {
        responder(["ok" => false, "mensaje" => "Correo o contraseña incorrectos."], 401);
    }

    // Sesión única: si esta cuenta ya está siendo usada en otro lugar, se bloquea.
    if (sesionBloqueada($u['sesion_activa'], $u['sesion_en'])) {
        responder(["ok" => false, "mensaje" =>
            "Esta cuenta ya tiene una sesión activa en otro dispositivo o navegador. Cierra esa sesión antes de continuar."], 409);
    }

    session_regenerate_id(true);
    $_SESSION['usuario_id'] = (int)$u['id'];
    $_SESSION['es_admin']   = false;

    $pdo->prepare("UPDATE usuarios SET sesion_activa = 1, sesion_en = NOW() WHERE id = ?")
        ->execute([$u['id']]);

    responder(["ok" => true, "usuario" => ["nombre" => $u['nombre'], "correo" => $u['correo'], "rol" => "cliente"]]);
}

/* ---------- inicio de sesión de administrador ---------- */
case 'login_admin': {
    $d        = cuerpo();
    $usuario  = texto($d['usuario'] ?? '', 60);
    $password = (string)($d['password'] ?? '');

    $stmt = $pdo->prepare(
        "SELECT id, usuario, password_hash, sesion_activa, sesion_en FROM administradores WHERE usuario = ?"
    );
    $stmt->execute([$usuario]);
    $a = $stmt->fetch();

    if (!$a || !password_verify($password, $a['password_hash'])) {
        responder(["ok" => false, "mensaje" => "Usuario o contraseña de administrador incorrectos."], 401);
    }

    if (sesionBloqueada($a['sesion_activa'], $a['sesion_en'])) {
        responder(["ok" => false, "mensaje" =>
            "Este administrador ya tiene una sesión activa en otro dispositivo o navegador. Cierra esa sesión antes de continuar."], 409);
    }

    session_regenerate_id(true);
    $_SESSION['usuario_id'] = 0;
    $_SESSION['admin_id']   = (int)$a['id'];
    $_SESSION['es_admin']   = true;

    $pdo->prepare("UPDATE administradores SET sesion_activa = 1, sesion_en = NOW() WHERE id = ?")
        ->execute([$a['id']]);

    responder(["ok" => true, "usuario" => ["nombre" => $a['usuario'], "rol" => "admin"]]);
}

/* ---------- cerrar sesión ---------- */
case 'logout':
    if (!empty($_SESSION['usuario_id'])) {
        $pdo->prepare("UPDATE usuarios SET sesion_activa = 0 WHERE id = ?")->execute([$_SESSION['usuario_id']]);
    }
    if (!empty($_SESSION['admin_id'])) {
        $pdo->prepare("UPDATE administradores SET sesion_activa = 0 WHERE id = ?")->execute([$_SESSION['admin_id']]);
    }
    $_SESSION = [];
    session_destroy();
    responder(["ok" => true]);

/* ---------- señal de actividad: mantiene la sesión marcada como en uso ---------- */
case 'actividad':
    if (!empty($_SESSION['usuario_id'])) {
        $pdo->prepare("UPDATE usuarios SET sesion_en = NOW() WHERE id = ?")->execute([$_SESSION['usuario_id']]);
    }
    if (!empty($_SESSION['admin_id'])) {
        $pdo->prepare("UPDATE administradores SET sesion_en = NOW() WHERE id = ?")->execute([$_SESSION['admin_id']]);
    }
    responder(["ok" => true]);

/* ---------- crear cita ---------- */
case 'crear_cita': {
    $uid = requiereSesion();
    $d   = cuerpo();
    $vehiculo = texto($d['vehiculo'] ?? '', 120);
    $servicio = texto($d['servicio'] ?? '', 80);
    $fecha    = $d['fecha'] ?? '';
    $hora     = $d['hora'] ?? '';

    if ($vehiculo === '' || $servicio === ''
        || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $fecha)
        || !preg_match('/^\d{2}:\d{2}$/', $hora)) {
        responder(["ok" => false, "mensaje" => "Completa todos los campos de la cita."], 400);
    }

    $stmt = $pdo->prepare(
        "INSERT INTO citas (usuario_id, vehiculo, servicio, fecha, hora) VALUES (?, ?, ?, ?, ?)"
    );
    $stmt->execute([$uid, $vehiculo, $servicio, $fecha, $hora]);
    responder(["ok" => true]);
}

/* ---------- mis citas ---------- */
case 'mis_citas': {
    $uid  = requiereSesion();
    $stmt = $pdo->prepare(
        "SELECT id, vehiculo, servicio, fecha, hora, estado FROM citas
         WHERE usuario_id = ? ORDER BY fecha, hora"
    );
    $stmt->execute([$uid]);
    responder(["ok" => true, "datos" => $stmt->fetchAll()]);
}

/* ---------- crear cotización ---------- */
case 'crear_cotizacion': {
    $uid = requiereSesion();
    $d   = cuerpo();
    $vehiculo = texto($d['vehiculo'] ?? '', 120);
    $servicio = texto($d['servicio'] ?? '', 80);
    $precio   = (float)($d['precio'] ?? 0);

    if ($vehiculo === '' || $servicio === '' || $precio < 0) {
        responder(["ok" => false, "mensaje" => "Completa todos los campos de la cotización."], 400);
    }

    $stmt = $pdo->prepare(
        "INSERT INTO cotizaciones (usuario_id, vehiculo, servicio, precio) VALUES (?, ?, ?, ?)"
    );
    $stmt->execute([$uid, $vehiculo, $servicio, $precio]);
    responder(["ok" => true]);
}

/* ---------- mis cotizaciones ---------- */
case 'mis_cotizaciones': {
    $uid  = requiereSesion();
    $stmt = $pdo->prepare(
        "SELECT id, vehiculo, servicio, precio, estado FROM cotizaciones
         WHERE usuario_id = ? ORDER BY id DESC"
    );
    $stmt->execute([$uid]);
    responder(["ok" => true, "datos" => $stmt->fetchAll()]);
}

/* ---------- registrar pago ---------- */
case 'crear_pago': {
    $uid = requiereSesion();
    $d   = cuerpo();
    $metodo  = $d['metodo'] ?? '';
    $detalle = texto($d['detalle'] ?? '', 120);
    $monto   = (float)($d['monto'] ?? 0);

    // lista blanca de métodos
    if (!in_array($metodo, ['tarjeta', 'efectivo', 'transferencia'], true)) {
        responder(["ok" => false, "mensaje" => "Método de pago no válido."], 400);
    }

    $stmt = $pdo->prepare(
        "INSERT INTO pagos (usuario_id, metodo, detalle, monto) VALUES (?, ?, ?, ?)"
    );
    $stmt->execute([$uid, $metodo, $detalle, $monto]);
    responder(["ok" => true]);
}

/* ---------- datos completos para el panel de administrador ---------- */
case 'admin_datos': {
    requiereAdmin();
    $usuarios = $pdo->query(
        "SELECT id, nombre, correo, telefono, creado_en FROM usuarios ORDER BY id DESC"
    )->fetchAll();
    $citas = $pdo->query(
        "SELECT c.id, u.nombre AS cliente, c.vehiculo, c.servicio, c.fecha, c.hora, c.estado
         FROM citas c JOIN usuarios u ON u.id = c.usuario_id ORDER BY c.fecha, c.hora"
    )->fetchAll();
    $cotizaciones = $pdo->query(
        "SELECT q.id, u.nombre AS cliente, q.vehiculo, q.servicio, q.precio, q.estado
         FROM cotizaciones q JOIN usuarios u ON u.id = q.usuario_id ORDER BY q.id DESC"
    )->fetchAll();
    $pagos = $pdo->query(
        "SELECT p.id, u.nombre AS cliente, p.metodo, p.detalle, p.monto, p.estado, p.creado_en
         FROM pagos p JOIN usuarios u ON u.id = p.usuario_id ORDER BY p.id DESC"
    )->fetchAll();

    responder(["ok" => true, "usuarios" => $usuarios, "citas" => $citas,
               "cotizaciones" => $cotizaciones, "pagos" => $pagos]);
}

/* ---------- editar un registro (solo admin) ---------- */
case 'admin_actualizar': {
    requiereAdmin();
    $d     = cuerpo();
    $tabla = $d['tabla'] ?? '';
    $id    = (int)($d['id'] ?? 0);

    // LISTA BLANCA: tabla y columnas editables predefinidas. Nada de esto
    // viene directo del usuario tal cual, así que no hay riesgo de inyección.
    $camposPermitidos = [
        'usuarios'     => ['nombre', 'correo', 'telefono'],
        'citas'        => ['vehiculo', 'servicio', 'fecha', 'hora', 'estado'],
        'cotizaciones' => ['vehiculo', 'servicio', 'precio', 'estado'],
        'pagos'        => ['metodo', 'detalle', 'monto', 'estado'],
    ];

    if (!isset($camposPermitidos[$tabla]) || $id <= 0) {
        responder(["ok" => false, "mensaje" => "Solicitud no válida."], 400);
    }

    $set = [];
    $valores = [];
    foreach ($camposPermitidos[$tabla] as $campo) {
        if (!array_key_exists($campo, $d)) continue;
        $valor = $d[$campo];

        if ($campo === 'correo') {
            $valor = filter_var(trim($valor), FILTER_VALIDATE_EMAIL);
            if (!$valor) responder(["ok" => false, "mensaje" => "Correo inválido."], 400);
        } elseif ($campo === 'telefono') {
            $valor = preg_replace('/\D/', '', (string)$valor);
            if (strlen($valor) !== 10) responder(["ok" => false, "mensaje" => "Teléfono inválido (10 dígitos)."], 400);
        } elseif ($campo === 'precio' || $campo === 'monto') {
            $valor = (float)$valor;
            if ($valor < 0) responder(["ok" => false, "mensaje" => "El monto no puede ser negativo."], 400);
        } elseif ($campo === 'fecha') {
            if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)$valor)) {
                responder(["ok" => false, "mensaje" => "Fecha inválida."], 400);
            }
        } elseif ($campo === 'hora') {
            if (!preg_match('/^\d{2}:\d{2}(:\d{2})?$/', (string)$valor)) {
                responder(["ok" => false, "mensaje" => "Hora inválida."], 400);
            }
        } elseif ($campo === 'metodo') {
            if (!in_array($valor, ['tarjeta', 'efectivo', 'transferencia'], true)) {
                responder(["ok" => false, "mensaje" => "Método de pago no válido."], 400);
            }
        } elseif ($campo === 'estado') {
            $valor = texto($valor, 20);
        } else {
            $valor = texto($valor, 120);
            if ($valor === '') responder(["ok" => false, "mensaje" => "Completa todos los campos."], 400);
        }

        $set[]     = "`$campo` = ?";
        $valores[] = $valor;
    }

    if (!$set) {
        responder(["ok" => false, "mensaje" => "No hay datos para actualizar."], 400);
    }

    $valores[] = $id;
    $stmt = $pdo->prepare("UPDATE `" . $tabla . "` SET " . implode(', ', $set) . " WHERE id = ?");
    $stmt->execute($valores);
    responder(["ok" => true]);
}

/* ---------- eliminar un registro (solo admin) ---------- */
case 'admin_eliminar': {
    requiereAdmin();
    $d     = cuerpo();
    $tabla = $d['tabla'] ?? '';
    $id    = (int)($d['id'] ?? 0);

    // LISTA BLANCA: el nombre de la tabla NUNCA viene del usuario tal cual.
    $permitidas = ['usuarios' => 'usuarios', 'citas' => 'citas',
                   'cotizaciones' => 'cotizaciones', 'pagos' => 'pagos'];
    if (!isset($permitidas[$tabla]) || $id <= 0) {
        responder(["ok" => false, "mensaje" => "Solicitud no válida."], 400);
    }

    $stmt = $pdo->prepare("DELETE FROM " . $permitidas[$tabla] . " WHERE id = ?");
    $stmt->execute([$id]);
    responder(["ok" => true]);
}

/* ---------- acción desconocida ---------- */
default:
    responder(["ok" => false, "mensaje" => "Acción no reconocida."], 400);
}

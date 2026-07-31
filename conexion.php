<?php
/* ============================================================
   CONEXIÓN SEGURA A LA BASE DE DATOS — Taller Mecánico en Línea
   ------------------------------------------------------------
   - Usa PDO con CONSULTAS PREPARADAS (evita inyección SQL).
   - PDO::ATTR_EMULATE_PREPARES = false  →  las consultas se
     preparan en el servidor MySQL real, no se simulan en PHP.
   - PDO::ERRMODE_EXCEPTION  →  cualquier error lanza excepción
     y NUNCA se muestra información interna al visitante.
   - Charset utf8mb4  →  evita problemas de codificación y
     ataques por juegos de caracteres.
   - Crea la base de datos y las tablas automáticamente si no
     existen (pensado para XAMPP/WAMP recién instalado).
   ============================================================ */

$servidor     = "localhost";
$usuario      = "root";
$contrasena   = "";            // contraseña de MySQL (en XAMPP por defecto va vacía)
$basededatos  = "taller_db";

try {
    // 1) Conexión inicial al servidor (sin BD) para poder crearla si no existe
    $pdo = new PDO(
        "mysql:host=$servidor;charset=utf8mb4",
        $usuario,
        $contrasena,
        [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_EMULATE_PREPARES   => false,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]
    );

    $pdo->exec("CREATE DATABASE IF NOT EXISTS `$basededatos`
                CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    $pdo->exec("USE `$basededatos`");

    // 2) Tablas (idempotente: si ya existen no pasa nada)
    $pdo->exec("CREATE TABLE IF NOT EXISTS usuarios (
        id INT AUTO_INCREMENT PRIMARY KEY,
        nombre VARCHAR(120) NOT NULL,
        correo VARCHAR(160) NOT NULL UNIQUE,
        telefono VARCHAR(20) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        sesion_activa TINYINT(1) NOT NULL DEFAULT 0,
        sesion_en TIMESTAMP NULL DEFAULT NULL,
        creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    $pdo->exec("CREATE TABLE IF NOT EXISTS administradores (
        id INT AUTO_INCREMENT PRIMARY KEY,
        usuario VARCHAR(60) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        sesion_activa TINYINT(1) NOT NULL DEFAULT 0,
        sesion_en TIMESTAMP NULL DEFAULT NULL,
        creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    $pdo->exec("CREATE TABLE IF NOT EXISTS citas (
        id INT AUTO_INCREMENT PRIMARY KEY,
        usuario_id INT NOT NULL,
        vehiculo VARCHAR(120) NOT NULL,
        servicio VARCHAR(80) NOT NULL,
        fecha DATE NOT NULL,
        hora TIME NOT NULL,
        estado VARCHAR(20) NOT NULL DEFAULT 'pendiente',
        creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    $pdo->exec("CREATE TABLE IF NOT EXISTS cotizaciones (
        id INT AUTO_INCREMENT PRIMARY KEY,
        usuario_id INT NOT NULL,
        vehiculo VARCHAR(120) NOT NULL,
        servicio VARCHAR(80) NOT NULL,
        precio DECIMAL(10,2) NOT NULL DEFAULT 0,
        estado VARCHAR(20) NOT NULL DEFAULT 'pendiente',
        creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    /* SEGURIDAD: de una tarjeta bancaria SOLO se guardan los últimos
       4 dígitos. Nunca se almacena el número completo ni el CVV. */
    $pdo->exec("CREATE TABLE IF NOT EXISTS pagos (
        id INT AUTO_INCREMENT PRIMARY KEY,
        usuario_id INT NOT NULL,
        metodo VARCHAR(20) NOT NULL,
        detalle VARCHAR(120) NOT NULL DEFAULT '',
        monto DECIMAL(10,2) NOT NULL DEFAULT 0,
        estado VARCHAR(20) NOT NULL DEFAULT 'confirmado',
        creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    /* 2.1) Si la base de datos ya existía de antes (sin las columnas de
       sesión única), se agregan aquí. El try/catch evita error si ya
       existen — así conexion.php sigue siendo seguro de ejecutar siempre. */
    $columnasSesion = [
        "usuarios"       => "ALTER TABLE usuarios ADD COLUMN sesion_activa TINYINT(1) NOT NULL DEFAULT 0, ADD COLUMN sesion_en TIMESTAMP NULL DEFAULT NULL",
        "administradores"=> "ALTER TABLE administradores ADD COLUMN sesion_activa TINYINT(1) NOT NULL DEFAULT 0, ADD COLUMN sesion_en TIMESTAMP NULL DEFAULT NULL",
    ];
    foreach ($columnasSesion as $sql) {
        try { $pdo->exec($sql); } catch (PDOException $e) { /* la columna ya existe: se ignora */ }
    }

    // 3) Administrador por defecto (usuario: admin / contraseña: admin123)
    //    La contraseña se guarda HASHEADA con password_hash (bcrypt).
    $hayAdmin = $pdo->query("SELECT COUNT(*) AS n FROM administradores")->fetch();
    if ((int)$hayAdmin['n'] === 0) {
        $stmt = $pdo->prepare("INSERT INTO administradores (usuario, password_hash) VALUES (?, ?)");
        $stmt->execute(['admin', password_hash('admin123', PASSWORD_DEFAULT)]);
    }

} catch (PDOException $error) {
    // Nunca mostrar $error->getMessage() al usuario final: puede revelar
    // datos internos del servidor. Se registra en el log y se responde genérico.
    error_log("Error de conexión BD: " . $error->getMessage());
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(["ok" => false, "mensaje" => "No se pudo conectar a la base de datos."]);
    exit;
}
?>

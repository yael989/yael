/* ============================================================
   TALLER MECÁNICO EN LÍNEA — script.js
   ------------------------------------------------------------
   Toda la lógica del sitio. Se conecta a la base de datos MySQL
   a través de api.php (consultas preparadas = sin inyección SQL).

   MODO DOBLE:
   - Con servidor (XAMPP: http://localhost/Taller/...): usa la
     base de datos real.
   - Sin servidor (abrir el .html con doble clic): usa un modo
     local de demostración con localStorage para que el sitio
     siga funcionando.
   ============================================================ */

"use strict";

/* ---------- estado global ---------- */
var API_URL = "api.php";
var modoBD = false; // true cuando api.php responde (hay servidor + MySQL)

/* Catálogo de servicios con precio de referencia (mismo que catalogo.html) */
var SERVICIOS = [
  { nombre: "Frenos",                   precio: 1200 },
  { nombre: "Motor",                    precio: 3500 },
  { nombre: "Cambio de Aceite",         precio: 650  },
  { nombre: "Suspensión",               precio: 2100 },
  { nombre: "Batería",                  precio: 1450 },
  { nombre: "Diagnóstico Computarizado",precio: 500  }
];

/* ============================================================
   UTILIDADES
   ============================================================ */

/* Escapa HTML antes de pintar datos del usuario en la página.
   Evita ataques XSS (inyección de etiquetas/scripts). */
function esc(t) {
  return String(t == null ? "" : t)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function $(id) { return document.getElementById(id); }

function usuarioActual() {
  try { return JSON.parse(localStorage.getItem("usuarioActual")); }
  catch (e) { return null; }
}

function guardarSesion(usuario) {
  localStorage.setItem("sesionActiva", "true");
  localStorage.setItem("usuarioActual", JSON.stringify(usuario));
}

function mostrarAlerta(id, mensaje, tipo) {
  var caja = $(id);
  if (!caja) return;
  caja.textContent = mensaje;
  caja.className = "alert show " + (tipo || "success");
}

function ocultarAlerta(id) {
  var caja = $(id);
  if (caja) caja.className = "alert";
}

function marcarError(idCampo, mostrar) {
  var err = $(idCampo + "-error");
  if (err) err.className = mostrar ? "field-error show" : "field-error";
  var campo = $(idCampo);
  if (campo) campo.style.borderColor = mostrar ? "var(--danger)" : "";
}

function dinero(n) {
  return "$" + Number(n || 0).toLocaleString("es-MX", { minimumFractionDigits: 2 }) + " MXN";
}

/* ---------- llamadas al API (base de datos) ---------- */
function api(accion, datos) {
  return fetch(API_URL + "?accion=" + encodeURIComponent(accion), {
    method: datos ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: datos ? JSON.stringify(datos) : undefined
  }).then(function (r) { return r.json(); });
}

/* Detecta si hay servidor PHP disponible */
function detectarBD() {
  if (location.protocol !== "http:" && location.protocol !== "https:") {
    return Promise.resolve(false); // abierto como archivo → modo local
  }
  return api("ping")
    .then(function (r) { return !!(r && r.ok); })
    .catch(function () { return false; });
}

/* ---------- almacenamiento local (modo demostración sin servidor) ---------- */
function lsLeer(clave)  { try { return JSON.parse(localStorage.getItem(clave)) || []; } catch (e) { return []; } }
function lsGuardar(clave, lista) { localStorage.setItem(clave, JSON.stringify(lista)); }

/* ============================================================
   ELEMENTOS COMUNES A TODAS LAS PÁGINAS
   ============================================================ */
function iniciarComunes() {
  var header = document.querySelector(".site-header");
  if (header) {
    // Botón de accesibilidad (modo daltonismo)
    var btnA11y = document.createElement("button");
    btnA11y.type = "button";
    btnA11y.className = "a11y-toggle" + (localStorage.getItem("daltonismo") === "true" ? " active" : "");
    btnA11y.textContent = "👁 Modo daltonismo";
    btnA11y.addEventListener("click", function () {
      var activo = document.documentElement.classList.toggle("daltonismo");
      localStorage.setItem("daltonismo", activo ? "true" : "false");
      btnA11y.classList.toggle("active", activo);
    });
    header.appendChild(btnA11y);

    // Botón cerrar sesión (solo si hay sesión)
    if (localStorage.getItem("sesionActiva") === "true") {
      var btnSalir = document.createElement("button");
      btnSalir.type = "button";
      btnSalir.className = "a11y-toggle";
      btnSalir.style.marginLeft = "8px";
      btnSalir.textContent = "Cerrar sesión";
      btnSalir.addEventListener("click", function () {
        if (modoBD) { api("logout", { accion: "logout" }); }
        localStorage.removeItem("sesionActiva");
        localStorage.removeItem("usuarioActual");
        location.href = "registro.html";
      });
      header.appendChild(btnSalir);
    }
  }

  /* Sesión única: mientras la persona siga usando el sitio, se avisa
     periódicamente al servidor para que la sesión siga marcada como
     "en uso" y así se bloquee un segundo inicio de sesión con la misma
     cuenta desde otro navegador o dispositivo. Si la pestaña se cierra
     sin cerrar sesión, la marca caduca sola pasados unos minutos. */
  if (modoBD && localStorage.getItem("sesionActiva") === "true") {
    setInterval(function () { api("actividad", { accion: "actividad" }); }, 3 * 60 * 1000);
  }

  // Si una imagen del catálogo/servicios no existe en la carpeta,
  // se sustituye por un marcador visual para que no se vea "rota".
  var marcador = "data:image/svg+xml;utf8," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="220">' +
    '<rect width="400" height="220" fill="#1B2340"/>' +
    '<text x="200" y="105" font-size="52" text-anchor="middle">🔧</text>' +
    '<text x="200" y="150" font-size="16" fill="#EEF1F8" text-anchor="middle" font-family="sans-serif">Taller en Línea</text></svg>'
  );
  document.querySelectorAll(".item-card img").forEach(function (img) {
    img.onerror = function () { this.onerror = null; this.src = marcador; };
    if (img.complete && img.naturalWidth === 0) { img.src = marcador; }
  });

  // El enlace "Admin" solo se muestra a administradores
  var u = usuarioActual();
  var enlaces = document.querySelectorAll('.main-nav a[href="administrador.html"]');
  for (var i = 0; i < enlaces.length; i++) {
    if (!u || u.rol !== "admin") enlaces[i].style.display = "none";
  }
}

/* ============================================================
   PÁGINA: registro.html  (registro / login / acceso admin)
   ============================================================ */
function iniciarRegistro() {
  var formRegistro = $("form-registro");
  if (!formRegistro) return;

  var modoLogin = false; // false = registrarme, true = iniciar sesión

  /* --- pestañas Cliente / Administrador --- */
  $("tab-cliente").addEventListener("click", function () {
    $("tab-cliente").classList.add("active");
    $("tab-admin").classList.remove("active");
    $("panel-cliente").style.display = "";
    $("panel-admin").style.display = "none";
  });
  $("tab-admin").addEventListener("click", function () {
    $("tab-admin").classList.add("active");
    $("tab-cliente").classList.remove("active");
    $("panel-admin").style.display = "";
    $("panel-cliente").style.display = "none";
  });

  /* --- sub-pestañas Registrarme / Iniciar sesión --- */
  function pintarModo() {
    $("subtab-registrar").classList.toggle("active", !modoLogin);
    $("subtab-login").classList.toggle("active", modoLogin);
    $("campo-nombre").style.display = modoLogin ? "none" : "";
    $("campo-telefono").style.display = modoLogin ? "none" : "";
    $("reg-confirm-wrap").style.display = modoLogin ? "none" : "";
    $("reg-submit-btn").textContent = modoLogin ? "Iniciar sesión" : "Registrar";
    ocultarAlerta("registro-alert");
  }
  $("subtab-registrar").addEventListener("click", function () { modoLogin = false; pintarModo(); });
  $("subtab-login").addEventListener("click", function () { modoLogin = true; pintarModo(); });

  /* --- pantalla de bienvenida --- */
  function bienvenida(titulo, texto, detalle, destino) {
    $("welcome-titulo").textContent = titulo;
    $("welcome-texto").textContent = texto;
    $("welcome-detalle").textContent = detalle;
    $("welcome-screen").classList.remove("hidden");
    $("welcome-continuar").onclick = function () { location.href = destino; };
  }

  /* --- envío del formulario de cliente --- */
  formRegistro.addEventListener("submit", function (ev) {
    ev.preventDefault();
    ocultarAlerta("registro-alert");

    var nombre   = $("reg-nombre").value.trim();
    var correo   = $("reg-correo").value.trim();
    var telefono = $("reg-telefono").value.replace(/\D/g, "");
    var pass     = $("reg-password").value;
    var confirma = $("reg-password-confirm").value;

    var correoValido = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo);
    var hayError = false;

    if (!modoLogin) {
      marcarError("reg-nombre", nombre === "");          hayError = hayError || nombre === "";
      marcarError("reg-telefono", telefono.length !== 10); hayError = hayError || telefono.length !== 10;
      marcarError("reg-password-confirm", pass !== confirma); hayError = hayError || pass !== confirma;
    }
    marcarError("reg-correo", !correoValido);   hayError = hayError || !correoValido;
    marcarError("reg-password", pass.length < 6); hayError = hayError || pass.length < 6;
    if (hayError) return;

    if (modoBD) {
      /* ---- modo base de datos (seguro, con consultas preparadas) ---- */
      var accion = modoLogin ? "login" : "registro";
      api(accion, { accion: accion, nombre: nombre, correo: correo, telefono: telefono, password: pass })
        .then(function (r) {
          if (!r.ok) { mostrarAlerta("registro-alert", r.mensaje || "Ocurrió un error.", "error"); return; }
          guardarSesion(r.usuario);
          bienvenida(
            modoLogin ? "¡Hola de nuevo!" : "¡Bienvenido!",
            modoLogin ? "Iniciaste sesión correctamente." : "Tu cuenta fue creada y guardada de forma segura.",
            r.usuario.nombre + " · " + correo,
            "servicio.html"
          );
        })
        .catch(function () { mostrarAlerta("registro-alert", "No se pudo conectar con el servidor.", "error"); });
    } else {
      /* ---- modo local de demostración (sin servidor) ---- */
      var usuarios = lsLeer("usuarios");
      if (modoLogin) {
        var u = usuarios.find(function (x) { return x.correo === correo && x.password === pass; });
        if (!u) { mostrarAlerta("registro-alert", "Correo o contraseña incorrectos.", "error"); return; }
        guardarSesion({ nombre: u.nombre, correo: u.correo, rol: "cliente" });
        bienvenida("¡Hola de nuevo!", "Iniciaste sesión correctamente.", u.nombre + " · " + correo, "servicio.html");
      } else {
        if (usuarios.some(function (x) { return x.correo === correo; })) {
          mostrarAlerta("registro-alert", "Ese correo ya está registrado. Inicia sesión.", "error"); return;
        }
        usuarios.push({ nombre: nombre, correo: correo, telefono: telefono, password: pass });
        lsGuardar("usuarios", usuarios);
        guardarSesion({ nombre: nombre, correo: correo, rol: "cliente" });
        bienvenida("¡Bienvenido!", "Tu cuenta está lista.", nombre + " · " + correo, "servicio.html");
      }
    }
  });

  /* --- acceso de administrador --- */
  $("form-admin-login").addEventListener("submit", function (ev) {
    ev.preventDefault();
    ocultarAlerta("admin-login-alert");
    var usuario = $("admin-usuario").value.trim();
    var pass    = $("admin-password").value;

    if (modoBD) {
      api("login_admin", { accion: "login_admin", usuario: usuario, password: pass })
        .then(function (r) {
          if (!r.ok) { mostrarAlerta("admin-login-alert", r.mensaje || "Acceso denegado.", "error"); return; }
          guardarSesion({ nombre: r.usuario.nombre, rol: "admin" });
          location.href = "administrador.html";
        })
        .catch(function () { mostrarAlerta("admin-login-alert", "No se pudo conectar con el servidor.", "error"); });
    } else {
      // Credenciales de demostración del modo local
      if (usuario === "admin" && pass === "admin123") {
        guardarSesion({ nombre: "admin", rol: "admin" });
        location.href = "administrador.html";
      } else {
        mostrarAlerta("admin-login-alert", "Usuario o contraseña de administrador incorrectos.", "error");
      }
    }
  });
}

/* ============================================================
   PÁGINA: citas.html
   ============================================================ */
function iniciarCitas() {
  var form = $("form-citas");
  if (!form) return;

  // No permitir fechas pasadas
  var hoy = new Date().toISOString().slice(0, 10);
  $("cita-fecha").min = hoy;

  function pintar(lista) {
    var cuerpo = $("citas-lista");
    if (!lista.length) {
      cuerpo.innerHTML = '<tr><td colspan="4" style="text-align:center; color:var(--steel);">Aún no tienes citas agendadas.</td></tr>';
      return;
    }
    cuerpo.innerHTML = lista.map(function (c) {
      var badge = c.estado === "confirmada" ? "confirmada" : "pendiente";
      return "<tr><td>" + esc(c.vehiculo) + "</td><td>" + esc(c.servicio) + "</td><td>" +
             esc(c.fecha) + " " + esc(String(c.hora).slice(0, 5)) +
             '</td><td><span class="badge ' + badge + '">' + esc(c.estado) + "</span></td></tr>";
    }).join("");
  }

  function cargar() {
    if (modoBD) {
      api("mis_citas").then(function (r) { if (r.ok) pintar(r.datos); });
    } else {
      var u = usuarioActual() || {};
      pintar(lsLeer("citas").filter(function (c) { return c.correo === u.correo; }));
    }
  }

  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    ocultarAlerta("citas-alert");
    var vehiculo = $("cita-vehiculo").value.trim();
    var servicio = $("cita-servicio").value;
    var fecha    = $("cita-fecha").value;
    var hora     = $("cita-hora").value;

    if (!vehiculo || !servicio || !fecha || !hora) {
      mostrarAlerta("citas-alert", "Completa todos los campos para agendar tu cita.", "error"); return;
    }
    if (fecha < hoy) {
      mostrarAlerta("citas-alert", "La fecha no puede ser anterior a hoy.", "error"); return;
    }

    function listo() {
      mostrarAlerta("citas-alert", "✅ Tu cita fue agendada correctamente.", "success");
      form.reset();
      cargar();
    }

    if (modoBD) {
      api("crear_cita", { accion: "crear_cita", vehiculo: vehiculo, servicio: servicio, fecha: fecha, hora: hora })
        .then(function (r) {
          if (r.ok) listo();
          else mostrarAlerta("citas-alert", r.mensaje || "No se pudo agendar.", "error");
        })
        .catch(function () { mostrarAlerta("citas-alert", "No se pudo conectar con el servidor.", "error"); });
    } else {
      var u = usuarioActual() || {};
      var citas = lsLeer("citas");
      citas.push({ correo: u.correo, vehiculo: vehiculo, servicio: servicio, fecha: fecha, hora: hora, estado: "pendiente" });
      lsGuardar("citas", citas);
      listo();
    }
  });

  cargar();
}

/* ============================================================
   PÁGINA: cotizaciones.html
   ============================================================ */
function iniciarCotizaciones() {
  var form = $("form-cotizaciones");
  if (!form) return;

  // Llenar el selector con el catálogo de servicios
  var select = $("cot-servicio");
  SERVICIOS.forEach(function (s) {
    var op = document.createElement("option");
    op.value = s.nombre;
    op.textContent = s.nombre + " — desde " + dinero(s.precio);
    select.appendChild(op);
  });

  // Mostrar precio estimado al elegir servicio
  select.addEventListener("change", function () {
    var s = SERVICIOS.find(function (x) { return x.nombre === select.value; });
    var caja = $("cot-precio-box");
    if (s) {
      caja.style.display = "";
      caja.textContent = "Precio estimado: " + dinero(s.precio) + " (sujeto a revisión del taller)";
    } else {
      caja.style.display = "none";
    }
  });

  function pintar(lista) {
    var cuerpo = $("cotizaciones-lista");
    if (!lista.length) {
      cuerpo.innerHTML = '<tr><td colspan="4" style="text-align:center; color:var(--steel);">Aún no has solicitado cotizaciones.</td></tr>';
      return;
    }
    cuerpo.innerHTML = lista.map(function (q) {
      var badge = q.estado === "confirmada" ? "confirmada" : "pendiente";
      return "<tr><td>" + esc(q.vehiculo) + "</td><td>" + esc(q.servicio) + "</td><td>" +
             dinero(q.precio) + '</td><td><span class="badge ' + badge + '">' + esc(q.estado) + "</span></td></tr>";
    }).join("");
  }

  function cargar() {
    if (modoBD) {
      api("mis_cotizaciones").then(function (r) { if (r.ok) pintar(r.datos); });
    } else {
      var u = usuarioActual() || {};
      pintar(lsLeer("cotizaciones").filter(function (q) { return q.correo === u.correo; }));
    }
  }

  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    ocultarAlerta("cotizaciones-alert");
    var vehiculo = $("cot-vehiculo").value.trim();
    var servicio = select.value;

    marcarError("cot-vehiculo", vehiculo === "");
    marcarError("cot-servicio", servicio === "");
    if (!vehiculo || !servicio) return;

    var s = SERVICIOS.find(function (x) { return x.nombre === servicio; });
    var precio = s ? s.precio : 0;

    function listo() {
      mostrarAlerta("cotizaciones-alert", "✅ Cotización solicitada. El taller la revisará pronto.", "success");
      form.reset();
      $("cot-precio-box").style.display = "none";
      cargar();
    }

    if (modoBD) {
      api("crear_cotizacion", { accion: "crear_cotizacion", vehiculo: vehiculo, servicio: servicio, precio: precio })
        .then(function (r) {
          if (r.ok) listo();
          else mostrarAlerta("cotizaciones-alert", r.mensaje || "No se pudo registrar.", "error");
        })
        .catch(function () { mostrarAlerta("cotizaciones-alert", "No se pudo conectar con el servidor.", "error"); });
    } else {
      var u = usuarioActual() || {};
      var lista = lsLeer("cotizaciones");
      lista.push({ correo: u.correo, vehiculo: vehiculo, servicio: servicio, precio: precio, estado: "pendiente" });
      lsGuardar("cotizaciones", lista);
      listo();
    }
  });

  cargar();
}

/* ============================================================
   PÁGINA: pago.html
   ============================================================ */
function iniciarPago() {
  var form = $("form-pago");
  if (!form) return;

  var metodo = "";
  var monto = 0;

  // Total a pagar = suma de cotizaciones pendientes del usuario
  function cargarResumen(lista) {
    var pendientes = lista.filter(function (q) { return q.estado === "pendiente"; });
    monto = pendientes.reduce(function (t, q) { return t + Number(q.precio || 0); }, 0);
    if (pendientes.length) {
      $("resumen-pedido").style.display = "";
      $("resumen-pedido-lista").innerHTML = pendientes.map(function (q) {
        return '<div class="cart-item"><div class="cart-item-info">' + esc(q.servicio) +
               "<span>" + esc(q.vehiculo) + "</span></div><strong>" + dinero(q.precio) + "</strong></div>";
      }).join("");
      $("resumen-pedido-total").textContent = "Total: " + dinero(monto);
    }
  }
  if (modoBD) {
    api("mis_cotizaciones").then(function (r) { if (r.ok) cargarResumen(r.datos); });
  } else {
    var u = usuarioActual() || {};
    cargarResumen(lsLeer("cotizaciones").filter(function (q) { return q.correo === u.correo; }));
  }

  // Selección del método de pago
  var opciones = document.querySelectorAll(".pay-option");
  opciones.forEach(function (op) {
    op.addEventListener("click", function () {
      opciones.forEach(function (o) { o.classList.remove("selected"); });
      op.classList.add("selected");
      metodo = op.getAttribute("data-metodo");
      $("campos-tarjeta").style.display       = metodo === "tarjeta" ? "" : "none";
      $("campos-transferencia").style.display = metodo === "transferencia" ? "" : "none";
      $("campos-efectivo").style.display      = metodo === "efectivo" ? "" : "none";
      ocultarAlerta("pago-alert");
    });
  });

  // Formatear número de tarjeta en bloques de 4
  $("pago-numero").addEventListener("input", function () {
    var v = this.value.replace(/\D/g, "").slice(0, 16);
    this.value = v.replace(/(\d{4})(?=\d)/g, "$1 ");
  });
  $("pago-vencimiento").addEventListener("input", function () {
    var v = this.value.replace(/\D/g, "").slice(0, 4);
    this.value = v.length > 2 ? v.slice(0, 2) + "/" + v.slice(2) : v;
  });

  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    ocultarAlerta("pago-alert");

    if (!metodo) {
      mostrarAlerta("pago-alert", "Selecciona primero un método de pago.", "error"); return;
    }

    var detalle = "Pago en efectivo en el taller";
    var hayError = false;

    if (metodo === "tarjeta") {
      var titular = $("pago-titular").value.trim();
      var numero  = $("pago-numero").value.replace(/\D/g, "");
      var venc    = $("pago-vencimiento").value;
      var cvv     = $("pago-cvv").value.replace(/\D/g, "");
      var vencOk  = /^(0[1-9]|1[0-2])\/\d{2}$/.test(venc);

      marcarError("pago-titular", titular === "");        hayError = hayError || titular === "";
      marcarError("pago-numero", numero.length !== 16);   hayError = hayError || numero.length !== 16;
      marcarError("pago-vencimiento", !vencOk);           hayError = hayError || !vencOk;
      marcarError("pago-cvv", cvv.length < 3);            hayError = hayError || cvv.length < 3;
      if (hayError) return;

      /* SEGURIDAD: solo se envían/guardan los últimos 4 dígitos.
         El número completo y el CVV nunca salen de esta página. */
      detalle = "Tarjeta terminación " + numero.slice(-4);
    }

    if (metodo === "transferencia") {
      var ref = $("pago-referencia").value.trim();
      marcarError("pago-referencia", ref === "");
      if (ref === "") return;
      detalle = "Transferencia, folio " + ref;
    }

    function confirmar() {
      $("pago-form-wrap").style.display = "none";
      $("resumen-pedido").style.display = "none";
      $("pago-confirmacion").style.display = "";
      $("pago-confirmacion-detalle").innerHTML =
        "<p><strong>Método:</strong> " + esc(metodo) + "</p>" +
        "<p><strong>Detalle:</strong> " + esc(detalle) + "</p>" +
        "<p><strong>Monto:</strong> " + dinero(monto) + "</p>" +
        '<p style="color:var(--steel); font-size:0.85rem;">Por tu seguridad, no almacenamos números completos de tarjeta ni códigos CVV.</p>';
    }

    if (modoBD) {
      api("crear_pago", { accion: "crear_pago", metodo: metodo, detalle: detalle, monto: monto })
        .then(function (r) {
          if (r.ok) confirmar();
          else mostrarAlerta("pago-alert", r.mensaje || "No se pudo registrar el pago.", "error");
        })
        .catch(function () { mostrarAlerta("pago-alert", "No se pudo conectar con el servidor.", "error"); });
    } else {
      var u = usuarioActual() || {};
      var pagos = lsLeer("pagos");
      pagos.push({ correo: u.correo, metodo: metodo, detalle: detalle, monto: monto, estado: "confirmado" });
      lsGuardar("pagos", pagos);
      confirmar();
    }
  });
}

/* ============================================================
   PÁGINA: servicio.html  (panel del cliente)
   ============================================================ */
function iniciarServicio() {
  var saludo = $("saludo-usuario");
  if (!saludo) return;
  var u = usuarioActual();
  if (u && u.nombre) {
    saludo.innerHTML = "<h2>Hola, " + esc(u.nombre) + " 👋</h2>" +
      '<p style="color:var(--steel);">Bienvenido a tu panel. Agenda una cita, solicita una cotización o consulta el catálogo.</p>';
  }
}

/* ============================================================
   PÁGINA: administrador.html
   ============================================================ */
function iniciarAdmin() {
  var panel = $("admin-panel");
  if (!panel) return;

  // Campos editables por tabla (deben coincidir con la lista blanca de api.php)
  var CAMPOS_EDITABLES = {
    usuarios: [
      { campo: "nombre", etiqueta: "Nombre", tipo: "text" },
      { campo: "correo", etiqueta: "Correo", tipo: "email" },
      { campo: "telefono", etiqueta: "Teléfono", tipo: "tel" }
    ],
    citas: [
      { campo: "vehiculo", etiqueta: "Vehículo", tipo: "text" },
      { campo: "servicio", etiqueta: "Servicio", tipo: "text" },
      { campo: "fecha", etiqueta: "Fecha", tipo: "date" },
      { campo: "hora", etiqueta: "Hora", tipo: "time" },
      { campo: "estado", etiqueta: "Estado", tipo: "select", opciones: ["pendiente", "confirmada"] }
    ],
    cotizaciones: [
      { campo: "vehiculo", etiqueta: "Vehículo", tipo: "text" },
      { campo: "servicio", etiqueta: "Servicio", tipo: "text" },
      { campo: "precio", etiqueta: "Precio", tipo: "number" },
      { campo: "estado", etiqueta: "Estado", tipo: "select", opciones: ["pendiente", "confirmada"] }
    ],
    pagos: [
      { campo: "metodo", etiqueta: "Método", tipo: "select", opciones: ["tarjeta", "efectivo", "transferencia"] },
      { campo: "detalle", etiqueta: "Detalle", tipo: "text" },
      { campo: "monto", etiqueta: "Monto", tipo: "number" },
      { campo: "estado", etiqueta: "Estado", tipo: "select", opciones: ["pendiente", "confirmado"] }
    ]
  };

  // Guarda las filas de cada tabla tal como se pintaron, para poder
  // precargar el formulario de edición sin volver a pedirlas al servidor.
  var cacheAdmin = {};

  function tabla(columnas, filas, tablaBD) {
    cacheAdmin[tablaBD] = filas;
    if (!filas.length) return '<div class="empty-state">Sin registros por el momento.</div>';
    var html = "<table><thead><tr>";
    columnas.forEach(function (c) { html += "<th>" + esc(c.titulo) + "</th>"; });
    html += "<th>Acciones</th></tr></thead><tbody>";
    filas.forEach(function (f, i) {
      html += "<tr>";
      columnas.forEach(function (c) {
        var v = f[c.campo];
        html += "<td>" + (c.dinero ? dinero(v) : esc(v)) + "</td>";
      });
      var idRef = f.id != null ? f.id : i; // en modo local se usa el índice
      html += '<td><div class="admin-acciones">' +
              '<button class="btn secondary" data-editar-tabla="' + tablaBD +
              '" data-editar-idx="' + i + '">Editar</button>' +
              '<button class="btn danger" data-tabla="' + tablaBD +
              '" data-id="' + idRef + '">Eliminar</button></div></td></tr>';
    });
    return html + "</tbody></table>";
  }

  /* --- modal de edición --- */
  function cerrarEditar() {
    $("modalEditar").classList.add("hidden");
  }

  function abrirEditar(tablaBD, idx) {
    var fila = cacheAdmin[tablaBD] && cacheAdmin[tablaBD][idx];
    var campos = CAMPOS_EDITABLES[tablaBD];
    if (!fila || !campos) return;

    ocultarAlerta("editar-alert");
    var formEditar = $("form-editar");
    formEditar.innerHTML = campos.map(function (c) {
      var valorActual = fila[c.campo] != null ? fila[c.campo] : "";
      var idCampo = "editar-" + c.campo;
      if (c.tipo === "select") {
        var opciones = c.opciones.map(function (op) {
          return '<option value="' + esc(op) + '"' + (op === valorActual ? " selected" : "") + ">" + esc(op) + "</option>";
        }).join("");
        return '<div><label for="' + idCampo + '">' + esc(c.etiqueta) + '</label><select id="' +
               idCampo + '">' + opciones + "</select></div>";
      }
      return '<div><label for="' + idCampo + '">' + esc(c.etiqueta) + '</label><input type="' +
             c.tipo + '" id="' + idCampo + '" value="' + esc(valorActual) + '"></div>';
    }).join("");

    formEditar.onsubmit = function (ev) {
      ev.preventDefault();
      var idRef = fila.id != null ? fila.id : idx;
      var cambios = {};
      campos.forEach(function (c) { cambios[c.campo] = $("editar-" + c.campo).value; });

      if (modoBD) {
        var datos = Object.assign({ accion: "admin_actualizar", tabla: tablaBD, id: idRef }, cambios);
        api("admin_actualizar", datos).then(function (r) {
          if (r.ok) { cerrarEditar(); cargar(); }
          else mostrarAlerta("editar-alert", r.mensaje || "No se pudo guardar el cambio.", "error");
        }).catch(function () {
          mostrarAlerta("editar-alert", "No se pudo conectar con el servidor.", "error");
        });
      } else {
        var lista = lsLeer(tablaBD);
        var registro = lista[idx];
        if (registro) {
          Object.keys(cambios).forEach(function (campo) { registro[campo] = cambios[campo]; });
          lsGuardar(tablaBD, lista);
        }
        cerrarEditar();
        cargar();
      }
    };

    $("modalEditar").classList.remove("hidden");
  }

  var btnCancelarEditar = $("editar-cancelar");
  if (btnCancelarEditar) btnCancelarEditar.addEventListener("click", cerrarEditar);

  function cargar() {
    if (modoBD) {
      api("admin_datos").then(function (r) {
        if (!r.ok) { location.href = "registro.html"; return; }
        $("admin-registros").innerHTML = tabla(
          [{ titulo: "Nombre", campo: "nombre" }, { titulo: "Correo", campo: "correo" },
           { titulo: "Teléfono", campo: "telefono" }], r.usuarios, "usuarios");
        $("admin-citas").innerHTML = tabla(
          [{ titulo: "Cliente", campo: "cliente" }, { titulo: "Vehículo", campo: "vehiculo" },
           { titulo: "Servicio", campo: "servicio" }, { titulo: "Fecha", campo: "fecha" },
           { titulo: "Hora", campo: "hora" }, { titulo: "Estado", campo: "estado" }], r.citas, "citas");
        $("admin-cotizaciones").innerHTML = tabla(
          [{ titulo: "Cliente", campo: "cliente" }, { titulo: "Vehículo", campo: "vehiculo" },
           { titulo: "Servicio", campo: "servicio" }, { titulo: "Precio", campo: "precio", dinero: true },
           { titulo: "Estado", campo: "estado" }], r.cotizaciones, "cotizaciones");
        $("admin-pagos").innerHTML = tabla(
          [{ titulo: "Cliente", campo: "cliente" }, { titulo: "Método", campo: "metodo" },
           { titulo: "Detalle", campo: "detalle" }, { titulo: "Monto", campo: "monto", dinero: true },
           { titulo: "Estado", campo: "estado" }], r.pagos, "pagos");
        activarBotones();
      });
    } else {
      $("admin-registros").innerHTML = tabla(
        [{ titulo: "Nombre", campo: "nombre" }, { titulo: "Correo", campo: "correo" },
         { titulo: "Teléfono", campo: "telefono" }], lsLeer("usuarios"), "usuarios");
      $("admin-citas").innerHTML = tabla(
        [{ titulo: "Cliente", campo: "correo" }, { titulo: "Vehículo", campo: "vehiculo" },
         { titulo: "Servicio", campo: "servicio" }, { titulo: "Fecha", campo: "fecha" },
         { titulo: "Hora", campo: "hora" }, { titulo: "Estado", campo: "estado" }], lsLeer("citas"), "citas");
      $("admin-cotizaciones").innerHTML = tabla(
        [{ titulo: "Cliente", campo: "correo" }, { titulo: "Vehículo", campo: "vehiculo" },
         { titulo: "Servicio", campo: "servicio" }, { titulo: "Precio", campo: "precio", dinero: true },
         { titulo: "Estado", campo: "estado" }], lsLeer("cotizaciones"), "cotizaciones");
      $("admin-pagos").innerHTML = tabla(
        [{ titulo: "Cliente", campo: "correo" }, { titulo: "Método", campo: "metodo" },
         { titulo: "Detalle", campo: "detalle" }, { titulo: "Monto", campo: "monto", dinero: true },
         { titulo: "Estado", campo: "estado" }], lsLeer("pagos"), "pagos");
      activarBotones();
    }
  }

  function activarBotones() {
    panel.querySelectorAll("button[data-tabla]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (!confirm("¿Seguro que deseas eliminar este registro? Esta acción no se puede deshacer.")) return;
        var tablaBD = btn.getAttribute("data-tabla");
        var id = btn.getAttribute("data-id");
        if (modoBD) {
          api("admin_eliminar", { accion: "admin_eliminar", tabla: tablaBD, id: id })
            .then(function (r) { if (r.ok) cargar(); });
        } else {
          var lista = lsLeer(tablaBD);
          lista.splice(Number(id), 1);
          lsGuardar(tablaBD, lista);
          cargar();
        }
      });
    });

    panel.querySelectorAll("button[data-editar-tabla]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var tablaBD = btn.getAttribute("data-editar-tabla");
        var idx = Number(btn.getAttribute("data-editar-idx"));
        abrirEditar(tablaBD, idx);
      });
    });
  }

  cargar();
}

/* ============================================================
   ARRANQUE
   ============================================================ */
document.addEventListener("DOMContentLoaded", function () {
  detectarBD().then(function (hayBD) {
    modoBD = hayBD;
    iniciarComunes();
    iniciarRegistro();
    iniciarCitas();
    iniciarCotizaciones();
    iniciarPago();
    iniciarServicio();
    iniciarAdmin();
  });
});

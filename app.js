  // =====================================================
  //  URL del Apps Script (termina en /exec)
  //  Mientras no la pongas, se muestran las clases de ejemplo de BASE.
  // =====================================================
  const API = "https://script.google.com/macros/s/AKfycbxSyX9kdV0QF7oIuBAJk4jdSbm-7bOXDoNzJ8JkYaJfxz0EC80rBV7Szd0idy_7L_wk/exec";

  const BASE = [
    { titulo: "Introducción a los índices sintéticos", link: "https://drive.google.com/file/d/1hcZESbscxM8VJou1umkBVKk8eXv1usQn/view?usp=drive_link", locked: false },
    { titulo: "Velas japonesas y tendencias", link: "", locked: true },
    { titulo: "Boom y Crash en la práctica",  link: "", locked: true },
    { titulo: "Psicotrading",                 link: "", locked: true }
  ];

  window.ITMA_API = API; // lo usan las notificaciones de la app móvil
  const $ = id => document.getElementById(id);
  let clases = [];
  let token = "";          // sesión firmada por el servidor; la contraseña nunca se guarda
  let rol = "";            // "alumno" o "prof" (profesor principal)
  let alumno = null;       // {email, nombre, foto} del alumno que entró
  let adminRol = false;    // el alumno que entró tiene rol de administrador
  let vistaAdmin = false;  // un alumno administrador está viendo el panel
  let modoProf = false;    // el formulario de entrada está en modo "Soy profesor"
  let cambio = null;       // {email, code}: solo en memoria mientras cambia la clave temporal
  let vistos = new Set();  // IDs de las clases que el alumno ya vio
  let modulos = ["Clases"]; // nombres de los módulos (carpetas de Drive)
  let modAreas = [0];       // a qué área pertenece cada módulo
  let areas = ["Clases"];   // nombres de las áreas (pestañas)
  let areaActual = 0;
  let materiales = [];      // PDFs
  try { areaActual = Number(localStorage.getItem("itma_area")) || 0; } catch (e) {}
  // La versión anterior guardaba la contraseña en el navegador: se borra.
  try { localStorage.removeItem("itma_clave"); localStorage.removeItem("itma_alumno"); } catch (e) {}
  try {
    token = localStorage.getItem("itma_token") || "";
    const p = JSON.parse(localStorage.getItem("itma_perfil") || "null");
    if (p) { rol = p.rol || ""; alumno = p.alumno || null; }
  } catch (e) {}

  // ¿Se está viendo la plataforma como profesor o administrador?
  const modoAdmin = () => rol === "prof" || (adminRol && vistaAdmin);
  const esPrincipal = () => rol === "prof";

  // Mismas reglas que el servidor
  function errorClave(c) {
    if (c.length < 12) return "La contraseña debe tener mínimo 12 caracteres.";
    if (c.length > 128) return "La contraseña no puede superar 128 caracteres.";
    if (c !== c.trim()) return "No uses espacios al inicio o al final.";
    if (!/[A-Z]/.test(c) || !/[a-z]/.test(c) || !/[0-9]/.test(c) || !/[^A-Za-z0-9]/.test(c)) {
      return "Incluye mayúscula, minúscula, número y carácter especial.";
    }
    return "";
  }

  function idDeDrive(link) {
    if (!link) return "";
    const m = link.match(/\/d\/([\w-]+)/) || link.match(/[?&]id=([\w-]+)/);
    return m ? m[1] : "";
  }
  const deBase = () => BASE.map(b => ({ titulo: b.titulo, id: idDeDrive(b.link), locked: b.locked, mod: 0 }));
  const hayAPI = () => API.indexOf("http") === 0;

  async function post(body) {
    const r = await fetch(API, { method: "POST", body: JSON.stringify({ ...body, token, vistaAdmin }) });
    const j = await r.json();
    if (j && j.sesion && token) cerrarSesion(j.error); // token vencido o revocado
    return j;
  }

  function guardarSesion() {
    try {
      localStorage.setItem("itma_token", token);
      localStorage.setItem("itma_perfil", JSON.stringify({
        rol, alumno: alumno ? { email: alumno.email, nombre: alumno.nombre } : null
      }));
    } catch (e) {}
  }

  let tOcultar = null;
  function mostrarLogin(msg) {
    clearTimeout(tOcultar);
    const l = $("login");
    l.classList.remove("saliendo");
    l.classList.add("show");
    $("lerr").textContent = msg || "";
    if (msg) {
      const b = document.querySelector(".login-box");
      b.classList.remove("shake"); void b.offsetWidth; b.classList.add("shake");
    }
  }
  function ocultarLogin() {
    const l = $("login");
    if (!l.classList.contains("show") || l.classList.contains("saliendo")) return;
    l.classList.add("saliendo");
    tOcultar = setTimeout(() => l.classList.remove("show", "saliendo"), 450);
  }
  function avatarEl(nombre, foto) {
    const a = document.createElement("span");
    a.className = "avatar";
    if (foto) {
      const i = document.createElement("img");
      i.src = foto;
      i.alt = "";
      a.appendChild(i);
    } else {
      a.textContent = ((nombre || "?").trim().charAt(0) || "?").toUpperCase();
    }
    return a;
  }

  function actualizarQuien() {
    const q = $("quien");
    let nombre = "";
    let conAvatar = false;
    if (rol === "prof") nombre = "Profesor";
    else if (alumno) { nombre = (alumno.nombre || alumno.email) + (vistaAdmin ? " · Admin" : ""); conAvatar = true; }
    q.innerHTML = "";
    if (nombre) {
      if (conAvatar) q.appendChild(avatarEl(alumno.nombre || alumno.email, alumno.foto || ""));
      const t = document.createElement("span");
      t.className = "qn";
      t.textContent = nombre + (modoAdmin() ? "" : "  ✎");
      q.appendChild(t);
    }
    q.disabled = modoAdmin();
    q.style.display = nombre ? "" : "none";
    // Aviso para la app móvil (menú lateral): quién está conectado
    try {
      document.dispatchEvent(new CustomEvent("itma:usuario", { detail: {
        conectado: !!nombre,
        nombre: rol === "prof" ? "Profesor" : (alumno ? (alumno.nombre || alumno.email) : ""),
        email: alumno ? alumno.email : "",
        foto: alumno ? (alumno.foto || "") : ""
      } }));
    } catch (e) {}
  }

  const PANELES = ["panel", "panelAlumnos", "panelActividad", "panelCorreo", "panelSenales"];

  // Formulario de entrada: alumno (correo + contraseña) o profesor (solo clave)
  function modoLogin(prof) {
    modoProf = prof;
    cambio = null;
    $("campoEmail").style.display = prof ? "none" : "";
    $("lcodeLabel").textContent = prof ? "Clave de profesor" : "Contraseña";
    $("lcode").value = "";
    document.querySelector("#login .lhead p").textContent = prof
      ? "Acceso del profesor principal."
      : "Ingresa con el correo con el que te registraron y tu contraseña.";
    $("lprof").textContent = prof ? "Soy alumno" : "Soy profesor";
    $("lform").style.display = "grid";
    $("primerCambio").style.display = "none";
    $("olvido").style.display = "none";
    if (typeof ocultarClaves === "function") ocultarClaves();
    $("olvLink").style.display = prof ? "none" : "";
    document.querySelector("#login .lhead h2").textContent = "Iniciar sesión";
    $("lerr").textContent = "";
    ajustarAdminBtn();
  }

  function cerrarSesion(msg) {
    token = ""; rol = ""; alumno = null; adminRol = false; vistaAdmin = false;
    try { localStorage.removeItem("itma_token"); localStorage.removeItem("itma_perfil"); } catch (e) {}
    clases = [];
    materiales = [];
    vistos = new Set();
    modoLogin(false);
    $("salir").style.display = "none";
    PANELES.forEach(id => $(id).classList.remove("show"));
    inicio();
    actualizarQuien();
    mostrarLogin(msg);
  }

  // Aplica lo que devuelve el servidor al entrar o al recargar
  function aplicarDatos(r) {
    if (r.token) token = r.token;
    rol = r.rol || rol;
    adminRol = !!r.admin;
    if (!adminRol) vistaAdmin = false;
    if (rol === "alumno") {
      alumno = { email: r.email, nombre: r.nombre || "", foto: r.foto || "" };
      vistos = new Set(r.vistos || []);
    } else {
      alumno = null;
      vistos = new Set();
    }
    guardarSesion();
    modulos = (r.modulos && r.modulos.length) ? r.modulos : ["Clases"];
    areas = (r.areas && r.areas.length) ? r.areas : ["Clases"];
    modAreas = r.modAreas || modulos.map(() => 0);
    if (areaActual >= areas.length) areaActual = 0;
    const lista = r.clases || [];
    clases = lista.filter(x => x.tipo !== "pdf")
      .map(x => ({ titulo: x.title, id: x.id, locked: x.locked, mod: x.mod || 0 }));
    materiales = lista.filter(x => x.tipo === "pdf")
      .map(x => ({ titulo: x.title, id: x.id, locked: x.locked, mod: x.mod || 0, tipo: "pdf" }));
    ponerTitulos(clases, "Clase");
    ponerTitulos(materiales, "Material");
    fillModulos();
    $("nota").textContent = "";
    ocultarLogin();
    $("salir").style.display = "inline-block";
    actualizarQuien();
    PANELES.forEach(id => $(id).classList.toggle("show", modoAdmin()));
    if (modoAdmin()) { cargarAlumnos(); cargarCanal(); }
    ajustarAdminBtn();
    dibujar();
  }

  // ---------- Canal de señales de la app móvil: escribir, borrar y mensaje fijado ----------
  async function cargarCanal() {
    try {
      const r = await post({ action: "senales" });
      if (!r || r.error) return;
      $("fjtexto").value = (r.fijado && r.fijado.texto) || "";
      const lista = $("chlista");
      lista.innerHTML = "";
      const ultimos = (r.senales || []).slice(-15).reverse();
      if (!ultimos.length) { lista.textContent = "Todavía no hay mensajes en el canal."; return; }
      const hora = new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
      ultimos.forEach(m => {
        const fila = document.createElement("div");
        fila.className = "al";
        const t = document.createElement("span");
        const quien = m.tipo === "admin" ? (m.autor || "Admin") : "ITMA_Bot";
        const que = m.simbolo ? "⚡ " + m.simbolo + (m.accion ? " · " + m.accion : "") + (m.entrada ? " · " + m.entrada : "") : (m.texto || "");
        t.textContent = hora.format(m.hora) + "  ·  " + quien + ": " + (que.length > 90 ? que.slice(0, 90) + "…" : que);
        fila.appendChild(t);
        const b = document.createElement("button");
        b.className = "btn lockbtn delbtn";
        b.textContent = "Borrar";
        b.onclick = async () => {
          if (!confirm("¿Borrar este mensaje del canal para todos los alumnos?")) return;
          b.disabled = true;
          const x = await post({ action: "senalBorrar", id: m.id });
          if (x.error) { $("chmsg").textContent = x.error; b.disabled = false; return; }
          fila.remove();
        };
        fila.appendChild(b);
        lista.appendChild(fila);
      });
    } catch (e) {}
  }
  $("chenviar").onclick = async () => {
    const texto = $("chtexto").value.trim();
    if (!texto) { $("chmsg").textContent = "Escribe el mensaje."; return; }
    $("chenviar").disabled = true;
    $("chmsg").textContent = "Enviando…";
    try {
      const r = await post({ action: "chatEnviar", texto });
      if (r.error) { $("chmsg").textContent = r.error; return; }
      $("chtexto").value = "";
      const p = r.push;
      $("chmsg").textContent = !p ? "Enviado al canal." : p.error ? "Enviado al canal, pero sin notificación: " + p.error
        : "Enviado al canal y notificado a " + p.enviados + " de " + p.total + " celulares.";
      cargarCanal();
    } catch (e) {
      $("chmsg").textContent = "No se pudo enviar. Revisa tu conexión.";
    } finally {
      $("chenviar").disabled = false;
    }
  };
  $("fjguardar").onclick = async () => {
    const texto = $("fjtexto").value.trim();
    $("fjguardar").disabled = true;
    $("fjmsg").textContent = "Guardando…";
    try {
      const r = await post({ action: "fijadoSet", texto });
      $("fjmsg").textContent = r.error ? r.error : (texto ? "Listo: los alumnos lo verán fijado en el chat de señales." : "Listo: se quitó el mensaje fijado.");
    } catch (e) {
      $("fjmsg").textContent = "No se pudo guardar. Revisa tu conexión.";
    } finally {
      $("fjguardar").disabled = false;
    }
  };

  async function cargar() {
    if (!hayAPI()) {
      clases = deBase();
      modulos = ["Clases"];
      fillModulos();
      $("nota").textContent = "Mostrando clases de ejemplo. Falta conectar con Drive (URL de Apps Script).";
      ocultarLogin();
      dibujar();
      return;
    }
    if (!token) { mostrarLogin(); return; }
    try {
      const r = await post({ action: "datos" });
      if (r.error) { if (!r.sesion) cerrarSesion(r.error); return; }
      aplicarDatos(r);
    } catch (e) {
      $("nota").textContent = "No se pudo conectar. Revisa tu internet y recarga la página.";
      dibujar();
    }
  }

  // ---------- Entrada (alumno o profesor) ----------
  $("lok").onclick = async () => {
    const email = $("lemail").value.trim().toLowerCase();
    const code = $("lcode").value.trim();
    if (modoProf ? !code : (!email || !code)) {
      $("lerr").textContent = modoProf ? "Escribe la clave de profesor." : "Escribe tu correo y tu contraseña.";
      return;
    }
    if (!hayAPI()) { $("lerr").textContent = "Falta conectar la página con el Apps Script (variable API)."; return; }
    $("lok").disabled = true;
    $("lok").classList.add("cargando");
    $("lerr").textContent = "";
    try {
      const r = modoProf ? await post({ action: "profLogin", password: code })
                         : await post({ action: "login", email, code });
      if (r.error) { mostrarLogin(r.error); return; }
      $("lcode").value = "";
      if (r.debeCambiarClave) {
        cambio = { email, code };
        $("lform").style.display = "none";
        $("primerCambio").style.display = "grid";
        document.querySelector("#login .lhead p").textContent = "Por seguridad, crea una nueva contraseña para continuar.";
        $("nuevaClave").focus();
        return;
      }
      if (modoProf) {
        modoProf = false;
        if (location.hash) history.replaceState(null, "", location.pathname + location.search);
      }
      aplicarDatos(r);
    } catch (e) {
      mostrarLogin("No se pudo conectar. Revisa tu internet e inténtalo de nuevo.");
    } finally {
      $("lok").disabled = false;
      $("lok").classList.remove("cargando");
    }
  };
  $("lcode").onkeydown = e => { if (e.key === "Enter") $("lok").click(); };

  // Primer ingreso: reemplaza la contraseña temporal antes de mostrar las clases.
  $("guardarClaveInicial").onclick = async () => {
    const nueva = $("nuevaClave").value;
    const confirmar = $("confirmarClave").value;
    const msg = $("cambioMsg");
    const boton = $("guardarClaveInicial");
    msg.textContent = "";
    const err = errorClave(nueva);
    if (err) { msg.textContent = err; return; }
    if (nueva !== confirmar) { msg.textContent = "Las contraseñas no coinciden."; return; }
    if (!cambio) { modoLogin(false); $("lerr").textContent = "Vuelve a ingresar con tu correo y contraseña temporal."; return; }
    boton.disabled = true;
    boton.textContent = "Guardando...";
    try {
      const r = await post({ action: "cambiarClaveInicial", email: cambio.email, code: cambio.code, nuevaClave: nueva, confirmacion: confirmar });
      if (r.error) { msg.textContent = r.error; return; }
      cambio = null;
      $("nuevaClave").value = "";
      $("confirmarClave").value = "";
      modoLogin(false);
      aplicarDatos(r);
    } catch (e) {
      msg.textContent = "No se pudo actualizar la contraseña. Revisa tu conexión e inténtalo de nuevo.";
    } finally {
      boton.disabled = false;
      boton.textContent = "Guardar contraseña";
    }
  };
  $("confirmarClave").onkeydown = e => { if (e.key === "Enter") $("guardarClaveInicial").click(); };
  $("lemail").onkeydown = e => { if (e.key === "Enter") $("lcode").focus(); };

  // ---------- ¿Olvidaste tu contraseña? (código al correo + contraseña nueva) ----------
  let olvCorreo = "";
  function textoLogin(t) { document.querySelector("#login .lhead p").textContent = t; }
  function pasoOlvido(n) {
    $("olvPaso1").style.display = n === 1 ? "grid" : "none";
    $("olvPaso2").style.display = n === 2 ? "grid" : "none";
  }
  $("olvLink").onclick = () => {
    $("lform").style.display = "none";
    $("primerCambio").style.display = "none";
    $("olvido").style.display = "grid";
    $("lerr").textContent = "";
    $("olvMsg").textContent = "";
    $("olvEmail").value = $("lemail").value.trim();
    pasoOlvido(1);
    document.querySelector("#login .lhead h2").textContent = "Recuperar contraseña";
    textoLogin("Te enviaremos un código a tu correo para que crees una contraseña nueva.");
    $("olvEmail").focus();
  };
  async function pedirCodigo(email, boton) {
    const msg = $("olvMsg");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg.textContent = "Escribe un correo válido."; return; }
    const texto = boton.textContent;
    boton.disabled = true;
    boton.textContent = "Enviando...";
    msg.textContent = "";
    try {
      const r = await post({ action: "recuperarPedir", email });
      if (r.error) { msg.textContent = r.error; return; }
      olvCorreo = email;
      pasoOlvido(2);
      textoLogin("Escribe el código que te llegó a " + email + " y tu nueva contraseña.");
      msg.textContent = r.mensaje || "Te enviamos un código.";
      $("olvCodigo").focus();
    } catch (e) {
      msg.textContent = "No se pudo conectar. Revisa tu internet e inténtalo de nuevo.";
    } finally {
      boton.disabled = false;
      boton.textContent = texto;
    }
  }
  $("olvEnviar").onclick = () => pedirCodigo($("olvEmail").value.trim().toLowerCase(), $("olvEnviar"));
  $("olvEmail").onkeydown = e => { if (e.key === "Enter") $("olvEnviar").click(); };
  $("olvReenviar").onclick = () => pedirCodigo(olvCorreo, $("olvReenviar"));
  $("olvGuardar").onclick = async () => {
    const msg = $("olvMsg");
    const codigo = $("olvCodigo").value.replace(/\D/g, "");
    const nueva = $("olvNueva").value;
    const confirmar = $("olvConfirmar").value;
    msg.textContent = "";
    if (codigo.length !== 6) { msg.textContent = "Escribe el código de 6 números que te llegó al correo."; return; }
    const err = errorClave(nueva);
    if (err) { msg.textContent = err; return; }
    if (nueva !== confirmar) { msg.textContent = "Las contraseñas no coinciden."; return; }
    const boton = $("olvGuardar");
    boton.disabled = true;
    boton.textContent = "Guardando...";
    try {
      const r = await post({ action: "recuperarCambiar", email: olvCorreo, codigo, nuevaClave: nueva, confirmacion: confirmar });
      if (r.error) { msg.textContent = r.error; return; }
      ["olvCodigo", "olvNueva", "olvConfirmar"].forEach(id => { $(id).value = ""; });
      modoLogin(false);
      aplicarDatos(r);
    } catch (e) {
      msg.textContent = "No se pudo cambiar la contraseña. Revisa tu conexión e inténtalo de nuevo.";
    } finally {
      boton.disabled = false;
      boton.textContent = "Cambiar contraseña y entrar";
    }
  };
  $("olvConfirmar").onkeydown = e => { if (e.key === "Enter") $("olvGuardar").click(); };
  $("olvVolver").onclick = () => { modoLogin(false); };
  $("salir").onclick = () => { cerrarSesion(""); };
  $("lver").onclick = () => {
    const i = $("lcode");
    const ver = i.type === "password";
    i.type = ver ? "text" : "password";
    $("lver").textContent = ver ? "🙈" : "👁";
  };
  $("lprof").onclick = () => { modoLogin(!modoProf); };

  // Botón 👁 para mostrar u ocultar la contraseña en todos los campos de contraseña
  document.querySelectorAll('input[type="password"]').forEach(inp => {
    if (inp.id === "lcode" || inp.parentElement.classList.contains("pw")) return;
    const w = document.createElement("div");
    w.className = "pw";
    inp.parentNode.insertBefore(w, inp);
    w.appendChild(inp);
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ojo";
    b.textContent = "👁";
    b.setAttribute("aria-label", "Mostrar la contraseña");
    b.onclick = e => {
      e.preventDefault();
      const ver = inp.type === "password";
      inp.type = ver ? "text" : "password";
      b.textContent = ver ? "🙈" : "👁";
      b.setAttribute("aria-label", ver ? "Ocultar la contraseña" : "Mostrar la contraseña");
    };
    w.appendChild(b);
  });
  // Vuelve a ocultar todas las contraseñas (al cambiar de formulario o cerrar el perfil)
  function ocultarClaves() {
    document.querySelectorAll(".pw input").forEach(i => { i.type = "password"; });
    document.querySelectorAll(".pw button").forEach(b => { b.textContent = "👁"; b.setAttribute("aria-label", "Mostrar la contraseña"); });
  }

  // Quita la extensión y los nombres automáticos (video1092702176.mp4, IMG_2031.MOV…)
  function tituloLimpio(t) {
    const s = String(t || "")
      .replace(/\.(mp4|mov|m4v|mkv|webm|avi|3gp|pdf)$/i, "")
      .replace(/_+/g, " ").replace(/\s{2,}/g, " ").trim();
    const automatico = /^(video|vid|img|mov|pxl|vlc|screen ?recording|grabaci[oó]n|whatsapp video)?[\s._-]*[\d\s._-]+$/i;
    return automatico.test(s) ? "" : s;
  }
  function ponerTitulos(lista, base) {
    const n = {};
    lista.forEach(c => {
      n[c.mod] = (n[c.mod] || 0) + 1;
      c.titulo = tituloLimpio(c.titulo) || (base + " " + n[c.mod]);
    });
  }

  function miniatura(c) {
    const t = document.createElement("div");
    t.className = "thumb";
    const puedeVer = c.id && (!c.locked || modoAdmin());
    if (puedeVer) {
      const img = document.createElement("img");
      img.alt = ""; img.loading = "lazy";
      img.src = `https://drive.google.com/thumbnail?id=${c.id}&sz=w640`;
      img.onerror = () => img.remove();
      t.appendChild(img);
    }
    const b = document.createElement("div");
    b.className = "badge";
    b.textContent = c.locked ? "🔒" : "▶";
    t.appendChild(b);
    if (c.id && vistos.has(c.id) && !modoAdmin()) {
      const v = document.createElement("div");
      v.className = "visto";
      v.textContent = "✓";
      v.title = "Clase vista";
      t.appendChild(v);
    }
    return t;
  }

  // Número de la clase dentro de su módulo
  function num(i) {
    let n = 0;
    for (let k = 0; k <= i; k++) if (clases[k].mod === clases[i].mod) n++;
    return n;
  }

  function fillModulos() {
    const s = $("pmod");
    const actual = s.value;
    s.innerHTML = "";
    modulos.forEach((m, k) => {
      const o = document.createElement("option");
      o.value = k;
      o.textContent = (areas.length > 1 && modAreas[k] !== undefined ? areas[modAreas[k]] + " · " : "") + m;
      s.appendChild(o);
    });
    if (actual) s.value = actual;
    s.style.display = modulos.length > 1 ? "" : "none";
  }

  function dibujarTabs() {
    const t = $("tabs");
    t.innerHTML = "";
    if (areas.length < 2 || $("q").value.trim()) { t.style.display = "none"; return; }
    t.style.display = "";
    areas.forEach((n, k) => {
      const b = document.createElement("button");
      b.className = "tab" + (k === areaActual ? " activa" : "");
      b.textContent = n;
      b.onclick = () => {
        areaActual = k;
        try { localStorage.setItem("itma_area", String(k)); } catch (e) {}
        dibujar();
      };
      t.appendChild(b);
    });
  }

  // Botones Bloquear / Eliminar (solo profesor)
  function botonesAdmin(c, parent) {
    const b = document.createElement("button");
    b.className = "btn lockbtn";
    b.textContent = c.locked ? "Desbloquear" : "Bloquear";
    b.onclick = async e => {
      e.stopPropagation();
      const avisar = c.locked && c.tipo !== "pdf" && confirm("¿Avisar por correo a todos los alumnos que esta clase ya está disponible?");
      b.disabled = true;
      const r = await post({ action: "lock", id: c.id, locked: !c.locked, avisar });
      if (r.aviso) alert("Aviso enviado a " + r.aviso.enviados + " de " + r.aviso.total + " alumnos.");
      cargar();
    };
    parent.appendChild(b);
    const del = document.createElement("button");
    del.className = "btn lockbtn delbtn";
    del.textContent = "Eliminar";
    del.onclick = async e => {
      e.stopPropagation();
      if (!confirm("¿Eliminar «" + c.titulo + "»?\n\nSe enviará a la papelera de tu Drive y podrás recuperarla durante 30 días.")) return;
      del.disabled = true;
      const r = await post({ action: "borrar", id: c.id });
      if (r.error) { alert(r.error); del.disabled = false; return; }
      cargar();
    };
    parent.appendChild(del);
  }

  function tarjetaClase(c, i) {
    const card = document.createElement("div");
    card.className = "card";
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    card.appendChild(miniatura(c));
    const info = document.createElement("div");
    info.className = "info";
    info.innerHTML = "<h3></h3><p></p>";
    info.querySelector("h3").textContent = c.titulo;
    info.querySelector("p").textContent = "Clase " + num(i);
    if (modoAdmin()) botonesAdmin(c, info);
    card.appendChild(info);
    card.onclick = () => ver(i);
    card.onkeydown = e => { if (e.key === "Enter") ver(i); };
    return card;
  }

  // "5 de 12 clases · 42%" con una barra (solo para alumnos; cuenta las clases disponibles)
  function progresoModulo(k) {
    if (modoAdmin() || !alumno) return null;
    const disp = clases.filter(c => c.mod === k && c.id && !c.locked);
    if (!disp.length) return null;
    const hechas = disp.filter(c => vistos.has(c.id)).length;
    const pct = Math.round(hechas * 100 / disp.length);
    const d = document.createElement("div");
    d.className = "prog";
    d.innerHTML = '<div class="ptxt"></div><div class="pbarra"><div></div></div>';
    d.querySelector(".ptxt").textContent = hechas + " de " + disp.length + " clases · " + pct + "%";
    d.querySelector(".pbarra div").style.width = pct + "%";
    return d;
  }

  function dibujar() {
    const q = $("q").value.trim().toLowerCase();
    const grid = $("grid");
    grid.innerHTML = "";
    dibujarTabs();
    const coincide = x => !q || x.titulo.toLowerCase().includes(q);
    const enArea = k => q || modAreas[k] === areaActual;
    const modsArea = modulos.filter((m, k) => enArea(k)).length;
    let hay = false;
    modulos.forEach((nombre, k) => {
      if (!enArea(k)) return;
      const vids = clases.map((c, i) => ({ c, i })).filter(x => x.c.mod === k && coincide(x.c));
      const pdfs = materiales.filter(p => p.mod === k && coincide(p));
      if (!vids.length && !pdfs.length) return;
      hay = true;
      const w = document.createElement("section");
      w.className = "modulo";
      if (modsArea > 1) {
        const h = document.createElement("h2");
        h.textContent = (q && areas.length > 1 ? areas[modAreas[k]] + " · " : "") + nombre;
        w.appendChild(h);
      }
      if (!q) { const pr = progresoModulo(k); if (pr) w.appendChild(pr); }
      if (vids.length) {
        const g = document.createElement("div");
        g.className = "grid";
        vids.forEach(({ c, i }) => g.appendChild(tarjetaClase(c, i)));
        w.appendChild(g);
      }
      if (pdfs.length) {
        const m = document.createElement("div");
        m.className = "material";
        m.innerHTML = "<h3>📄 Material en PDF</h3>";
        pdfs.forEach(p => {
          const row = document.createElement("div");
          row.className = "pdfrow";
          row.tabIndex = 0;
          const t = document.createElement("span");
          t.textContent = (p.locked ? "🔒 " : "📄 ") + p.titulo;
          row.appendChild(t);
          if (modoAdmin()) {
            const acc = document.createElement("div");
            botonesAdmin(p, acc);
            row.appendChild(acc);
          }
          row.onclick = () => abrirPDF(p);
          row.onkeydown = e => { if (e.key === "Enter") abrirPDF(p); };
          m.appendChild(row);
        });
        w.appendChild(m);
      }
      grid.appendChild(w);
    });
    $("vacio").hidden = hay;
    actualizarContinuar();
  }

  // ---------- Visor de PDF ----------
  function abrirPDF(p) {
    if (p.locked && !modoAdmin()) { alert("Este material está bloqueado por ahora."); return; }
    $("pdftitle").textContent = p.titulo;
    $("pdfframe").src = "https://drive.google.com/file/d/" + p.id + "/preview";
    $("pdfopen").href = "https://drive.google.com/file/d/" + p.id + "/view";
    $("pdfmodal").classList.add("open");
  }
  function cerrarPDF() {
    $("pdfmodal").classList.remove("open");
    $("pdfframe").src = "about:blank";
  }
  $("pdfclose").onclick = cerrarPDF;
  $("pdfmodal").addEventListener("click", e => { if (e.target === $("pdfmodal")) cerrarPDF(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") { cerrarPDF(); document.body.classList.remove("vfull"); } });

  // ---------- Clases vistas / continuar ----------
  function marcarVisto(c) {
    if (modoAdmin() || !alumno || !c.id || c.locked || vistos.has(c.id)) return;
    vistos.add(c.id);
    post({ action: "visto", id: c.id }).catch(() => {});
  }

  function actualizarContinuar() {
    const b = $("continuar");
    if (modoAdmin() || !alumno) { b.hidden = true; return; }
    const enA = c => modAreas[c.mod] === areaActual;
    const disp = clases.filter(c => c.id && !c.locked && enA(c)).length;
    const i = clases.findIndex(c => c.id && !c.locked && enA(c) && !vistos.has(c.id));
    if (!disp) { b.hidden = true; return; }
    b.hidden = false;
    if (i === -1) {
      b.textContent = "✓ Ya viste todas las clases disponibles";
      b.disabled = true;
      b.onclick = null;
      return;
    }
    b.disabled = false;
    b.textContent = (vistos.size ? "▶ Continuar: " : "▶ Empezar: ") + "Clase " + num(i) + (modulos.length > 1 ? " (" + modulos[clases[i].mod] + ")" : "") + " · " + clases[i].titulo;
    b.onclick = () => ver(i);
  }

  function ver(i) {
    const c = clases[i];
    marcarVisto(c);
    cargarPreguntas(c);
    $("home").classList.add("hide");
    $("watch").classList.add("show");
    $("wtitle").textContent = c.titulo;
    const p = $("player");
    const etiqueta = (modulos.length > 1 ? modulos[c.mod] + " · " : "") + "Clase " + num(i);
    $("wsub").textContent = etiqueta;
    if (c.locked && !modoAdmin()) {
      p.innerHTML = '<div class="msg">Esta clase está bloqueada por ahora.</div>';
    } else if (!c.id) {
      p.innerHTML = '<div class="msg">Esta clase aún no tiene video.</div>';
    } else {
      const fr = document.createElement("iframe");
      fr.className = "frame";
      fr.src = "https://drive.google.com/file/d/" + encodeURIComponent(c.id) + "/preview";
      fr.allow = "autoplay; fullscreen";
      fr.allowFullscreen = true;
      fr.title = c.titulo;
      p.innerHTML = "";
      p.appendChild(fr);
      const full = document.createElement("button");
      full.type = "button";
      full.className = "vfull-btn";
      full.setAttribute("aria-label", "Pantalla completa");
      full.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
      full.onclick = pantallaCompleta;
      p.appendChild(full);
      const acc = document.createElement("div");
      acc.className = "vacc";
      const bf = document.createElement("button");
      bf.type = "button";
      bf.className = "btn";
      bf.textContent = "⛶ Pantalla completa";
      bf.onclick = pantallaCompleta;
      const enlace = document.createElement("a");
      enlace.className = "btn";
      enlace.target = "_blank";
      enlace.rel = "noopener";
      enlace.href = "https://drive.google.com/file/d/" + encodeURIComponent(c.id) + "/view";
      enlace.textContent = "¿No carga? Ábrelo en Drive";
      acc.appendChild(bf);
      acc.appendChild(enlace);
      p.appendChild(acc);
    }
    $("side").querySelector("h3").textContent = modulos.length > 1 ? "Más de: " + modulos[c.mod] : "Más clases";
    const list = $("list");
    list.innerHTML = "";
    clases.forEach((o, j) => {
      if (j === i || o.mod !== c.mod) return;
      const it = document.createElement("div");
      it.className = "item";
      it.appendChild(miniatura(o));
      const d = document.createElement("div");
      d.innerHTML = "<h4></h4><p></p>";
      d.querySelector("h4").textContent = o.titulo;
      d.querySelector("p").textContent = "Clase " + num(j);
      it.appendChild(d);
      it.onclick = () => ver(j);
      list.appendChild(it);
    });
    window.scrollTo(0, 0);
  }

  // ---------- Pantalla completa del video (también en la app de Android y en iPhone) ----------
  function enPantallaCompleta() {
    return document.fullscreenElement || document.webkitFullscreenElement || document.body.classList.contains("vfull");
  }
  async function pantallaCompleta() {
    const p = $("player");
    if (enPantallaCompleta()) { salirPantallaCompleta(); return; }
    const pedir = p.requestFullscreen || p.webkitRequestFullscreen;
    if (pedir) {
      try {
        await pedir.call(p);
        try { await screen.orientation.lock("landscape"); } catch (e) {}
        return;
      } catch (e) {}
    }
    // iPhone no deja poner un bloque en pantalla completa: lo simulamos ocupando toda la pantalla
    document.body.classList.add("vfull");
  }
  function salirPantallaCompleta() {
    document.body.classList.remove("vfull");
    const salir = document.exitFullscreen || document.webkitExitFullscreen;
    if ((document.fullscreenElement || document.webkitFullscreenElement) && salir) {
      const r = salir.call(document);
      if (r && r.catch) r.catch(() => {});
    }
    try { screen.orientation.unlock(); } catch (e) {}
  }
  ["fullscreenchange", "webkitfullscreenchange"].forEach(ev => document.addEventListener(ev, () => {
    if (!document.fullscreenElement && !document.webkitFullscreenElement) { try { screen.orientation.unlock(); } catch (e) {} }
  }));

  function inicio() {
    salirPantallaCompleta();
    dibujar();
    $("player").innerHTML = "";
    $("watch").classList.remove("show");
    $("home").classList.remove("hide");
  }
  $("back").onclick = inicio;
  $("q").oninput = () => { inicio(); dibujar(); };

  // ---------- Alumno administrador: cambia entre vista de alumno y panel ----------
  $("admin").onclick = () => {
    if (window.ITMA_MOBILE_APP || !adminRol || rol !== "alumno") return;
    vistaAdmin = !vistaAdmin;
    inicio();
    cargar();
  };

  // ---------- Alumnos (solo profesor) ----------
  let alumnosCache = [];

  async function cargarAlumnos() {
    const r = await post({ action: "alumnoList" });
    const box = $("alista");
    box.innerHTML = "";
    if (r.error) { $("amsg").textContent = r.error; return; }
    alumnosCache = r;
    const dl = $("clista");
    dl.innerHTML = "";
    r.forEach(a => {
      const o = document.createElement("option");
      o.value = a.email;
      if (a.nombre) o.label = a.nombre;
      dl.appendChild(o);
    });
    if (!r.length) { box.innerHTML = '<p class="hint" style="color:var(--muted);margin-top:10px">Aún no hay alumnos registrados.</p>'; return; }
    r.forEach(a => {
      const wrap = document.createElement("div");
      wrap.className = "alw";
      const row = document.createElement("div");
      row.className = "al";
      const t = document.createElement("span");
      t.textContent = (a.nombre ? a.nombre + "  ·  " : "") + a.email;
      if (a.pendiente) {
        const tp = document.createElement("span");
        tp.className = "tagadm tagpend";
        tp.textContent = "CLAVE TEMPORAL";
        tp.title = "Todavía no ha creado su contraseña personal";
        t.appendChild(tp);
      }
      if (a.admin) {
        const tg = document.createElement("span");
        tg.className = "tagadm";
        tg.textContent = "ADMIN";
        t.appendChild(tg);
      }
      const acc = document.createElement("div");
      acc.className = "acc2";
      const ed = document.createElement("button");
      ed.className = "btn small";
      ed.textContent = "Editar";
      const b = document.createElement("button");
      b.className = "btn small";
      b.textContent = "Quitar";
      b.onclick = async () => {
        if (!confirm("¿Quitar a " + a.email + "?")) return;
        await post({ action: "alumnoDel", email: a.email });
        cargarAlumnos();
      };
      const form = formEditar(a);
      ed.onclick = () => { form.hidden = !form.hidden; };
      acc.appendChild(ed);
      // Restablecer: genera una clave temporal nueva y se la envía por correo
      if (esPrincipal() || !a.admin) {
        const rs = document.createElement("button");
        rs.className = "btn small";
        rs.textContent = "Restablecer clave";
        rs.onclick = async () => {
          if (!confirm("¿Restablecer la contraseña de " + a.email + "?\n\nSe le enviará por correo una contraseña temporal nueva y la actual dejará de funcionar.")) return;
          rs.disabled = true;
          const r = await post({ action: "alumnoReset", email: a.email });
          rs.disabled = false;
          $("amsg").textContent = r.error ? r.error : "Listo: se envió una contraseña temporal nueva a " + r.email + ".";
          if (!r.error) cargarAlumnos();
        };
        acc.appendChild(rs);
      }
      if (esPrincipal()) {
        const ad = document.createElement("button");
        ad.className = "btn small";
        ad.textContent = a.admin ? "Quitar admin" : "Hacer admin";
        ad.onclick = async () => {
          const txt = a.admin
            ? "¿Quitar el rol de administrador a " + a.email + "?"
            : "¿Hacer administrador a " + a.email + "?\n\nPodrá subir, bloquear, eliminar y registrar alumnos.";
          if (!confirm(txt)) return;
          const r = await post({ action: "adminSet", email: a.email, admin: !a.admin });
          if (r.error) { alert(r.error); return; }
          cargarAlumnos();
        };
        acc.appendChild(ad);
      }
      acc.appendChild(b);
      row.appendChild(t);
      row.appendChild(acc);
      wrap.appendChild(row);
      wrap.appendChild(form);
      box.appendChild(wrap);
    });
  }

  // Formulario para editar nombre, apellido y correo de un alumno (la clave se cambia con "Restablecer")
  function formEditar(a) {
    const f = document.createElement("div");
    f.className = "edit";
    f.hidden = true;
    f.innerHTML = '<input type="text" class="e-nombre" placeholder="Nombre">' +
      '<input type="text" class="e-apellido" placeholder="Apellido">' +
      '<input type="text" class="e-email" placeholder="Correo" autocapitalize="none">' +
      '<label class="chk"><input type="checkbox" class="e-avisar" checked> Avisar al alumno por correo</label>' +
      '<button class="btn main small e-ok">Guardar cambios</button>' +
      '<button class="btn small e-no">Cancelar</button>' +
      '<p class="e-msg"></p>';
    const partes = (a.nombre || "").split(" ");
    f.querySelector(".e-nombre").value = partes.shift() || "";
    f.querySelector(".e-apellido").value = partes.join(" ");
    f.querySelector(".e-email").value = a.email;
    f.querySelector(".e-no").onclick = () => { f.hidden = true; };
    f.querySelector(".e-ok").onclick = async () => {
      const ok = f.querySelector(".e-ok");
      const msg = f.querySelector(".e-msg");
      const email = f.querySelector(".e-email").value.trim();
      if (!email) { msg.textContent = "El correo no puede quedar vacío."; return; }
      ok.disabled = true;
      msg.textContent = "Guardando…";
      const r = await post({
        action: "alumnoEdit",
        oldEmail: a.email,
        email: email,
        nombre: f.querySelector(".e-nombre").value.trim(),
        apellido: f.querySelector(".e-apellido").value.trim(),
        avisar: f.querySelector(".e-avisar").checked
      });
      ok.disabled = false;
      if (r.error) { msg.textContent = r.error; return; }
      $("amsg").textContent = "Actualizado: " + (r.nombre ? r.nombre + " · " : "") + r.email +
        (r.enviado === true ? " · correo enviado" : r.enviado === false ? " · no se pudo enviar el correo" : "");
      cargarAlumnos();
    };
    return f;
  }

  $("aok").onclick = async () => {
    const nombre = $("anombre").value.trim();
    const apellido = $("aapellido").value.trim();
    const email = $("aemail").value.trim();
    if (!nombre || !apellido || !email) { $("amsg").textContent = "Escribe el nombre, el apellido y el correo del alumno."; return; }
    $("aok").disabled = true;
    $("amsg").textContent = "Registrando y enviando el correo…";
    const r = await post({ action: "alumnoAdd", nombre, apellido, email });
    $("aok").disabled = false;
    if (r.error) { $("amsg").textContent = r.error; return; }
    $("amsg").textContent = "Agregado: " + r.nombre + " (" + r.email + "). Le llegó por correo su contraseña temporal.";
    $("anombre").value = ""; $("aapellido").value = ""; $("aemail").value = "";
    cargarAlumnos();
  };

  $("pok").onclick = async () => {
    const file = $("parchivo").files[0];
    const titulo = $("ptitulo").value.trim();
    const msg = $("pmsg");
    if (!titulo || !file) { msg.textContent = "Escribe el título y elige un video o un PDF."; return; }
    $("pok").disabled = true;
    msg.textContent = "Preparando la subida…";
    const ext = (file.name.split(".").pop() || "mp4").toLowerCase();
    const name = `${Date.now()}.${ext}`;
    const s = await post({ action: "session", modulo: Number($("pmod").value) || 0, name, type: file.type || "video/mp4", origin: location.origin });
    if (s.error) { msg.textContent = "Error: " + s.error; $("pok").disabled = false; return; }
    $("bar").style.display = "block";
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", s.url);
    xhr.setRequestHeader("Content-Type", file.type || "video/mp4");
    let avance = 0;
    xhr.upload.onprogress = e => {
      avance = e.loaded / e.total;
      $("fill").style.width = Math.round(avance * 100) + "%";
      msg.textContent = `Subiendo… ${Math.round(avance * 100)}%`;
    };
    const terminar = async () => {
      msg.textContent = "Guardando en la carpeta…";
      const f = await post({ action: "finish", modulo: Number($("pmod").value) || 0, name, title: titulo, locked: $("pbloq").checked, avisar: $("pavisar").checked });
      $("pok").disabled = false;
      if (f.error) { msg.textContent = "Error: " + f.error; return; }
      msg.textContent = "¡Clase subida!" + (f.aviso ? " Aviso enviado a " + f.aviso.enviados + " de " + f.aviso.total + " alumnos." : "");
      $("ptitulo").value = ""; $("parchivo").value = "";
      $("bar").style.display = "none"; $("fill").style.width = "0";
      cargar();
    };
    xhr.onload = terminar;
    xhr.onerror = () => {
      if (avance > 0.99) terminar();
      else { msg.textContent = "Se cortó la subida. Intenta de nuevo."; $("pok").disabled = false; }
    };
    xhr.send(file);
  };



  // ---------- Mis datos (el alumno cambia su nombre y su código; el correo no) ----------
  let pfFoto; // undefined = sin cambios · "" = quitar · texto = foto nueva

  function pintarAvatarPerfil() {
    const a = $("pf-avatar");
    a.innerHTML = "";
    const foto = pfFoto !== undefined ? pfFoto : (alumno.foto || "");
    if (foto) {
      const i = document.createElement("img");
      i.src = foto;
      i.alt = "";
      a.appendChild(i);
    } else {
      a.textContent = ((alumno.nombre || alumno.email).trim().charAt(0) || "?").toUpperCase();
    }
  }

  // Recorta la foto en cuadrado y la reduce a 128 px para que pese poco
  function reducirFoto(file) {
    return new Promise((ok, fail) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const L = 128;
        const lado = Math.min(img.width, img.height);
        const cv = document.createElement("canvas");
        cv.width = L;
        cv.height = L;
        const ctx = cv.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, L, L);
        ctx.drawImage(img, (img.width - lado) / 2, (img.height - lado) / 2, lado, lado, 0, 0, L, L);
        URL.revokeObjectURL(url);
        ok(cv.toDataURL("image/jpeg", 0.82));
      };
      img.onerror = () => { URL.revokeObjectURL(url); fail(new Error("imagen")); };
      img.src = url;
    });
  }

  function abrirPerfil() {
    if (modoAdmin() || !alumno) return;
    const partes = (alumno.nombre || "").split(" ");
    $("pf-nombre").value = partes.shift() || "";
    $("pf-apellido").value = partes.join(" ");
    $("pf-email").textContent = alumno.email;
    $("pf-actual").value = "";
    $("pf-code").value = "";
    $("pf-code2").value = "";
    $("pf-msg").textContent = "";
    pfFoto = undefined;
    pintarAvatarPerfil();
    ocultarClaves();
    $("perfil").classList.add("open");
  }
  function cerrarPerfil() { $("perfil").classList.remove("open"); }
  $("quien").onclick = abrirPerfil;
  $("pf-no").onclick = cerrarPerfil;
  $("pf-cambiar").onclick = () => $("pf-file").click();
  $("pf-quitar").onclick = () => { pfFoto = ""; pintarAvatarPerfil(); };
  $("pf-file").onchange = async () => {
    const f = $("pf-file").files[0];
    $("pf-file").value = "";
    if (!f) return;
    if (!f.type.startsWith("image/")) { $("pf-msg").textContent = "Elige una imagen (JPG o PNG)."; return; }
    try {
      pfFoto = await reducirFoto(f);
      pintarAvatarPerfil();
      $("pf-msg").textContent = "Foto lista. Toca Guardar para aplicarla.";
    } catch (e) {
      $("pf-msg").textContent = "No se pudo leer esa imagen. Prueba con otra.";
    }
  };
  $("perfil").addEventListener("click", e => { if (e.target === $("perfil")) cerrarPerfil(); });
  $("pf-ok").onclick = async () => {
    const msg = $("pf-msg");
    const nombre = $("pf-nombre").value.trim();
    const apellido = $("pf-apellido").value.trim();
    const actual = $("pf-actual").value;
    const c1 = $("pf-code").value;
    const c2 = $("pf-code2").value;
    if (!nombre || !apellido) { msg.textContent = "Escribe tu nombre y apellido."; return; }
    if (c1 || c2) {
      if (!actual) { msg.textContent = "Escribe tu contraseña actual para poder cambiarla."; return; }
      const err = errorClave(c1);
      if (err) { msg.textContent = err; return; }
      if (c1 !== c2) { msg.textContent = "Las dos contraseñas nuevas no coinciden."; return; }
    }
    $("pf-ok").disabled = true;
    msg.textContent = "Guardando…";
    try {
      const r = await post({ action: "perfilEdit", nombre, apellido, nuevoCode: c1, codeActual: c1 ? actual : "", foto: pfFoto });
      if (r.error) { msg.textContent = r.error; return; }
      alumno.nombre = r.nombre;
      if (pfFoto !== undefined) alumno.foto = pfFoto;
      if (r.token) token = r.token; // al cambiar la contraseña, el servidor entrega una sesión nueva
      $("pf-actual").value = ""; $("pf-code").value = ""; $("pf-code2").value = "";
      guardarSesion();
      actualizarQuien();
      msg.textContent = "¡Datos actualizados!";
      setTimeout(cerrarPerfil, 900);
    } catch (e) {
      msg.textContent = "No se pudo guardar. Revisa tu internet.";
    } finally {
      $("pf-ok").disabled = false;
    }
  };


  // ---------- Tema claro / oscuro (se recuerda en este dispositivo) ----------
  function pintarTema(t) {
    document.documentElement.setAttribute("data-tema", t);
    $("tema").textContent = t === "light" ? "🌙" : "☀️";
    $("tema").title = t === "light" ? "Cambiar a tema oscuro" : "Cambiar a tema claro";
  }
  pintarTema(document.documentElement.getAttribute("data-tema") === "light" ? "light" : "dark");
  $("tema").onclick = () => {
    const nuevo = document.documentElement.getAttribute("data-tema") === "light" ? "dark" : "light";
    pintarTema(nuevo);
    try { localStorage.setItem("itma_tema", nuevo); } catch (e) {}
  };


  // "Soy profesor" aparece en el inicio de sesión al abrir la página con #admin.
  // La clave se verifica en Apps Script; el #admin no concede ningún permiso.
  function ajustarAdminBtn() {
    const b = $("admin");
    // En la app móvil no existe el acceso de profesor ni el panel de admin
    if (window.ITMA_MOBILE_APP) {
      b.style.display = "none";
      if ($("lprof")) $("lprof").style.display = "none";
      return;
    }
    const esAdmin = adminRol && rol === "alumno";
    const accesoDirecto = window.location.hash.toLowerCase() === "#admin";
    b.style.display = esAdmin ? "inline-block" : "none";
    b.textContent = vistaAdmin ? "Vista de alumno" : "Panel de admin";
    if ($("lprof")) $("lprof").style.display = (accesoDirecto || modoProf) ? "inline-block" : "none";
  }
  window.addEventListener("hashchange", ajustarAdminBtn);
  ajustarAdminBtn();


  // ---------- Preguntas por clase ----------
  let qVideo = null;
  let qClase = null;

  function fechaCorta(ms) {
    return new Date(ms).toLocaleString("es", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  }

  async function cargarPreguntas(c) {
    const box = $("qa");
    qVideo = null;
    qClase = c;
    $("qmsg").textContent = "";
    if (!hayAPI() || !c.id || (c.locked && !modoAdmin())) { box.hidden = true; return; }
    qVideo = c.id;
    box.hidden = false;
    $("qform").style.display = modoAdmin() ? "none" : "";
    $("qlista").innerHTML = '<p class="qvacio">Cargando preguntas…</p>';
    let r;
    try { r = await post({ action: "qList", video: c.id }); }
    catch (e) { r = { error: "No se pudieron cargar las preguntas." }; }
    if (qVideo !== c.id) return;
    dibujarPreguntas(r);
  }

  function dibujarPreguntas(r) {
    const lista = $("qlista");
    lista.innerHTML = "";
    const aviso = txt => { const p = document.createElement("p"); p.className = "qvacio"; p.textContent = txt; lista.appendChild(p); };
    if (r.error) { aviso(r.error); return; }
    if (!r.preguntas.length) { aviso("Todavía no hay preguntas en esta clase."); return; }
    r.preguntas.forEach(p => {
      const it = document.createElement("div");
      it.className = "q" + (p.mia ? " mia" : "");
      const head = document.createElement("div");
      head.className = "qhead";
      const quien = document.createElement("span");
      const b = document.createElement("b");
      b.textContent = p.nombre + (p.mia ? " (tú)" : "");
      quien.appendChild(b);
      const f = document.createElement("span");
      f.textContent = fechaCorta(p.fecha);
      head.appendChild(quien);
      head.appendChild(f);
      const t = document.createElement("div");
      t.className = "qtexto";
      t.textContent = p.texto;
      it.appendChild(head);
      it.appendChild(t);
      if (p.respuesta) {
        const rs = document.createElement("div");
        rs.className = "qresp";
        const sm = document.createElement("small");
        sm.textContent = "Respuesta del profesor · " + fechaCorta(p.fechaResp);
        rs.appendChild(sm);
        rs.appendChild(document.createTextNode(p.respuesta));
        it.appendChild(rs);
      } else if (!modoAdmin()) {
        const w = document.createElement("div");
        w.className = "qpend";
        w.textContent = "Esperando respuesta…";
        it.appendChild(w);
      }
      if (modoAdmin()) {
        const box = document.createElement("div");
        box.className = "qrep";
        if (!p.respuesta) {
          const ta = document.createElement("textarea");
          ta.rows = 2;
          ta.maxLength = 1000;
          ta.placeholder = "Escribe tu respuesta…";
          const fila = document.createElement("div");
          fila.className = "qacc";
          const lab = document.createElement("label");
          lab.className = "chk";
          const ch = document.createElement("input");
          ch.type = "checkbox";
          ch.checked = true;
          lab.appendChild(ch);
          lab.appendChild(document.createTextNode(" Avisar por correo"));
          const ok = document.createElement("button");
          ok.className = "btn main small";
          ok.textContent = "Responder";
          ok.onclick = async () => {
            const txt = ta.value.trim();
            if (!txt) return;
            ok.disabled = true;
            const rr = await post({ action: "qReply", video: qVideo, id: p.id, respuesta: txt, avisar: ch.checked });
            if (rr.error) { alert(rr.error); ok.disabled = false; return; }
            cargarPreguntas(qClase);
            if ($("actres").dataset.cargado) cargarActividad();
          };
          fila.appendChild(lab);
          fila.appendChild(ok);
          box.appendChild(ta);
          box.appendChild(fila);
        }
        const del = document.createElement("button");
        del.className = "btn small delbtn";
        del.style.marginLeft = "0";
        del.textContent = "Borrar pregunta";
        del.onclick = async () => {
          if (!confirm("¿Borrar esta pregunta?")) return;
          await post({ action: "qDel", video: qVideo, id: p.id });
          cargarPreguntas(qClase);
        };
        box.appendChild(del);
        it.appendChild(box);
      }
      lista.appendChild(it);
    });
  }

  $("qenviar").onclick = async () => {
    const msg = $("qmsg");
    const t = $("qtexto").value.trim();
    if (t.length < 3) { msg.textContent = "Escribe tu pregunta."; return; }
    if (!alumno || !qVideo) return;
    $("qenviar").disabled = true;
    msg.textContent = "Enviando…";
    try {
      const r = await post({ action: "qAdd", video: qVideo, texto: t });
      if (r.error) { msg.textContent = r.error; return; }
      $("qtexto").value = "";
      msg.textContent = "¡Pregunta enviada! El profesor te responderá aquí.";
      cargarPreguntas(qClase);
    } catch (e) {
      msg.textContent = "No se pudo enviar. Revisa tu internet.";
    } finally {
      $("qenviar").disabled = false;
    }
  };

  // ---------- Panel de actividad (administrador) ----------
  function hace(ms) {
    if (!ms) return "Nunca";
    const m = Math.floor((Date.now() - ms) / 60000);
    if (m < 2) return "Ahora mismo";
    if (m < 60) return "Hace " + m + " min";
    const h = Math.floor(m / 60);
    if (h < 24) return "Hace " + h + (h === 1 ? " hora" : " horas");
    const d = Math.floor(h / 24);
    return "Hace " + d + (d === 1 ? " día" : " días");
  }

  async function cargarActividad() {
    const res = $("actres");
    res.innerHTML = '<p class="qvacio">Cargando…</p>';
    const ids = clases.filter(c => c.id && !c.locked).map(c => c.id);
    const r = await post({ action: "actividad", ids });
    if (r.error) { res.textContent = r.error; return; }
    res.dataset.cargado = "1";
    const orden = $("actorden").value;
    const lista = r.alumnos.slice();
    if (orden === "inactivos") lista.sort((a, b) => a.ultima - b.ultima);
    else if (orden === "recientes") lista.sort((a, b) => b.ultima - a.ultima);
    else lista.sort((a, b) => a.vistas - b.vistas);
    res.innerHTML = "";
    const cab = document.createElement("div");
    cab.className = "actrow acthead";
    ["Alumno", "Última visita", "Visitas", "Clases vistas"].forEach(t => {
      const s = document.createElement("span");
      s.textContent = t;
      cab.appendChild(s);
    });
    res.appendChild(cab);
    if (!lista.length) { const p = document.createElement("p"); p.className = "qvacio"; p.textContent = "Todavía no hay alumnos registrados."; res.appendChild(p); }
    lista.forEach(a => {
      const row = document.createElement("div");
      row.className = "actrow";
      const c1 = document.createElement("span");
      c1.textContent = (a.nombre ? a.nombre + " · " : "") + a.email;
      const inactivo = !a.ultima || (Date.now() - a.ultima) > 7 * 24 * 3600 * 1000;
      const c2 = document.createElement("span");
      c2.textContent = hace(a.ultima);
      if (inactivo) {
        c2.className = "inact";
        const tg = document.createElement("span");
        tg.className = "tagin";
        tg.textContent = "Inactivo";
        c2.appendChild(tg);
      }
      const c3 = document.createElement("span");
      c3.textContent = a.visitas;
      const c4 = document.createElement("span");
      const pct = r.total ? Math.round(Math.min(a.vistas, r.total) * 100 / r.total) : 0;
      c4.textContent = Math.min(a.vistas, r.total) + " de " + r.total + " · " + pct + "%";
      const mini = document.createElement("div");
      mini.className = "mini";
      mini.innerHTML = "<div></div>";
      mini.firstChild.style.width = pct + "%";
      c4.appendChild(mini);
      row.appendChild(c1); row.appendChild(c2); row.appendChild(c3); row.appendChild(c4);
      res.appendChild(row);
    });

    // Preguntas sin responder
    const pend = $("qpend");
    pend.innerHTML = "";
    const pr = await post({ action: "qPend" });
    if (pr.error) { pend.textContent = pr.error; return; }
    if (!pr.pendientes.length) { pend.innerHTML = '<p class="qvacio">No hay preguntas pendientes. ¡Todo respondido!</p>'; return; }
    pr.pendientes.forEach(p => {
      const idx = clases.findIndex(c => c.id === p.video);
      const row = document.createElement("div");
      row.className = "pendrow";
      const t = document.createElement("span");
      t.textContent = (p.nombre || p.email) + " en «" + (idx >= 0 ? clases[idx].titulo : "clase eliminada") + "»: " + p.texto;
      row.appendChild(t);
      if (idx >= 0) {
        const b = document.createElement("button");
        b.className = "btn small";
        b.textContent = "Abrir y responder";
        b.onclick = () => ver(idx);
        row.appendChild(b);
      }
      pend.appendChild(row);
    });
  }
  $("actbtn").onclick = cargarActividad;
  $("actorden").onchange = () => { if ($("actres").dataset.cargado) cargarActividad(); };


  // ---------- Enviar correo desde el panel ----------
  $("cplantilla").onclick = () => {
    const email = $("cpara").value.trim().toLowerCase().split(/[,;\s]+/)[0];
    const al = alumnosCache.find(a => a.email === email);
    const saludo = al && al.nombre ? "Hola " + al.nombre + "," : "Hola,";
    $("casunto").value = "Ya estás registrado en ITMA Academy";
    $("ccuerpo").value = saludo + "\n\nTe confirmamos que ya quedaste registrado en la plataforma de ITMA Academy. Entra con tu correo y tu código de acceso en este enlace:\n" +
      location.href.split("#")[0] + "\n\nSi tienes alguna duda, responde a este correo.\n\nITMA Academy";
  };

  $("cenviar").onclick = async () => {
    const msg = $("cmsg");
    const para = $("cpara").value.trim();
    const asunto = $("casunto").value.trim();
    const cuerpo = $("ccuerpo").value.trim();
    if (!para || !asunto || !cuerpo) { msg.textContent = "Completa el destinatario, el asunto y el mensaje."; return; }
    $("cenviar").disabled = true;
    msg.textContent = "Enviando…";
    try {
      const r = await post({ action: "correoEnviar", para, asunto, cuerpo });
      if (r.error) { msg.textContent = r.error; return; }
      msg.textContent = "¡Correo enviado a " + r.enviados + (r.enviados === 1 ? " destinatario" : " destinatarios") + "!";
      $("cpara").value = "";
      $("casunto").value = "";
      $("ccuerpo").value = "";
    } catch (e) {
      msg.textContent = "No se pudo enviar. Revisa tu internet.";
    } finally {
      $("cenviar").disabled = false;
    }
  };

  cargar();

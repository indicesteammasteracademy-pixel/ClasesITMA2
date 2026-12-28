/* ITMA Arcade dentro de la plataforma (web y app móvil).
   - El juego no está en esta página pública: lo entrega el servidor solo con sesión activa.
   - Usa la misma sesión de app.js. Funciona igual en la web y en la app. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const token = () => { try { return localStorage.getItem("itma_token") || ""; } catch (e) { return ""; } };
  let conectado = false, abierto = false, abrirAlEntrar = location.hash === "#arcade";
  let html = "", ver = ""; // el juego queda solo en memoria mientras la página está abierta

  async function pedir(body) {
    const r = await fetch(window.ITMA_API, { method: "POST", body: JSON.stringify(Object.assign({}, body, { token: token() })) });
    return r.json();
  }

  function construir() {
    if ($("arcadeBanner")) return;
    const robot = '<svg viewBox="0 0 58 58" aria-hidden="true"><path d="M29 12V5" stroke="#2b1033" stroke-width="3"/><circle cx="29" cy="5" r="4" fill="#d3204f"/><rect x="9" y="12" width="40" height="30" rx="11" fill="#fff6ee"/><rect x="15" y="19" width="28" height="15" rx="7" fill="#2b1033"/><circle cx="23" cy="26.5" r="3.5" fill="#4be3d0"/><circle cx="35" cy="26.5" r="3.5" fill="#4be3d0"/><path d="M20 42v10M38 42v7" stroke="#fff6ee" stroke-width="6" stroke-linecap="round"/></svg>';
    const b = document.createElement("button");
    b.type = "button"; b.id = "arcadeBanner"; b.className = "arc-banner"; b.hidden = true;
    b.innerHTML = robot + '<span><b>ITMA Arcade</b><small>Practica jugando y sube en el ranking</small></span><i aria-hidden="true">Jugar</i>';
    b.onclick = abrir;
    const tabs = $("tabs");
    tabs.parentNode.insertBefore(b, tabs);

    // App móvil: opción en el menú lateral
    const antes = $("menuEditar");
    if (antes) {
      const m = document.createElement("button");
      m.type = "button"; m.id = "menuArcade"; m.className = "menu-opcion";
      m.innerHTML = '<span class="menu-icono">🎮</span><span>ITMA Arcade</span><span class="menu-flecha">›</span>';
      m.onclick = () => { $("menuCerrar").click(); abrir(); };
      antes.parentNode.insertBefore(m, antes);
    }

    const v = document.createElement("section");
    v.id = "arcadePantalla"; v.className = "arc"; v.hidden = true;
    v.setAttribute("role", "dialog"); v.setAttribute("aria-label", "ITMA Arcade");
    document.body.appendChild(v);
  }

  function mensaje(texto, reintentar) {
    const v = $("arcadePantalla");
    v.innerHTML = '<div class="arc-msg"><p role="status"></p><div></div></div>';
    v.querySelector("p").textContent = texto;
    const fila = v.querySelector(".arc-msg div");
    const boton = (t, f) => { const x = document.createElement("button"); x.type = "button"; x.textContent = t; x.onclick = f; fila.appendChild(x); };
    if (reintentar) boton("Reintentar", cargar);
    boton("Volver a las clases", () => cerrar());
  }

  async function cargar() {
    mensaje("Abriendo ITMA Arcade…");
    let r;
    try { r = await pedir({ action: "arcAbrir", tengo: ver }); }
    catch (e) { if (abierto) mensaje("No se pudo conectar. Revisa tu internet e inténtalo de nuevo.", true); return; }
    if (!abierto) return;
    if (r.error) { mensaje(r.error === "Acción desconocida" ? "El Arcade estará disponible muy pronto." : r.error, !r.sesion); return; }
    if (r.html) { html = r.html; ver = r.ver; }
    // Datos del alumno para el juego (JSON seguro dentro de un <script>)
    const datos = JSON.stringify({ uid: r.uid, est: r.est }).replace(/</g, "\\u003c");
    const f = document.createElement("iframe");
    f.title = "ITMA Arcade"; f.allow = "autoplay";
    f.srcdoc = html.replace("<head>", () => "<head><script>window.ITMA_ARCADE=" + datos + "</" + "script>");
    const v = $("arcadePantalla");
    v.replaceChildren(f);
    f.onload = () => f.focus();
  }

  function abrir() {
    if (!conectado || abierto) return;
    abierto = true;
    if (location.hash !== "#arcade") history.pushState({ arcade: true }, "", "#arcade");
    document.body.classList.add("arc-activo");
    $("arcadePantalla").hidden = false;
    cargar();
  }

  function cerrar(desdeHistorial) {
    if (!abierto) return;
    abierto = false;
    document.body.classList.remove("arc-activo");
    const v = $("arcadePantalla");
    v.hidden = true;
    v.replaceChildren(); // detiene el juego y la música
    if (!desdeHistorial && location.hash === "#arcade") {
      if (history.state && history.state.arcade) history.back();
      else history.replaceState(null, "", location.pathname + location.search);
    }
  }

  window.ItmaArcade = { pedir, abrir, cerrar: () => cerrar() }; // lo usa el juego
  window.addEventListener("popstate", () => { if (abierto && location.hash !== "#arcade") cerrar(true); });

  // app.js avisa quién está conectado
  document.addEventListener("itma:usuario", e => {
    construir();
    conectado = !!(e.detail && e.detail.conectado);
    $("arcadeBanner").hidden = !conectado;
    if (!conectado) { html = ""; ver = ""; cerrar(); return; }
    if (abrirAlEntrar) { abrirAlEntrar = false; abrir(); }
  });
})();

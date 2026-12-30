/* ITMA Idiomas dentro de la plataforma (web y app móvil).
   - Usa la misma sesión de app.js, igual que arcade.js.
   - El servidor (Idiomas.gs) guarda el progreso y calcula los puntos del ranking. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const leer = k => { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } };
  const poner = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  let conectado = false, abierto = false, abrirAlEntrar = location.hash === "#idiomas", uid = "", enviando = null;

  async function pedir(body) {
    const r = await fetch(window.ITMA_API, { method: "POST", body: JSON.stringify(Object.assign({}, body, { token: leer("itma_token") })) });
    return r.json();
  }

  /* Cola: si no hay internet, lo que se terminó queda guardado y se envía después */
  const clave = () => "itma-idiomas-cola:" + uid;
  const cola = () => { try { return JSON.parse(leer(clave()) || "[]"); } catch (e) { return []; } };
  async function enviar(est) {
    if (enviando) await enviando.catch(() => {});
    const evs = cola().slice(0, 50);
    enviando = pedir({ action: "idiGuardar", evs: evs, est: est });
    try {
      const r = await enviando;
      if (r.error) throw new Error(r.error);
      const ya = new Set(evs.map(x => x.id));
      poner(clave(), JSON.stringify(cola().filter(x => !ya.has(x.id))));
      return r;
    } finally { enviando = null; }
  }

  // Lo que usa el juego desde su ventana
  const puente = {
    guardar(est, ev) {
      if (ev) {
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        poner(clave(), JSON.stringify(cola().concat(Object.assign({ id: id }, ev)).slice(-200)));
      }
      return enviar(est);
    },
    ranking: () => pedir({ action: "idiRanking" }),
    apodo: a => pedir({ action: "idiApodo", apodo: a }),
    salir: () => cerrar()
  };

  function construir() {
    if ($("idiomasBanner")) return;
    const b = document.createElement("button");
    b.type = "button"; b.id = "idiomasBanner"; b.className = "idi-banner"; b.hidden = true;
    b.innerHTML = '<svg viewBox="0 0 58 58" aria-hidden="true"><path d="M6 8h30a6 6 0 016 6v14a6 6 0 01-6 6H20l-10 9v-9H6a4 4 0 01-4-4V12a4 4 0 014-4z" fill="#ffd166"/><path d="M28 24h22a5 5 0 015 5v13a5 5 0 01-5 5h-2v8l-9-8H28a5 5 0 01-5-5V29a5 5 0 015-5z" fill="#fff6ee"/><g font-family="Rubik,Inter,sans-serif" font-weight="800" font-size="13" fill="#2b1033" text-anchor="middle"><text x="15" y="25">Oi</text><text x="39" y="40">Hi</text></g></svg><span><b>ITMA Idiomas</b><small>Portugués e inglés, de cero a B1</small></span><i aria-hidden="true">Aprender</i>';
    b.onclick = abrir;
    const tabs = $("tabs");
    // Arcade e Idiomas van juntos en una fila
    const fila = document.createElement("div");
    fila.className = "itma-juegos";
    tabs.parentNode.insertBefore(fila, tabs);
    if ($("arcadeBanner")) fila.appendChild($("arcadeBanner"));
    fila.appendChild(b);

    // App móvil: opción en el menú lateral
    const antes = $("menuEditar");
    if (antes) {
      const m = document.createElement("button");
      m.type = "button"; m.id = "menuIdiomas"; m.className = "menu-opcion";
      m.innerHTML = '<span class="menu-icono">💬</span><span>ITMA Idiomas</span><span class="menu-flecha">›</span>';
      m.onclick = () => { $("menuCerrar").click(); abrir(); };
      antes.parentNode.insertBefore(m, antes);
    }

    const v = document.createElement("section");
    v.id = "idiomasPantalla"; v.className = "idi"; v.hidden = true;
    v.setAttribute("role", "dialog"); v.setAttribute("aria-label", "ITMA Idiomas");
    document.body.appendChild(v);
  }

  function mensaje(texto, reintentar) {
    const v = $("idiomasPantalla");
    v.innerHTML = '<div class="idi-msg"><p role="status"></p><div></div></div>';
    v.querySelector("p").textContent = texto;
    const fila = v.querySelector(".idi-msg div");
    const boton = (t, f) => { const x = document.createElement("button"); x.type = "button"; x.textContent = t; x.onclick = f; fila.appendChild(x); };
    if (reintentar) boton("Reintentar", cargar);
    boton("Volver a las clases", () => cerrar());
  }

  async function cargar() {
    mensaje("Abriendo ITMA Idiomas…");
    let r, html;
    try {
      const p = await Promise.all([pedir({ action: "idiAbrir" }), fetch("idiomas.html", { cache: "no-cache" }).then(x => { if (!x.ok) throw new Error("idiomas.html"); return x.text(); })]);
      r = p[0]; html = p[1];
    } catch (e) { if (abierto) mensaje("No se pudo conectar. Revisa tu internet e inténtalo de nuevo.", true); return; }
    if (!abierto) return;
    if (r.error) { mensaje(r.error === "Acción desconocida" ? "ITMA Idiomas estará disponible muy pronto." : r.error, !r.sesion); return; }
    uid = r.uid;
    const datos = JSON.stringify({ uid: r.uid, nombre: r.nombre, est: r.est }).replace(/</g, "\\u003c");
    const f = document.createElement("iframe");
    f.title = "ITMA Idiomas"; f.allow = "autoplay";
    f.srcdoc = html.replace("<head>", () => "<head><script>window.ITMA_IDIOMAS=Object.assign(" + datos + ",parent.ItmaIdiomas.puente)</" + "script>");
    $("idiomasPantalla").replaceChildren(f);
    f.onload = () => f.focus();
    if (cola().length) enviar(null).catch(() => {}); // pendientes de una vez sin internet
  }

  function abrir() {
    if (!conectado || abierto) return;
    abierto = true;
    if (location.hash !== "#idiomas") history.pushState({ idiomas: true }, "", "#idiomas");
    document.body.classList.add("idi-activo");
    $("idiomasPantalla").hidden = false;
    cargar();
  }

  function cerrar(desdeHistorial) {
    if (!abierto) return;
    abierto = false;
    document.body.classList.remove("idi-activo");
    const v = $("idiomasPantalla");
    v.hidden = true;
    v.replaceChildren(); // detiene el juego y la voz
    try { window.speechSynthesis && speechSynthesis.cancel(); } catch (e) {}
    if (!desdeHistorial && location.hash === "#idiomas") {
      if (history.state && history.state.idiomas) history.back();
      else history.replaceState(null, "", location.pathname + location.search);
    }
  }

  window.ItmaIdiomas = { puente, abrir, cerrar: () => cerrar() };
  window.addEventListener("popstate", () => { if (abierto && location.hash !== "#idiomas") cerrar(true); });

  // app.js avisa quién está conectado
  document.addEventListener("itma:usuario", e => {
    construir();
    conectado = !!(e.detail && e.detail.conectado);
    $("idiomasBanner").hidden = !conectado;
    if (!conectado) { uid = ""; cerrar(); return; }
    if (abrirAlEntrar) { abrirAlEntrar = false; abrir(); }
  });
})();

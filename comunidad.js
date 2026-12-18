/* Chat de la comunidad ITMA: un grupo para alumnos y administradores, como WhatsApp.
   - Burbuja flotante con contador de mensajes sin leer y aviso del último mensaje.
   - Texto, fotos de resultados (se comprimen en el celular), responder citando y reacciones.
   - Cada quien borra lo suyo; los administradores borran cualquier mensaje y silencian alumnos.
   Funciona igual en la web y en la app móvil (usa la misma sesión de app.js). */
(function () {
  "use strict";

  const ZONA = "America/Bogota";
  const RAPIDO = 4000, LENTO = 45000;
  const $ = id => document.getElementById(id);
  const leerLS = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } };
  const guardarLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const token = () => { try { return localStorage.getItem("itma_token") || ""; } catch (e) { return ""; } };

  let conectado = false, abierto = false, timer = null, cargando = false, abrirAlEntrar = false, noti = true;
  let datos = { ultimo: 0, msgs: [], reac: {} };
  let visto = 0, esAdmin = false, silenciado = false;
  let emojis = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
  let respondiendo = null, fotoLista = null; // {full, mini, url}
  const fotos = new Map(); // id -> dataURL mini (en memoria)

  function el(tag, cls, txt) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt !== undefined && txt !== null) e.textContent = txt;
    return e;
  }
  const fHora = new Intl.DateTimeFormat("es-CO", { timeZone: ZONA, hour: "numeric", minute: "2-digit", hour12: true });
  const fDia = new Intl.DateTimeFormat("es-CO", { timeZone: ZONA, weekday: "long", day: "numeric", month: "long" });
  const fClave = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit" });
  function etiquetaDia(ms) {
    const c = fClave.format(ms);
    if (c === fClave.format(Date.now())) return "Hoy";
    if (c === fClave.format(Date.now() - 864e5)) return "Ayer";
    const t = fDia.format(ms); return t.charAt(0).toUpperCase() + t.slice(1);
  }
  const COLORES = ["#7c3aed", "#0ea5e9", "#10b981", "#f97316", "#e11d48", "#14b8a6", "#8b5cf6", "#eab308"];
  // ---------- Fotos de perfil (guardadas pequeñitas en el celular) ----------
  let avatares = leerLS("itma_com_av", {}); // { autor: { v: versión, src: dataURL 96px } }
  let pidiendoAv = false;
  function logoITMA() { const i = document.querySelector(".l2-marca img, link[rel~='icon']"); return i ? (i.src || i.href || "") : ""; }
  function ponerAvatar(av, m) {
    av.dataset.autor = m.de || "";
    const src = (avatares[m.de] || {}).src || (m.admin && m.nombre === "Profesor" ? logoITMA() : "");
    if (src) { av.style.backgroundImage = 'url("' + src + '")'; av.classList.add("con-foto"); av.textContent = ""; }
  }
  function achicar(src) {
    return new Promise(ok => {
      const im = new Image();
      im.onload = () => {
        const L = 96, c = document.createElement("canvas"); c.width = L; c.height = L;
        const g = c.getContext("2d"), w = im.naturalWidth, h = im.naturalHeight, k = Math.max(L / w, L / h);
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
        g.drawImage(im, (L - w * k) / 2, (L - h * k) / 2, w * k, h * k);
        try { ok(c.toDataURL("image/jpeg", 0.82)); } catch (e) { ok(""); }
      };
      im.onerror = () => ok("");
      im.src = src;
    });
  }
  async function revisarAvatares(versiones) {
    if (!versiones || pidiendoAv) return;
    const faltan = [];
    Object.keys(versiones).forEach(a => {
      const v = versiones[a], ya = avatares[a];
      if (!v) { if (ya) { delete avatares[a]; repintarAvatar(a); } return; }
      if (!ya || ya.v !== v) faltan.push(a);
    });
    if (!faltan.length) { guardarLS("itma_com_av", avatares); return; }
    pidiendoAv = true;
    try {
      for (let i = 0; i < faltan.length; i += 12) {
        const r = await api({ action: "comAvatares", autores: faltan.slice(i, i + 12) });
        if (!r || !r.fotos) break;
        for (const a of Object.keys(r.fotos)) {
          const src = r.fotos[a] ? await achicar(r.fotos[a]) : "";
          if (src) avatares[a] = { v: versiones[a], src }; else delete avatares[a];
          repintarAvatar(a);
        }
      }
      guardarLS("itma_com_av", avatares);
    } catch (e) {} finally { pidiendoAv = false; }
  }
  function repintarAvatar(a) {
    document.querySelectorAll('#comFeed .com-av[data-autor="' + a + '"]').forEach(av => {
      const src = (avatares[a] || {}).src;
      if (src) { av.style.backgroundImage = 'url("' + src + '")'; av.classList.add("con-foto"); av.textContent = ""; }
      else { av.style.backgroundImage = ""; av.classList.remove("con-foto"); }
    });
  }

  function colorDe(clave) { let h = 0; for (const ch of String(clave)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return COLORES[h % COLORES.length]; }

  async function api(body) {
    const r = await fetch(window.ITMA_API, { method: "POST", body: JSON.stringify(Object.assign({ token: token() }, body)) });
    return r.json();
  }

  // ---------- Estructura (se crea una sola vez) ----------
  function construir() {
    if ($("comBurbuja")) return;
    const b = el("button", "com-burbuja");
    b.id = "comBurbuja"; b.type = "button"; b.hidden = true;
    b.setAttribute("aria-label", "Abrir el chat de la comunidad");
    b.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-5.4A8 8 0 1 1 21 12z"/><path d="M8.5 11h7M8.5 14h4"/></svg><span class="com-num" id="comNum" hidden></span>';
    b.onclick = abrir;
    const aviso = el("button", "com-aviso"); aviso.id = "comAviso"; aviso.type = "button"; aviso.hidden = true; aviso.onclick = abrir;

    const v = el("section", "com-ventana"); v.id = "comVentana"; v.hidden = true;
    v.setAttribute("role", "dialog"); v.setAttribute("aria-label", "Chat de la comunidad");
    v.innerHTML =
      '<header class="com-cab">' +
        '<button type="button" class="com-ico" id="comCerrar" aria-label="Cerrar el chat"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg></button>' +
        '<div class="com-tit"><b>Comunidad ITMA</b><span>Alumnos y administradores</span></div>' +
        '<button type="button" class="com-ico" id="comNoti" aria-label="Notificaciones del grupo: activadas" title="Notificaciones del grupo"></button>' +
        '<button type="button" class="com-ico" id="comSil" aria-label="Alumnos silenciados" hidden><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4z"/><path d="M22 9l-6 6M16 9l6 6"/></svg></button>' +
      '</header>' +
      '<div class="com-feed" id="comFeed" aria-live="polite"></div>' +
      '<button type="button" class="com-nuevas" id="comNuevas" hidden></button>' +
      '<div class="com-silencio" id="comSilencio" hidden>Un administrador te silenció. Puedes leer, pero no escribir.</div>' +
      '<div class="com-resp" id="comResp" hidden><div><b id="comRespN"></b><span id="comRespT"></span></div><button type="button" class="com-x" id="comRespX" aria-label="Cancelar respuesta">✕</button></div>' +
      '<div class="com-prev" id="comPrev" hidden><img id="comPrevImg" alt="Foto elegida"><span>Agrega un texto si quieres y envía</span><button type="button" class="com-x" id="comPrevX" aria-label="Quitar la foto">✕</button></div>' +
      '<footer class="com-pie" id="comPie">' +
        '<label class="com-cam" aria-label="Enviar una foto"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg><input type="file" id="comArchivo" accept="image/*"></label>' +
        '<textarea id="comTexto" rows="1" maxlength="1000" placeholder="Escribe un mensaje…" aria-label="Mensaje"></textarea>' +
        '<button type="button" class="com-env" id="comEnviar" aria-label="Enviar"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 20l18-8L3 4v6l12 2-12 2z"/></svg></button>' +
      '</footer>' +
      '<p class="com-err" id="comErr" role="alert"></p>';

    const visor = el("div", "com-visor"); visor.id = "comVisor"; visor.hidden = true;
    visor.innerHTML = '<img id="comVisorImg" alt="Foto"><button type="button" class="com-x" aria-label="Cerrar la foto">✕</button>';
    visor.onclick = () => { visor.hidden = true; };

    const menu = el("div", "com-menu"); menu.id = "comMenu"; menu.hidden = true;
    const fondo = el("div", "com-fondo"); fondo.id = "comFondo"; fondo.hidden = true;
    fondo.onclick = cerrarMenu;
    const hoja = el("div", "com-hoja"); hoja.id = "comHoja"; hoja.hidden = true;
    hoja.addEventListener("click", e => { if (e.target === hoja) hoja.hidden = true; });

    document.body.append(b, aviso, v, fondo, menu, hoja, visor);

    $("comCerrar").onclick = () => cerrar(false);
    $("comEnviar").onclick = enviar;
    $("comArchivo").onchange = elegirFoto;
    $("comPrevX").onclick = quitarFoto;
    $("comRespX").onclick = () => { respondiendo = null; $("comResp").hidden = true; };
    $("comNuevas").onclick = alFinal;
    $("comSil").onclick = verSilenciados;
    $("comNoti").onclick = cambiarNoti;
    const t = $("comTexto");
    t.addEventListener("input", () => { t.style.height = ""; t.style.height = Math.min(t.scrollHeight, 110) + "px"; });
    t.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !matchMedia("(pointer: coarse)").matches) { e.preventDefault(); enviar(); } });
    $("comFeed").addEventListener("scroll", () => { cerrarMenu(); if (cercaDelFinal()) $("comNuevas").hidden = true; }, { passive: true });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && abierto) { if (!$("comVisor").hidden) $("comVisor").hidden = true; else cerrar(false); } });
  }

  // ---------- Pintar ----------
  function cercaDelFinal() { const f = $("comFeed"); return f.scrollHeight - f.scrollTop - f.clientHeight < 140; }
  function alFinal() { const f = $("comFeed"); f.scrollTop = f.scrollHeight; $("comNuevas").hidden = true; }

  function burbujaMsg(m) {
    const fila = el("div", "com-msg" + (m.mio ? " mio" : "") + (m.admin ? " adm" : ""));
    fila.dataset.id = m.id;
    if (!m.mio) {
      const av = el("div", "com-av", (m.nombre || "?").trim().charAt(0).toUpperCase());
      av.style.backgroundColor = m.admin ? "#f59e0b" : colorDe(m.de || m.nombre);
      ponerAvatar(av, m);
      fila.appendChild(av);
    }
    const col = el("div", "com-col");
    const b = el("div", "com-b");
    if (!m.mio) {
      const n = el("div", "com-n", m.nombre);
      if (!m.admin) n.style.color = colorDe(m.de || m.nombre);
      if (m.admin) n.appendChild(el("span", "com-tag", "ADMIN"));
      b.appendChild(n);
    }
    if (m.resp) {
      const q = el("div", "com-cita");
      q.appendChild(el("b", "", m.resp.nombre));
      q.appendChild(el("span", "", (m.resp.foto ? "📷 Foto" + (m.resp.texto ? " · " : "") : "") + (m.resp.texto || "")));
      q.onclick = () => { const o = document.querySelector('#comFeed .com-msg[data-id="' + m.resp.id + '"]'); if (o) { o.scrollIntoView({ block: "center", behavior: "smooth" }); o.classList.add("brilla"); setTimeout(() => o.classList.remove("brilla"), 1400); } };
      b.appendChild(q);
    }
    if (m.foto) {
      const f = el("button", "com-foto"); f.type = "button";
      f.setAttribute("aria-label", "Ver la foto en grande");
      const img = el("img"); img.alt = "Foto de " + m.nombre;
      f.appendChild(img);
      f.onclick = () => { if (b.dataset.largo === "1") { b.dataset.largo = ""; return; } verFoto(m.id); };
      b.appendChild(f);
      cargarMini(m.id, img);
    }
    if (m.texto) b.appendChild(el("p", "com-t", m.texto));
    b.appendChild(el("div", "com-h", fHora.format(m.hora)));
    col.appendChild(b);
    col.appendChild(el("div", "com-reac"));
    fila.appendChild(col);
    mantener(b, m);
    pintarReac(fila, m.id);
    return fila;
  }

  function pintarTodo() {
    const feed = $("comFeed");
    feed.replaceChildren();
    if (!datos.msgs.length) {
      const v = el("div", "com-vacio");
      v.appendChild(el("strong", "", "👋 Bienvenido a la comunidad"));
      v.appendChild(el("span", "", "Comparte tus resultados con una foto, pregunta y apoya a los demás."));
      feed.appendChild(v); return;
    }
    let dia = "";
    datos.msgs.forEach(m => {
      const d = etiquetaDia(m.hora);
      if (d !== dia) { dia = d; feed.appendChild(el("div", "com-dia", d)); }
      feed.appendChild(burbujaMsg(m));
    });
    alFinal();
  }

  function agregar(nuevas) {
    const feed = $("comFeed");
    const abajo = cercaDelFinal();
    if (feed.querySelector(".com-vacio")) feed.replaceChildren();
    const dias = feed.querySelectorAll(".com-dia");
    let dia = dias.length ? dias[dias.length - 1].textContent : "";
    nuevas.forEach(m => {
      if (feed.querySelector('.com-msg[data-id="' + m.id + '"]')) return;
      const d = etiquetaDia(m.hora);
      if (d !== dia) { dia = d; feed.appendChild(el("div", "com-dia", d)); }
      feed.appendChild(burbujaMsg(m));
    });
    if (abajo || nuevas.some(m => m.mio)) alFinal();
    else { const n = $("comNuevas"); n.textContent = "↓ Mensajes nuevos"; n.hidden = false; }
  }

  function pintarReac(fila, id) {
    const c = fila.querySelector(".com-reac"); if (!c) return;
    c.replaceChildren();
    const r = (datos.reac || {})[id]; if (!r || !r.c) return;
    Object.keys(r.c).sort((a, b) => r.c[b] - r.c[a]).forEach(e => {
      const chip = el("button", "com-chip" + (r.m === e ? " mia" : "")); chip.type = "button";
      chip.appendChild(el("span", "", e));
      if (r.c[e] > 1) chip.appendChild(el("b", "", String(r.c[e])));
      chip.onclick = () => verQuien(id);
      c.appendChild(chip);
    });
  }
  function repintarReac() { document.querySelectorAll("#comFeed .com-msg").forEach(n => pintarReac(n, Number(n.dataset.id))); }

  function pintarEstado() {
    const n = datos.msgs.filter(m => m.id > visto && !m.mio).length;
    const num = $("comNum");
    if (num) { num.hidden = abierto || n === 0; num.textContent = n > 99 ? "99+" : String(n); }
    $("comSilencio").hidden = !silenciado;
    $("comPie").hidden = silenciado;
    $("comSil").hidden = !esAdmin;
    const b = $("comNoti");
    b.innerHTML = noti
      ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>'
      : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 8a6 6 0 0 1 9.6-4.8M18 8c0 7 3 8 3 8H8M3 16s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/><path d="M3 3l18 18"/></svg>';
    b.classList.toggle("apagado", !noti);
    b.setAttribute("aria-label", "Notificaciones del grupo: " + (noti ? "activadas" : "apagadas"));
  }

  async function cambiarNoti() {
    const nuevo = !noti;
    noti = nuevo; pintarEstado();
    try {
      const r = await api({ action: "comNotiSet", activar: nuevo });
      if (r.error) throw new Error(r.error);
      error(nuevo ? "Te avisaremos de los mensajes nuevos del grupo." : "Ya no te llegarán notificaciones del grupo (las señales siguen llegando).");
    } catch (e) { noti = !nuevo; pintarEstado(); error("No se pudo cambiar. Revisa tu conexión."); }
  }

  // ---------- Fotos ----------
  async function cargarMini(id, img) {
    if (fotos.has(id)) { img.src = fotos.get(id); return; }
    try {
      const r = await api({ action: "comFoto", id, mini: true });
      if (r.foto) { fotos.set(id, r.foto); img.src = r.foto; }
    } catch (e) {}
  }
  async function verFoto(id) {
    const v = $("comVisor"), img = $("comVisorImg");
    img.src = fotos.get(id) || ""; v.hidden = false;
    try { const r = await api({ action: "comFoto", id }); if (r.foto && !v.hidden) img.src = r.foto; } catch (e) {}
  }
  // Reduce la foto por pasos (se ve más nítida que de un solo salto) y la guarda en JPEG
  function cargarImagen(archivo) {
    return new Promise((ok, mal) => {
      const url = URL.createObjectURL(archivo);
      const im = new Image();
      im.onload = () => ok({ im, url });
      im.onerror = () => { URL.revokeObjectURL(url); mal(new Error("No se pudo leer la foto.")); };
      im.src = url;
    });
  }
  function reducir(im, lado, calidad) {
    let w = im.naturalWidth || im.width, h = im.naturalHeight || im.height;
    const k = Math.min(1, lado / Math.max(w, h));
    const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k));
    let fuente = im, fw = w, fh = h;
    while (fw / 2 > W) {
      const c = document.createElement("canvas");
      c.width = Math.round(fw / 2); c.height = Math.round(fh / 2);
      const g = c.getContext("2d"); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
      g.drawImage(fuente, 0, 0, c.width, c.height);
      fuente = c; fw = c.width; fh = c.height;
    }
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
    g.drawImage(fuente, 0, 0, W, H);
    return c.toDataURL("image/jpeg", calidad);
  }
  async function elegirFoto() {
    const a = $("comArchivo").files[0];
    $("comArchivo").value = "";
    if (!a) return;
    if (!/^image\//.test(a.type)) { error("Elige una imagen."); return; }
    try {
      const { im, url } = await cargarImagen(a);
      // Grande para verla en pantalla completa (capturas de MT5 legibles) y mediana para el chat
      let full = reducir(im, 2048, 0.88);
      if (full.length > 4200000) full = reducir(im, 1600, 0.82);
      const mini = reducir(im, 720, 0.8);
      URL.revokeObjectURL(url);
      fotoLista = { full, mini };
      $("comPrevImg").src = mini;
      $("comPrev").hidden = false;
      $("comTexto").focus();
    } catch (e) { error(e.message); }
  }
  function quitarFoto() { fotoLista = null; $("comPrev").hidden = true; }

  // ---------- Enviar ----------
  function error(t) { $("comErr").textContent = t || ""; if (t) setTimeout(() => { if ($("comErr").textContent === t) $("comErr").textContent = ""; }, 5000); }
  let temporal = 0;
  async function enviar() {
    const t = $("comTexto"), texto = t.value.trim();
    if (!texto && !fotoLista) return;
    error("");
    const cuerpo = { action: "comEnviar", texto };
    const foto = fotoLista;
    if (foto) { cuerpo.foto = foto.full; cuerpo.fotoMini = foto.mini; }
    const resp = respondiendo;
    if (resp) cuerpo.resp = resp.id;
    // 1) Se ve de una vez en el chat, con el reloj de "enviando"
    const tmpId = "t" + (++temporal);
    const provisional = {
      id: tmpId, mio: true, nombre: "Tú", texto, foto: !!foto, hora: Date.now(),
      resp: resp ? { id: resp.id, nombre: resp.mio ? "Tú" : resp.nombre, texto: (resp.texto || "").slice(0, 90), foto: !!resp.foto } : null
    };
    if (foto) fotos.set(tmpId, foto.mini);
    t.value = ""; t.style.height = ""; quitarFoto();
    respondiendo = null; $("comResp").hidden = true;
    const nodo = burbujaMsg(provisional);
    nodo.classList.add("enviando");
    const feed = $("comFeed");
    if (feed.querySelector(".com-vacio")) feed.replaceChildren();
    feed.appendChild(nodo); alFinal();
    // 2) Se envía; al confirmar queda como mensaje normal
    try {
      const r = await api(cuerpo);
      if (r.error) throw new Error(r.error);
      if (foto) fotos.set(r.msg.id, foto.mini);
      fotos.delete(tmpId);
      if (!datos.msgs.some(m => m.id === r.msg.id)) datos.msgs.push(r.msg);
      datos.ultimo = Math.max(datos.ultimo, r.msg.id);
      guardarLS("itma_com_cache", datos);
      if (document.querySelector('#comFeed .com-msg[data-id="' + r.msg.id + '"]')) nodo.remove(); // ya llegó por la actualización
      else if (nodo.isConnected) nodo.replaceWith(burbujaMsg(r.msg));
      else if (abierto) { $("comFeed").appendChild(burbujaMsg(r.msg)); alFinal(); }
      marcarVisto();
      // 3) La notificación a los demás va aparte: el que escribe no espera por ella
      api({ action: "comAvisar", id: r.msg.id }).catch(() => {});
    } catch (e) {
      const msg = e && e.message && e.message !== "Failed to fetch" ? e.message : "No se pudo enviar. Revisa tu conexión.";
      if (/silenci/.test(msg)) { silenciado = true; pintarEstado(); }
      nodo.classList.remove("enviando"); nodo.classList.add("fallo");
      const h = nodo.querySelector(".com-h");
      if (h) h.textContent = "No se envió · toca para reintentar";
      nodo.onclick = () => {
        nodo.remove();
        $("comTexto").value = texto;
        if (foto) { fotoLista = foto; $("comPrevImg").src = foto.mini; $("comPrev").hidden = false; }
        if (resp) responder(resp);
        enviar();
      };
      error(msg);
    }
  }

  // ---------- Mantener oprimido: reaccionar, responder, borrar, silenciar ----------
  function mantener(nodo, m) {
    let t = null, x0 = 0, y0 = 0;
    const cancelar = () => { clearTimeout(t); t = null; };
    nodo.addEventListener("pointerdown", e => {
      if (e.target.closest(".com-chip, .com-cita")) return;
      x0 = e.clientX; y0 = e.clientY; cancelar();
      nodo.dataset.largo = "";
      t = setTimeout(() => { t = null; nodo.dataset.largo = "1"; abrirMenu(nodo, m); }, 450);
    });
    nodo.addEventListener("pointermove", e => { if (t && (Math.abs(e.clientX - x0) > 10 || Math.abs(e.clientY - y0) > 10)) cancelar(); });
    ["pointerup", "pointercancel", "pointerleave"].forEach(ev => nodo.addEventListener(ev, cancelar));
    nodo.addEventListener("contextmenu", e => { e.preventDefault(); cancelar(); abrirMenu(nodo, m); });
  }
  function cerrarMenu() {
    $("comMenu").hidden = true; $("comFondo").hidden = true;
    document.querySelectorAll(".com-b.elegida").forEach(n => n.classList.remove("elegida"));
  }
  function abrirMenu(nodo, m) {
    cerrarMenu();
    try { navigator.vibrate && navigator.vibrate(15); } catch (e) {}
    const menu = $("comMenu"); menu.replaceChildren();
    const mia = ((datos.reac || {})[m.id] || {}).m || "";
    const fila = el("div", "com-emojis");
    emojis.forEach(e => {
      const b = el("button", mia === e ? "mia" : "", e); b.type = "button";
      b.setAttribute("aria-label", "Reaccionar con " + e);
      b.onclick = () => { cerrarMenu(); reaccionar(m.id, e); };
      fila.appendChild(b);
    });
    menu.appendChild(fila);
    const op = (txt, fn, cls) => { const b = el("button", "com-op" + (cls ? " " + cls : ""), txt); b.type = "button"; b.onclick = () => { cerrarMenu(); fn(); }; menu.appendChild(b); };
    if (!silenciado) op("↩  Responder", () => responder(m));
    if (m.texto && navigator.clipboard) op("⧉  Copiar texto", () => navigator.clipboard.writeText(m.texto).catch(() => {}));
    if (m.mio || esAdmin) op("🗑  Borrar para todos", () => borrar(m), "peligro");
    if (esAdmin && !m.mio && !m.admin) op("🔇  Silenciar a " + m.nombre, () => silenciar(m), "peligro");
    nodo.classList.add("elegida");
    $("comFondo").hidden = false; menu.hidden = false;
    const r = nodo.getBoundingClientRect(), w = menu.offsetWidth || 290, h = menu.offsetHeight || 200;
    menu.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + "px";
    menu.style.top = (r.bottom + h + 12 < innerHeight ? r.bottom + 8 : Math.max(8, r.top - h - 8)) + "px";
  }
  function responder(m) {
    respondiendo = m;
    $("comRespN").textContent = m.mio ? "Tú" : m.nombre;
    $("comRespT").textContent = (m.foto ? "📷 Foto" + (m.texto ? " · " : "") : "") + (m.texto || "");
    $("comResp").hidden = false;
    $("comTexto").focus();
  }
  async function borrar(m) {
    if (!confirm("¿Borrar este mensaje para todos?")) return;
    try {
      const r = await api({ action: "comBorrar", id: m.id });
      if (r.error) { error(r.error); return; }
      datos.msgs = datos.msgs.filter(x => x.id !== m.id);
      guardarLS("itma_com_cache", datos);
      const n = document.querySelector('#comFeed .com-msg[data-id="' + m.id + '"]'); if (n) n.remove();
    } catch (e) { error("No se pudo borrar. Revisa tu conexión."); }
  }
  async function silenciar(m) {
    if (!confirm("¿Silenciar a " + m.nombre + "? Podrá leer el chat, pero no escribir.")) return;
    try { const r = await api({ action: "comSilenciar", id: m.id, silenciar: true }); error(r.error || (m.nombre + " quedó silenciado.")); } catch (e) { error("No se pudo. Revisa tu conexión."); }
  }
  async function verSilenciados() {
    const hoja = $("comHoja"); const caja = el("div", "com-hoja-caja");
    caja.appendChild(el("h4", "", "Alumnos silenciados"));
    hoja.replaceChildren(caja); hoja.hidden = false;
    try {
      const r = await api({ action: "comSilenciados" });
      if (r.error) { caja.appendChild(el("p", "", r.error)); return; }
      if (!r.lista.length) caja.appendChild(el("p", "com-mut", "Nadie está silenciado."));
      r.lista.forEach(a => {
        const f = el("div", "com-hoja-fila"); f.appendChild(el("span", "", a.nombre));
        const b = el("button", "com-quitar", "Permitir escribir"); b.type = "button";
        b.onclick = async () => { b.disabled = true; await api({ action: "comPermitir", email: a.email }); f.remove(); };
        f.appendChild(b); caja.appendChild(f);
      });
    } catch (e) { caja.appendChild(el("p", "", "No se pudo cargar.")); }
    const ok = el("button", "com-hoja-cerrar", "Cerrar"); ok.type = "button"; ok.onclick = () => { hoja.hidden = true; };
    caja.appendChild(ok);
  }

  async function reaccionar(id, emoji) {
    const antes = JSON.parse(JSON.stringify((datos.reac || {})[id] || null));
    const r = Object.assign({ c: {}, q: {}, m: "" }, JSON.parse(JSON.stringify(antes || {})));
    if (r.m) { r.c[r.m]--; if (!r.c[r.m]) delete r.c[r.m]; r.q[r.m] = (r.q[r.m] || []).filter(n => n !== "Tú"); }
    if (r.m === emoji) r.m = ""; else { r.c[emoji] = (r.c[emoji] || 0) + 1; (r.q[emoji] = r.q[emoji] || []).push("Tú"); r.m = emoji; }
    datos.reac = datos.reac || {}; datos.reac[id] = r; repintarUno(id);
    try {
      const x = await api({ action: "comReac", id, emoji });
      if (x.error) throw new Error(x.error);
      if (x.reac) datos.reac[id] = x.reac; else delete datos.reac[id];
    } catch (e) { if (antes) datos.reac[id] = antes; else delete datos.reac[id]; error("No se pudo enviar la reacción."); }
    repintarUno(id);
  }
  function repintarUno(id) { const n = document.querySelector('#comFeed .com-msg[data-id="' + id + '"]'); if (n) pintarReac(n, id); }
  function verQuien(id) {
    const r = (datos.reac || {})[id]; if (!r) return;
    const hoja = $("comHoja"), caja = el("div", "com-hoja-caja");
    const total = Object.values(r.c).reduce((a, b) => a + b, 0);
    caja.appendChild(el("h4", "", total + (total === 1 ? " reacción" : " reacciones")));
    Object.keys(r.q || {}).forEach(e => (r.q[e] || []).forEach(n => {
      const f = el("div", "com-hoja-fila"); f.appendChild(el("span", "", n)); f.appendChild(el("span", "com-hoja-e", e));
      if (n === "Tú") { const q = el("button", "com-quitar", "Toca para quitar"); q.type = "button"; q.onclick = () => { hoja.hidden = true; reaccionar(id, e); }; f.appendChild(q); }
      caja.appendChild(f);
    }));
    const ok = el("button", "com-hoja-cerrar", "Cerrar"); ok.type = "button"; ok.onclick = () => { hoja.hidden = true; };
    caja.appendChild(ok); hoja.replaceChildren(caja); hoja.hidden = false;
  }

  // ---------- Servidor ----------
  function avisar(nuevas) {
    const ultima = nuevas.filter(m => !m.mio).pop();
    if (!ultima || abierto) return;
    const a = $("comAviso"); a.replaceChildren();
    a.appendChild(el("b", "", ultima.nombre));
    a.appendChild(el("span", "", (ultima.foto ? "📷 Foto" + (ultima.texto ? " · " : "") : "") + (ultima.texto || "").slice(0, 70)));
    a.hidden = false;
    clearTimeout(avisar.t); avisar.t = setTimeout(() => { a.hidden = true; }, 6000);
  }
  // Los mensajes que aún se están enviando quedan siempre de últimos
  function mantenerPendientesAlFinal() {
    const feed = $("comFeed");
    feed.querySelectorAll(".com-msg.enviando, .com-msg.fallo").forEach(n => feed.appendChild(n));
  }
  async function actualizar() {
    if (!conectado || cargando || !window.ITMA_API || !token()) return;
    cargando = true;
    try {
      const desde = datos.ultimo;
      const r = await api({ action: "comLista", desde });
      if (!r || r.error) return;
      esAdmin = !!r.admin; silenciado = !!r.silenciado;
      if (r.noti !== undefined) noti = !!r.noti;
      if (Array.isArray(r.emojis) && r.emojis.length) emojis = r.emojis;
      if (r.avatares) setTimeout(() => revisarAvatares(r.avatares), 0);
      if (Array.isArray(r.ids)) {
        const vivos = new Set(r.ids);
        const antes = datos.msgs.length;
        datos.msgs = datos.msgs.filter(m => m.id > desde || vivos.has(m.id));
        if (antes !== datos.msgs.length && abierto) document.querySelectorAll("#comFeed .com-msg:not(.enviando):not(.fallo)").forEach(n => { if (!vivos.has(Number(n.dataset.id))) n.remove(); });
      }
      if (r.ultimo < desde) { datos = { ultimo: 0, msgs: [], reac: {} }; cargando = false; return actualizar(); }
      const nuevas = (r.msgs || []).filter(m => m.id > desde);
      datos.msgs = datos.msgs.concat(nuevas).slice(-300);
      datos.ultimo = Math.max(r.ultimo || 0, datos.ultimo);
      const cambioReac = JSON.stringify(r.reac || {}) !== JSON.stringify(datos.reac || {});
      datos.reac = r.reac || {};
      guardarLS("itma_com_cache", datos);
      if (abierto) {
        if (desde === 0) pintarTodo(); else if (nuevas.length) { agregar(nuevas); mantenerPendientesAlFinal(); }
        if (cambioReac) repintarReac();
        marcarVisto();
      } else if (desde > 0 && nuevas.length) avisar(nuevas);
      pintarEstado();
    } catch (e) {
    } finally { cargando = false; }
  }
  function marcarVisto() { visto = datos.ultimo; guardarLS("itma_com_visto", visto); pintarEstado(); }
  function programar() {
    clearTimeout(timer);
    if (!conectado) return;
    timer = setTimeout(() => { if (!document.hidden) actualizar(); programar(); }, abierto ? RAPIDO : LENTO);
  }

  // ---------- Abrir y cerrar ----------
  function abrir() {
    if (!conectado) return;
    $("comAviso").hidden = true;
    if (!abierto) {
      abierto = true;
      $("comVentana").hidden = false;
      document.body.classList.add("com-abierto");
      if (matchMedia("(max-width: 700px)").matches && location.hash !== "#comunidad") history.pushState({ com: true }, "", "#comunidad");
      pintarTodo(); marcarVisto();
    }
    actualizar(); programar();
  }
  function cerrar(desdeHistorial) {
    if (!abierto) return;
    abierto = false; cerrarMenu();
    $("comVentana").hidden = true; $("comHoja").hidden = true; $("comVisor").hidden = true;
    document.body.classList.remove("com-abierto");
    if (!desdeHistorial && location.hash === "#comunidad") history.back();
    pintarEstado(); programar();
  }
  window.addEventListener("popstate", () => { if (abierto && location.hash !== "#comunidad") cerrar(true); });

  // ---------- Sesión (la maneja app.js) ----------
  document.addEventListener("itma:usuario", e => {
    construir();
    const u = e.detail || {};
    if (u.conectado) {
      const primera = !conectado;
      conectado = true;
      $("comBurbuja").hidden = false;
      if (primera) {
        datos = leerLS("itma_com_cache", datos) || datos;
        if (!Array.isArray(datos.msgs)) datos = { ultimo: 0, msgs: [], reac: {} };
        visto = Number(leerLS("itma_com_visto", 0)) || 0;
        pintarEstado(); actualizar(); programar();
        if (abrirAlEntrar || location.hash === "#comunidad") { abrirAlEntrar = false; abrir(); }
      }
    } else {
      conectado = false; cerrar(true); clearTimeout(timer);
      $("comBurbuja").hidden = true; $("comAviso").hidden = true;
      datos = { ultimo: 0, msgs: [], reac: {} }; visto = 0; fotos.clear();
      try { localStorage.removeItem("itma_com_cache"); localStorage.removeItem("itma_com_visto"); } catch (x) {}
    }
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && conectado) actualizar(); });
  // Notificaciones (notificaciones.js): llegó un mensaje del grupo o tocaron la notificación
  document.addEventListener("itma:com-recibido", () => { if (conectado) actualizar(); });
  document.addEventListener("itma:abrir-comunidad", () => { if (conectado) abrir(); else abrirAlEntrar = true; });
})();

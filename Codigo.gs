// =====================================================================
//  ITMA Academy · Backend de la plataforma de clases (Apps Script)
//  Versión 2 — claves cifradas, sesiones con token y permisos revisados
// =====================================================================
//
//  ANTES DE PUBLICAR (una sola vez):
//  1. Configuración del proyecto (⚙️) → Propiedades del script → Agregar:
//       ADMIN_PASSWORD = una clave larga (mínimo 12 caracteres)
//     Ya NO va escrita en este archivo.
//  2. Implementar → Administrar implementaciones → ✏️ Editar →
//     Versión: "Nueva versión" → Implementar. Así la URL /exec no cambia.
//
//  NOTIFICACIONES PUSH (opcional): para que el bot de señales pueda pedir la
//  lista de celulares, agrega también la propiedad:
//       BOT_SECRET = una clave larga (mínimo 24 caracteres) que solo tenga el bot
//
//  Las contraseñas de los alumnos se guardan cifradas (hash con sal).
//  Las que estaban en texto plano se convierten solas la próxima vez
//  que cada alumno entra. Nadie, ni el profesor, puede volver a verlas.
// =====================================================================

// ============ CONFIGURA ESTAS LÍNEAS ============
// Un módulo = una carpeta de Drive. Agrega o quita líneas según tus carpetas.
const MODULOS = [
  { nombre: 'Clases 2026', id: '1SkmCdbD-KeuUZiLGu-KApjIPLpQuv3jC' },
  { nombre: 'Clases 2025', id: '1nd4iQXrpVKG6x_L2zfzHqRwIvRv-pDMh' },
  { nombre: 'Clases 2024', id: '1V_r_TdP5FoS7a-ImO9YhBJfEXjZnALYv' }
];
// Área "Portugués": carpetas con videos y PDFs. Agrega una línea por unidad.
const MODULOS_PT = [
  { nombre: 'Clases de portugues', id: '1YKUjOKUl_EBxM1jBNR0llmCReNEcrz41' },
  { nombre: 'Material PDF', id: '1HZMXUo588GkmueB6fhLTgnYScgJOm6h7' }
];

const AREAS = ['Trading', 'Portugués'];
const SITE_URL = 'https://indicesteammasteracademy-pixel.github.io/ClasesITMA2/';
// App móvil (PWA): las notificaciones abren aquí el chat de señales
const APP_MOVIL_URL = 'https://indicesteammasteracademy-pixel.github.io/ITMAMOVIL/';
// Si es true, te llega un correo cada vez que un alumno hace una pregunta
const AVISAR_PREGUNTAS = true;
// Cuánto dura una sesión antes de pedir entrar de nuevo
const HORAS_SESION_ALUMNO = 24 * 14; // 14 días
const HORAS_SESION_PROF = 12;
// ===============================================

const ITERACIONES_HASH = 1000;
const P = () => PropertiesService.getScriptProperties();

// Ejecútala desde el editor para comprobar la configuración.
function verificarConfig() {
  MODULOS.concat(MODULOS_PT).forEach(m => {
    try {
      const c = DriveApp.getFolderById(m.id);
      Logger.log('OK    ' + m.nombre + ' -> carpeta "' + c.getName() + '"');
    } catch (e) {
      Logger.log('ERROR ' + m.nombre + ' -> no se pudo abrir (revisa el ID)');
    }
  });
  const k = P().getProperty('ADMIN_PASSWORD');
  Logger.log(!k ? 'ERROR Falta la propiedad ADMIN_PASSWORD'
    : k.length < 12 ? 'ERROR ADMIN_PASSWORD es muy corta (mínimo 12)'
    : 'OK    ADMIN_PASSWORD configurada');
  const b = P().getProperty('BOT_SECRET');
  Logger.log(!b ? 'AVISO Falta BOT_SECRET (el bot no podrá pedir la lista de celulares)'
    : b.length < 24 ? 'ERROR BOT_SECRET es muy corta (mínimo 24)'
    : 'OK    BOT_SECRET configurada · ' + tokensActivos().length + ' celulares registrados');
}

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o))
    .setMimeType(ContentService.MimeType.JSON);
}

// Todos los módulos juntos: Trading (área 0) y Portugués (área 1)
function todos() {
  return MODULOS.map(m => ({ nombre: m.nombre, id: m.id, area: 0 }))
    .concat(MODULOS_PT.map(m => ({ nombre: m.nombre, id: m.id, area: 1 })));
}

function carpeta(m) {
  const t = todos();
  const k = Number(m) || 0;
  return DriveApp.getFolderById((t[k] || t[0]).id);
}

function nombresModulos() { return todos().map(m => m.nombre); }
function modAreas() { return todos().map(m => m.area); }

// ¿El archivo está dentro de alguna carpeta de módulos?
function enModulos(f) {
  const ids = todos().map(m => m.id);
  const padres = f.getParents();
  while (padres.hasNext()) {
    if (ids.indexOf(padres.next().getId()) !== -1) return true;
  }
  return false;
}

// Lista los videos de todos los módulos. Si el video está bloqueado, no se entrega su ID.
function listar(admin) {
  const out = [];
  todos().forEach((mod, k) => {
    if (!mod.id || mod.id.indexOf('PEGA') === 0) return;
    let files;
    try { files = DriveApp.getFolderById(mod.id).getFiles(); } catch (e) { return; }
    const lote = [];
    while (files.hasNext()) {
      const f = files.next();
      const mt = f.getMimeType();
      const esPdf = mt === 'application/pdf';
      if (mt.indexOf('video') !== 0 && !esPdf) continue;
      let m = {};
      try { m = JSON.parse(f.getDescription() || '{}'); } catch (e) {}
      const locked = !!m.locked;
      lote.push({
        title: m.title || f.getName(),
        locked: locked,
        date: f.getDateCreated().getTime(),
        mod: k,
        tipo: esPdf ? 'pdf' : 'video',
        id: (admin || !locked) ? f.getId() : ''
      });
    }
    lote.sort((a, b) => a.date - b.date);
    lote.forEach(x => out.push(x));
  });
  return out;
}

// ---------- Contraseñas cifradas ----------
// Formato guardado: h1$sal$hash  (las viejas en texto plano se migran al entrar)
function hashClave(clave, sal) {
  let h = sal + '|' + clave;
  for (let i = 0; i < ITERACIONES_HASH; i++) {
    h = Utilities.base64Encode(Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256, h + sal, Utilities.Charset.UTF_8));
  }
  return h;
}

function crearHash(clave) {
  const sal = Utilities.getUuid().replace(/-/g, '');
  return 'h1$' + sal + '$' + hashClave(clave, sal);
}

function esHash(guardado) { return String(guardado || '').indexOf('h1$') === 0; }

// Comparación de tiempo constante
function iguales(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function claveCoincide(guardado, clave) {
  if (guardado === null || guardado === undefined) return false;
  if (esHash(guardado)) {
    const p = guardado.split('$');
    return iguales(hashClave(clave, p[1]), p[2]);
  }
  return iguales(guardado, clave); // formato viejo (texto plano)
}

// ---------- Alumnos registrados ----------
// a:correo -> hash de la contraseña · n:correo -> nombre · r:correo -> 'admin'
// pwchange:correo -> '1' si debe cambiar su contraseña temporal
function limpiarCorreo(c) { return String(c || '').trim().toLowerCase(); }

function esAdminRol(email) {
  return P().getProperty('r:' + limpiarCorreo(email)) === 'admin';
}

function nombreAlumno(email) {
  return P().getProperty('n:' + limpiarCorreo(email)) || '';
}

function esCorreo(c) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c); }

// Máximo 5 intentos fallidos por correo cada 10 minutos
function validarAlumno(email, code, permitirCambioPendiente) {
  email = limpiarCorreo(email);
  code = String(code || '').trim();
  const cache = CacheService.getScriptCache();
  const k = 'f:' + email;
  const fallos = Number(cache.get(k) || 0);
  if (fallos >= 5) return { ok: false, error: 'Demasiados intentos. Espera 10 minutos.' };
  const props = P();
  const guardado = props.getProperty('a:' + email);
  if (code && claveCoincide(guardado, code)) {
    if (!esHash(guardado)) props.setProperty('a:' + email, crearHash(code)); // migración
    if (!permitirCambioPendiente && props.getProperty('pwchange:' + email) === '1') {
      return { ok: false, error: 'Debes cambiar tu contraseña temporal antes de continuar.' };
    }
    cache.remove(k);
    return { ok: true };
  }
  cache.put(k, String(fallos + 1), 600);
  return { ok: false, error: 'Correo o contraseña incorrectos' };
}

// Clave temporal aleatoria: UUID de Google como base, más variedad de caracteres.
function generarClaveTemporal() {
  const may = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const min = 'abcdefghijkmnopqrstuvwxyz';
  const num = '23456789';
  const esp = '!@#$%*-_';
  const todos = may + min + num + esp;
  const base = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  let clave = [
    may[parseInt(base.slice(0, 2), 16) % may.length],
    min[parseInt(base.slice(2, 4), 16) % min.length],
    num[parseInt(base.slice(4, 6), 16) % num.length],
    esp[parseInt(base.slice(6, 8), 16) % esp.length]
  ];
  for (let i = 4; i < 18; i++) {
    const h = base.slice(i * 2, i * 2 + 2);
    clave.push(todos[parseInt(h, 16) % todos.length]);
  }
  for (let i = clave.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = clave[i]; clave[i] = clave[j]; clave[j] = t;
  }
  return clave.join('');
}

function validarNuevaClave(clave) {
  clave = String(clave || '');
  if (clave.length < 12) return 'La contraseña debe tener al menos 12 caracteres.';
  if (clave.length > 128) return 'La contraseña no puede superar 128 caracteres.';
  if (clave !== clave.trim()) return 'No uses espacios al inicio o al final.';
  if (!/[A-Z]/.test(clave)) return 'Incluye al menos una letra mayúscula.';
  if (!/[a-z]/.test(clave)) return 'Incluye al menos una letra minúscula.';
  if (!/[0-9]/.test(clave)) return 'Incluye al menos un número.';
  if (!/[^A-Za-z0-9]/.test(clave)) return 'Incluye al menos un carácter especial.';
  return '';
}

// ---------- Clave del profesor principal (en Propiedades del script) ----------
// Máximo 10 intentos fallidos cada 10 minutos. Una sesión ya abierta no se ve
// afectada por el bloqueo, porque usa su token.
function validarProfesor(pass) {
  const k = P().getProperty('ADMIN_PASSWORD');
  if (!k) return 'Falta configurar ADMIN_PASSWORD en las propiedades del script.';
  if (k.length < 12) return 'La clave de profesor configurada es muy corta (mínimo 12 caracteres).';
  const cache = CacheService.getScriptCache();
  const fallos = Number(cache.get('f:admin') || 0);
  if (fallos >= 10) return 'Demasiados intentos. Espera 10 minutos.';
  if (!iguales(String(pass || '').trim(), k.trim())) {
    cache.put('f:admin', String(fallos + 1), 600);
    return 'Clave incorrecta';
  }
  cache.remove('f:admin');
  return '';
}

// ---------- Sesiones con token firmado ----------
// El navegador guarda solo el token, nunca la contraseña. El token caduca y deja
// de servir si cambia la contraseña, si se borra el alumno o si cambia ADMIN_PASSWORD.
function secreto() {
  const props = P();
  let s = props.getProperty('SECRETO_TOKEN');
  if (!s) {
    s = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('SECRETO_TOKEN', s);
  }
  return s;
}

function firmar(txt) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(txt, secreto()));
}

function huella(txt) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, String(txt), Utilities.Charset.UTF_8)).slice(0, 16);
}

function huellaActual(rol, email) {
  if (rol === 'prof') return huella('prof|' + (P().getProperty('ADMIN_PASSWORD') || ''));
  return huella('al|' + (P().getProperty('a:' + email) || ''));
}

function crearToken(rol, email) {
  const horas = rol === 'prof' ? HORAS_SESION_PROF : HORAS_SESION_ALUMNO;
  const datos = { r: rol, e: email || '', x: Date.now() + horas * 3600000, f: huellaActual(rol, email) };
  const cuerpo = Utilities.base64EncodeWebSafe(JSON.stringify(datos));
  return cuerpo + '.' + firmar(cuerpo);
}

function leerToken(token) {
  token = String(token || '');
  const i = token.indexOf('.');
  if (i < 1) return null;
  const cuerpo = token.slice(0, i);
  if (!iguales(firmar(cuerpo), token.slice(i + 1))) return null;
  let d;
  try { d = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(cuerpo)).getDataAsString()); }
  catch (e) { return null; }
  if (!d || !d.x || d.x < Date.now()) return null;
  if (d.r !== 'prof' && d.r !== 'alumno') return null;
  if (d.r === 'alumno') {
    if (P().getProperty('a:' + d.e) === null) return null;
    if (P().getProperty('pwchange:' + d.e) === '1') return null;
  }
  if (!iguales(d.f, huellaActual(d.r, d.e))) return null;
  return { tipo: d.r, email: d.e };
}

// Quién hace la petición, según su token
function sesion(d) {
  const s = leerToken(d.token);
  if (!s) return { error: 'Tu sesión venció. Vuelve a entrar.', sesion: true };
  s.principal = s.tipo === 'prof';
  s.admin = s.principal || esAdminRol(s.email);
  return s;
}

// Lo que recibe el navegador al entrar o recargar
function datosSesion(s, vistaAdmin) {
  const verTodo = s.principal || (vistaAdmin && s.admin);
  const out = {
    rol: s.principal ? 'prof' : 'alumno',
    admin: s.admin,
    clases: listar(verTodo),
    modulos: nombresModulos(),
    areas: AREAS,
    modAreas: modAreas()
  };
  if (!s.principal) {
    out.email = s.email;
    out.nombre = nombreAlumno(s.email);
    out.foto = obtenerFotoPerfil(s.email);
    out.vistos = obtenerVistos(s.email);
  }
  return out;
}

// ---------- Notificaciones push (celulares de los alumnos) ----------
// p:correo -> [{t: token de Firebase, pl: 'android'|'ios'|'web', f: fecha}]  (máx. 5 por alumno)
function leerTokens(email) {
  try { return JSON.parse(P().getProperty('p:' + email) || '[]'); } catch (e) { return []; }
}

function guardarTokens(email, lista) {
  if (lista.length) P().setProperty('p:' + email, JSON.stringify(lista));
  else P().deleteProperty('p:' + email);
}

// Celulares de todos los alumnos que siguen registrados
function tokensActivos() {
  const all = P().getProperties();
  const vistos = {};
  const out = [];
  Object.keys(all).filter(k => k.indexOf('p:') === 0).forEach(k => {
    if (all['a:' + k.slice(2)] === undefined) return; // alumno borrado
    let lista = [];
    try { lista = JSON.parse(all[k] || '[]'); } catch (e) {}
    lista.forEach(x => { if (x.t && !vistos[x.t]) { vistos[x.t] = 1; out.push(x.t); } });
  });
  return out;
}

// Quita estos tokens de todos los alumnos (celulares desinstalados o tokens vencidos)
function quitarTokens(tokens, exceptoEmail) {
  if (!tokens.length) return 0;
  const set = {};
  tokens.forEach(t => { set[t] = 1; });
  const all = P().getProperties();
  let n = 0;
  Object.keys(all).filter(k => k.indexOf('p:') === 0).forEach(k => {
    const email = k.slice(2);
    if (email === exceptoEmail) return;
    let lista = [];
    try { lista = JSON.parse(all[k] || '[]'); } catch (e) {}
    const nueva = lista.filter(x => !set[x.t]);
    if (nueva.length !== lista.length) { n += lista.length - nueva.length; guardarTokens(email, nueva); }
  });
  return n;
}

// El bot se identifica con BOT_SECRET. Máximo 20 intentos fallidos cada 10 minutos.
function validarBot(secreto) {
  const k = P().getProperty('BOT_SECRET');
  if (!k || k.length < 24) return 'Falta configurar BOT_SECRET (mínimo 24 caracteres) en las propiedades del script.';
  const cache = CacheService.getScriptCache();
  const fallos = Number(cache.get('f:bot') || 0);
  if (fallos >= 20) return 'Demasiados intentos. Espera 10 minutos.';
  if (!iguales(String(secreto || ''), k)) {
    cache.put('f:bot', String(fallos + 1), 600);
    return 'BOT_SECRET incorrecto';
  }
  return '';
}

// ---------- Canal de señales (chat de la app) ----------
// Archivo itma_senales.json en tu Drive: {ultimo: n, senales: [...]} con las últimas 100.
// senalFijado -> {texto, fecha}: el mensaje fijado arriba del chat (lo edita el profesor).
const ARCHIVO_SENALES = 'itma_senales.json';
const MAX_SENALES = 100;

function archivoSenales(crear) {
  const props = P();
  const id = props.getProperty('senalesId');
  if (id) {
    try {
      const f = DriveApp.getFileById(id);
      if (!f.isTrashed()) return f;
    } catch (e) {}
  }
  if (!crear) return null;
  const f = DriveApp.createFile(ARCHIVO_SENALES, '{"ultimo":0,"senales":[]}', 'application/json');
  props.setProperty('senalesId', f.getId());
  return f;
}

function leerSenales() {
  const f = archivoSenales(false);
  if (!f) return { ultimo: 0, senales: [] };
  try {
    const d = JSON.parse(f.getBlob().getDataAsString() || '{}');
    return { ultimo: Number(d.ultimo) || 0, senales: Array.isArray(d.senales) ? d.senales : [] };
  } catch (e) { return { ultimo: 0, senales: [] }; }
}

function leerFijado() {
  try { return JSON.parse(P().getProperty('senalFijado') || 'null'); } catch (e) { return null; }
}

// Texto corto y limpio (los valores del bot pueden llegar como número o texto)
function corto(v, max) {
  if (v === undefined || v === null) return '';
  return String(v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
}

// Arma una señal válida con lo que manda el bot
function normalizarSenal(x) {
  x = x || {};
  let hora = Date.now();
  if (x.hora !== undefined && x.hora !== '') {
    const t = typeof x.hora === 'number' ? x.hora : Date.parse(String(x.hora).replace(' UTC', 'Z').replace(' ', 'T'));
    if (!isNaN(t)) hora = t;
  }
  const s = {
    simbolo: corto(x.simbolo, 40),
    accion: corto(x.accion, 20).toUpperCase(),
    entrada: corto(x.entrada, 30),
    sl: corto(x.sl, 30),
    tp: corto(x.tp, 60),
    fuerza: corto(x.fuerza, 20),
    mercado: corto(x.mercado, 20),
    texto: String(x.texto === undefined || x.texto === null ? '' : x.texto).replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, 1000), // conserva los saltos de línea
    hora: hora
  };
  if (!s.simbolo && !s.texto) return null;
  return s;
}

// ---------- Envío de notificaciones push desde el Apps Script (Firebase Cloud Messaging) ----------
// Necesita la cuenta de servicio de Firebase en la propiedad FCM_CUENTA_SERVICIO
// (se guarda con la función guardarCuentaServicio, al final de este archivo).
function cuentaServicio() {
  try {
    const c = JSON.parse(P().getProperty('FCM_CUENTA_SERVICIO') || 'null');
    return c && c.private_key && c.client_email && c.project_id ? c : null;
  } catch (e) { return null; }
}

function b64url(x) {
  return Utilities.base64EncodeWebSafe(x).replace(/=+$/, '');
}

// Token de acceso de Google para FCM (dura 1 hora; se guarda 50 minutos)
function tokenFCM(sa) {
  const cache = CacheService.getScriptCache();
  const guardado = cache.get('fcm:token');
  if (guardado) return guardado;
  const ahora = Math.floor(Date.now() / 1000);
  const cab = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const cuerpo = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: ahora,
    exp: ahora + 3600
  }));
  const firma = b64url(Utilities.computeRsaSha256Signature(cab + '.' + cuerpo, sa.private_key));
  const r = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method: 'post',
    payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: cab + '.' + cuerpo + '.' + firma },
    muteHttpExceptions: true
  });
  let j = {};
  try { j = JSON.parse(r.getContentText()); } catch (e) {}
  if (!j.access_token) throw new Error('Firebase rechazó la cuenta de servicio: ' + r.getContentText().slice(0, 200));
  cache.put('fcm:token', j.access_token, 3000);
  return j.access_token;
}

function mensajePush(token, titulo, cuerpo) {
  return {
    token: token,
    notification: { title: titulo, body: cuerpo },
    android: { priority: 'HIGH', ttl: '900s' },
    webpush: {
      headers: { Urgency: 'high', TTL: '900' },
      notification: { icon: APP_MOVIL_URL + 'bot-avatar.jpg' },
      fcm_options: { link: APP_MOVIL_URL + '#senales' }
    }
  };
}

// Envía la notificación a todos los celulares registrados. Nunca lanza error: devuelve el resultado.
function enviarPush(titulo, cuerpo) {
  const sa = cuentaServicio();
  if (!sa) return { enviados: 0, total: 0, error: 'Falta la cuenta de servicio de Firebase (ejecuta guardarCuentaServicio).' };
  const tokens = tokensActivos();
  if (!tokens.length) return { enviados: 0, total: 0 };
  try {
    const acceso = tokenFCM(sa);
    const url = 'https://fcm.googleapis.com/v1/projects/' + sa.project_id + '/messages:send';
    let enviados = 0;
    const malos = [];
    for (let i = 0; i < tokens.length; i += 50) {
      const lote = tokens.slice(i, i + 50);
      const respuestas = UrlFetchApp.fetchAll(lote.map(t => ({
        url: url,
        method: 'post',
        contentType: 'application/json',
        headers: { Authorization: 'Bearer ' + acceso },
        payload: JSON.stringify({ message: mensajePush(t, titulo, cuerpo) }),
        muteHttpExceptions: true
      })));
      respuestas.forEach((r, k) => {
        const c = r.getResponseCode();
        if (c === 200) enviados++;
        else if (c === 404 || /UNREGISTERED/.test(r.getContentText())) malos.push(lote[k]); // app desinstalada o token vencido
        else if (c === 401) CacheService.getScriptCache().remove('fcm:token');
      });
    }
    if (malos.length) quitarTokens(malos);
    return { enviados: enviados, total: tokens.length, borrados: malos.length };
  } catch (e) {
    return { enviados: 0, total: tokens.length, error: String(e.message || e).slice(0, 200) };
  }
}

// Título y texto de la notificación de una señal o mensaje del chat
function textoPush(s) {
  if (s.simbolo) {
    const partes = [];
    if (s.entrada) partes.push('Entrada ' + s.entrada);
    if (s.sl) partes.push('SL ' + s.sl);
    if (s.fuerza) partes.push('Fuerza ' + s.fuerza);
    return { titulo: '⚡ ' + s.simbolo + (s.accion ? ' · ' + s.accion : ''), cuerpo: partes.join(' · ') || (s.texto || '').slice(0, 180) };
  }
  return { titulo: (s.tipo === 'admin' ? '💬 ' + (s.autor || 'ITMA') : '🤖 ITMA_Bot'), cuerpo: (s.texto || '').slice(0, 180) };
}

// Guarda un mensaje nuevo en el canal (bot o administrador) y devuelve su id
function guardarEnCanal(senal) {
  const lock = LockService.getScriptLock();
  lock.waitLock(8000);
  try {
    const datos = leerSenales();
    senal.id = datos.ultimo + 1;
    datos.ultimo = senal.id;
    datos.senales.push(senal);
    datos.senales = datos.senales.slice(-MAX_SENALES);
    archivoSenales(true).setContent(JSON.stringify(datos));
    return senal.id;
  } finally {
    lock.releaseLock();
  }
}

// ---------- Clases vistas por cada alumno ----------
// v:correo -> lista de IDs de video vistos
function obtenerVistos(email) {
  try {
    return JSON.parse(P().getProperty('v:' + limpiarCorreo(email)) || '[]');
  } catch (e) { return []; }
}

function guardarVisto(email, id) {
  id = String(id || '');
  if (!id || id.length > 80) return;
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const v = obtenerVistos(email);
    if (v.indexOf(id) === -1) {
      v.push(id);
      P().setProperty('v:' + limpiarCorreo(email), JSON.stringify(v.slice(-200)));
    }
  } finally {
    lock.releaseLock();
  }
}

// ---------- Visitas de los alumnos (para el panel de actividad) ----------
// u:correo -> {u: última visita, n: cantidad de visitas}
function registrarVisita(email) {
  try {
    const props = P();
    const k = 'u:' + limpiarCorreo(email);
    let u = {};
    try { u = JSON.parse(props.getProperty(k) || '{}'); } catch (e) {}
    const ahora = Date.now();
    if (!u.u || ahora - u.u > 30 * 60 * 1000) u.n = (u.n || 0) + 1;
    u.u = ahora;
    props.setProperty(k, JSON.stringify(u));
  } catch (e) {}
}

// ---------- Preguntas por clase (archivo JSON en tu Drive) ----------
const ARCHIVO_PREGUNTAS = 'itma_preguntas.json';

// Se recuerda el ID del archivo para no buscarlo por nombre en todo el Drive
function archivoPreguntas(crear) {
  const props = P();
  const id = props.getProperty('preguntasId');
  if (id) {
    try {
      const f = DriveApp.getFileById(id);
      if (!f.isTrashed()) return f;
    } catch (e) {}
  }
  const yo = Session.getEffectiveUser().getEmail();
  const it = DriveApp.getFilesByName(ARCHIVO_PREGUNTAS);
  let f = null;
  while (it.hasNext()) {
    const x = it.next();
    let dueno = '';
    try { dueno = x.getOwner() ? x.getOwner().getEmail() : ''; } catch (e) {}
    if (dueno === yo && !x.isTrashed()) { f = x; break; }
  }
  if (!f && crear) f = DriveApp.createFile(ARCHIVO_PREGUNTAS, '{}', 'application/json');
  if (f) props.setProperty('preguntasId', f.getId());
  return f;
}

function leerPreguntas() {
  const f = archivoPreguntas(false);
  if (!f) return {};
  try { return JSON.parse(f.getBlob().getDataAsString() || '{}'); } catch (e) { return {}; }
}

function guardarPreguntas(obj) {
  archivoPreguntas(true).setContent(JSON.stringify(obj));
}

// "Juan Pérez" -> "Juan P." (lo que ven los demás alumnos)
function nombreCorto(email) {
  const n = nombreAlumno(email);
  if (!n) return limpiarCorreo(email).split('@')[0];
  const p = n.split(' ');
  return p.length > 1 ? p[0] + ' ' + p[p.length - 1].charAt(0) + '.' : p[0];
}

// ---------- Correos ----------
function enviar(o) {
  try {
    o.name = 'ITMA Academy';
    MailApp.sendEmail(o);
    return true;
  } catch (e) {
    return false;
  }
}

function enviarRespuesta(email, pregunta, respuesta) {
  const n = nombreAlumno(email);
  return enviar({
    to: email,
    subject: 'Respondieron tu pregunta en ITMA Academy',
    body: 'Hola' + (n ? ' ' + n : '') + ',\n\n' +
      'Tu pregunta:\n' + pregunta + '\n\n' +
      'Respuesta:\n' + respuesta + '\n\n' +
      'Míralo en la clase: ' + SITE_URL + '\n\nITMA Academy'
  });
}

function textoClaveTemporal(email, code) {
  return 'Entra aquí: ' + SITE_URL + '\n' +
    'Correo: ' + email + '\n' +
    'Contraseña temporal: ' + code + '\n\n' +
    'IMPORTANTE: al iniciar sesión, ITMA te pedirá crear una contraseña nueva antes de mostrarte las clases.\n' +
    'La nueva contraseña debe tener mínimo 12 caracteres e incluir mayúsculas, minúsculas, números y un carácter especial.\n\n' +
    'ITMA Academy';
}

function enviarBienvenida(email, code, nombre) {
  return enviar({
    to: email,
    subject: 'Ya estás registrado en ITMA Academy',
    body: 'Hola' + (nombre ? ' ' + nombre : '') + ',\n\n' +
      'Ya quedaste registrado en las clases de ITMA Academy.\n\n' + textoClaveTemporal(email, code)
  });
}

function enviarRestablecida(email, code, nombre) {
  return enviar({
    to: email,
    subject: 'Tu contraseña de ITMA Academy fue restablecida',
    body: 'Hola' + (nombre ? ' ' + nombre : '') + ',\n\n' +
      'Restablecimos tu contraseña de ITMA Academy. Tu contraseña anterior ya no funciona.\n\n' +
      textoClaveTemporal(email, code)
  });
}

// Aviso cuando el profesor cambia el correo o el nombre (la contraseña no se envía)
function enviarActualizacion(email, nombre, emailAnterior) {
  return enviar({
    to: email,
    subject: 'Se actualizaron tus datos en ITMA Academy',
    body: 'Hola' + (nombre ? ' ' + nombre : '') + ',\n\n' +
      'Tus datos en ITMA Academy fueron actualizados.\n\n' +
      (emailAnterior && emailAnterior !== email
        ? 'Desde ahora entras con este correo: ' + email + '\n'
        : '') +
      'Tu contraseña sigue siendo la misma.\n\n' +
      'Entra aquí: ' + SITE_URL + '\n\nITMA Academy'
  });
}

// Aviso de "nueva clase disponible" a todos los alumnos, en copia oculta (BCC).
function avisarNuevaClase(titulo) {
  const props = P().getProperties();
  const correos = Object.keys(props).filter(k => k.indexOf('a:') === 0).map(k => k.slice(2));
  if (!correos.length) return { enviados: 0, total: 0 };
  const cuota = MailApp.getRemainingDailyQuota();
  const lista = correos.slice(0, Math.max(0, cuota - 1));
  let enviados = 0;
  for (let i = 0; i < lista.length; i += 40) {
    const lote = lista.slice(i, i + 40);
    if (enviar({
      to: Session.getEffectiveUser().getEmail(),
      bcc: lote.join(','),
      subject: 'Nueva clase disponible: ' + titulo,
      body: 'Hola,\n\nYa está disponible una nueva clase en ITMA Academy:\n' +
        titulo + '\n\nEntra aquí: ' + SITE_URL + '\n\nITMA Academy'
    })) enviados += lote.length;
  }
  return { enviados: enviados, total: correos.length };
}

// Ejecútala UNA vez desde el editor (botón Ejecutar) para dar el permiso de envío de correo.
function autorizarCorreo() {
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Prueba ITMA', 'El permiso de correo quedó activo.');
}

// ---------- Fotografías de perfil (archivos privados en Drive) ----------
function obtenerFotoPerfil(email) {
  const guardado = P().getProperty('foto:' + limpiarCorreo(email));
  if (!guardado) return '';
  // Compatibilidad con fotos guardadas como data URL por la versión anterior.
  if (guardado.indexOf('data:image/') === 0) return guardado;
  try {
    const blob = DriveApp.getFileById(guardado).getBlob();
    return 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes());
  } catch (e) {
    return '';
  }
}

function borrarFotoArchivo(idOData) {
  if (idOData && idOData.indexOf('data:image/') !== 0) {
    try { DriveApp.getFileById(idOData).setTrashed(true); } catch (e) {}
  }
}

function guardarFotoPerfil(email, dataUrl) {
  const props = P();
  const clave = 'foto:' + limpiarCorreo(email);
  const anterior = props.getProperty(clave) || '';
  if (dataUrl === '') {
    borrarFotoArchivo(anterior);
    props.deleteProperty(clave);
    return '';
  }
  if (typeof dataUrl !== 'string' || dataUrl.length > 80000) {
    throw new Error('La fotografía supera el tamaño permitido. Selecciona una imagen más pequeña.');
  }
  const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+=*)$/);
  if (!m) throw new Error('El formato de la fotografía no es válido. Usa JPG, PNG o WEBP.');
  const blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1],
    'ITMA_perfil_' + limpiarCorreo(email).replace(/[^a-z0-9]/g, '_'));
  const nuevo = DriveApp.createFile(blob); // Privado por defecto; no se publica con enlace.
  props.setProperty(clave, nuevo.getId());
  if (anterior !== nuevo.getId()) borrarFotoArchivo(anterior);
  return obtenerFotoPerfil(email);
}

// ---------- Entrada HTTP ----------
// Ya nadie puede leer la lista sin registrarse
function doGet() {
  return json({ error: 'Acceso restringido' });
}

function doPost(e) {
  let d;
  try { d = JSON.parse(e.postData.contents); }
  catch (x) { return json({ error: 'Petición no válida' }); }
  if (!d || typeof d !== 'object') return json({ error: 'Petición no válida' });
  try {
    return json(atender(d));
  } catch (x) {
    console.error(x);
    return json({ error: 'Error del servidor. Inténtalo de nuevo.' });
  }
}

function atender(d) {
  const props = P();

  // ===== Sin sesión: entrar =====

  // Alumno: inicia sesión con correo + contraseña
  if (d.action === 'login') {
    const r = validarAlumno(d.email, d.code, true);
    if (!r.ok) return { error: r.error };
    const email = limpiarCorreo(d.email);
    if (props.getProperty('pwchange:' + email) === '1') {
      return { debeCambiarClave: true, email: email, nombre: nombreAlumno(email) };
    }
    registrarVisita(email);
    const s = { tipo: 'alumno', email: email, principal: false, admin: esAdminRol(email) };
    return Object.assign({ token: crearToken('alumno', email) }, datosSesion(s, false));
  }

  // Primer acceso: el alumno reemplaza la clave temporal antes de recibir clases
  if (d.action === 'cambiarClaveInicial') {
    const email = limpiarCorreo(d.email);
    const r = validarAlumno(email, d.code, true);
    if (!r.ok) return { error: r.error };
    if (props.getProperty('pwchange:' + email) !== '1') {
      return { error: 'Esta cuenta no tiene un cambio inicial pendiente.' };
    }
    const nueva = String(d.nuevaClave || '');
    const errorClave = validarNuevaClave(nueva);
    if (errorClave) return { error: errorClave };
    if (nueva !== String(d.confirmacion || '')) return { error: 'Las contraseñas no coinciden.' };
    if (nueva === String(d.code || '').trim()) return { error: 'La nueva contraseña debe ser diferente de la temporal.' };
    props.setProperty('a:' + email, crearHash(nueva));
    props.deleteProperty('pwchange:' + email);
    CacheService.getScriptCache().remove('f:' + email);
    registrarVisita(email);
    const s = { tipo: 'alumno', email: email, principal: false, admin: esAdminRol(email) };
    return Object.assign({ token: crearToken('alumno', email) }, datosSesion(s, false));
  }

  // Profesor principal: entra con ADMIN_PASSWORD
  if (d.action === 'profLogin') {
    const err = validarProfesor(d.password);
    if (err) return { error: err };
    const s = { tipo: 'prof', email: '', principal: true, admin: true };
    return Object.assign({ token: crearToken('prof', '') }, datosSesion(s, true));
  }

  // ===== Bot de señales: publica una señal en el chat de la app =====
  if (d.action === 'senalPublicar') {
    const err = validarBot(d.botSecret);
    if (err) return { error: err };
    const senal = normalizarSenal(d.senal);
    if (!senal) return { error: 'La señal necesita al menos "simbolo" o "texto".' };
    senal.tipo = 'bot';
    const id = guardarEnCanal(senal);
    // Con "notificar": true el Apps Script envía también la notificación push (el bot no necesita Firebase)
    if (d.notificar) {
      const t = textoPush(senal);
      return { ok: true, id: id, push: enviarPush(t.titulo, t.cuerpo) };
    }
    return { ok: true, id: id };
  }

  // ===== Bot de señales: pide la lista de celulares o avisa cuáles ya no sirven =====
  if (d.action === 'pushTokens' || d.action === 'pushInvalidos') {
    const err = validarBot(d.botSecret);
    if (err) return { error: err };
    if (d.action === 'pushTokens') return { tokens: tokensActivos() };
    const malos = (Array.isArray(d.tokens) ? d.tokens : []).map(String).slice(0, 1000);
    const lock = LockService.getScriptLock();
    lock.waitLock(8000);
    try { return { ok: true, borrados: quitarTokens(malos) }; }
    finally { lock.releaseLock(); }
  }

  // ===== Con sesión =====
  const s = sesion(d);
  if (s.error) return s;
  const esAlumno = s.tipo === 'alumno';

  // Recargar la página
  if (d.action === 'datos') {
    if (esAlumno) registrarVisita(s.email);
    return datosSesion(s, !!d.vistaAdmin);
  }

  // Alumno: registra (o quita) este celular para recibir notificaciones de señales
  if (d.action === 'pushRegistrar' || d.action === 'pushBorrar') {
    if (!esAlumno) return { ok: true };
    const t = String(d.pushToken || '');
    if (t.length < 20 || t.length > 4096) return { error: 'Token de notificaciones no válido' };
    const lock = LockService.getScriptLock();
    lock.waitLock(8000);
    try {
      let lista = leerTokens(s.email).filter(x => x.t !== t);
      if (d.action === 'pushRegistrar') {
        quitarTokens([t], s.email); // si el celular era de otra cuenta, deja de recibir para esa
        const pl = ['android', 'ios', 'web'].indexOf(d.plataforma) !== -1 ? d.plataforma : 'web';
        lista.push({ t: t, pl: pl, f: Date.now() });
        lista = lista.slice(-5);
      }
      guardarTokens(s.email, lista);
    } finally {
      lock.releaseLock();
    }
    return { ok: true };
  }

  // Chat de señales: historial (completo o desde la última que ya tiene el celular)
  if (d.action === 'senales') {
    const datos = leerSenales();
    const desde = Number(d.desde) || 0;
    return {
      senales: datos.senales.filter(x => x.id > desde),
      ultimo: datos.ultimo,
      ids: datos.senales.map(x => x.id), // para quitar del celular los mensajes que se borraron
      fijado: leerFijado(),
      puedeEscribir: s.admin
    };
  }

  // Alumno: marca una clase como vista
  if (d.action === 'visto') {
    if (!esAlumno) return { ok: true };
    guardarVisto(s.email, d.id);
    return { ok: true };
  }

  // Alumno: actualiza nombre, contraseña y fotografía de perfil
  if (d.action === 'perfilEdit') {
    if (!esAlumno) return { error: 'Solo los alumnos tienen perfil.' };
    const email = s.email;
    const nombre = (String(d.nombre || '').trim() + ' ' + String(d.apellido || '').trim()).trim().slice(0, 80);
    if (!nombre) return { error: 'Escribe tu nombre y apellido' };

    const nuevo = String(d.nuevoCode || '');
    if (nuevo) {
      const errorClave = validarNuevaClave(nuevo);
      if (errorClave) return { error: errorClave };
      const r = validarAlumno(email, d.codeActual);
      if (!r.ok) return { error: r.error === 'Correo o contraseña incorrectos' ? 'Tu contraseña actual no es correcta.' : r.error };
    }

    let foto;
    if (d.foto !== undefined) {
      try { foto = guardarFotoPerfil(email, d.foto); }
      catch (errorFoto) { return { error: errorFoto.message || 'No se pudo guardar la fotografía.' }; }
    } else {
      foto = obtenerFotoPerfil(email);
    }

    props.setProperty('n:' + email, nombre);
    const out = { ok: true, nombre: nombre, foto: foto };
    if (nuevo) {
      props.setProperty('a:' + email, crearHash(nuevo));
      out.token = crearToken('alumno', email); // el token anterior deja de servir
    }
    return out;
  }

  // Preguntas por clase: ver la lista (alumno o administrador)
  if (d.action === 'qList') {
    const todas = leerPreguntas();
    const verCompleto = s.principal || (s.admin && !!d.vistaAdmin);
    const lista = (todas[String(d.video)] || []).map(p => ({
      id: p.id,
      nombre: verCompleto
        ? ((nombreAlumno(p.email) || '') + ' (' + p.email + ')').trim()
        : nombreCorto(p.email),
      texto: p.texto,
      fecha: p.fecha,
      respuesta: p.respuesta || '',
      fechaResp: p.fechaResp || 0,
      mia: esAlumno && p.email === s.email
    }));
    return { preguntas: lista };
  }

  // Preguntas por clase: el alumno deja una pregunta
  if (d.action === 'qAdd') {
    if (!esAlumno) return { error: 'Entra como alumno para dejar una pregunta' };
    const texto = String(d.texto || '').trim().slice(0, 500);
    const video = String(d.video || '');
    if (texto.length < 3 || !video || video.length > 80) return { error: 'Escribe tu pregunta' };
    const cache = CacheService.getScriptCache();
    const kq = 'q:' + s.email;
    const n = Number(cache.get(kq) || 0);
    if (n >= 10) return { error: 'Enviaste muchas preguntas seguidas. Intenta de nuevo más tarde.' };
    cache.put(kq, String(n + 1), 3600);
    const lock = LockService.getScriptLock();
    lock.waitLock(8000);
    try {
      const todas = leerPreguntas();
      const arr = todas[video] || [];
      arr.push({ id: Utilities.getUuid().replace(/-/g, '').slice(0, 10), email: s.email, texto: texto, fecha: Date.now() });
      todas[video] = arr.slice(-200);
      guardarPreguntas(todas);
    } finally {
      lock.releaseLock();
    }
    if (AVISAR_PREGUNTAS) {
      enviar({
        to: Session.getEffectiveUser().getEmail(),
        subject: 'Nueva pregunta de ' + nombreCorto(s.email),
        body: nombreCorto(s.email) + ' (' + s.email + ') preguntó:\n\n' + texto + '\n\nResponde desde la página: ' + SITE_URL
      });
    }
    return { ok: true };
  }

  // ===== De aquí en adelante: solo profesor principal o alumno administrador =====
  if (!s.admin) return { error: 'No tienes permiso para hacer esto.' };
  const porRol = !s.principal;

  // Enviar correos desde el panel
  if (d.action === 'correoEnviar') {
    const para = String(d.para || '').split(/[,;\s]+/).map(limpiarCorreo).filter(Boolean);
    const asunto = String(d.asunto || '').trim().slice(0, 150);
    const cuerpo = String(d.cuerpo || '').trim().slice(0, 5000);
    if (!para.length) return { error: 'Escribe al menos un destinatario.' };
    if (para.length > 50) return { error: 'Puedes enviar máximo 50 destinatarios por envío.' };
    if (para.some(c => !esCorreo(c))) return { error: 'Hay uno o más correos no válidos.' };
    // Un alumno administrador solo puede escribir a alumnos registrados
    if (porRol && para.some(c => props.getProperty('a:' + c) === null)) {
      return { error: 'Como administrador solo puedes escribir a alumnos registrados.' };
    }
    if (!asunto || !cuerpo) return { error: 'Completa el asunto y el mensaje.' };
    let enviados = 0;
    para.forEach(c => { if (enviar({ to: c, subject: asunto, body: cuerpo })) enviados++; });
    if (enviados < para.length) {
      return { error: 'Se enviaron ' + enviados + ' de ' + para.length + ' correos. Revisa la cuota diaria de Gmail.' };
    }
    return { ok: true, enviados: enviados };
  }

  // Compatibilidad: la página anterior pedía la lista así
  if (d.action === 'adminList') return datosSesion(s, true);

  if (d.action === 'alumnoList') {
    const all = props.getProperties();
    return Object.keys(all)
      .filter(k => k.indexOf('a:') === 0)
      .map(k => {
        const email = k.slice(2);
        return {
          email: email,
          pendiente: all['pwchange:' + email] === '1', // la contraseña nunca se devuelve
          nombre: all['n:' + email] || '',
          admin: all['r:' + email] === 'admin'
        };
      })
      .sort((a, b) => a.email.localeCompare(b.email));
  }

  if (d.action === 'alumnoAdd') {
    const email = limpiarCorreo(d.email);
    if (!esCorreo(email)) return { error: 'Correo no válido' };
    if (props.getProperty('a:' + email) !== null) return { error: 'Ese correo ya está registrado. No se modificó la cuenta existente.' };
    const code = generarClaveTemporal();
    const nombre = (String(d.nombre || '').trim() + ' ' + String(d.apellido || '').trim()).trim().slice(0, 80);
    if (!enviarBienvenida(email, code, nombre)) {
      return { error: 'No se pudo enviar el correo. No se creó la cuenta; revisa los permisos de correo e inténtalo de nuevo.' };
    }
    props.setProperty('a:' + email, crearHash(code));
    props.setProperty('pwchange:' + email, '1');
    if (nombre) props.setProperty('n:' + email, nombre);
    if (!porRol && d.admin) props.setProperty('r:' + email, 'admin');
    return { ok: true, email: email, nombre: nombre, enviado: true };
  }

  // Restablecer la contraseña de un alumno: se le envía una temporal nueva
  if (d.action === 'alumnoReset') {
    const email = limpiarCorreo(d.email);
    const anterior = props.getProperty('a:' + email);
    if (anterior === null) return { error: 'No se encontró al alumno' };
    if (porRol && esAdminRol(email)) return { error: 'Solo el profesor principal puede restablecer a un administrador' };
    const code = generarClaveTemporal();
    if (!enviarRestablecida(email, code, nombreAlumno(email))) {
      return { error: 'No se pudo enviar el correo. La contraseña no se cambió.' };
    }
    props.setProperty('a:' + email, crearHash(code));
    props.setProperty('pwchange:' + email, '1');
    CacheService.getScriptCache().remove('f:' + email);
    return { ok: true, email: email };
  }

  // Panel de actividad: última visita, visitas y clases vistas de cada alumno
  if (d.action === 'actividad') {
    const all = props.getProperties();
    const ids = Array.isArray(d.ids) ? d.ids.map(String) : [];
    const alumnos = Object.keys(all)
      .filter(k => k.indexOf('a:') === 0)
      .map(k => {
        const email = k.slice(2);
        let u = {};
        let v = [];
        try { u = JSON.parse(all['u:' + email] || '{}'); } catch (x) {}
        try { v = JSON.parse(all['v:' + email] || '[]'); } catch (x) {}
        return {
          email: email,
          nombre: all['n:' + email] || '',
          ultima: u.u || 0,
          visitas: u.n || 0,
          vistas: v.filter(id => ids.indexOf(id) !== -1).length
        };
      });
    return { alumnos: alumnos, total: ids.length };
  }

  // Preguntas por clase: responder
  if (d.action === 'qReply') {
    const respuesta = String(d.respuesta || '').trim().slice(0, 1000);
    if (!respuesta) return { error: 'Escribe la respuesta' };
    const lock = LockService.getScriptLock();
    lock.waitLock(8000);
    let p = null;
    try {
      const todas = leerPreguntas();
      p = (todas[String(d.video)] || []).filter(x => x.id === d.id)[0];
      if (!p) return { error: 'No se encontró la pregunta' };
      p.respuesta = respuesta;
      p.fechaResp = Date.now();
      guardarPreguntas(todas);
    } finally {
      lock.releaseLock();
    }
    const enviado = d.avisar ? enviarRespuesta(p.email, p.texto, respuesta) : null;
    return { ok: true, enviado: enviado };
  }

  // Preguntas por clase: borrar
  if (d.action === 'qDel') {
    const lock = LockService.getScriptLock();
    lock.waitLock(8000);
    try {
      const todas = leerPreguntas();
      todas[String(d.video)] = (todas[String(d.video)] || []).filter(x => x.id !== d.id);
      guardarPreguntas(todas);
    } finally {
      lock.releaseLock();
    }
    return { ok: true };
  }

  // Preguntas sin responder, de todas las clases
  if (d.action === 'qPend') {
    const todas = leerPreguntas();
    const out = [];
    Object.keys(todas).forEach(v => {
      todas[v].forEach(p => {
        if (!p.respuesta) out.push({ video: v, id: p.id, nombre: nombreAlumno(p.email) || p.email, email: p.email, texto: p.texto, fecha: p.fecha });
      });
    });
    out.sort((a, b) => a.fecha - b.fecha);
    return { pendientes: out };
  }

  // Un administrador escribe en el chat de señales (y se notifica a todos)
  if (d.action === 'chatEnviar') {
    const texto = String(d.texto || '').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, 1000);
    if (!texto) return { error: 'Escribe el mensaje.' };
    const autor = s.principal ? 'Profesor ITMA' : (nombreAlumno(s.email) || limpiarCorreo(s.email).split('@')[0]);
    const msg = { tipo: 'admin', autor: autor.slice(0, 60), texto: texto, hora: Date.now() };
    const id = guardarEnCanal(msg);
    const t = textoPush(msg);
    const push = d.notificar === false ? null : enviarPush(t.titulo, t.cuerpo);
    return { ok: true, id: id, push: push };
  }

  // Un administrador borra un mensaje del chat de señales (del bot o de un admin)
  if (d.action === 'senalBorrar') {
    const id = Number(d.id);
    const lock = LockService.getScriptLock();
    lock.waitLock(8000);
    try {
      const datos = leerSenales();
      const antes = datos.senales.length;
      datos.senales = datos.senales.filter(x => x.id !== id);
      if (datos.senales.length === antes) return { error: 'Ese mensaje ya no está en el chat.' };
      archivoSenales(true).setContent(JSON.stringify(datos));
      return { ok: true };
    } finally {
      lock.releaseLock();
    }
  }

  // Mensaje fijado del chat de señales (vacío = quitarlo)
  if (d.action === 'fijadoSet') {
    const texto = corto(d.texto, 300);
    if (texto) P().setProperty('senalFijado', JSON.stringify({ texto: texto, fecha: Date.now() }));
    else P().deleteProperty('senalFijado');
    return { ok: true, fijado: leerFijado() };
  }

  // El profesor principal nombra (o quita) a un administrador
  if (d.action === 'adminSet') {
    if (porRol) return { error: 'Solo el profesor principal puede nombrar administradores' };
    const email = limpiarCorreo(d.email);
    if (props.getProperty('a:' + email) === null) return { error: 'No se encontró al alumno' };
    if (d.admin) props.setProperty('r:' + email, 'admin'); else props.deleteProperty('r:' + email);
    return { ok: true, admin: !!d.admin };
  }

  // Editar nombre y correo de un alumno (la contraseña se cambia con "Restablecer")
  if (d.action === 'alumnoEdit') {
    const viejo = limpiarCorreo(d.oldEmail);
    const nuevo = limpiarCorreo(d.email);
    const hashViejo = props.getProperty('a:' + viejo);
    if (hashViejo === null) return { error: 'No se encontró al alumno' };
    if (porRol && esAdminRol(viejo)) return { error: 'Solo el profesor principal puede editar a un administrador' };
    if (!esCorreo(nuevo)) return { error: 'Correo no válido' };
    if (nuevo !== viejo && props.getProperty('a:' + nuevo) !== null) {
      return { error: 'Ese correo ya está registrado en otro alumno' };
    }
    const nombre = (String(d.nombre || '').trim() + ' ' + String(d.apellido || '').trim()).trim().slice(0, 80);
    if (nuevo !== viejo) {
      // Mueve todos los datos del alumno a su correo nuevo
      ['a:', 'pwchange:', 'r:', 'v:', 'u:', 'foto:', 'p:'].forEach(pre => {
        const val = props.getProperty(pre + viejo);
        if (val !== null) props.setProperty(pre + nuevo, val);
        props.deleteProperty(pre + viejo);
      });
      props.deleteProperty('n:' + viejo);
      // Sus preguntas también pasan al correo nuevo
      const lock = LockService.getScriptLock();
      lock.waitLock(8000);
      try {
        const todas = leerPreguntas();
        let cambio = false;
        Object.keys(todas).forEach(v => todas[v].forEach(p => { if (p.email === viejo) { p.email = nuevo; cambio = true; } }));
        if (cambio) guardarPreguntas(todas);
      } finally {
        lock.releaseLock();
      }
    }
    if (nombre) props.setProperty('n:' + nuevo, nombre); else props.deleteProperty('n:' + nuevo);
    if (!porRol && d.admin !== undefined) {
      if (d.admin) props.setProperty('r:' + nuevo, 'admin'); else props.deleteProperty('r:' + nuevo);
    }
    CacheService.getScriptCache().removeAll(['f:' + viejo, 'f:' + nuevo]);
    const enviado = d.avisar ? enviarActualizacion(nuevo, nombre, viejo) : null;
    return { ok: true, email: nuevo, nombre: nombre, enviado: enviado };
  }

  if (d.action === 'alumnoDel') {
    const email = limpiarCorreo(d.email);
    if (porRol && esAdminRol(email)) return { error: 'Solo el profesor principal puede quitar a un administrador' };
    borrarFotoArchivo(props.getProperty('foto:' + email) || '');
    ['foto:', 'r:', 'a:', 'v:', 'n:', 'u:', 'pwchange:', 'p:'].forEach(pre => props.deleteProperty(pre + email));
    return { ok: true };
  }

  if (d.action === 'borrar') {
    try {
      const f = DriveApp.getFileById(String(d.id));
      if (!enModulos(f)) return { error: 'Ese archivo no está en ninguna carpeta de módulos' };
      f.setTrashed(true);
      return { ok: true };
    } catch (e) {
      return { error: 'No se pudo eliminar. Si el video es de otra cuenta, bórralo desde su dueño.' };
    }
  }

  if (d.action === 'session') {
    const r = UrlFetchApp.fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable',
      {
        method: 'post',
        contentType: 'application/json; charset=UTF-8',
        headers: {
          Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
          'X-Upload-Content-Type': String(d.type || 'video/mp4'),
          Origin: String(d.origin || '')
        },
        payload: JSON.stringify({ name: String(d.name || '').slice(0, 100), parents: [carpeta(d.modulo).getId()] }),
        muteHttpExceptions: true
      }
    );
    const h = r.getHeaders();
    const url = h['Location'] || h['location'];
    return url ? { url: url } : { error: r.getContentText() };
  }

  if (d.action === 'finish') {
    const it = carpeta(d.modulo).getFilesByName(String(d.name || ''));
    if (!it.hasNext()) return { error: 'El archivo no llegó a Drive' };
    const f = it.next();
    f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    const titulo = String(d.title || '').trim().slice(0, 150) || f.getName();
    f.setDescription(JSON.stringify({ title: titulo, locked: !!d.locked }));
    const aviso = (!d.locked && d.avisar) ? avisarNuevaClase(titulo) : null;
    return { ok: true, aviso: aviso };
  }

  if (d.action === 'lock') {
    let f;
    try { f = DriveApp.getFileById(String(d.id)); } catch (e) { return { error: 'No se encontró el archivo' }; }
    if (!enModulos(f)) return { error: 'Ese archivo no está en ninguna carpeta de módulos' };
    let m = {};
    try { m = JSON.parse(f.getDescription() || '{}'); } catch (e) {}
    m.locked = !!d.locked;
    f.setDescription(JSON.stringify(m));
    const aviso = (!m.locked && d.avisar) ? avisarNuevaClase(m.title || f.getName()) : null;
    return { ok: true, aviso: aviso };
  }

  return { error: 'Acción desconocida' };
}

// =====================================================================
//  CONFIGURACIÓN (se ejecutan a mano desde el editor: elige la función y ▶ Ejecutar)
//  El script tiene más de 50 propiedades y el editor las muestra en solo lectura,
//  por eso las claves se guardan con estas funciones.
// =====================================================================

// Genera una clave de profesor segura al azar, la guarda y la muestra en el registro para copiarla.
// Ejecútala solo cuando quieras cambiar la clave de profesor (la anterior deja de servir).
function generarClaveProfesor() {
  const clave = generarClaveTemporal(); // 18 caracteres con mayúsculas, minúsculas, números y símbolos
  P().setProperty('ADMIN_PASSWORD', clave);
  Logger.log('OK  ADMIN_PASSWORD guardada. Cópiala de la línea siguiente:');
  Logger.log('CLAVE DE PROFESOR: ' + clave);
}

// Crea la clave del bot si no existe.
function configurarClaves() {
  if (!P().getProperty('BOT_SECRET')) P().setProperty('BOT_SECRET', Utilities.getUuid() + Utilities.getUuid());
  Logger.log(P().getProperty('ADMIN_PASSWORD') ? 'OK  ADMIN_PASSWORD configurada.' : 'FALTA ADMIN_PASSWORD: ejecuta generarClaveProfesor.');
  Logger.log('OK  BOT_SECRET configurada. Para verla, ejecuta mostrarBotSecret.');
}

// Muestra la clave del bot en el registro, para copiarla y pasársela a Stebhan por privado.
function mostrarBotSecret() {
  Logger.log('BOT_SECRET: ' + P().getProperty('BOT_SECRET'));
}

// Guarda la cuenta de servicio de Firebase para que el Apps Script pueda enviar notificaciones.
// 1) Firebase → ⚙️ Project settings → Service accounts → Generate new private key (descarga un .json).
// 2) Abre ese archivo con el Bloc de notas, copia TODO y pégalo entre las comillas invertidas de abajo.
// 3) Guarda, ejecuta guardarCuentaServicio y revisa el registro.
// 4) BORRA lo que pegaste (deja las comillas vacías) y guarda otra vez. La clave queda guardada aparte.
function guardarCuentaServicio() {
  const JSON_CUENTA = ``;
  if (!JSON_CUENTA.trim()) {
    Logger.log(cuentaServicio() ? 'OK  Ya hay una cuenta de servicio guardada (' + cuentaServicio().client_email + ').' : 'FALTA: pega el contenido del .json entre las comillas invertidas.');
    return;
  }
  let c;
  try { c = JSON.parse(JSON_CUENTA); } catch (e) { throw new Error('Eso no es un JSON válido: copia el archivo completo, desde { hasta }.'); }
  if (c.type !== 'service_account' || !c.private_key || !c.client_email) throw new Error('Ese archivo no es una cuenta de servicio de Firebase.');
  P().setProperty('FCM_CUENTA_SERVICIO', JSON.stringify({ project_id: c.project_id, client_email: c.client_email, private_key: c.private_key }));
  CacheService.getScriptCache().remove('fcm:token');
  tokenFCM(cuentaServicio()); // comprueba con Google que la clave sirve
  Logger.log('OK  Cuenta de servicio guardada y comprobada: ' + c.client_email + ' (proyecto ' + c.project_id + ').');
  Logger.log('Ahora BORRA el texto que pegaste en JSON_CUENTA y guarda.');
}

/* Vista administrativa. El archivo del tablero lleva el mismo formato cifrado que La Cocina. */
(function () {
  'use strict';
  var channel = 'grow-business-operaciones-v1';
  var active = null;
  var session = null;

  function unpack(text) {
    return Uint8Array.from(atob(text), function (c) { return c.charCodeAt(0); });
  }
  async function loadBoard(password) {
    var response = await fetch('operaciones.dat', { cache: 'no-store' });
    if (!response.ok) throw new Error('No se pudo cargar el tablero privado.');
    var data = await response.json();
    var base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    var key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: unpack(data.s), iterations: data.v },
      base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    var bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unpack(data.i) }, key, unpack(data.c));
    return new TextDecoder().decode(bytes);
  }
  function notice(s, text) { if (s.node.isConnected) s.message.textContent = text; }
  function send(s, type, state) { s.frame.contentWindow.postMessage({ channel: channel, type: type, state: state }, location.origin); }
  function pending(s) { return s.dirty !== null || s.saving; }
  async function save(s) {
    if (s.saving || s.dirty === null || s.conflict) return;
    var change = s.dirty;
    s.saving = true;
    notice(s, 'Guardando en el panel…');
    try {
      var result = await s.request('operaciones-guardar', { rev: s.rev, estado: change });
      if (!result.ok) {
        if (result.error === 'conflicto') s.conflict = true;
        throw new Error(result.error);
      }
      s.rev = result.rev;
      if (s.dirty === change) s.dirty = null;
      notice(s, 'Guardado en el panel.');
      s.button.hidden = true;
    } catch (err) {
      notice(s, s.conflict ? 'Otra sesión guardó cambios. Exporta tu copia desde el tablero antes de recargar.' :
        'Quedan cambios sin guardar. Reintenta o exporta una copia desde el tablero.');
      s.button.hidden = s.conflict;
      return;
    } finally { s.saving = false; }
    if (s.dirty !== null) save(s);
  }
  window.addEventListener('beforeunload', function (e) {
    if (session && pending(session)) { e.preventDefault(); e.returnValue = ''; }
  });
  window.addEventListener('message', function (event) {
    var s = active, body = event.data;
    if (!s || !s.node.isConnected || event.source !== s.frame.contentWindow ||
        event.origin !== location.origin || !body || body.channel !== channel) return;
    if (body.type === 'ready' && !s.started) {
      s.started = true;
      if (s.dirty !== null || s.initial !== null) {
        send(s, 'set-state', s.dirty || s.initial);
      } else send(s, 'get-state');
      return;
    }
    if (body.type === 'error') { notice(s, 'No se pudo restaurar la copia del panel. Recarga para intentarlo de nuevo.'); return; }
    if (body.type === 'state-applied' && !s.ready) {
      s.ready = true; s.frame.inert = false;
      notice(s, s.conflict ? 'Otra sesión guardó cambios. Exporta tu copia desde el tablero antes de recargar.' : 'Datos privados del panel.');
      if (s.dirty !== null) save(s);
    }
    var first = body.type === 'state' && s.started && !s.ready && s.initial === null;
    if (first || (body.type === 'state-changed' && s.ready)) {
      if (!body.state || body.state.version !== 1 || !Array.isArray(body.state.tasks)) return;
      s.dirty = body.state;
      s.ready = true; s.frame.inert = false;
      save(s);
    }
  });
  window.OperacionesGB = { cerrar: function () { active = session = null; }, abrir: async function (node, password, request) {
    var previous = session;
    var wrapper = document.createElement('section'), message = document.createElement('span'),
      button = document.createElement('button'), frame = document.createElement('iframe');
    message.setAttribute('role', 'status'); message.textContent = 'Abriendo el panel de operaciones…';
    button.textContent = 'Reintentar guardado'; button.type = 'button'; button.hidden = true;
    frame.title = 'Panel de operaciones'; frame.hidden = true; frame.inert = true;
    frame.style.cssText = 'display:block;border:0;width:100%;height:calc(100dvh - 135px);min-height:480px';
    wrapper.append(message, button, frame); node.replaceChildren(wrapper);
    var s = { node: wrapper, frame: frame, message: message, button: button, rev: 0, initial: null,
      started: false, ready: false, dirty: null, saving: false, conflict: false, request: request };
    button.onclick = function () { save(s); };
    active = session = s;
    try {
      // Una escritura que empezó en otra sección debe terminar antes de leer su revisión.
      while (previous && previous.saving) await new Promise(function (resolve) { setTimeout(resolve, 80); });
      var results = await Promise.all([loadBoard(password), request('operaciones-ver')]);
      if (active !== s || !wrapper.isConnected) return;
      if (!results[1].ok) throw new Error('El servidor no pudo leer el estado privado.');
      s.rev = results[1].rev; s.initial = results[1].estado;
      if (previous && previous.dirty !== null) {
        s.dirty = previous.dirty;
        s.conflict = previous.conflict || previous.rev !== s.rev;
      }
      // El documento descifrado es código propio. El iframe necesita el origen del panel
      // para el puente; no se carga contenido remoto, HTML de usuarios ni claves en la URL.
      frame.srcdoc = results[0]; frame.hidden = false;
    } catch (err) { notice(s, 'No se pudo abrir el tablero. Comprueba la conexión y que el servidor y el archivo privado correspondan a esta versión.'); }
  } };
})();

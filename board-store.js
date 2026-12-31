(function (root) {
  'use strict';
  // The war-room boards (the SvS plan, participation records): read and saved through the alliance's
  // Apps Script web app, the same one the Submit tab and the Canyon plans use (apps-script/submissions,
  // ?action=board to read, action=boardSave to save). Leaders save with the leaders' key; every member
  // reads. A copy of the last board this device saw is kept, so the page still shows it offline.
  var CACHE = function (kind, slot) { return 'pow713.board.' + kind + '.' + slot; };
  var store = { get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
  function endpoint() { return (root.AllianceSubmit && root.AllianceSubmit.endpoint) || ''; }

  // { data, source: 'live' | 'empty' | 'device' | 'offline', savedAt, editor }. `data` is the parsed board or null.
  function read(kind, slot) {
    var cached = function (source) {
      var t = store.get(CACHE(kind, slot));
      if (t) { try { var c = JSON.parse(t); return { data: c.data, savedAt: c.savedAt, editor: c.editor, source: 'device' }; } catch (e) {} }
      return { data: null, source: source };
    };
    if (!endpoint() || typeof fetch !== 'function') return Promise.resolve(cached('offline'));
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 12000);
    return fetch(endpoint() + '?action=board&kind=' + encodeURIComponent(kind) + '&slot=' + encodeURIComponent(slot), { signal: ctl && ctl.signal, cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        clearTimeout(timer);
        if (d && d.board && d.ok && d.data) {
          var data = JSON.parse(d.data);
          store.set(CACHE(kind, slot), JSON.stringify({ data: data, savedAt: d.savedAt, editor: d.editor }));
          return { data: data, savedAt: d.savedAt, editor: d.editor, source: 'live' };
        }
        if (d && d.board && d.ok) return { data: null, source: 'empty' };
        return cached('offline');
      })
      .catch(function () { clearTimeout(timer); return cached('offline'); });
  }

  // Posts through a hidden form into a hidden frame, the way the Submit tab does: Apps Script web apps
  // don't answer cross-site POSTs that fetch() could read. The answer comes back by postMessage.
  // Resolves { ok: true, savedAt } or { ok: false, error }.
  function save(o) {
    var S = root.AllianceSubmit;
    if (!S || !S.endpoint) return Promise.resolve({ ok: false, error: 'Saving is not switched on yet. Use Download file for now.' });
    if (!o.editor) return Promise.resolve({ ok: false, error: 'Enter your game name so members know who posted it.' });
    if (!o.key) return Promise.resolve({ ok: false, error: 'Enter the leaders’ key.' });
    return new Promise(function (resolve) {
      var nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
      var frame = document.getElementById('boardFrame');
      if (!frame) { frame = document.createElement('iframe'); frame.id = frame.name = 'boardFrame'; frame.hidden = true; frame.title = 'Save result'; document.body.appendChild(frame); }
      var form = document.createElement('form');
      form.hidden = true; form.method = 'post'; form.action = S.endpoint; form.target = 'boardFrame'; form.enctype = 'application/x-www-form-urlencoded';
      var fields = { action: 'boardSave', kind: o.kind, slot: o.slot, key: o.key, editor: o.editor, data: o.text, nonce: nonce };
      Object.keys(fields).forEach(function (k) { var i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = fields[k]; form.appendChild(i); });
      var timer;
      var done = function (r) {
        clearTimeout(timer); root.removeEventListener('message', listen); form.remove();
        if (r.ok) { var data = JSON.parse(o.text); data.updatedAt = r.savedAt; data.updatedBy = o.editor; store.set(CACHE(o.kind, o.slot), JSON.stringify({ data: data, savedAt: r.savedAt, editor: o.editor })); }
        resolve(r);
      };
      var listen = function (ev) {
        if (!ev.data || ev.data.nonce !== nonce || !S.fromAppsScript(ev)) return;
        if (ev.data.ok) done({ ok: true, savedAt: ev.data.savedAt });
        else done({ ok: false, error: /bad request|unknown board/i.test(ev.data.error || '') ? 'Saving is not switched on in the submission service yet. Your work is kept on this device. Use Download file for now.' : (ev.data.error || 'That did not save. Please try again.') });
      };
      root.addEventListener('message', listen);
      timer = setTimeout(function () { done({ ok: false, error: 'The save service did not answer. Your work is kept on this device. Try again in a minute.' }); }, 30000);
      document.body.appendChild(form); form.submit();
    });
  }
  // A file download of any board, for a backup or before saving is switched on.
  function download(name, text) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  }

  root.POWBoards = { read: read, save: save, download: download };
})(typeof window !== 'undefined' ? window : this);

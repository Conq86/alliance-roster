/* POW participation: who showed up for SvS, capital fights, Canyon Clash and rallies, as a % per member
   over several checks (passes), with each alliance's average and who is under the leaders' threshold.
   Leaders add a pass from screenshots of an in-game list (read in the browser with the planner's
   screenshot reader), from pasted names, or by ticking members. Saved as war-room boards (board-store.js):
   one per event, plus a small index. Rules: participation-core.js. */
(() => {
  'use strict';
  const Core = window.POWParticipationCore, Boards = window.POWBoards, KIND = 'participation', NAME_KEY = 'pow713.gameName';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }, del(k) { try { localStorage.removeItem(k); } catch (e) {} } };
  const when = iso => iso ? new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const KIND_NAMES = { svs: 'SvS', capital: 'Capital fight', canyon: 'Canyon Clash', duel: 'Alliance Duel', rally: 'Rally', other: 'Other' };
  const today = () => new Date().toISOString().slice(0, 10);
  const draftKey = id => 'pow713.participation.draft.' + (id || 'new');

  async function loadIndex() { const r = await Boards.read(KIND, 'index'); return { index: Core.cleanIndex(r.data), source: r.source }; }
  async function loadEvent(id) { const r = await Boards.read(KIND, id); return { rec: r.data ? Core.clean(r.data) : null, source: r.source }; }

  function copy(text, said) {
    const ok = () => { said.textContent = 'Copied. Paste it into the leaders’ chat.'; }, no = () => { said.innerHTML = `<pre class="pt-text">${esc(text)}</pre>`; };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, no); else no();
  }
  function csv(rec) {
    const r = Core.results(rec), cell = window.POWExport ? POWExport.cell : v => String(v);
    const head = ['Name', 'Player ID', 'Alliance', ...rec.passes.map(p => p.label), 'Seen', 'Percent'];
    const rows = r.rows.map(m => [m.name, m.uid, m.tag, ...rec.passes.map(p => p.uids.includes(m.uid) ? 'yes' : ''), m.seen + '/' + m.of, m.pct]);
    return '\ufeff' + [head, ...rows].map(l => l.map(cell).join(',')).join('\r\n') + '\r\n';
  }
  function download(name, text, type) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // ---------- the list of events ----------
  async function list(el, o) {
    el.innerHTML = '<p>Loading…</p>';
    const { index, source } = await loadIndex();
    if (!el.isConnected) return;
    el.innerHTML = `<div class="eyebrow">War room · participation</div><h1 class="heading">Who showed up.</h1><p class="subhead">Each member’s share of the checks leaders made during an event, and who is under the line.</p>`
      + (source === 'offline' ? '<p class="notice small">The participation service could not be reached, so this list may be out of date.</p>' : '')
      + `<div class="row"><button class="btn primary" data-pt-new>New event (leaders)</button></div>`
      + (index.events.length ? `<ol class="board pt-list">${index.events.map(e => `<li><button data-pt-open="${esc(e.id)}"><span class="who-name">${esc(e.title || KIND_NAMES[e.kind])}<small>${esc(KIND_NAMES[e.kind])} · ${esc(e.date)} · ${e.passes} check${e.passes === 1 ? '' : 's'} · ${e.members} members</small></span><b>${e.pct}%</b></button></li>`).join('')}</ol>`
        : `<section class="panel empty"><strong>No events recorded yet.</strong>Leaders add one with New event: take two or three screenshots of who is in the fight, at the start, middle and end.</section>`);
    el.onclick = ev => { const b = ev.target.closest('button'); if (!b) return;
      if (b.dataset.ptOpen) o.onRoute({ event: b.dataset.ptOpen, edit: false });
      else if ('ptNew' in b.dataset) o.onRoute({ event: 'new', edit: true }); };
  }

  // ---------- one event ----------
  async function show(el, o) {
    el.innerHTML = '<p>Loading…</p>';
    const { rec, source } = await loadEvent(o.event);
    if (!el.isConnected) return;
    if (!rec) { el.innerHTML = `<section class="panel"><h3>${source === 'offline' ? 'This event could not load right now.' : 'This event is not recorded.'}</h3><button class="btn" data-pt-back>All events</button></section>`; el.onclick = e => { if (e.target.closest('[data-pt-back]')) o.onRoute({ event: '', edit: false }); }; return; }
    const r = Core.results(rec), mine = o.who && o.who.uid ? r.rows.find(m => m.uid === o.who.uid) : null;
    el.innerHTML = `<div class="eyebrow">${esc(KIND_NAMES[rec.kind])} · ${esc(rec.date)}</div><h1 class="heading">${esc(rec.title || 'Participation')}</h1>`
      + `<p class="subhead">${r.passes} check${r.passes === 1 ? '' : 's'} · line at ${rec.threshold}% · ${rec.updatedBy ? 'recorded by ' + esc(rec.updatedBy) + ' ' : ''}${esc(when(rec.updatedAt))}${source === 'device' ? ' · copy saved on this device' : ''}</p>`
      + (mine ? `<section class="panel pt-mine"><h3>You: ${mine.pct}%</h3><p>Seen in ${mine.seen} of ${mine.of} checks.</p></section>` : '')
      + `<div class="detail-grid"><div><b>${r.pct}%</b><span>Everyone</span></div>${r.alliances.map(a => `<div><b>${a.pct}%</b><span>${esc(a.tag)} · ${a.under} under</span></div>`).join('')}</div>`
      + `<div class="row pt-actions"><button class="btn primary" data-pt-copy>Copy summary for chat</button><button class="btn" data-pt-csv>Download spreadsheet (CSV)</button><button class="btn" data-pt-edit>Edit (leaders)</button><button class="btn quiet" data-pt-back>All events</button></div><p class="small muted pt-said" role="status"></p>`
      + `<div class="section-head"><h2>Members</h2></div><div class="filters"><button class="chip" data-pt-filter="all" aria-pressed="true">Everyone</button><button class="chip" data-pt-filter="under" aria-pressed="false">Under ${rec.threshold}%</button></div>`
      + `<ol class="board pt-rows">${r.rows.map(m => `<li class="${m.pct < rec.threshold ? 'under' : ''}${mine && m.uid === mine.uid ? ' this' : ''}" data-under="${m.pct < rec.threshold}"><div><span class="who-name" dir="auto">${esc(m.name)}<small>${esc(m.tag)} · ${rec.passes.map(p => p.uids.includes(m.uid) ? '●' : '○').join(' ')}</small></span><b>${m.pct}%</b></div></li>`).join('')}</ol>`
      + (rec.notes ? `<p class="small muted">${esc(rec.notes)}</p>` : '');
    el.onclick = ev => { const b = ev.target.closest('button'); if (!b) return; const d = b.dataset;
      if ('ptBack' in d) o.onRoute({ event: '', edit: false });
      else if ('ptEdit' in d) o.onRoute({ event: rec.id, edit: true });
      else if ('ptCopy' in d) copy(Core.chatText(rec), el.querySelector('.pt-said'));
      else if ('ptCsv' in d) download(`participation-${rec.id}.csv`, csv(rec), 'text/csv;charset=utf-8');
      else if (d.ptFilter) { el.querySelectorAll('[data-pt-filter]').forEach(c => c.setAttribute('aria-pressed', String(c === b))); el.querySelectorAll('.pt-rows li').forEach(li => { li.hidden = d.ptFilter === 'under' && li.dataset.under !== 'true'; }); } };
  }

  // ---------- the editor ----------
  async function edit(el, o) {
    el.innerHTML = '<p>Loading…</p>';
    const people = o.people || [], tags = [...new Set(people.map(p => p.label))];
    let rec = null;
    const saved = store.get(draftKey(o.event));
    if (saved) { try { rec = Core.clean(JSON.parse(saved)); } catch (e) {} }
    if (!rec && o.event && o.event !== 'new') rec = (await loadEvent(o.event)).rec;
    if (!el.isConnected) return;
    if (!rec) rec = Core.clean({ kind: 'svs', date: today(), threshold: 60, title: 'SvS', members: Object.fromEntries(people.filter(p => p.label === tags[0]).map(p => [p.uid, { name: p.name, tag: p.label }])) });
    let pass = null, said = saved ? 'Your unsaved changes on this device are back.' : '', busy = false;
    const keep = () => store.set(draftKey(o.event), JSON.stringify(rec));
    const counted = () => people.filter(p => rec.members[p.uid]);
    function draw() {
      const r = Core.results(rec);
      el.innerHTML = `<div class="eyebrow">Participation · editor</div><h1 class="heading">${o.event === 'new' ? 'New event.' : 'Edit the event.'}</h1><p class="subhead">Changes stay on this device until you save.</p>`
        + `<div class="pt-form"><label class="field">Title<input id="ptTitle" maxlength="80" value="${esc(rec.title)}"></label>`
        + `<label class="field">Kind<select id="ptKind">${Core.KINDS.map(k => `<option value="${k}"${k === rec.kind ? ' selected' : ''}>${KIND_NAMES[k]}</option>`).join('')}</select></label>`
        + `<label class="field">Date<input id="ptDate" type="date" value="${esc(rec.date)}"></label>`
        + `<label class="field">Line (%)<input id="ptLine" type="number" min="0" max="100" value="${rec.threshold}"></label></div>`
        + `<fieldset class="pt-tags"><legend>Who counts</legend>${tags.map(t => `<label><input type="checkbox" data-pt-tag="${esc(t)}"${people.some(p => p.label === t && rec.members[p.uid]) ? ' checked' : ''}> ${esc(t)} (${people.filter(p => p.label === t).length})</label>`).join('')}<p class="small muted">${Object.keys(rec.members).length} members counted. Members who join later are not added to an old event.</p></fieldset>`
        + `<div class="section-head"><h2>Checks</h2></div>`
        + (rec.passes.length ? `<ol class="pt-passes">${rec.passes.map((p, i) => `<li><b>${esc(p.label)}</b><span>${p.uids.length} seen · ${esc(p.source)}${p.at ? ' · ' + esc(when(p.at)) : ''}</span><button class="btn quiet" data-pt-pass="${i}">Change</button><button class="btn quiet danger" data-pt-droppass="${i}">Remove</button></li>`).join('')}</ol>` : '<p class="small muted">No checks yet. Add one for the start of the fight, one for the middle and one for the end.</p>')
        + (rec.passes.length < Core.LIMITS.passes ? `<button class="btn" data-pt-addpass>Add a check</button>` : '')
        + (pass ? passEditor() : '')
        + `<div class="section-head"><h2>So far</h2></div><p>${r.pct}% overall${r.alliances.map(a => ` · ${esc(a.tag)} ${a.pct}%`).join('')} · ${r.under.length} under ${rec.threshold}%</p>`
        + `<label class="field">Notes<textarea id="ptNotes" rows="2" maxlength="500">${esc(rec.notes)}</textarea></label>`
        + `<section class="panel"><h3>Save</h3><label class="field">Your game name<input id="ptEditor" maxlength="24" value="${esc(store.get(NAME_KEY) || '')}"></label><label class="field">Leaders’ key<input id="ptKey" type="password" autocomplete="off"></label>`
        + `<div class="row"><button class="btn primary" data-pt-save>Save</button><button class="btn" data-pt-cancel>Back</button><button class="btn" data-pt-file>Download file</button></div><p class="pt-status small" role="status">${esc(said)}</p></section>`;
      wire();
    }
    function passEditor() {
      const p = pass, has = new Set(p.uids), list = counted().sort((a, b) => a.name.localeCompare(b.name));
      return `<section class="panel pt-pass"><h3>${p.index === -1 ? 'New check' : 'Change check'}</h3><label class="field">Name<input id="ptPassLabel" maxlength="30" value="${esc(p.label)}"></label>`
        + `<div class="pt-ways"><label class="btn">Read screenshots<input type="file" accept="image/*" multiple hidden id="ptShots"></label><span class="small muted">Screenshots of an in-game list of players in the fight. They are read on this device and never uploaded.</span></div>`
        + `<label class="field">Or paste names (one a line)<textarea id="ptPaste" rows="3" placeholder="Copy text from a screenshot (press and hold in Photos) and paste it here"></textarea></label><button class="btn" data-pt-matchpaste>Find these names</button>`
        + (p.unmatched.length ? `<details class="notice" open><summary>${p.unmatched.length} line${p.unmatched.length === 1 ? '' : 's'} matched no member</summary><ul class="pt-unmatched">${p.unmatched.slice(0, 40).map(t => `<li>${esc(t)}</li>`).join('')}</ul><p class="small muted">Tick those members in the list below if they were there.</p></details>` : '')
        + `<p class="small"><b>${has.size}</b> of ${list.length} ticked. <button class="link-button" data-pt-all>Tick all</button> · <button class="link-button" data-pt-none>Clear</button></p><input id="ptFind" type="search" placeholder="Find a member" aria-label="Find a member">`
        + `<ul class="pt-ticks">${list.map(m => `<li data-name="${esc(m.name.toLowerCase())}"><label><input type="checkbox" data-pt-tick="${esc(m.uid)}"${has.has(m.uid) ? ' checked' : ''}> ${esc(m.name)} <small>${esc(m.label)}</small></label></li>`).join('')}</ul>`
        + `<div class="row"><button class="btn primary" data-pt-donepass>Keep this check</button><button class="btn" data-pt-cancelpass>Cancel</button></div><p class="pt-passsaid small" role="status"></p></section>`;
    }
    const status = m => { said = m; const s = el.querySelector('.pt-status'); if (s) s.textContent = m; };
    const passSay = m => { const s = el.querySelector('.pt-passsaid'); if (s) s.textContent = m; };
    function addMatches(m, source) {
      m.matched.forEach(x => { if (!pass.uids.includes(x.uid)) pass.uids.push(x.uid); });
      pass.unmatched = [...new Set([...pass.unmatched, ...m.unmatched])].slice(0, 80);
      pass.source = source; draw();
      passSay(`${m.matched.length} member${m.matched.length === 1 ? '' : 's'} found${m.matched.some(x => x.how === 'close') ? ', some by a close spelling; check the ticks' : ''}.`);
    }
    async function readShots(files) {
      if (!window.POWOcr) return passSay('The screenshot reader could not start here. Paste names instead.');
      passSay('Reading screenshots on this device…');
      const lines = [];
      try {
        for (const f of files) { const img = await POWOcr.fileImage(f); (await POWOcr.lines(img, '6')).forEach(l => lines.push(l.t)); }
      } catch (e) { return passSay('A screenshot could not be read. Try a clearer one, or paste names instead.'); }
      addMatches(Core.matchLines(lines, counted()), 'screenshot');
    }
    function wire() {
      const v = id => el.querySelector(id);
      v('#ptTitle').onchange = e => { rec.title = e.target.value.slice(0, 80); keep(); };
      v('#ptKind').onchange = e => { rec.kind = e.target.value; keep(); };
      v('#ptDate').onchange = e => { rec.date = e.target.value; keep(); };
      v('#ptLine').onchange = e => { rec.threshold = Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))); keep(); draw(); };
      v('#ptNotes').onchange = e => { rec.notes = e.target.value.slice(0, 500); keep(); };
      el.querySelectorAll('[data-pt-tag]').forEach(c => c.onchange = () => {
        people.filter(p => p.label === c.dataset.ptTag).forEach(p => { if (c.checked) rec.members[p.uid] = { name: p.name, tag: p.label }; else delete rec.members[p.uid]; });
        rec = Core.clean(rec); keep(); draw(); });
      const shots = v('#ptShots'); if (shots) shots.onchange = e => readShots([...e.target.files]);
      const find = v('#ptFind'); if (find) find.oninput = e => { const q = e.target.value.trim().toLowerCase(); el.querySelectorAll('.pt-ticks li').forEach(li => { li.hidden = !!q && !li.dataset.name.includes(q); }); };
      el.querySelectorAll('[data-pt-tick]').forEach(c => c.onchange = () => { const u = c.dataset.ptTick; pass.uids = pass.uids.filter(x => x !== u); if (c.checked) pass.uids.push(u); });
      el.onclick = ev => { const b = ev.target.closest('button'); if (!b) return; const d = b.dataset;
        if ('ptAddpass' in d) { pass = { index: -1, label: ['Start', 'Middle', 'End'][rec.passes.length] || 'Check ' + (rec.passes.length + 1), uids: [], unmatched: [], source: 'ticks' }; draw(); }
        else if (d.ptPass) { const p = rec.passes[Number(d.ptPass)]; pass = { index: Number(d.ptPass), label: p.label, uids: p.uids.slice(), unmatched: [], source: p.source }; draw(); }
        else if (d.ptDroppass) { if (!confirm('Remove this check?')) return; rec.passes.splice(Number(d.ptDroppass), 1); keep(); draw(); }
        else if ('ptMatchpaste' in d) addMatches(Core.matchLines(Core.splitText(v('#ptPaste').value), counted()), 'text');
        else if ('ptAll' in d) { pass.uids = counted().map(p => p.uid); draw(); }
        else if ('ptNone' in d) { pass.uids = []; draw(); }
        else if ('ptCancelpass' in d) { pass = null; draw(); }
        else if ('ptDonepass' in d) { const entry = { label: (v('#ptPassLabel').value || '').slice(0, 30), at: new Date().toISOString(), source: pass.source, uids: pass.uids };
          if (pass.index === -1) rec.passes.push(entry); else rec.passes[pass.index] = { ...entry, at: rec.passes[pass.index].at || entry.at };
          rec = Core.clean(rec); pass = null; keep(); draw(); }
        else if ('ptCancel' in d) o.onRoute({ event: o.event === 'new' ? '' : o.event, edit: false });
        else if ('ptFile' in d) download(`participation-${rec.id || 'new'}.json`, JSON.stringify(rec, null, 2), 'application/json');
        else if ('ptSave' in d) save(); };
    }
    async function save() {
      if (busy) return;
      const editor = el.querySelector('#ptEditor').value.trim(), key = el.querySelector('#ptKey').value;
      if (!rec.passes.length) return status('Add at least one check first.');
      busy = true; status('Saving…');
      const { index } = await loadIndex();
      if (!rec.id) rec.id = Core.makeId(rec.kind, rec.date, index.events.map(e => e.id));
      if (editor) store.set(NAME_KEY, editor);
      const one = await Boards.save({ kind: KIND, slot: rec.id, key, editor, text: JSON.stringify(rec) });
      if (!one.ok) { busy = false; return status(one.error); }
      const next = Core.cleanIndex({ events: [Core.indexEntry(rec), ...index.events.filter(e => e.id !== rec.id)] });
      const two = await Boards.save({ kind: KIND, slot: 'index', key, editor, text: JSON.stringify(next) });
      busy = false;
      store.del(draftKey(o.event));
      if (!two.ok) return status('The event was saved, but the list of events was not: ' + two.error);
      o.onRoute({ event: rec.id, edit: false });
    }
    draw();
  }

  // opts: { event: '' | 'new' | id, edit, who, people: [{ uid, name, label }], onRoute({ event, edit }) }
  function mount(el, opts) {
    el.classList.add('pow-participation');
    if (opts.edit) return edit(el, opts);
    return opts.event && opts.event !== 'new' ? show(el, opts) : list(el, opts);
  }
  window.POWParticipation = { mount, csv };
})();

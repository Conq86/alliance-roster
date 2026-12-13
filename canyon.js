/* POW Canyon Clash: each team's weekly plan on our own map, and the editor team leaders use to post it.
   Plans are saved through the alliance's Apps Script web app (apps-script/submissions, the same one the
   Submit tab uses) and read back by every member. data/canyon/plans.json holds the starting plans,
   shown until a team's first save or when the save service can't be reached. */
(() => {
  'use strict';
  const Core = window.POWCanyonCore;
  const NAME_KEY = 'pow713.gameName', DRAFT_KEY = t => 'pow713.canyon.draft.' + t, CACHE_KEY = t => 'pow713.canyon.plan.' + t;
  const SQUAD_NAMES = { A: 'Squad A', B: 'Squad B', C: 'Squad C', D: 'Squad D' };
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} } };
  const when = iso => iso ? new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const endpoint = () => (window.AllianceSubmit && window.AllianceSubmit.endpoint) || '';

  // ---------- data ----------
  let base = null;
  function loadBase() {
    if (!base) base = Promise.all(['data/canyon/map.json', 'data/canyon/plans.json'].map(p => fetch(p, { cache: 'no-cache' }).then(r => { if (!r.ok) throw Error('Could not load ' + p); return r.json(); })))
      .then(([map, plans]) => {
        const places = (map.places || []).filter(p => p && typeof p.id === 'string' && p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100);
        return { places, byId: Object.fromEntries(places.map(p => [p.id, p])), ids: places.map(p => p.id), seeds: plans.teams || {} };
      })
      .catch(e => { base = null; throw e; });
    return base;
  }
  // The team's plan: the saved one from the server, else the last one this device saw, else the
  // starting plan. `source` says which, so the page can be honest about it.
  async function loadPlan(team, b) {
    const seed = Core.clean(b.seeds[String(team)] || { team }, b.ids).plan;
    if (endpoint()) {
      try {
        const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 12000);
        const r = await fetch(endpoint() + '?action=canyon&team=' + team, { signal: ctl.signal, cache: 'no-store' });
        clearTimeout(t);
        const d = await r.json();
        if (d && d.canyon && d.ok && d.plan) {
          const plan = Core.clean(typeof d.plan === 'string' ? JSON.parse(d.plan) : d.plan, b.ids).plan;
          plan.team = team;
          store.set(CACHE_KEY(team), JSON.stringify(plan));
          return { plan, source: 'live' };
        }
        if (d && d.canyon && d.ok) return { plan: seed, source: 'seed' };   // the service works; nothing saved for this team yet
      } catch (e) { /* fall through to the copy on this device */ }
    }
    const cached = store.get(CACHE_KEY(team));
    if (cached) { try { return { plan: Core.clean(JSON.parse(cached), b.ids).plan, source: 'device' }; } catch (e) {} }
    return { plan: seed, source: endpoint() ? 'offline' : 'seed' };
  }

  // ---------- the map ----------
  // Our own drawing: simple shapes for each kind of building, placed by data/canyon/map.json.
  const ICON = {
    hq: (x, y, side) => `<g class="cc-hq ${side}"><circle cx="${x}" cy="${y}" r="26"/><path d="M${x - 9} ${y + 12}v-18l9-8 9 8v18z"/></g>`,
    core: (x, y) => `<g class="cc-core"><polygon points="${[0, 60, 120, 180, 240, 300].map(a => `${x + 30 * Math.cos(a * Math.PI / 180)},${y + 30 * Math.sin(a * Math.PI / 180)}`).join(' ')}"/><rect x="${x - 6}" y="${y - 16}" width="12" height="32" rx="2"/></g>`,
    captain: (x, y) => `<g class="cc-captain"><circle cx="${x}" cy="${y}" r="20"/><circle cx="${x - 7}" cy="${y - 3}" r="4"/><circle cx="${x + 7}" cy="${y - 3}" r="4"/><rect x="${x - 6}" y="${y + 8}" width="12" height="5" rx="1"/></g>`,
    hospital: (x, y, side) => `<g class="cc-hospital ${side}"><path d="M${x - 24} ${y + 14}L${x} ${y - 16}L${x + 24} ${y + 14}z"/><path class="cross" d="M${x - 2.5} ${y - 4}h5v5h5v5h-5v5h-5v-5h-5v-5h5z"/></g>`,
    base: (x, y, side) => `<g class="cc-base ${side}"><path d="M${x - 20} ${y + 14}v-22h8v-6h8v6h8v-6h8v6h8v22z"/></g>`,
    water: (x, y) => `<path class="cc-water" d="M${x} ${y - 13}C${x + 8} ${y - 2} ${x + 10} ${y + 2} ${x + 10} ${y + 5}a10 10 0 0 1-20 0c0-3 2-7 10-18z"/>`,
    zone: (x, y) => `<circle class="cc-zone" cx="${x}" cy="${y}" r="34"/>`
  };
  function mapHtml(b, pins, title) {
    const W = 1000, H = 440, P = p => [p.x / 100 * W, p.y / 100 * H];
    const icons = b.places.map(p => { const [x, y] = P(p); return (ICON[p.kind] || ICON.zone)(x, y, p.side || ''); }).join('');
    const labels = pins.map(pin => {
      const p = b.byId[pin.place]; if (!p) return '';
      const h = p.x < 18 ? 'l' : p.x > 82 ? 'r' : 'c', v = p.y < 24 ? 'b' : 't';
      const squads = pin.squads.map(s => `<i class="sq sq-${s}">${s}</i>`).join('');
      return `<span class="cc-pin h-${h} v-${v}${pin.you ? ' you' : ''}" style="left:${p.x}%;top:${p.y}%">${squads}<b>${esc(p.label)}</b>${pin.you ? '<em>You</em>' : ''}</span>`;
    }).join('');
    return `<figure class="cc-map" aria-label="${esc(title)}"><svg viewBox="0 0 ${W} ${H}" role="img" aria-hidden="true" focusable="false"><defs><radialGradient id="ccOurs"><stop offset="0" stop-color="#4f8fd0" stop-opacity=".35"/><stop offset="1" stop-color="#4f8fd0" stop-opacity="0"/></radialGradient><radialGradient id="ccEnemy"><stop offset="0" stop-color="#d0574a" stop-opacity=".35"/><stop offset="1" stop-color="#d0574a" stop-opacity="0"/></radialGradient></defs><rect class="cc-ground" width="${W}" height="${H}" rx="10"/><path class="cc-grid" d="M${W / 2} 0V${H}M0 ${H / 2}H${W}"/><circle cx="60" cy="80" r="150" fill="url(#ccOurs)"/><circle cx="940" cy="360" r="150" fill="url(#ccEnemy)"/>${icons}</svg>${labels}</figure>`;
  }

  // ---------- the member view ----------
  function view(el, ctx) {
    const { b, team, plan, source, onRoute } = ctx;
    let name = store.get(NAME_KEY) || '';
    // Open on the first phase that names you, so a member sees their own spot first.
    let phase = (Core.findName(plan, name)[0] || { phase: 0 }).phase;
    const draw = () => {
      const empty = Core.isEmpty(plan), p = plan.phases[phase];
      const found = Core.findName(plan, name);
      const placeName = id => b.byId[id]?.label || id;
      const src = { live: plan.updatedAt ? `Saved ${when(plan.updatedAt)}${plan.updatedBy ? ' by ' + plan.updatedBy : ''}.` : 'Saved plan.',
        seed: plan.updatedAt ? `Posted ${when(plan.updatedAt)}${plan.updatedBy ? ' by ' + plan.updatedBy : ''}.` : '',
        device: `The plan service didn't answer, so this is the copy this device saved${plan.updatedAt ? ' on ' + when(plan.updatedAt) : ''}. It may be out of date.`,
        offline: empty ? `The plan service didn't answer, so Team ${team}'s saved plan couldn't be loaded. Try again in a minute.`
          : `The plan service didn't answer. This is the starting plan, which may be out of date.` }[source];
      // Offline with nothing to show, we can't tell whether a plan was posted, so don't say there is none.
      const missing = empty && source === 'offline';
      let html = `<div class="eyebrow">Canyon Clash · Team ${team}</div><h1 class="heading">${missing ? 'Couldn’t load the plan.' : empty ? 'No plan posted yet.' : 'This week’s plan.'}</h1>`
        + `<p class="subhead">${empty ? 'The team leader posts the plan here each week.' : (source === 'live' || source === 'seed') && src ? esc(src) : 'Find your name, then check your phase on the map.'}</p>`
        + `<div class="row spread cc-top"><div class="segmented" role="group" aria-label="Team">${Core.TEAMS.map(t => `<button data-cc-team="${t}" aria-pressed="${t === team}">Team ${t}</button>`).join('')}</div><button class="btn quiet" data-cc-edit>Edit plan</button></div>`;
      if (source === 'device' || source === 'offline') html += `<div class="notice cc-stale" role="status">${esc(src)}</div>`;
      if (empty) { el.innerHTML = html + (missing ? '' : `<section class="panel empty"><strong>Nothing here yet.</strong>Team ${team}'s leader can post this week's plan with Edit plan.</section>`); return; }
      html += `<form class="cc-find panel" data-cc-find><label for="ccName">Find your name</label><div class="row"><input id="ccName" type="search" autocomplete="nickname" placeholder="Your game name" value="${esc(name)}"><button class="btn primary">Find</button></div>`
        + (name ? `<p role="status">${found.length ? found.map(f => `Phase ${f.phase + 1}: <b>${esc(placeName(f.place))}</b>${f.note ? ' (' + esc(f.note) + ')' : ''}`).join(' · ') : `${esc(name)} isn't named in this plan. Follow your squad's orders.`}</p>` : '<p>Your name is remembered on this device.</p>') + '</form>';
      html += `<div class="cc-phases" role="tablist" aria-label="Phases">${plan.phases.map((ph, i) => `<button role="tab" data-cc-phase="${i}" aria-selected="${i === phase}"><small>${i + 1} / ${plan.phases.length}${ph.label ? ' · ' + esc(ph.label) : ''}</small>${esc(ph.title)}</button>`).join('')}</div>`;
      html += `<section class="cc-phase" role="tabpanel"><div class="eyebrow">${esc(p.label || 'Phase ' + (phase + 1))}</div><h2>${esc(p.title)}</h2>${mapHtml(b, Core.pins(p, name), p.title)}`
        + (p.orders.length ? `<ul class="cc-orders">${p.orders.map(o => `<li><i class="sq sq-${o.squad}" aria-label="${SQUAD_NAMES[o.squad]}">${o.squad}</i><span><b>${esc(o.text || o.places.map(placeName).join(' and '))}</b>${o.text && o.places.length ? `<small>${esc(o.places.map(placeName).join(' and '))}</small>` : ''}</span></li>`).join('')}</ul>` : '')
        + (p.timers.length ? `<ul class="cc-timers">${p.timers.map(t => `<li><span class="cc-at">${esc(t.at)}</span><span class="cc-what"><b>${esc(t.title)}</b>${t.note ? `<small>${esc(t.note)}</small>` : ''}</span><span class="cc-who">${t.squads.map(s => `<i class="sq sq-${s}">${s}</i>`).join('')}</span></li>`).join('')}</ul>` : '')
        + (p.assign.length ? `<h3>Who goes where</h3><ul class="cc-assign">${p.assign.map(a => `<li><b>${esc(placeName(a.place))}</b>${a.note ? `<small>${esc(a.note)}</small>` : ''}<span class="cc-names">${a.names.map(n => `<span class="${Core.key(n) === Core.key(name) ? 'you' : ''}">${esc(n)}</span>`).join('')}</span></li>`).join('')}</ul>` : '')
        + (p.note ? `<p class="cc-note">${esc(p.note)}</p>` : '') + '</section>';
      if (plan.notes.length) html += `<section class="panel cc-notes"><h3>For everyone</h3><ul>${plan.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></section>`;
      el.innerHTML = html;
    };
    el.onclick = e => {
      const t = e.target.closest('button'); if (!t || !el.contains(t)) return;
      if (t.dataset.ccTeam) onRoute({ canyonTeam: Number(t.dataset.ccTeam), canyonEdit: false });
      else if ('ccEdit' in t.dataset) onRoute({ canyonTeam: team, canyonEdit: true });
      else if (t.dataset.ccPhase) { phase = Number(t.dataset.ccPhase); draw(); el.querySelector(`[data-cc-phase="${phase}"]`)?.focus(); }
    };
    el.onsubmit = e => {
      if (!e.target.matches('[data-cc-find]')) return;
      e.preventDefault();
      name = el.querySelector('#ccName').value.trim().slice(0, 24);
      if (name) store.set(NAME_KEY, name); else store.del(NAME_KEY);
      // Open the first phase that names you.
      const f = Core.findName(plan, name); if (f.length) phase = f[0].phase;
      draw();
    };
    draw();
  }

  // ---------- the editor ----------
  function editor(el, ctx) {
    const { b, team, onRoute } = ctx;
    const saved = store.get(DRAFT_KEY(team));
    let draft = null, note = '';
    if (saved) { try { draft = Core.clean(JSON.parse(saved), b.ids).plan; note = 'Picked up your unsaved changes on this device.'; } catch (e) {} }
    if (!draft) draft = JSON.parse(JSON.stringify(ctx.plan));
    if (!draft.phases.length) draft.phases = [1, 2, 3].map(Core.blankPhase);
    draft.team = team;
    let previewing = false, status = '', busy = false;
    const keep = () => store.set(DRAFT_KEY(team), JSON.stringify(draft));
    const opts = (sel, blank) => (blank ? `<option value="">${blank}</option>` : '') + b.places.map(p => `<option value="${esc(p.id)}"${p.id === sel ? ' selected' : ''}>${esc(p.label)}</option>`).join('');
    const field = (path, label, value, attrs = '') => `<label class="cc-field"><span>${label}</span><input data-path="${path}" value="${esc(value)}" ${attrs}></label>`;
    const draw = () => {
      if (previewing) {
        el.innerHTML = '<div class="notice cc-previewbar"><b>Preview.</b> This is how members will see it. <button class="btn" data-cc-back>Back to editing</button></div><div id="ccPreview"></div>';
        view(el.querySelector('#ccPreview'), { b, team, plan: Core.clean(draft, b.ids).plan, source: 'live', onRoute: () => {} });
        return;
      }
      let html = `<div class="eyebrow">Canyon Clash · Team ${team} · Editing</div><h1 class="heading">Post this week’s plan.</h1><p class="subhead">Change what moved since last week, then save. Changes stay on this device until you save.</p>`
        + `<div class="row cc-top"><button class="btn quiet" data-cc-cancel>← Back to the plan</button><button class="btn quiet" data-cc-clearnames>Clear all names</button><button class="btn quiet" data-cc-blank>Start blank</button></div>`
        + (note ? `<div class="notice">${esc(note)}</div>` : '');
      draft.phases.forEach((p, i) => {
        html += `<fieldset class="panel cc-edit-phase"><legend>Phase ${i + 1}</legend><div class="cc-two">${field(`phases.${i}.label`, 'When (like “At the start” or “20:00 · Core”)', p.label, 'maxlength="40"')}${field(`phases.${i}.title`, 'Title', p.title, 'maxlength="80"')}</div>`
          + `<h3>Squad orders</h3>` + Core.SQUADS.map(s => {
            let oi = p.orders.findIndex(o => o.squad === s);
            if (oi < 0) { p.orders.push({ squad: s, places: [], text: '' }); oi = p.orders.length - 1; }
            const o = p.orders[oi];
            return `<div class="cc-order-row"><i class="sq sq-${s}">${s}</i><label class="cc-field"><span>Goes to</span><select data-path="phases.${i}.orders.${oi}.places.0">${opts(o.places[0], 'Nowhere set')}</select></label><label class="cc-field"><span>And</span><select data-path="phases.${i}.orders.${oi}.places.1">${opts(o.places[1], 'Nothing else')}</select></label>${field(`phases.${i}.orders.${oi}.text`, 'Order', o.text, 'maxlength="120" placeholder="Take the Enemy Hospital"')}</div>`;
          }).join('')
          + `<h3>Timers</h3>` + p.timers.map((t, ti) => `<div class="cc-timer-row">${field(`phases.${i}.timers.${ti}.at`, 'Time', t.at, 'maxlength="12" placeholder="05:00"')}${field(`phases.${i}.timers.${ti}.title`, 'What', t.title, 'maxlength="80" placeholder="First Captain"')}${field(`phases.${i}.timers.${ti}.note`, 'Details', t.note, 'maxlength="300"')}<fieldset class="cc-checks"><legend>Squads</legend>${Core.SQUADS.map(s => `<label><input type="checkbox" data-squad="${i}.${ti}.${s}" ${t.squads.includes(s) ? 'checked' : ''}> ${s}</label>`).join('')}</fieldset><button class="btn quiet" data-cc-del="timers.${i}.${ti}" aria-label="Remove this timer">Remove</button></div>`).join('')
          + `<button class="btn" data-cc-add="timers.${i}">+ Add a timer</button>`
          + `<h3>Who goes where</h3>` + p.assign.map((a, ai) => `<div class="cc-assign-row"><label class="cc-field"><span>Building</span><select data-path="phases.${i}.assign.${ai}.place">${opts(a.place)}</select></label><label class="cc-field"><span>Names, one per line or with commas</span><textarea data-names="${i}.${ai}" rows="2">${esc(a.names.join(', '))}</textarea></label>${field(`phases.${i}.assign.${ai}.note`, 'Note', a.note, 'maxlength="120"')}<button class="btn quiet" data-cc-del="assign.${i}.${ai}" aria-label="Remove this building">Remove</button></div>`).join('')
          + `<button class="btn" data-cc-add="assign.${i}">+ Add a building</button>`
          + `<label class="cc-field"><span>Phase note</span><textarea data-path="phases.${i}.note" rows="2" maxlength="300">${esc(p.note)}</textarea></label>`
          + `<div class="row">${i > 0 ? `<button class="btn quiet" data-cc-move="${i}.-1">Move up</button>` : ''}${i < draft.phases.length - 1 ? `<button class="btn quiet" data-cc-move="${i}.1">Move down</button>` : ''}<button class="btn quiet" data-cc-del="phases.${i}">Remove phase ${i + 1}</button></div></fieldset>`;
      });
      html += draft.phases.length < Core.LIMITS.phases ? '<button class="btn" data-cc-add="phases">+ Add a phase</button>' : '';
      html += `<label class="cc-field panel cc-notes-edit"><span>Notes for everyone, one per line</span><textarea data-notes rows="5">${esc(draft.notes.join('\n'))}</textarea></label>`;
      const name = store.get(NAME_KEY) || draft.updatedBy || '';
      html += `<section class="panel cc-save"><h3>Save for Team ${team}</h3><div class="cc-two"><label class="cc-field"><span>Your game name</span><input id="ccEditor" autocomplete="nickname" maxlength="24" value="${esc(name)}"></label><label class="cc-field"><span>Team ${team} editor key</span><input id="ccKey" type="password" autocomplete="off" maxlength="80"></label></div>`
        + `<p class="small muted">The editor key comes from the alliance owner. It is not saved on this device.</p><div class="row"><button class="btn quiet" data-cc-preview>Preview</button><button class="btn primary" data-cc-save ${busy ? 'disabled' : ''}>${busy ? 'Saving…' : 'Save and post'}</button><button class="btn quiet" data-cc-download>Download plan file</button></div>`
        + `<p class="cc-status" role="status">${esc(status)}</p></section>`;
      el.innerHTML = html;
    };
    const setPath = (path, value) => {
      const parts = path.split('.'); let o = draft;
      for (let i = 0; i < parts.length - 1; i++) { const k = /^\d+$/.test(parts[i]) ? Number(parts[i]) : parts[i]; o = o[k]; }
      const last = parts[parts.length - 1];
      if (Array.isArray(o)) { o[Number(last)] = value; for (let i = o.length - 1; i >= 0; i--) if (!o[i]) o.splice(i, 1); }
      else o[last] = value;
    };
    el.oninput = e => {
      const t = e.target;
      if (t.dataset.path) setPath(t.dataset.path, t.value);
      else if (t.dataset.names) { const [i, ai] = t.dataset.names.split('.').map(Number); draft.phases[i].assign[ai].names = t.value.split(/[\n,]+/).map(s => s.trim()).filter(Boolean).slice(0, Core.LIMITS.names); }
      else if (t.dataset.squad) { const [i, ti, s] = t.dataset.squad.split('.'); const list = draft.phases[i].timers[ti].squads; const at = list.indexOf(s); if (t.checked && at < 0) list.push(s); if (!t.checked && at >= 0) list.splice(at, 1); list.sort(); }
      else if ('notes' in t.dataset) draft.notes = t.value.split('\n').map(s => s.trim()).filter(Boolean).slice(0, Core.LIMITS.notes);
      else return;
      keep();
    };
    // A building picked or cleared can move the other picks along, so the row is redrawn to match.
    el.onchange = e => { el.oninput(e); if ((e.target.dataset.path || '').includes('.places.')) draw(); };
    el.onclick = e => {
      const t = e.target.closest('button'); if (!t || !el.contains(t)) return;
      const d = t.dataset;
      if ('ccBack' in d) { previewing = false; draw(); return; }
      if (previewing) return;
      if ('ccCancel' in d) { onRoute({ canyonTeam: team, canyonEdit: false }); return; }
      if ('ccPreview' in d) { previewing = true; draw(); window.scrollTo(0, 0); return; }
      if ('ccDownload' in d) { download(); return; }
      if ('ccSave' in d) { save(); return; }
      if ('ccClearnames' in d) { if (!confirm('Clear every name from all phases? Squad orders and timers stay.')) return; draft.phases.forEach(p => p.assign.forEach(a => { a.names = []; })); }
      else if ('ccBlank' in d) { if (!confirm('Start a blank plan? Your changes on this device are replaced.')) return; draft = { ...draft, phases: [1, 2, 3].map(Core.blankPhase), notes: [] }; }
      else if (d.ccAdd) { const [what, i] = d.ccAdd.split('.'); if (what === 'phases') draft.phases.push(Core.blankPhase(draft.phases.length + 1)); else if (what === 'timers' && draft.phases[i].timers.length < Core.LIMITS.timers) draft.phases[i].timers.push({ at: '', title: '', note: '', squads: [] }); else if (what === 'assign' && draft.phases[i].assign.length < Core.LIMITS.assign) draft.phases[i].assign.push({ place: 'our-hospital', names: [], note: '' }); }
      else if (d.ccDel) { const [what, i, j] = d.ccDel.split('.'); if (what === 'phases') { if (!confirm(`Remove phase ${Number(i) + 1}?`)) return; draft.phases.splice(i, 1); } else draft.phases[i][what].splice(j, 1); }
      else if (d.ccMove) { const [i, by] = d.ccMove.split('.').map(Number); const [p] = draft.phases.splice(i, 1); draft.phases.splice(i + by, 0, p); }
      else return;
      keep(); note = ''; draw();
    };
    function download() {
      const plan = Core.clean(draft, b.ids).plan;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json' }));
      a.download = `canyon-team${team}-plan.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    // Saves through a hidden form into a hidden frame, the way the Submit tab does: Apps Script web apps
    // don't answer cross-site POSTs a fetch() could read. The answer comes back by postMessage.
    function save() {
      const S = window.AllianceSubmit, editorName = el.querySelector('#ccEditor').value.trim(), key = el.querySelector('#ccKey').value;
      const say = m => { status = m; const s = el.querySelector('.cc-status'); if (s) s.textContent = m; };
      if (!S || !S.endpoint) return say('Saving is not switched on yet. Use Download plan file and send it to the owner.');
      if (!editorName) return say('Enter your game name so members know who posted the plan.');
      if (!key) return say(`Enter the Team ${team} editor key.`);
      let text;
      try { const plan = Core.clean(draft, b.ids).plan; plan.team = team; text = Core.serialize(plan); } catch (e) { return say(e.message); }
      store.set(NAME_KEY, editorName);
      const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
      let frame = document.getElementById('canyonFrame');
      if (!frame) { frame = document.createElement('iframe'); frame.id = frame.name = 'canyonFrame'; frame.hidden = true; frame.title = 'Plan save result'; document.body.append(frame); }
      const form = document.createElement('form');
      form.hidden = true; form.method = 'post'; form.action = S.endpoint; form.target = 'canyonFrame'; form.enctype = 'application/x-www-form-urlencoded';
      for (const [k, v] of Object.entries({ action: 'canyonSave', team: String(team), key, editor: editorName, plan: text, nonce })) {
        const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; form.append(i);
      }
      let timer;
      const done = (ok, message) => {
        clearTimeout(timer); window.removeEventListener('message', listen); form.remove();
        busy = false;
        if (ok) { store.del(DRAFT_KEY(team)); store.set(CACHE_KEY(team), JSON.stringify({ ...JSON.parse(text), updatedAt: new Date().toISOString(), updatedBy: editorName })); onRoute({ canyonTeam: team, canyonEdit: false }); return; }
        status = message; draw();
      };
      const listen = ev => {
        if (!ev.data || ev.data.nonce !== nonce || !S.fromAppsScript(ev)) return;
        if (ev.data.ok) done(true);
        else done(false, /bad request/i.test(ev.data.error || '') ? 'Saving plans is not switched on in the submission service yet. Your changes are kept on this device. Use Download plan file for now.' : (ev.data.error || 'That did not save. Please try again.'));
      };
      window.addEventListener('message', listen);
      timer = setTimeout(() => done(false, 'The save service did not answer. Your changes are kept on this device. Try again in a minute.'), 30000);
      busy = true; status = 'Saving…'; draw();
      document.body.append(form); form.submit();
    }
    draw();
  }

  // ---------- mount ----------
  // opts: { team: 1 | 2, edit: boolean, onRoute(changes) } — onRoute moves the site to another team or
  // to and from the editor, so each has its own address.
  async function mount(el, opts) {
    el.classList.add('pow-canyon');
    el.innerHTML = '<p>Loading the plan…</p>';
    const team = Core.TEAMS.includes(opts.team) ? opts.team : 1;
    let b;
    try { b = await loadBase(); } catch (e) {
      el.innerHTML = `<section class="panel load-error" role="status"><h3>The Canyon Clash plan could not load right now.</h3><p>Check your connection and try again.</p><button class="btn" data-retry>Try again</button></section>`;
      return;
    }
    const { plan, source } = await loadPlan(team, b);
    if (!el.isConnected) return;
    const ctx = { b, team, plan, source, onRoute: opts.onRoute };
    (opts.edit ? editor : view)(el, ctx);
  }
  window.POWCanyon = { mount };
})();

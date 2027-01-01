/* POW SvS planner: the war plan around the enemy capital on our own tile map, and the editor leaders post
   it with. Members see where each alliance goes, which turrets are whose, the missile zones and their own
   HQ spot. The plan is saved as a war-room board (board-store.js) and every member reads it. Map layout:
   data/svs/map.json. Starting plan: data/svs/plan.json. Rules: svs-core.js. */
(() => {
  'use strict';
  const Core = window.POWSvsCore, Boards = window.POWBoards, Fresh = window.POWFresh;
  const KIND = 'svs', SLOT = 'main', DRAFT = 'pow713.svs.draft', NAME_KEY = 'pow713.gameName';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }, del(k) { try { localStorage.removeItem(k); } catch (e) {} } };
  const when = iso => iso ? new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const fetchJson = p => fetch(p, { cache: 'no-cache' }).then(r => { if (!r.ok) throw Error('Could not load ' + p); return r.json(); });
  const LAND = { capital: '#d9a441', turret: '#c9cfd8', other: '#8c96a3' };

  let base = null;
  function loadBase() {
    if (!base) base = Promise.all([fetchJson('data/svs/map.json'), fetchJson('data/svs/plan.json')])
      .then(([m, seed]) => { const map = Core.checkMap(m); return { map, seed: Core.clean(seed, map).plan }; })
      .catch(e => { base = null; throw e; });
    return base;
  }
  async function loadPlan(b) {
    const r = await Boards.read(KIND, SLOT);
    if (r.data) return { plan: Core.clean(r.data, b.map).plan, source: r.source, savedAt: r.savedAt };
    return { plan: JSON.parse(JSON.stringify(b.seed)), source: r.source === 'empty' ? 'seed' : 'offline' };
  }

  // ---------- drawing ----------
  // The game's hex grid on a canvas: pointy-top hexes `px` wide, odd rows shifted half a hex right.
  const geo = (map, px) => {
    const b = map.bounds, hexH = px * 2 / Math.sqrt(3), rowH = hexH * .75;
    const cx = (x, y) => (x - b.x0 + .5 + (y & 1 ? .5 : 0)) * px, cy = y => (y - b.y0) * rowH + hexH / 2;
    return { b, px, hexH, rowH, cx, cy, w: (b.x1 - b.x0 + 1.5) * px, h: (b.y1 - b.y0) * rowH + hexH };
  };
  function hexPath(g, x, y, size) {
    g.moveTo(x, y - size);
    for (let i = 1; i < 6; i++) { const a = Math.PI / 3 * i - Math.PI / 2; g.lineTo(x + size * Math.cos(a), y + size * Math.sin(a)); }
    g.closePath();
  }
  // Fills every tile within r steps of (x, y), one hex at a time.
  function fillArea(g, G, x, y, r) { g.beginPath(); for (const [tx, ty] of Core.ring(x, y, r)) hexPath(g, G.cx(tx, ty), G.cy(ty), G.hexH / 2 + .3); g.fill(); }
  // The tile under a point on the canvas: the nearest tile centre.
  function tileAtPoint(map, px, mx, my) {
    const G = geo(map, px), row = Math.round((my - G.hexH / 2) / G.rowH) + G.b.y0;
    let best = null, bd = Infinity;
    for (let y = row - 1; y <= row + 1; y++) {
      const col = Math.round(mx / px - .5 - (y & 1 ? .5 : 0)) + G.b.x0;
      for (let x = col - 1; x <= col + 1; x++) { const d = (G.cx(x, y) - mx) ** 2 + (G.cy(y) - my) ** 2; if (d < bd) { bd = d; best = { x, y }; } }
    }
    return best;
  }
  // Draws the plan on a canvas at `px` pixels a tile. Used for the page, the editor and the exported image.
  function drawMap(cv, plan, map, px, o = {}) {
    const G = geo(map, px), w = G.w, h = G.h, top = o.header || 0, side = o.legend || 0, ratio = o.ratio || 1;
    cv.width = Math.round((w + side) * ratio); cv.height = Math.round((h + top) * ratio);
    cv.style.width = (w + side) + 'px'; cv.style.height = (h + top) + 'px';
    // What this canvas was drawn with, so a tap is read against the same grid even after a resize.
    cv._svs = { px, w: w + side, h: h + top, top };
    const g = cv.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.fillStyle = '#121a24'; g.fillRect(0, 0, w + side, h + top);
    g.save(); g.translate(0, top);
    const colorOf = tag => (plan.alliances.find(a => a.tag === tag) || {}).color || '#9aa4b1';
    g.fillStyle = '#2a2f25'; g.fillRect(0, 0, w, h);
    // the capital zone the game draws with a white border
    if (map.zone) { g.fillStyle = '#343a2c'; fillArea(g, G, map.zone.x, map.zone.y, map.zone.radius); }
    // painted ground
    for (const [tag, set] of Object.entries(Core.zoneSets(plan, map))) {
      g.fillStyle = colorOf(tag) + '66'; g.beginPath();
      for (const key of set) { const [x, y] = key.split(',').map(Number); hexPath(g, G.cx(x, y), G.cy(y), G.hexH / 2 + .3); }
      g.fill();
    }
    // tile outlines when there is room, and the numbers every 10 tiles
    if (px >= 7) { g.strokeStyle = 'rgba(255,255,255,.06)'; g.lineWidth = 1; g.beginPath();
      for (let y = G.b.y0; y <= G.b.y1; y++) for (let x = G.b.x0; x <= G.b.x1; x++) hexPath(g, G.cx(x, y), G.cy(y), G.hexH / 2);
      g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,.5)'; g.font = `${Math.max(9, px * .9)}px system-ui, sans-serif`; g.textBaseline = 'top';
    // Axis numbers every 10 tiles, only where the whole number fits: the top-left corner belongs to the row
    // numbers, and a number that would run off the right or bottom edge is left out.
    const fontH = Math.max(9, px * .9);
    for (let x = Math.ceil(G.b.x0 / 10) * 10; x <= G.b.x1; x += 10) { const lx = G.cx(x, G.b.y0) - px / 2, tw = g.measureText(String(x)).width;
      if (lx > 28 && lx + tw <= w - 2) g.fillText(String(x), lx, 1); }
    g.textBaseline = 'middle';
    for (let y = Math.ceil(G.b.y0 / 10) * 10; y <= G.b.y1; y += 10) { const ly = G.cy(y); if (ly - fontH / 2 >= fontH + 2 && ly + fontH / 2 <= h - 1) g.fillText(String(y), 1, ly); }
    // missile zones
    for (const s of plan.strikes) {
      g.fillStyle = 'rgba(255,70,70,.28)'; fillArea(g, G, s.x, s.y, s.r);
      g.beginPath(); g.arc(G.cx(s.x, s.y), G.cy(s.y), Math.max(3, px * .7), 0, Math.PI * 2); g.fillStyle = '#ff4646'; g.fill();
    }
    // the capital and the turrets, in the colour of whoever holds them
    for (const l of map.landmarks) {
      const t = plan.turrets[l.id];
      g.fillStyle = t && t.tag ? colorOf(t.tag) : LAND[l.kind]; g.globalAlpha = .92; fillArea(g, G, l.x, l.y, l.radius); g.globalAlpha = 1;
      g.fillStyle = '#0b0f14'; g.font = `bold ${Math.max(10, px * 1.1)}px system-ui, sans-serif`; g.textAlign = 'center';
      g.fillText(l.kind === 'turret' ? 'T' + (l.label.match(/\d+/) || [''])[0] : l.label.slice(0, 7), G.cx(l.x, l.y), G.cy(l.y));
      g.textAlign = 'start';
    }
    // HQs: a 7-tile hexagon each; white outline for your own, red for one inside a missile zone
    const mine = new Set((o.mine || []).map(h => h.x + ',' + h.y));
    for (const hq of plan.hqs) {
      const x = G.cx(hq.x, hq.y), y = G.cy(hq.y), size = G.hexH * (map.hqRadius + .5), hit = Core.hqHit(plan, map, hq), me = mine.has(hq.x + ',' + hq.y);
      g.beginPath(); hexPath(g, x, y, size * .92); g.fillStyle = hq.tag ? colorOf(hq.tag) : '#e8edf3'; g.fill();
      g.lineWidth = me ? 3 : 1.5; g.strokeStyle = me ? '#ffffff' : hit ? '#ff3b3b' : '#0b0f14'; g.stroke();
      if (size >= 9) { g.fillStyle = '#0b0f14'; g.font = `bold ${Math.max(8, size * .55)}px system-ui, sans-serif`; g.textAlign = 'center';
        g.fillText((hq.name || '?').slice(0, size >= 22 ? 6 : 2), x, y); g.textAlign = 'start'; }
    }
    // flags
    for (const f of plan.flags) {
      const x = G.cx(f.x, f.y), y = G.cy(f.y), s = Math.max(8, px * 1.6);
      g.strokeStyle = '#0b0f14'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - s); g.stroke();
      g.fillStyle = f.color; g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s * .8, y - s * .75); g.lineTo(x, y - s * .5); g.closePath(); g.fill();
      if (f.label && px >= 5) { g.font = `bold ${Math.max(10, px)}px system-ui, sans-serif`; g.fillStyle = '#fff'; g.textBaseline = 'bottom'; g.fillText(f.label, x + s * .9, y - s * .55); g.textBaseline = 'middle'; }
    }
    g.restore();
    // header and legend for the exported image
    if (top) { g.fillStyle = '#fff'; g.font = 'bold 22px system-ui, sans-serif'; g.textBaseline = 'middle'; g.fillText(plan.title || 'SvS plan', 14, top / 2 - 8);
      g.font = '14px system-ui, sans-serif'; g.fillStyle = '#b7c3d0'; g.fillText((plan.updatedBy ? 'Posted by ' + plan.updatedBy + ' · ' : '') + (plan.updatedAt ? when(plan.updatedAt) : 'Draft'), 14, top / 2 + 14); }
    if (side) {
      let y = top + 16; const x0 = w + 14, line = t => { g.fillText(t, x0, y); y += 20; };
      g.textBaseline = 'middle'; g.font = 'bold 15px system-ui, sans-serif'; g.fillStyle = '#fff'; line('Alliances');
      g.font = '14px system-ui, sans-serif';
      const sum = Core.summary(plan);
      for (const a of plan.alliances) { g.fillStyle = a.color; g.fillRect(x0, y - 7, 14, 14); g.fillStyle = '#e8edf3'; g.fillText(`${a.tag} · ${sum.byAlliance[a.tag] || 0} HQs`, x0 + 22, y); y += 20; }
      y += 8; g.font = 'bold 15px system-ui, sans-serif'; g.fillStyle = '#fff'; line('Turrets'); g.font = '14px system-ui, sans-serif'; g.fillStyle = '#e8edf3';
      for (const l of map.landmarks.filter(l => l.kind !== 'other')) { const t = plan.turrets[l.id]; line(`${l.label} (${l.x},${l.y}): ${t && t.tag ? t.tag : 'open'}`); }
      if (plan.strikes.length) { y += 8; g.fillStyle = '#ff8a8a'; line(`${plan.strikes.length} missile zone${plan.strikes.length > 1 ? 's' : ''} (red)`); }
      if (plan.notes.length) { y += 8; g.font = 'bold 15px system-ui, sans-serif'; g.fillStyle = '#fff'; line('Notes'); g.font = '13px system-ui, sans-serif'; g.fillStyle = '#e8edf3';
        for (const n of plan.notes.slice(0, 8)) for (const part of wrap(g, n, side - 28)) line(part); }
    }
  }
  function wrap(g, text, width) {
    const out = []; let cur = '';
    for (const word of text.split(' ')) { const t = cur ? cur + ' ' + word : word; if (g.measureText(t).width > width && cur) { out.push(cur); cur = word; } else cur = t; }
    if (cur) out.push(cur); return out.slice(0, 3);
  }
  // The plan as a PNG file to paste into Discord or the leaders' chat.
  function exportImage(plan, map) {
    const cv = document.createElement('canvas');
    drawMap(cv, plan, map, 10, { header: 64, legend: 300 });
    const name = 'pow713-svs-plan.png';
    cv.toBlob(blob => {
      if (!blob) return;
      const file = typeof File === 'function' ? new File([blob], name, { type: 'image/png' }) : null;
      if (file && navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) { navigator.share({ files: [file], title: plan.title || 'SvS plan' }).catch(() => {}); return; }
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }, 'image/png');
  }
  // Pixels a tile so the map fills the box it sits in, times the zoom.
  const fit = (el, map, zoom) => Math.max(3, Math.floor(Math.min(el.clientWidth || 360, 900) / (map.bounds.x1 - map.bounds.x0 + 1.5)) * zoom);
  // The tile under a tap. Reads the grid the canvas was last drawn with (not the box's width now) and
  // scales for any CSS stretching, so a resize or a phone turned sideways can't shift the tile picked.
  const tileAt = (cv, map, px, ev) => {
    const r = cv.getBoundingClientRect(), d = cv._svs || { px, w: r.width, h: r.height, top: 0 };
    const sx = r.width ? d.w / r.width : 1, sy = r.height ? d.h / r.height : 1;
    return tileAtPoint(map, d.px, (ev.clientX - r.left) * sx, (ev.clientY - r.top) * sy - d.top);
  };
  // Redraw whenever the box the map sits in changes width, for as long as the map is on the page.
  function onResize(el, redraw) {
    let last = el.clientWidth;
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => { if (!el.isConnected) return ro.disconnect(); if (el.clientWidth !== last) { last = el.clientWidth; redraw(); } });
      ro.observe(el);
    } else {
      const h = () => { if (!el.isConnected) return window.removeEventListener('resize', h); if (el.clientWidth !== last) { last = el.clientWidth; redraw(); } };
      window.addEventListener('resize', h);
    }
  }

  function freshLine(source, plan) {
    const age = plan.updatedAt && Fresh ? Fresh.ago(plan.updatedAt, Date.now()) : '';
    if (source === 'live' || source === 'device') return `Posted by ${esc(plan.updatedBy || 'a leader')} · ${esc(when(plan.updatedAt))}${age ? ' (' + esc(age) + ')' : ''}${source === 'device' ? ' · copy saved on this device; the latest could not be checked' : ''}`;
    return source === 'seed' ? 'No plan posted yet. Leaders can post one with Edit plan.' : 'The plan service could not be reached, so this may be out of date.';
  }

  // ---------- the member view ----------
  function view(el, c) {
    const { map, plan, who } = c, mine = Core.findMine(plan, who), sum = Core.summary(plan);
    let zoom = 1;
    const turretRows = map.landmarks.filter(l => l.kind !== 'other').map(l => { const t = plan.turrets[l.id] || {}; return `<li><b>${esc(l.label)}</b><span>${t.tag ? esc(t.tag) : 'Open'}${t.note ? ' · ' + esc(t.note) : ''}</span><small>${l.x},${l.y}</small></li>`; }).join('');
    el.innerHTML = `<div class="eyebrow">SvS · war room</div><h1 class="heading">${esc(plan.title || 'SvS plan')}</h1><p class="subhead">${freshLine(c.source, plan)}</p>`
      + (map.confirmed ? '' : `<p class="notice small">The capital and turret positions on this map are a first draft and not yet checked against the game.</p>`) + `<p class="small muted">The game’s own hex tiles: capital at 500,500, turrets at ${map.landmarks.filter(l => l.kind === 'turret').map(l => l.x + ',' + l.y).join(', ')}.</p>`
      + (mine.length ? `<section class="panel svs-mine"><h3>Your HQ spot</h3><p>${mine.map(h => `X ${h.x}, Y ${h.y}${h.tag ? ' with ' + esc(h.tag) : ''}`).join(' · ')}. Your square has a white outline.</p></section>` : who ? '' : `<p class="small muted">Link your player on My Player to see your own HQ spot marked.</p>`)
      + `<div class="svs-bar row"><span class="small muted">${sum.hqs} HQ${sum.hqs === 1 ? '' : 's'} planned${sum.strikes ? ` · ${sum.strikes} missile zone${sum.strikes > 1 ? 's' : ''}` : ''}</span><span class="svs-zoom"><button class="btn" data-svs-zoom="-1" aria-label="Zoom out">−</button><button class="btn" data-svs-zoom="1" aria-label="Zoom in">+</button></span></div>`
      + `<div class="svs-wrap"><canvas class="svs-map" role="img" aria-label="SvS plan map"></canvas></div><p class="small muted svs-tile" aria-live="polite">Tap the map to see a tile’s coordinates.</p>`
      + `<div class="svs-legend">${plan.alliances.map(a => `<span><i style="background:${esc(a.color)}"></i>${esc(a.tag)} · ${sum.byAlliance[a.tag] || 0} HQs</span>`).join('')}<span><i class="svs-red"></i>Missile zone</span></div>`
      + `<div class="section-head"><h2>Turrets</h2></div><ul class="svs-turrets">${turretRows}</ul>`
      + (plan.notes.length ? `<div class="section-head"><h2>Notes</h2></div><ul class="svs-notes">${plan.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : '')
      + `<div class="row svs-actions"><button class="btn primary" data-svs-export>Export image</button><button class="btn" data-svs-link>Copy link</button><button class="btn" data-svs-edit>Edit plan (leaders)</button></div><p class="small muted svs-said" role="status"></p>`;
    const cv = el.querySelector('canvas'), draw = () => drawMap(cv, plan, map, fit(el, map, zoom), { mine, ratio: window.devicePixelRatio || 1 });
    draw();
    el.querySelectorAll('[data-svs-zoom]').forEach(bt => bt.onclick = () => { zoom = Math.min(4, Math.max(1, zoom + Number(bt.dataset.svsZoom))); draw(); });
    cv.onclick = ev => { const t = tileAt(cv, map, fit(el, map, zoom), ev), hq = plan.hqs[Core.hqAt(plan, map, t.x, t.y)], l = Core.landmarkAt(map, t.x, t.y);
      el.querySelector('.svs-tile').textContent = `X ${t.x}, Y ${t.y}` + (hq ? ` · HQ: ${hq.name || 'unnamed'}${hq.tag ? ' (' + hq.tag + ')' : ''}` : l ? ' · ' + l.label : ''); };
    el.querySelector('[data-svs-export]').onclick = () => exportImage(plan, map);
    el.querySelector('[data-svs-link]').onclick = () => { const url = location.origin + location.pathname + '?view=svs';
      const said = el.querySelector('.svs-said'); (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => { said.textContent = 'Link copied.'; }, () => { said.textContent = url; }); };
    el.querySelector('[data-svs-edit]').onclick = () => c.onRoute({ edit: true });
    onResize(el, draw);
  }

  // ---------- the editor ----------
  const TOOLS = [['hq', 'HQ'], ['move', 'Move or remove'], ['paint', 'Paint ground'], ['erase', 'Erase ground'], ['strike', 'Missile'], ['flag', 'Flag']];
  function editor(el, c) {
    const { map } = c;
    let draft;
    try { const d = store.get(DRAFT); draft = d ? Core.clean(JSON.parse(d), map).plan : null; } catch (e) { draft = null; }
    const fromDevice = !!draft;
    if (!draft) draft = JSON.parse(JSON.stringify(c.plan));
    let tool = 'hq', side = (draft.alliances[0] || {}).tag || '', brush = 2, radius = 5, zoom = 2, said = fromDevice ? 'Your unsaved changes on this device are back.' : '', picked = -1, busy = false;
    let sets = Core.zoneSets(draft, map);
    const keep = () => { Core.setZones(draft, sets); store.set(DRAFT, JSON.stringify(draft)); };
    const people = c.people || [];
    const byName = name => { const n = name.trim().toLowerCase(), hits = people.filter(p => p.name && p.name.toLowerCase() === n); return hits.length === 1 ? hits[0] : null; };

    function shell() {
      el.innerHTML = `<div class="eyebrow">SvS · editor</div><h1 class="heading">Edit the SvS plan.</h1><p class="subhead">Changes stay on this device until you save and post them.</p>`
        + `<label class="field">Plan title<input id="svsTitle" maxlength="80" value="${esc(draft.title)}"></label>`
        + `<div class="section-head"><h2>Alliances</h2></div><div class="svs-sides" id="svsSides"></div>`
        + `<div class="row svs-add"><input id="svsTag" maxlength="8" placeholder="Tag, like P0W" aria-label="Alliance tag"><input id="svsColor" type="color" value="${Core.PALETTE[draft.alliances.length % Core.PALETTE.length]}" aria-label="Alliance colour"><button class="btn" data-svs-addside>Add alliance</button></div>`
        + `<div class="section-head"><h2>Map</h2></div><div class="chips svs-tools" role="group" aria-label="Tool">${TOOLS.map(([k, t]) => `<button class="chip" data-svs-tool="${k}">${t}</button>`).join('')}</div>`
        + `<div class="svs-opts" id="svsOpts"></div>`
        + `<div class="svs-bar row"><span class="small muted svs-tile" aria-live="polite">Tap a tile.</span><span class="svs-zoom"><button class="btn" data-svs-zoom="-1" aria-label="Zoom out">−</button><button class="btn" data-svs-zoom="1" aria-label="Zoom in">+</button></span></div>`
        + `<div class="svs-wrap"><canvas class="svs-map edit" aria-label="SvS plan map editor"></canvas></div>`
        + `<div class="section-head"><h2>Turrets</h2></div><div class="svs-turret-edit" id="svsTurrets"></div>`
        + `<label class="field">Notes for everyone (one a line)<textarea id="svsNotes" rows="4" maxlength="2000">${esc(draft.notes.join('\n'))}</textarea></label>`
        + `<div class="section-head"><h2>Planned HQs</h2></div><ol class="svs-hqlist" id="svsHqs"></ol>`
        + `<section class="panel"><h3>Save and post</h3><label class="field">Your game name<input id="svsEditor" maxlength="24" value="${esc(store.get(NAME_KEY) || '')}"></label><label class="field">Leaders’ key<input id="svsKey" type="password" autocomplete="off"></label>`
        + `<div class="row"><button class="btn primary" data-svs-save>Save and post</button><button class="btn" data-svs-preview>Done editing</button><button class="btn" data-svs-export>Export image</button></div>`
        + `<div class="row"><button class="btn" data-svs-download>Download plan file</button><label class="btn svs-load">Load plan file<input type="file" accept=".json,application/json" hidden id="svsFile"></label><button class="btn danger" data-svs-reset>Start over from the posted plan</button></div>`
        + `<p class="svs-status small" role="status"></p></section>`;
      wire(); sides(); opts(); turrets(); hqList(); paint(); status(said);
    }
    const cv = () => el.querySelector('canvas');
    const px = () => fit(el, map, zoom);
    const paint = () => drawMap(cv(), draft, map, px(), { ratio: window.devicePixelRatio || 1, mine: picked >= 0 ? [draft.hqs[picked]] : [] });
    const status = m => { said = m; const s = el.querySelector('.svs-status'); if (s) s.textContent = m || ''; };
    const tile = m => { const s = el.querySelector('.svs-tile'); if (s) s.textContent = m; };
    onResize(el, () => paint());
    function sides() {
      el.querySelector('#svsSides').innerHTML = draft.alliances.length ? draft.alliances.map((a, i) => `<span class="svs-side${a.tag === side ? ' on' : ''}"><button class="chip" data-svs-side="${esc(a.tag)}" aria-pressed="${a.tag === side}"><i style="background:${esc(a.color)}"></i>${esc(a.tag)}</button><button class="close" data-svs-dropside="${i}" aria-label="Remove ${esc(a.tag)}">×</button></span>`).join('')
        : '<p class="small muted">Add the alliances on your side first, then pick one to place its HQs and ground.</p>';
    }
    function opts() {
      const box = el.querySelector('#svsOpts');
      el.querySelectorAll('[data-svs-tool]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.svsTool === tool)));
      box.innerHTML = tool === 'hq' ? `<label class="field">Player for the next HQ<input id="svsWho" list="svsPeople" maxlength="24" placeholder="Pick a member or type a name"></label><datalist id="svsPeople">${people.map(p => `<option value="${esc(p.name)}">${esc(p.label || '')}</option>`).join('')}</datalist><p class="small muted">Tap a tile to put an HQ’s centre there for the alliance you picked. An HQ covers ${Core.ring(0, 0, map.hqRadius).length} tiles, and two HQs need ${map.minHqDistance} tiles between centres, as in the game.</p>`
        : tool === 'paint' || tool === 'erase' ? `<label class="field">Brush size<select id="svsBrush">${[0, 1, 2, 3, 5].map(n => `<option value="${n}"${n === brush ? ' selected' : ''}>${n ? n + ' tiles out (' + Core.ring(0, 0, n).length + ' tiles)' : 'One tile'}</option>`).join('')}</select></label><p class="small muted">${tool === 'paint' ? 'Drag over the map to paint ground for the alliance you picked.' : 'Drag over the map to clear painted ground.'}</p>`
        : tool === 'strike' ? `<label class="field">Missile radius<input id="svsRadius" type="number" min="1" max="${Core.LIMITS.radius}" value="${radius}"></label><p class="small muted">Tap where the missile lands; it hits every tile that many steps out. Tap the centre of a missile zone again to remove it. HQs in a zone get a red outline.</p>`
        : tool === 'flag' ? `<label class="field">Flag label<input id="svsFlag" maxlength="40" placeholder="Rally point"></label><p class="small muted">Tap to place a flag in the picked alliance’s colour. Flags are markers only.</p>`
        : `<p class="small muted">Tap an HQ or a flag to pick it, then tap a free spot to move it. ${picked >= 0 ? '<button class="btn danger" data-svs-remove>Remove the picked HQ</button>' : ''}</p>`;
      const on = (id, fn) => { const i = box.querySelector(id); if (i) i.onchange = fn; };
      on('#svsBrush', e => { brush = Number(e.target.value); });
      on('#svsRadius', e => { radius = Math.min(Core.LIMITS.radius, Math.max(1, Math.round(Number(e.target.value) || 1))); });
      const rm = box.querySelector('[data-svs-remove]');
      if (rm) rm.onclick = () => { draft.hqs.splice(picked, 1); picked = -1; keep(); hqList(); opts(); paint(); };
    }
    function turrets() {
      el.querySelector('#svsTurrets').innerHTML = map.landmarks.filter(l => l.kind !== 'other').map(l => { const t = draft.turrets[l.id] || {};
        return `<div class="svs-turret"><b>${esc(l.label)}</b><select data-svs-turret="${esc(l.id)}" aria-label="${esc(l.label)} alliance"><option value="">Open</option>${draft.alliances.map(a => `<option value="${esc(a.tag)}"${a.tag === t.tag ? ' selected' : ''}>${esc(a.tag)}</option>`).join('')}</select><input data-svs-tnote="${esc(l.id)}" maxlength="120" placeholder="Note" value="${esc(t.note || '')}"></div>`; }).join('');
      el.querySelectorAll('[data-svs-turret],[data-svs-tnote]').forEach(i => i.onchange = () => {
        const id = i.dataset.svsTurret || i.dataset.svsTnote, t = draft.turrets[id] || { tag: '', note: '' };
        if (i.dataset.svsTurret) t.tag = i.value; else t.note = i.value.slice(0, 120);
        if (t.tag || t.note) draft.turrets[id] = t; else delete draft.turrets[id];
        keep(); paint();
      });
    }
    function hqList() {
      el.querySelector('#svsHqs').innerHTML = draft.hqs.length ? draft.hqs.map((h, i) => `<li${i === picked ? ' class="on"' : ''}><button data-svs-pick="${i}"><b>${esc(h.name || 'Unnamed HQ')}</b><small>${esc(h.tag || 'no alliance')} · X ${h.x}, Y ${h.y}${h.uid ? '' : h.name ? ' · name only' : ''}${Core.hqHit(draft, map, h) ? ' · in a missile zone' : ''}</small></button></li>`).join('')
        : '<li class="small muted">No HQs placed yet.</li>';
      el.querySelectorAll('[data-svs-pick]').forEach(b => b.onclick = () => { picked = Number(b.dataset.svsPick); tool = 'move'; opts(); hqList(); paint(); });
    }
    function onTile(t, drag) {
      if (!Core.inside(map, t.x, t.y)) return;
      if (tool === 'paint' || tool === 'erase') { if (tool === 'paint' && !side) return status('Add and pick an alliance first.');
        if (Core.paint(sets, map, t.x, t.y, brush, tool === 'paint' ? side : null)) { Core.setZones(draft, sets); paint(); } return; }
      if (drag) return;
      if (tool === 'hq') {
        const why = Core.hqProblem(draft, map, t.x, t.y, -1);
        if (why) return status(why);
        if (draft.hqs.length >= Core.LIMITS.hqs) return status('The plan holds up to ' + Core.LIMITS.hqs + ' HQs.');
        const name = (el.querySelector('#svsWho') || {}).value || '', p = byName(name);
        draft.hqs.push({ x: t.x, y: t.y, name: (p ? p.name : name).trim().slice(0, 24), uid: p ? p.uid : '', tag: side });
        const w = el.querySelector('#svsWho'); if (w) w.value = '';
        status(''); keep(); hqList(); paint();
      } else if (tool === 'strike') {
        const i = draft.strikes.findIndex(s => s.x === t.x && s.y === t.y);
        if (i >= 0) draft.strikes.splice(i, 1);
        else if (draft.strikes.length < Core.LIMITS.strikes) draft.strikes.push({ x: t.x, y: t.y, r: radius });
        keep(); hqList(); paint();
      } else if (tool === 'flag') {
        if (draft.flags.length >= Core.LIMITS.flags) return status('The plan holds up to ' + Core.LIMITS.flags + ' flags.');
        draft.flags.push({ x: t.x, y: t.y, label: ((el.querySelector('#svsFlag') || {}).value || '').trim().slice(0, 40), color: (draft.alliances.find(a => a.tag === side) || {}).color || Core.PALETTE[0] });
        keep(); paint();
      } else if (tool === 'move') {
        const hit = Core.hqAt(draft, map, t.x, t.y);
        const flag = draft.flags.findIndex(f => f.x === t.x && f.y === t.y);
        if (hit >= 0) { picked = hit; opts(); hqList(); paint(); return; }
        if (flag >= 0) { draft.flags.splice(flag, 1); keep(); paint(); return status('Flag removed.'); }
        if (picked >= 0) { const why = Core.hqProblem(draft, map, t.x, t.y, picked); if (why) return status(why);
          draft.hqs[picked].x = t.x; draft.hqs[picked].y = t.y; keep(); hqList(); paint(); }
      }
    }
    function wire() {
      const c2 = cv();
      let down = false;
      c2.onpointerdown = ev => { down = true; c2.setPointerCapture && c2.setPointerCapture(ev.pointerId); const t = tileAt(c2, map, px(), ev); tile(`X ${t.x}, Y ${t.y}`); onTile(t, false); };
      c2.onpointermove = ev => { const t = tileAt(c2, map, px(), ev); tile(`X ${t.x}, Y ${t.y}`); if (down && (tool === 'paint' || tool === 'erase')) onTile(t, true); };
      c2.onpointerup = c2.onpointercancel = () => { if (down && (tool === 'paint' || tool === 'erase')) keep(); down = false; };
      c2.style.touchAction = 'none';
      el.querySelector('#svsTitle').onchange = e => { draft.title = e.target.value.slice(0, 80); keep(); };
      el.querySelector('#svsNotes').onchange = e => { draft.notes = e.target.value.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 12); keep(); };
      el.onclick = ev => {
        const b = ev.target.closest('button'); if (!b || !el.contains(b)) return;
        const d = b.dataset;
        if (d.svsTool) { tool = d.svsTool; opts(); }
        else if (d.svsSide) { side = d.svsSide; sides(); }
        else if (d.svsDropside !== undefined) { const a = draft.alliances[Number(d.svsDropside)]; if (!a || !confirm(`Remove ${a.tag} and everything placed for it?`)) return;
          draft.alliances.splice(Number(d.svsDropside), 1); delete sets[a.tag]; draft.hqs = draft.hqs.filter(h => h.tag !== a.tag);
          Object.keys(draft.turrets).forEach(k => { if (draft.turrets[k].tag === a.tag) draft.turrets[k].tag = ''; }); if (side === a.tag) side = (draft.alliances[0] || {}).tag || '';
          keep(); sides(); turrets(); hqList(); paint(); }
        else if (d.svsAddside !== undefined) { const tag = el.querySelector('#svsTag').value.trim().slice(0, 8), color = el.querySelector('#svsColor').value;
          if (!tag) return status('Type the alliance tag.'); if (draft.alliances.some(a => a.tag === tag)) return status(tag + ' is already on the map.');
          if (draft.alliances.length >= Core.LIMITS.alliances) return status('The plan holds up to ' + Core.LIMITS.alliances + ' alliances.');
          draft.alliances.push({ tag, color }); side = tag; el.querySelector('#svsTag').value = ''; el.querySelector('#svsColor').value = Core.PALETTE[draft.alliances.length % Core.PALETTE.length]; keep(); sides(); turrets(); status(''); }
        else if (d.svsZoom) { zoom = Math.min(5, Math.max(1, zoom + Number(d.svsZoom))); paint(); }
        else if (d.svsExport !== undefined) exportImage(Core.clean(draft, map).plan, map);
        else if (d.svsDownload !== undefined) Boards.download('pow713-svs-plan.json', JSON.stringify(Core.clean(draft, map).plan, null, 2));
        else if (d.svsReset !== undefined) { if (!confirm('Throw away the changes on this device and start from the posted plan?')) return; store.del(DRAFT); draft = JSON.parse(JSON.stringify(c.plan)); sets = Core.zoneSets(draft, map); picked = -1; said = ''; shell(); }
        else if (d.svsPreview !== undefined) c.onRoute({ edit: false });
        else if (d.svsSave !== undefined) save();
      };
      el.querySelector('#svsFile').onchange = ev => { const f = ev.target.files[0]; if (!f) return; f.text().then(t => { const r = Core.clean(JSON.parse(t), map); draft = r.plan; sets = Core.zoneSets(draft, map); picked = -1; keep(); said = 'Plan file loaded' + (r.dropped ? `; ${r.dropped} entr${r.dropped === 1 ? 'y' : 'ies'} did not fit this map and were left out.` : '.'); shell(); }).catch(() => status('That file is not an SvS plan.')); };
    }
    async function save() {
      if (busy) return;
      const editorName = el.querySelector('#svsEditor').value.trim(), key = el.querySelector('#svsKey').value;
      let text;
      try { Core.setZones(draft, sets); text = Core.serialize(Core.clean(draft, map).plan); } catch (e) { return status(e.message); }
      if (editorName) store.set(NAME_KEY, editorName);
      busy = true; status('Saving…');
      const r = await Boards.save({ kind: KIND, slot: SLOT, key, editor: editorName, text });
      busy = false;
      if (r.ok) { store.del(DRAFT); c.onRoute({ edit: false }); } else status(r.error);
    }
    shell();
  }

  // opts: { edit, who: { uid, name, names } | null, people: [{ uid, name, label }], onRoute({ edit }) }
  async function mount(el, opts) {
    el.classList.add('pow-svs');
    el.innerHTML = '<p>Loading the SvS plan…</p>';
    let b;
    try { b = await loadBase(); } catch (e) {
      el.innerHTML = `<section class="panel load-error" role="status"><h3>The SvS plan could not load right now.</h3><p>${esc(e.message)}</p><button class="btn" data-retry>Try again</button></section>`;
      return;
    }
    const { plan, source } = await loadPlan(b);
    if (!el.isConnected) return;
    const c = { map: b.map, plan, source, who: opts.who && opts.who.uid ? opts.who : null, people: opts.people || [], onRoute: opts.onRoute };
    (opts.edit ? editor : view)(el, c);
  }
  // Where a linked player's HQ goes in the posted plan, for My Player.
  async function mine(who) {
    const b = await loadBase(), { plan } = await loadPlan(b);
    return Core.findMine(plan, who);
  }
  window.POWSvs = { mount, mine, drawMap, tileAtPoint, geo };
})();

/* The State 713 map and shield timers, shown inside the State 713 page. Draws every tile the map scan
   has read on the hex grid, coloured by alliance, with the capital zone outlined. Tap a tile to see who
   is there. Shields still up are listed with their time left, counting down on the page. Not real time:
   the page says when each part was read. */
(() => {
  'use strict';
  const Core = window.POWStateMapCore;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const age = iso => iso && window.POWFresh ? POWFresh.ago(iso, Date.now()) : '';
  const VIEWS = { zone: { x0: 455, y0: 455, x1: 545, y1: 545, label: 'Capital zone' }, all: { label: 'Whole state' } };

  function mount(el, doc) {
    const list = Core.tiles(doc);
    if (!doc || !list.length) {
      el.innerHTML = '<div class="section-head"><h2>Map of 713</h2></div><p class="notice small">The map appears once the map scan is switched on in the daily run.</p>';
      return () => {};
    }
    const colours = Core.colours(list), known = new Set(doc.fieldsKnown || []);
    let view = 'zone', find = '', picked = null, timer = null;
    const area = () => view === 'all' ? Core.bounds(list, 4) : VIEWS[view];
    const draw = () => {
      const now = Date.now(), up = known.has('shieldEnd') ? Core.shields(list, now) : null, guard = known.has('protectEnd') ? Core.protections(list, now) : [];
      const tags = Object.keys(colours).filter(t => list.some(x => x.tag === t)).slice(0, 12);
      el.innerHTML = `<div class="section-head"><h2>Map of 713</h2></div>`
        + `<p class="small muted">${list.length.toLocaleString()} cities and turrets, last read ${esc(age(doc.collectedAt))}. Each tile keeps its own read time.${doc.source ? ' ' + esc(doc.source) : ''}</p>`
        + `<div class="row">${Object.keys(VIEWS).map(k => `<button class="btn${view === k ? ' primary' : ''}" aria-pressed="${view === k}" data-sm-view="${k}">${VIEWS[k].label}</button>`).join('')}`
        + (known.has('tag') ? ` <input type="search" class="sm-find" placeholder="Show one alliance tag" value="${esc(find)}" aria-label="Show one alliance">` : '') + `</div>`
        + `<canvas class="sm-canvas" aria-label="Map of state 713"></canvas>`
        + (tags.length ? `<p class="sm-legend small">${tags.map(t => `<span><i style="background:${colours[t]}"></i>${esc(t)}</span>`).join('')}</p>` : '')
        + `<p class="sm-picked small" role="status">${picked ? esc(Core.label(picked)) + (picked.shieldEnd ? ' · shield ' + esc(Core.leftText(Date.parse(picked.shieldEnd) - now)) : '') + ' · read ' + esc(age(picked.at)) : 'Tap a tile to see who is there.'}</p>`
        + (guard.length ? `<div class="section-head"><h3>Turret protection</h3></div><ol class="board norank">${guard.map(t => `<li><div><span class="who-name">${esc(Core.label(t))}<small>read ${esc(age(t.at))}</small></span><b data-sm-end="${esc(t.protectEnd)}">${esc(Core.leftText(t.left))}</b></div></li>`).join('')}</ol>` : '')
        + (up ? `<div class="section-head"><h3>Shields up (${up.length})</h3></div>`
          + (up.length ? `<ol class="board norank">${up.slice(0, 60).map(t => `<li class="${Core.OURS[t.tag] ? 'this' : ''}"><div><span class="who-name" dir="auto">${esc(Core.label(t))}<small>read ${esc(age(t.at))}</small></span><b data-sm-end="${esc(t.shieldEnd)}">${esc(Core.leftText(t.left))}</b></div></li>`).join('')}</ol>` : '<p class="small muted">No shields up in the last read.</p>')
          : '<p class="small muted">Shield times appear once the map read has them.</p>');
      paint();
      wire();
    };
    function paint() {
      const cv = el.querySelector('.sm-canvas'), a = area();
      const w = Math.min(el.clientWidth || 360, 900), span = a.x1 - a.x0 + 2, unit = w / span;
      const h = Math.ceil((a.y1 - a.y0 + 2) * Core.ROW * unit), dpr = window.devicePixelRatio || 1;
      cv.width = w * dpr; cv.height = h * dpr; cv.style.width = w + 'px'; cv.style.height = h + 'px';
      const g = cv.getContext('2d'); g.scale(dpr, dpr);
      g.fillStyle = '#14171c'; g.fillRect(0, 0, w, h);
      const at = (x, y) => { const c = Core.centre(x, y), o = Core.centre(a.x0, a.y0); return [(c.cx - o.cx + .5) * unit, (c.cy - o.cy + .5) * unit]; };
      // Capital zone: hex radius 35 around 500,500, drawn by its six corners (data/svs/map.json).
      g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = 1; g.beginPath();
      [[482, 465], [517, 465], [535, 500], [517, 535], [482, 535], [465, 500]].forEach(([x, y], i) => { const [px, py] = at(x, y); i ? g.lineTo(px, py) : g.moveTo(px, py); });
      g.closePath(); g.stroke();
      const r = Math.max(1.2, unit * .55), f = find.trim().toUpperCase();
      list.forEach(t => {
        if (t.x < a.x0 || t.x > a.x1 || t.y < a.y0 || t.y > a.y1) return;
        const [px, py] = at(t.x, t.y), dim = f && String(t.tag || '').toUpperCase() !== f;
        g.globalAlpha = dim ? .18 : 1;
        g.fillStyle = t.kind === Core.TURRET ? '#ffffff' : colours[t.tag] || '#cfd3d8';
        g.beginPath();
        if (t.kind === Core.TURRET) g.rect(px - r * 1.6, py - r * 1.6, r * 3.2, r * 3.2); else g.arc(px, py, r, 0, Math.PI * 2);
        g.fill();
        if (t.shieldEnd && Date.parse(t.shieldEnd) > Date.now() && !dim) { g.strokeStyle = '#7fd3ff'; g.lineWidth = Math.max(1, r / 3); g.stroke(); }
      });
      g.globalAlpha = 1;
      if (picked) { const [px, py] = at(picked.x, picked.y); g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(px, py, r + 3, 0, Math.PI * 2); g.stroke(); }
      cv.onclick = ev => {
        const b = cv.getBoundingClientRect(), o = Core.centre(a.x0, a.y0);
        const mx = (ev.clientX - b.left) / unit + o.cx - .5, my = (ev.clientY - b.top) / unit + o.cy - .5;
        picked = Core.nearest(list.filter(t => t.x >= a.x0 && t.x <= a.x1 && t.y >= a.y0 && t.y <= a.y1), mx, my, Math.max(1, 6 / unit));
        draw();
      };
    }
    function wire() {
      el.querySelectorAll('[data-sm-view]').forEach(b => b.onclick = () => { view = b.dataset.smView; picked = null; draw(); });
      const s = el.querySelector('.sm-find');
      if (s) s.oninput = () => { find = s.value; const pos = s.selectionStart; draw(); const n = el.querySelector('.sm-find'); n.focus(); n.setSelectionRange(pos, pos); };
    }
    draw();
    // Count the shields down once a minute without redrawing the map.
    timer = setInterval(() => {
      if (!el.isConnected) { clearInterval(timer); return; }
      el.querySelectorAll('[data-sm-end]').forEach(b => { b.textContent = Core.leftText(Date.parse(b.dataset.smEnd) - Date.now()); });
    }, 60000);
    return () => clearInterval(timer);
  }
  window.POWStateMap = { mount };
})();

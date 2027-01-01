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
  // Our own painted drawing of the canyon, measured off the in-game map. The roads, sand and rocks are
  // fixed art; the buildings are placed from data/canyon/map.json; each phase adds its squads' routes.
  const SQ_COLOR = { A: '#ffc83d', B: '#2f8bff', C: '#22c55e', D: '#9b5cff' };
  const ROADS = 'M18.6 20.1C30 20.5 42 19.8 51.2 20.2S75 20.6 85.9 20.1C86.4 26 84.2 30 83.8 36S83.4 46 83.5 49C83.6 58 83.3 68 83.6 74Q83.8 76.6 86 76.8C75 77.4 62 76.9 51.2 77.3S30 77.2 18.4 77.1C18.9 66 18.2 58 18.9 49S18.3 30 18.6 20.1Z'
    + 'M51.2 0V100M0 48.8H100M40.8 38.7H60.7V60.4H40.8Z';
  // Each kind of building: its drawing (a <symbol>), the drawing's box, its size on the map, and how
  // far out a route's ring sits.
  const KIND = {
    hq: { sym: 'hq', vb: [-7, -9, 14, 16], s: .9, ring: 6.2 },
    hospital: { sym: 'hosp', vb: [-7, -6, 14, 11], s: .82, ring: 5.6 },
    base: { sym: 'base', vb: [-7, -7, 14, 12], s: .85, ring: 5.8 },
    water: { sym: 'drop', vb: [-4.5, -4.5, 9, 9], s: .8, ring: 3.8 },
    captain: { sym: 'skull', vb: [-6.5, -6.5, 13, 13], s: .95, ring: 6 },
    core: { sym: 'core', vb: [-11, -10, 22, 19], s: 1.05, ring: 9 },
    zone: { ring: 7 }
  };
  const STAR = 'M0-2L.6-.6L2.1-.6L.9.3L1.3 1.8L0 .9L-1.3 1.8L-.9.3L-2.1-.6L-.6-.6Z';
  const SYMBOLS = '<symbol id="ccs-hq" viewBox="-7 -9 14 16"><ellipse cy="5.6" rx="6.4" ry="2.2" fill="currentColor" opacity=".45"/><ellipse cx="2" cy="6" rx="4.6" ry="1.4" fill="#000" opacity=".32"/><path d="M-4.4 6H4.4V4.4H-4.4Z" fill="#7a5236"/><path d="M-4.4 4.4H4.4L3.4 3.4H-3.4Z" fill="#b4875c"/><rect x="-2.4" y="-3.2" width="4.8" height="6.7" fill="currentColor"/><rect x=".9" y="-3.2" width="1.5" height="6.7" fill="#000" opacity=".28"/><path d="M-1.2-2.6V3M0-2.6V3" stroke="#fff" stroke-width=".35" opacity=".45"/><path d="M-3.4-3.2H3.4L2.8-4.6H-2.8Z" fill="#f6e8cc"/><g transform="translate(0 -6.6) scale(1.15)"><path d="' + STAR + '" fill="currentColor" stroke="#fff" stroke-width=".35"/></g></symbol>'
    + '<symbol id="ccs-hosp" viewBox="-7 -6 14 11"><ellipse cx="1.6" cy="3.6" rx="6" ry="1.4" fill="#000" opacity=".32"/><path d="M-5.6 3.4L-.6-3.6L4.4 3.4Z" fill="#f4e9d6"/><path d="M-.6-3.6L4.4 3.4L6.4 1.8L1.4-5Z" fill="#cdb894"/><path d="M-1.8 3.4L-.6 1L.6 3.4Z" fill="#6b4a30"/><path d="M2.6-1.6H3.6V-.6H4.6V.4H3.6V1.4H2.6V.4H1.6V-.6H2.6Z" fill="#d6372b"/></symbol>'
    + '<symbol id="ccs-base" viewBox="-7 -7 14 12"><ellipse cx="1.6" cy="4.2" rx="6.2" ry="1.4" fill="#000" opacity=".32"/><path d="M-5.4 4H4.6V1.4H-5.4Z" fill="#6e6240"/><path d="M-5.4 1.4H4.6L6 0H-4Z" fill="#a69866"/><path d="M-4.4 1.1H3.8L4.8.2H-3.4Z" fill="#4c4430"/><path d="M-3.6.6H-.6V-3.6H-3.6Z" fill="#6e6240"/><path d="M-3.6-3.6H-.6L.2-4.4H-2.8Z" fill="#a69866"/><path d="M1.6.4V-5.4H5.4M5.4-5.4V-3.6" fill="none" stroke="#3a3020" stroke-width=".55"/><path d="M1.6-5.4L-.4-4.4" stroke="#3a3020" stroke-width=".4"/><path d="M-2.1-4.2V-6.6L.2-5.9L-2.1-5.3" fill="#d6372b" stroke="#3a3020" stroke-width=".25"/></symbol>'
    + '<symbol id="ccs-drop" viewBox="-4.5 -4.5 9 9"><ellipse cx="1" cy="3.2" rx="3.6" ry="1" fill="#000" opacity=".32"/><path d="M-3 2.6V-1.2A3 1.1 0 0 1 3-1.2V2.6A3 1.1 0 0 1-3 2.6Z" fill="#9aa6ae"/><path d="M1.4-1.9V3.5A3 1.1 0 0 0 3 2.6V-1.2Z" fill="#000" opacity=".22"/><path d="M-3 .6A3 1.1 0 0 0 3 .6" fill="none" stroke="#000" stroke-width=".3" opacity=".3"/><ellipse cy="-1.2" rx="3" ry="1.1" fill="#2f8fd6"/><path d="M0-4.2C.9-3.2 1.2-2.6 1.2-2.2A1.2 1.2 0 0 1-1.2-2.2C-1.2-2.6-.9-3.2 0-4.2Z" fill="#e8f6ff" stroke="#0d3a5c" stroke-width=".3"/></symbol>'
    + '<symbol id="ccs-skull" viewBox="-6.5 -6.5 13 13"><ellipse cy="3" rx="6" ry="2.4" fill="#3a1208" opacity=".75"/><ellipse cy="3" rx="6" ry="2.4" fill="none" stroke="#ff5a3c" stroke-width=".4" opacity=".8"/><path d="M-3.6 4.6L3.6 1.6M-3.6 1.6L3.6 4.6" stroke="#fbeed6" stroke-width=".9" stroke-linecap="round"/><path d="M-3.4-1.4C-3.4-5.6 3.4-5.6 3.4-1.4C3.4 0 2.6.6 2 .8V2.2H-2V.8C-2.6.6-3.4 0-3.4-1.4Z" fill="#fbeed6" stroke="#2a120a" stroke-width=".35"/><circle cx="-1.3" cy="-1.5" r=".95" fill="#2a120a"/><circle cx="1.3" cy="-1.5" r=".95" fill="#2a120a"/><path d="M-.4.2L0-.6L.4.2Z" fill="#2a120a"/></symbol>'
    + '<symbol id="ccs-core" viewBox="-11 -10 22 19"><ellipse cy="6.4" rx="10.4" ry="3" fill="#ffc83d" opacity=".35"/><ellipse cx="2.4" cy="6.8" rx="9" ry="2" fill="#000" opacity=".32"/><path d="M-9.4 6.6H9.4L7.6 3.4H-7.6Z" fill="#a8740a"/><path d="M-7.6 3.4H7.6L6.4 2.2H-6.4Z" fill="#ffd85a"/><path d="M-5.6 2.4H5.6L4.6-.8H-4.6Z" fill="#e2ad22"/><path d="M-4.6-.8H4.6L3.8-1.8H-3.8Z" fill="#ffd85a"/><path d="M-2.4 6.6V4.2A2.4 1.6 0 0 1 2.4 4.2V6.6Z" fill="#3a1c0c"/><rect x="-6.6" y="-5.6" width="2.4" height="8.2" fill="#e2ad22"/><rect x="-5.2" y="-5.6" width="1" height="8.2" fill="#000" opacity=".2"/><rect x="4.2" y="-5.6" width="2.4" height="8.2" fill="#e2ad22"/><rect x="5.6" y="-5.6" width="1" height="8.2" fill="#000" opacity=".2"/><path d="M-6.9-5.6H-3.9L-4.6-6.6H-6.2ZM3.9-5.6H6.9L6.2-6.6H4.6Z" fill="#ffd85a"/><path d="M-1.6-1.8V-6.4L0-9.2L1.6-6.4V-1.8Z" fill="#ffd85a"/><path d="M0-9.2L1.6-6.4V-1.8H0Z" fill="#000" opacity=".18"/><circle cy="-4.4" r="1.2" fill="#fffbe0"/><circle cy="-4.4" r="2.2" fill="#fff3a0" opacity=".35"/></symbol>';
  // Rocks round the rim and a few on the floor, laid out once from a fixed seed so every visit looks the same.
  const ROCKS = (() => {
    let seed = 7;
    const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); };
    const spots = [[36, 2.5, 7, 7], [82, 3.5, 7, 5], [2.5, 38, 6, 3], [97.5, 32, 6, 3], [66, 97, 7, 7], [4, 92, 5, 4], [97, 60, 4, 3], [18, 97.5, 4, 5],
      [38, 33, 2, 2], [63, 66, 2, 2], [63, 42, 1, 1], [38, 57, 1, 1], [12, 22, 2, 2], [90, 78, 2, 2]];
    let out = '';
    spots.forEach(([x, y, n, spread], i) => {
      const top = i < 8 ? '#c07a40' : '#c58a50', side = i < 8 ? '#7a3e18' : '#8a4a20';
      for (let k = 0; k < n; k++) {
        const rx = x + rnd(-spread, spread), ry = y + rnd(-spread * .6, spread * .6), r = rnd(.7, 1.9);
        const pts = [0, 1, 2, 3, 4, 5].map(j => { const a = j / 6 * 6.283 + rnd(-.3, .3), rr = r * rnd(.75, 1.1); return `${(rx + rr * Math.cos(a)).toFixed(1)},${(ry + rr * Math.sin(a) * .7).toFixed(1)}`; }).join(' ');
        out += `<ellipse cx="${(rx + r * .5).toFixed(1)}" cy="${(ry + r * .55).toFixed(1)}" rx="${(r * 1.1).toFixed(1)}" ry="${(r * .5).toFixed(1)}" fill="#000" opacity=".25"/><polygon points="${pts}" fill="${side}"/><polygon points="${pts}" fill="${top}" transform="translate(0 -${(r * .35).toFixed(2)})"/>`;
      }
    });
    return out;
  })();
  const DEFS = '<defs><radialGradient id="ccm-sand" cx="48%" cy="46%" r="72%"><stop offset="0" stop-color="#f0c88c"/><stop offset=".6" stop-color="#d9995a"/><stop offset="1" stop-color="#9c5a28"/></radialGradient>'
    + '<filter id="ccm-grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 .35  0 0 0 0 .18  0 0 0 0 .05  0 0 0 .5 -.1"/><feComposite in2="SourceGraphic" operator="in"/></filter>'
    + '<filter id="ccm-dunes" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".035 .06" numOctaves="3" seed="9"/><feColorMatrix values="0 0 0 0 .55  0 0 0 0 .3  0 0 0 0 .1  0 0 0 1.2 -.55"/><feComposite in2="SourceGraphic" operator="in"/></filter>'
    + Core.SQUADS.map(s => `<marker id="ccm-${s}" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="3" markerHeight="3" orient="auto"><path d="M0 0L10 5L0 10Z" fill="${SQ_COLOR[s]}" stroke="#2a1406" stroke-width="1.5"/></marker>`).join('')
    + SYMBOLS + '</defs>';
  const GROUND = '<rect width="100" height="100" fill="url(#ccm-sand)"/><rect width="100" height="100" fill="#000" filter="url(#ccm-dunes)"/><rect width="100" height="100" fill="#000" filter="url(#ccm-grain)" opacity=".55"/>'
    + '<path d="M0 0H100L0 100Z" fill="#2f7bff" opacity=".07"/><path d="M100 0V100H0Z" fill="#e0402c" opacity=".07"/><path d="M76 3C80 1 86 2 87 5C88 8 83 9 79 8C76 7 74 5 76 3Z" fill="#5a2a10" opacity=".45"/>'
    + `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${ROADS}" stroke="#8a4f22" stroke-width="3.2" opacity=".45"/><path d="${ROADS}" stroke="#f3d6a4" stroke-width="2.2"/><path d="${ROADS}" stroke="#c98d52" stroke-width="2.2" stroke-dasharray=".5 1.6" opacity=".5"/></g>`
    + '<rect x="40.8" y="38.7" width="19.9" height="21.7" fill="#e6c08a" opacity=".55"/><path d="M44.8 38.7V60.4M48.8 38.7V60.4M52.8 38.7V60.4M56.8 38.7V60.4M40.8 43H60.7M40.8 47.3H60.7M40.8 51.6H60.7M40.8 55.9H60.7" stroke="#b98a52" stroke-width=".18" opacity=".7"/>'
    + ROCKS;
  const n = v => +v.toFixed(2);
  // One building, drawn at its place.
  function building(p) {
    const k = KIND[p.kind]; if (!k || !k.sym) return '';
    const [vx, vy, vw, vh] = k.vb;
    const color = p.kind === 'hq' ? ` color="${p.side === 'enemy' ? '#e0402c' : '#2f7bff'}"` : '';
    return `<use href="#ccs-${k.sym}" x="${n(p.x + vx * k.s)}" y="${n(p.y + vy * k.s)}" width="${n(vw * k.s)}" height="${n(vh * k.s)}"${color}/>`;
  }
  const ringOf = p => (KIND[p.kind] || KIND.zone).ring;
  // A phase's routes: each squad's arrow from where it was in the phase before (or from our Beacon at
  // the start) to the first place in its order, and a ring on every place it is sent to, solid for the
  // first and dashed for the rest. A squad that stays where it was gets its ring and no arrow.
  function routes(b, phase, prev) {
    const home = b.byId['our-hq'] || { x: 6.8, y: 11.3 };
    const bend = { A: .16, B: -.16, C: .3, D: -.3 };
    const rings = {}, zones = [], arrows = [];
    const ring = (id, color, dashed) => { (rings[id] = rings[id] || []).push({ color, dashed }); };
    phase.orders.forEach(o => {
      const color = SQ_COLOR[o.squad];
      o.places.forEach((id, i) => { if (b.byId[id]) ring(id, color, i > 0); });
      const to = b.byId[o.places[0]]; if (!to) return;
      const before = prev && prev.orders.find(q => q.squad === o.squad && b.byId[q.places[0]]);
      const from = before ? b.byId[before.places[0]] : home;
      if (from.id === to.id) return;
      const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy); if (len < 4) return;
      const ux = dx / len, uy = dy / len, start = before ? ringOf(from) : 3, end = ringOf(to) + 1.6;
      const sx = from.x + ux * start, sy = from.y + uy * start, ex = to.x - ux * end, ey = to.y - uy * end;
      const cx = (sx + ex) / 2 - uy * len * bend[o.squad], cy = (sy + ey) / 2 + ux * len * bend[o.squad];
      const d = `M${n(sx)} ${n(sy)}Q${n(cx)} ${n(cy)} ${n(ex)} ${n(ey)}`;
      arrows.push(`<path d="${d}" stroke="#2a1406" stroke-width="2.7" opacity=".85"/><path class="cc-route" data-squad="${o.squad}" d="${d}" stroke="${color}" stroke-width="1.4" marker-end="url(#ccm-${o.squad})"/>`);
    });
    // Names sent somewhere no squad is ordered get a plain ring, so the pin isn't floating on nothing.
    phase.assign.forEach(a => { if (b.byId[a.place] && !rings[a.place]) ring(a.place, '#fbe7c6', true); });
    let ringSvg = '';
    Object.entries(rings).forEach(([id, list]) => {
      const p = b.byId[id], r0 = ringOf(p);
      if (p.kind === 'zone') zones.push(`<ellipse cx="${p.x}" cy="${p.y}" rx="${r0}" ry="${n(r0 * .9)}" fill="${list[0].color}" fill-opacity=".2" stroke="${list[0].color}" stroke-width=".7" stroke-dasharray="1.6 1.1"/>`);
      list.forEach((r, i) => {
        const rr = n(r0 + i * 1.3), dash = r.dashed ? ' stroke-dasharray="1.2 .9"' : '';
        ringSvg += `<circle cx="${p.x}" cy="${p.y}" r="${rr}" stroke="#2a1406" stroke-width="1.5" opacity=".6"/><circle cx="${p.x}" cy="${p.y}" r="${rr}" stroke="${r.color}" stroke-width=".8"${dash}/>`;
      });
    });
    return { under: zones.join('') + `<g fill="none">${ringSvg}</g>`, over: `<g fill="none" stroke-linecap="round">${arrows.join('')}</g>` };
  }
  function mapHtml(b, phase, prev, pins, title) {
    const r = routes(b, phase, prev);
    // Each pin sits beside its building, on the first side (above, below, right, left) where it doesn't
    // cover a pin already placed. Sizes are a guess at a mid-size map in percent of its width; they only
    // pick the side, and the pin is anchored to the building whatever its real size.
    const placed = [], CH = 1.2, CHIP = 3.8, PAD = 2.6, HGT = 4.2;
    const labels = pins.map(pin => {
      const p = b.byId[pin.place]; if (!p) return '';
      const label = p.short || p.label, r = ringOf(p) + .8;
      const w = PAD + pin.squads.length * CHIP + label.length * CH + (pin.you ? 6 : 0);
      const boxes = { t: [p.x - w / 2, p.y - r - HGT], b: [p.x - w / 2, p.y + r], r: [p.x + r, p.y - HGT / 2], l: [p.x - r - w, p.y - HGT / 2] };
      const fits = ([x, y]) => x >= -2 && x + w <= 102 && y >= -2 && y + HGT <= 102;
      const free = ([x, y]) => !placed.some(o => x < o[0] + o[2] && o[0] < x + w && y < o[1] + o[3] && o[1] < y + HGT);
      const order = p.y < 22 ? ['b', 'r', 'l', 't'] : ['t', 'b', 'r', 'l'];
      const side = order.find(k => fits(boxes[k]) && free(boxes[k])) || order.find(k => fits(boxes[k])) || order[0];
      placed.push([...boxes[side], w, HGT]);
      const at = { t: [p.x, p.y - r], b: [p.x, p.y + r], r: [p.x + r, p.y], l: [p.x - r, p.y] }[side];
      const squads = pin.squads.map(s => `<i class="sq sq-${s}">${s}</i>`).join('');
      return `<span class="cc-pin at-${side}${pin.you ? ' you' : ''}" style="left:${n(at[0])}%;top:${n(at[1])}%">${squads}<b>${esc(label)}</b>${pin.you ? '<em>You</em>' : ''}</span>`;
    }).join('');
    return `<div class="cc-frame"><figure class="cc-map" aria-label="${esc(title)}"><svg viewBox="0 0 100 100" role="img" aria-hidden="true" focusable="false">${DEFS}${GROUND}${r.under}${b.places.map(building).join('')}${r.over}<rect x=".4" y=".4" width="99.2" height="99.2" fill="none" stroke="#5a2a10" stroke-width=".8"/></svg>${labels}</figure></div>`;
  }
  // The key under the map: the game's names for each kind of building, drawn with the map's own pictures.
  const LEGEND = [['hq', 'Alliance Beacon', ' color="#2f7bff"'], ['core', 'Energy Station'], ['hosp', 'Field Hospital'], ['base', 'Military Base'], ['drop', 'Water Refinery'], ['skull', 'Canyon Captain']];
  const legendHtml = () => `<ul class="cc-legend" aria-label="Map key">${LEGEND.map(([s, t, c]) => `<li><svg viewBox="0 0 10 10" aria-hidden="true" focusable="false"><use href="#ccs-${s}" width="10" height="10"${c || ''}/></svg>${t}</li>`).join('')}</ul>`;

  // ---------- export image ----------
  // The phase on screen as a PNG for Discord or the leaders' chat: the map as drawn (its colours copied
  // from the page so it looks the same), the name pins where they sit, and the phase's timers, squad
  // orders and who goes where beside it.
  function exportImage(el, plan, phase, team, b) {
    const fig = el.querySelector('.cc-map'), svg = fig && fig.querySelector('svg');
    if (!svg) return;
    const box = fig.getBoundingClientRect(), S = 900 / box.width, side = 420, W = 900 + side, H = Math.max(900 + 90, 0);
    const clone = svg.cloneNode(true), live = svg.querySelectorAll('*'), copy = clone.querySelectorAll('*');
    // Copy the page's computed look onto the copy, except inside <defs>: symbols there take their colour from
    // the <use> that draws them (the blue and red Beacons), and a computed colour would freeze it.
    live.forEach((n, i) => { if (n.closest('defs')) return; const cs = getComputedStyle(n); ['color', 'fill', 'stroke', 'opacity', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'font-size', 'font-weight', 'font-family', 'text-anchor', 'dominant-baseline', 'paint-order', 'letter-spacing', 'display', 'visibility'].forEach(k => { const v = cs.getPropertyValue(k); if (v) copy[i].style.setProperty(k, v); }); });
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); clone.setAttribute('width', '900'); clone.setAttribute('height', String(Math.round(box.height * S)));
    const img = new Image();
    img.onload = () => {
      const cv = document.createElement('canvas'), mapH = Math.round(box.height * S), top = 90;
      cv.width = W; cv.height = Math.max(H, mapH + top + 10);
      const g = cv.getContext('2d'), p = plan.phases[phase], placeName = id => (b.byId[id] || {}).label || id;
      g.fillStyle = '#1a0d05'; g.fillRect(0, 0, cv.width, cv.height);
      g.fillStyle = '#fff4dc'; g.font = 'bold 26px system-ui, sans-serif'; g.textBaseline = 'middle';
      g.fillText(`Canyon Clash · Team ${team} · Phase ${phase + 1}: ${p.title || ''}`.slice(0, 70), 16, 32);
      g.font = '15px system-ui, sans-serif'; g.fillStyle = '#d8b98f';
      g.fillText((plan.updatedBy ? 'Posted by ' + plan.updatedBy : 'POW 713') + (plan.updatedAt ? ' · ' + when(plan.updatedAt) : ''), 16, 64);
      g.drawImage(img, 0, top, 900, mapH);
      // name pins, from where the page drew them
      // Name pins, part by part where the page drew them: each squad letter as its coloured chip, then the
      // place label, then "You", all scaled with the page so nothing runs together at any width.
      const at = el2 => { const r = el2.getBoundingClientRect(); return { x: (r.left - box.left) * S, y: top + (r.top - box.top) * S, w: r.width * S, h: r.height * S }; };
      const round = (x, y, w, h, rad) => { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, rad); else g.rect(x, y, w, h); };
      fig.querySelectorAll('.cc-pin').forEach(pin => {
        const p0 = at(pin);
        g.fillStyle = 'rgba(36,16,6,.92)'; g.strokeStyle = pin.classList.contains('you') ? '#ffc83d' : '#8a5a2e'; g.lineWidth = 2;
        round(p0.x, p0.y, p0.w, p0.h, Math.min(8, p0.h / 2)); g.fill(); g.stroke();
        g.textBaseline = 'middle';
        pin.querySelectorAll('.sq').forEach(chip => {
          const c = at(chip), cs = getComputedStyle(chip);
          g.fillStyle = cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? cs.backgroundColor : SQ_COLOR[chip.textContent.trim()] || '#ffd86a';
          round(c.x, c.y, c.w, c.h, Math.min(4, c.h / 3)); g.fill();
          g.fillStyle = cs.color || '#1a0d05'; g.font = `bold ${Math.max(9, parseFloat(cs.fontSize) * S)}px system-ui, sans-serif`; g.textAlign = 'center';
          g.fillText(chip.textContent.trim(), c.x + c.w / 2, c.y + c.h / 2); g.textAlign = 'start';
        });
        pin.querySelectorAll('b, em').forEach(t => {
          const r = at(t), cs = getComputedStyle(t);
          g.fillStyle = t.tagName === 'EM' ? '#ffc83d' : '#fff4dc'; g.font = `${t.tagName === 'EM' ? 'italic ' : ''}bold ${Math.max(9, parseFloat(cs.fontSize) * S)}px system-ui, sans-serif`;
          g.fillText(t.textContent.trim().slice(0, 40), r.x, r.y + r.h / 2, Math.max(8, p0.x + p0.w - r.x - 4));
        });
      });
      // the phase beside the map
      // Long lines wrap inside the side panel instead of being cut off.
      let y = top + 10; const x0 = 920, room = W - x0 - 16, line = (t, f, c) => {
        g.font = f || '15px system-ui, sans-serif'; g.fillStyle = c || '#fff4dc';
        const lead = (t.match(/^\s*/) || [''])[0]; let cur = '';
        for (const word of t.trim().split(/\s+/)) { const next = cur ? cur + ' ' + word : word;
          if (cur && g.measureText(lead + next).width > room) { g.fillText(lead + cur, x0, y); y += 22; cur = '  ' + word; } else cur = next; }
        g.fillText(lead + cur, x0, y); y += 24; };
      if (p.timers.length) { line('Timers', 'bold 17px system-ui, sans-serif'); p.timers.forEach(t => line(`${t.at}  ${t.title}${t.squads.length ? ' (' + t.squads.join(' ') + ')' : ''}`)); y += 8; }
      if (p.orders.length) { line('Squad orders', 'bold 17px system-ui, sans-serif'); p.orders.forEach(o => line(`${o.squad}: ${o.text || o.places.map(placeName).join(' and ')}`, null, { A: '#ffd86a', B: '#7fb8ff', C: '#6be08f', D: '#c49bff' }[o.squad])); y += 8; }
      if (p.assign.length) { line('Who goes where', 'bold 17px system-ui, sans-serif'); p.assign.forEach(a => { line(placeName(a.place), 'bold 15px system-ui, sans-serif'); if (a.names.length) line('  ' + a.names.join(', '), '14px system-ui, sans-serif', '#d8b98f'); }); }
      cv.toBlob(blob => {
        if (!blob) return;
        const name = `canyon-team${team}-phase${phase + 1}.png`, file = typeof File === 'function' ? new File([blob], name, { type: 'image/png' }) : null;
        if (file && navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) { navigator.share({ files: [file] }).catch(() => {}); return; }
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }, 'image/png');
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(clone));
  }

  // ---------- the member view ----------
  function view(el, ctx) {
    const { b, team, plan, source, onRoute } = ctx;
    // Whose spots to show: a name typed here, else the player this device is linked to (My Player), else
    // the name this page remembered before linking existed.
    const linked = ctx.who && ctx.who.uid ? ctx.who : null;
    let typed = linked ? '' : store.get(NAME_KEY) || '';
    const target = () => typed || linked || '';
    const shown = () => typed || (linked ? linked.name : '');
    // Open on the first phase that names you, so a member sees their own spot first.
    let phase = (Core.findName(plan, target())[0] || { phase: 0 }).phase;
    const draw = () => {
      const empty = Core.isEmpty(plan), p = plan.phases[phase];
      const q = Core.who(target()), name = shown(), mine = !typed && !!linked;
      const found = Core.findName(plan, q);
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
        + `<div class="row spread cc-top"><div class="segmented" role="group" aria-label="Team">${Core.TEAMS.map(t => `<button data-cc-team="${t}" aria-pressed="${t === team}">Team ${t}</button>`).join('')}</div><span class="row"><button class="btn quiet" data-cc-export>Export image</button><button class="btn quiet" data-cc-edit>Edit plan</button></span></div>`;
      if (source === 'device' || source === 'offline') html += `<div class="notice cc-stale" role="status">${esc(src)}</div>`;
      if (empty) { el.innerHTML = html + (missing ? '' : `<section class="panel empty"><strong>Nothing here yet.</strong>Team ${team}'s leader can post this week's plan with Edit plan.</section>`); return; }
      const spots = found.length ? found.map(f => `Phase ${f.phase + 1}: <b>${esc(placeName(f.place))}</b>${f.note ? ' (' + esc(f.note) + ')' : ''}`).join(' · ') : '';
      html += `<form class="cc-find panel" data-cc-find><label for="ccName">${linked ? 'Find another name' : 'Find your name'}</label><div class="row"><input id="ccName" type="search" autocomplete="nickname" placeholder="${linked ? 'Another player' : 'Your game name'}" value="${esc(typed)}"><button class="btn primary">Find</button>${linked && typed ? `<button type="button" class="btn quiet" data-cc-me>Back to ${esc(linked.name)}</button>` : ''}</div>`
        + (name ? `<p role="status">${spots ? (mine ? `<b>${esc(name)}</b> (you) · ` : '') + spots
            : `${mine ? `<b>${esc(name)}</b> (you)` : esc(name)} isn't named in Team ${team}'s plan. Follow your squad's orders.`}</p>`
          : '<p>Your name is remembered on this device.</p>')
        + (linked ? '' : '<p class="cc-linkme">Link your player on <button type="button" class="link-button" data-go="me">My Player</button> and this page opens on your spot, even after a name change.</p>') + '</form>';
      html += `<div class="cc-phases" role="tablist" aria-label="Phases">${plan.phases.map((ph, i) => `<button role="tab" data-cc-phase="${i}" aria-selected="${i === phase}"><small>${esc(ph.label || 'Phase ' + (i + 1))}</small>${esc(ph.title)}</button>`).join('')}</div>`;
      html += `<section class="cc-phase" role="tabpanel"><div class="cc-board">${mapHtml(b, p, plan.phases[phase - 1], Core.pins(p, q), p.title)}${legendHtml()}</div>`
        + `<div class="cc-side"><div class="eyebrow">Phase ${phase + 1} of ${plan.phases.length}${p.label ? ' · ' + esc(p.label) : ''}</div><h2>${esc(p.title)}</h2>`
        + (p.timers.length ? `<ul class="cc-timers">${p.timers.map(t => `<li><span class="cc-at">${esc(t.at)}</span><span class="cc-what"><b>${esc(t.title)}</b>${t.note ? `<small>${esc(t.note)}</small>` : ''}</span><span class="cc-who">${t.squads.map(s => `<i class="sq sq-${s}">${s}</i>`).join('')}</span></li>`).join('')}</ul>` : '')
        + (p.orders.length ? `<h3>Squad orders</h3><ul class="cc-orders">${p.orders.map(o => `<li><i class="sq sq-${o.squad}" aria-label="${SQUAD_NAMES[o.squad]}">${o.squad}</i><span><b>${esc(o.text || o.places.map(placeName).join(' and '))}</b>${o.text && o.places.length ? `<small>${esc(o.places.map(placeName).join(' and '))}</small>` : ''}</span></li>`).join('')}</ul>` : '')
        + (p.assign.length ? `<h3>Who goes where</h3><ul class="cc-assign">${p.assign.map(a => `<li><b>${esc(placeName(a.place))}</b>${a.note ? `<small>${esc(a.note)}</small>` : ''}<span class="cc-names">${a.names.map((n, i) => `<span class="${Core.isYou(a, i, q) ? 'you' : ''}">${esc(n)}</span>`).join('')}</span></li>`).join('')}</ul>` : '')
        + (p.note ? `<p class="cc-note">${esc(p.note)}</p>` : '') + '</div></section>';
      if (plan.notes.length) html += `<section class="panel cc-notes"><h3>For everyone</h3><ul>${plan.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></section>`;
      el.innerHTML = html;
    };
    el.onclick = e => {
      const t = e.target.closest('button'); if (!t || !el.contains(t)) return;
      if (t.dataset.ccTeam) onRoute({ canyonTeam: Number(t.dataset.ccTeam), canyonEdit: false });
      else if ('ccEdit' in t.dataset) onRoute({ canyonTeam: team, canyonEdit: true });
      else if ('ccExport' in t.dataset) exportImage(el, plan, phase, team, b);
      else if (t.dataset.ccPhase) { phase = Number(t.dataset.ccPhase); draw(); el.querySelector(`[data-cc-phase="${phase}"]`)?.focus(); }
      else if ('ccMe' in t.dataset) { typed = ''; open(); }
    };
    // Show the first phase that names whoever is being looked for.
    const open = () => { const f = Core.findName(plan, target()); if (f.length) phase = f[0].phase; draw(); };
    el.onsubmit = e => {
      if (!e.target.matches('[data-cc-find]')) return;
      e.preventDefault();
      typed = el.querySelector('#ccName').value.trim().slice(0, 24);
      // Linked, a name typed here is a one-off look at someone else; unlinked, it is remembered as yours.
      if (!linked) { if (typed) store.set(NAME_KEY, typed); else store.del(NAME_KEY); }
      open();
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
    // Members to pick names from (the roster), and every name already in the plan matched to its player
    // where exactly one roster player has that name, so the plan keeps finding them after a name change.
    const people = Array.isArray(ctx.people) ? ctx.people : [];
    draft.phases.forEach(p => p.assign.forEach(a => Core.linkNames(a, people)));
    const listId = 'ccPeople' + team;
    const datalist = people.length ? `<datalist id="${listId}">${people.map(p => `<option value="${esc(p.name)}">${esc(p.label || '')}</option>`).join('')}</datalist>` : '';
    // The names on one building: each a chip that can be removed, then a box to add more. A chip matched
    // to a roster player says so; a name that matched no one is shown as typed.
    const namesBox = (p, i, ai) => {
      const a = p.assign[ai];
      const chips = a.names.map((n, k) => {
        const linkedTo = a.ids && a.ids[k];
        return `<span class="cc-chip${linkedTo ? ' cc-linked' : ''}" title="${linkedTo ? 'Matched to this roster player' : 'Not matched to a roster player; found by name only'}">${esc(n)}<button type="button" data-cc-unname="${i}.${ai}.${k}" aria-label="Remove ${esc(n)}">×</button></span>`;
      }).join('');
      const full = a.names.length >= Core.LIMITS.names;
      return `<div class="cc-field cc-namebox"><span>Names</span><div class="cc-chips">${chips}${full ? '' : `<input data-addname="${i}.${ai}" ${people.length ? `list="${listId}"` : ''} autocomplete="off" maxlength="${Core.LIMITS.name * 4}" placeholder="Add a member" aria-label="Add a name to this building">`}</div></div>`;
    };
    // Adds typed names (commas or new lines split several) to one building, each with its player ID when
    // the roster has exactly one player by that name.
    const addNames = (ref, text) => {
      const [i, ai] = ref.split('.').map(Number), a = draft.phases[i] && draft.phases[i].assign[ai];
      if (!a) return false;
      const ids = a.names.map((n, k) => (a.ids && a.ids[k]) || '');
      let added = false;
      String(text).split(/[\n,]+/).map(x => x.trim().slice(0, Core.LIMITS.name)).filter(Boolean).forEach(n => {
        if (a.names.length >= Core.LIMITS.names || a.names.some(m => Core.key(m) === Core.key(n))) return;
        a.names.push(n); ids.push(Core.idFor(n, people)); added = true;
      });
      if (ids.some(Boolean)) a.ids = ids; else delete a.ids;
      return added;
    };
    // After a redraw, put the cursor back in the box the name went into.
    const refocus = ref => { const box = el.querySelector(`[data-addname="${ref}"]`); if (box && box.focus) box.focus(); };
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
          + `<h3>Who goes where</h3>` + p.assign.map((a, ai) => `<div class="cc-assign-row"><label class="cc-field"><span>Building</span><select data-path="phases.${i}.assign.${ai}.place">${opts(a.place)}</select></label>${namesBox(p, i, ai)}${field(`phases.${i}.assign.${ai}.note`, 'Note', a.note, 'maxlength="120"')}<button class="btn quiet" data-cc-del="assign.${i}.${ai}" aria-label="Remove this building">Remove</button></div>`).join('')
          + `<button class="btn" data-cc-add="assign.${i}">+ Add a building</button>`
          + `<label class="cc-field"><span>Phase note</span><textarea data-path="phases.${i}.note" rows="2" maxlength="300">${esc(p.note)}</textarea></label>`
          + `<div class="row">${i > 0 ? `<button class="btn quiet" data-cc-move="${i}.-1">Move up</button>` : ''}${i < draft.phases.length - 1 ? `<button class="btn quiet" data-cc-move="${i}.1">Move down</button>` : ''}<button class="btn quiet" data-cc-del="phases.${i}">Remove phase ${i + 1}</button></div></fieldset>`;
      });
      html += draft.phases.length < Core.LIMITS.phases ? '<button class="btn" data-cc-add="phases">+ Add a phase</button>' : '';
      html += `<label class="cc-field panel cc-notes-edit"><span>Notes for everyone, one per line</span><textarea data-notes rows="5">${esc(draft.notes.join('\n'))}</textarea></label>`;
      const name = (ctx.who && ctx.who.uid && ctx.who.name) || store.get(NAME_KEY) || draft.updatedBy || '';
      html += `<section class="panel cc-save"><h3>Save for Team ${team}</h3><div class="cc-two"><label class="cc-field"><span>Your game name</span><input id="ccEditor" autocomplete="nickname" maxlength="24" value="${esc(name)}"></label><label class="cc-field"><span>Team ${team} editor key</span><input id="ccKey" type="password" autocomplete="off" maxlength="80"></label></div>`
        + `<p class="small muted">The editor key comes from the alliance owner. It is not saved on this device.</p><div class="row"><button class="btn quiet" data-cc-preview>Preview</button><button class="btn primary" data-cc-save ${busy ? 'disabled' : ''}>${busy ? 'Saving…' : 'Save and post'}</button><button class="btn quiet" data-cc-download>Download plan file</button></div>`
        + `<p class="cc-status" role="status">${esc(status)}</p></section>`;
      el.innerHTML = html + datalist;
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
      else if (t.dataset.addname) {
        // A name picked from the member list, or a comma or new line typed after a name, adds it straight away.
        // Picking from the list arrives as a whole replacement (no inputType in some browsers); typing a name
        // that happens to match someone waits for Enter, a comma or leaving the box, so "Jay" can become "Jay725".
        const v = t.value, picked = (!e.inputType || e.inputType === 'insertReplacementText') && people.some(p => p.name === v.trim());
        if (!picked && !/[\n,]/.test(v)) return;
        if (addNames(t.dataset.addname, v)) { keep(); note = ''; draw(); refocus(t.dataset.addname); } else t.value = '';
        return;
      }
      else if (t.dataset.squad) { const [i, ti, s] = t.dataset.squad.split('.'); const list = draft.phases[i].timers[ti].squads; const at = list.indexOf(s); if (t.checked && at < 0) list.push(s); if (!t.checked && at >= 0) list.splice(at, 1); list.sort(); }
      else if ('notes' in t.dataset) draft.notes = t.value.split('\n').map(s => s.trim()).filter(Boolean).slice(0, Core.LIMITS.notes);
      else return;
      keep();
    };
    // A building picked or cleared can move the other picks along, so the row is redrawn to match.
    el.onchange = e => {
      // Leaving a names box with a name still in it adds that name.
      if (e.target.dataset.addname) { if (e.target.value.trim() && addNames(e.target.dataset.addname, e.target.value)) { keep(); draw(); } return; }
      el.oninput(e); if ((e.target.dataset.path || '').includes('.places.')) draw();
    };
    el.onkeydown = e => {
      if (e.key !== 'Enter' || !e.target.dataset || !e.target.dataset.addname) return;
      e.preventDefault();
      const ref = e.target.dataset.addname;
      if (addNames(ref, e.target.value)) { keep(); note = ''; draw(); refocus(ref); }
    };
    el.onclick = e => {
      const t = e.target.closest('button'); if (!t || !el.contains(t)) return;
      const d = t.dataset;
      if ('ccBack' in d) { previewing = false; draw(); return; }
      if (previewing) return;
      if ('ccCancel' in d) { onRoute({ canyonTeam: team, canyonEdit: false }); return; }
      if ('ccPreview' in d) { previewing = true; draw(); window.scrollTo(0, 0); return; }
      if ('ccDownload' in d) { download(); return; }
      if ('ccSave' in d) { save(); return; }
      if ('ccClearnames' in d) { if (!confirm('Clear every name from all phases? Squad orders and timers stay.')) return; draft.phases.forEach(p => p.assign.forEach(a => { a.names = []; delete a.ids; })); }
      else if (d.ccUnname) { const [i, ai, k] = d.ccUnname.split('.').map(Number), a = draft.phases[i].assign[ai]; a.names.splice(k, 1); if (a.ids) { a.ids.splice(k, 1); if (!a.ids.some(Boolean)) delete a.ids; } }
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
  // opts: { team: 1 | 2 | null, edit: boolean, onRoute(changes), who, people }. onRoute moves the site to
  // another team or to and from the editor, so each has its own address. who is the linked player
  // { uid, name, names: every name they have gone by } or null; people is the roster [{ uid, name, label }]
  // for the editor's name list. With no team chosen, the page opens on the linked player's team.
  async function mount(el, opts) {
    el.classList.add('pow-canyon');
    el.innerHTML = '<p>Loading the plan…</p>';
    let b;
    try { b = await loadBase(); } catch (e) {
      el.innerHTML = `<section class="panel load-error" role="status"><h3>The Canyon Clash plan could not load right now.</h3><p>Check your connection and try again.</p><button class="btn" data-retry>Try again</button></section>`;
      return;
    }
    const who = opts.who && opts.who.uid ? opts.who : null;
    // With no team picked, open the team whose plan names this member: the linked player, or else the
    // name this device last looked up.
    const lookFor = who || store.get(NAME_KEY) || '';
    let team = Core.TEAMS.includes(opts.team) ? opts.team : null, loaded;
    if (!team && lookFor) {
      const both = await Promise.all(Core.TEAMS.map(t => loadPlan(t, b).then(r => ({ team: t, ...r }))));
      loaded = both.find(r => Core.findName(r.plan, lookFor).length) || both[0];
      team = loaded.team;
    }
    if (!team) team = 1;
    const { plan, source } = loaded || await loadPlan(team, b);
    if (!el.isConnected) return;
    const ctx = { b, team, plan, source, onRoute: opts.onRoute, who, people: opts.people || [] };
    (opts.edit ? editor : view)(el, ctx);
  }

  // Where a linked player is sent in each team's plan, for My Player: [{ team, source, spots: [{ phase,
  // phaseLabel, title, place, placeLabel, note }] }] for the teams that name them, and whether any plan
  // could only come from this device's copy or the starting plan.
  async function mine(who) {
    if (!who || !who.uid) return { teams: [], stale: false };
    const b = await loadBase();
    const both = await Promise.all(Core.TEAMS.map(t => loadPlan(t, b).then(r => ({ team: t, ...r }))));
    const teams = both.map(r => ({ team: r.team, source: r.source, updatedAt: r.plan.updatedAt,
      spots: Core.findName(r.plan, who).map(f => ({ phase: f.phase, phaseLabel: r.plan.phases[f.phase].label, title: f.title, place: f.place,
        placeLabel: (b.byId[f.place] || {}).label || f.place, note: f.note })) })).filter(r => r.spots.length);
    return { teams, stale: both.some(r => r.source === 'device' || r.source === 'offline') };
  }
  window.POWCanyon = { mount, mine };
})();

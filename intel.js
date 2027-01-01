/* State 713: every big alliance on our own server and who is in it, from the daily game read's state
   intel (collector/pow_collector/intel.py, data/intel/server713.json), with POW and POWX from their own
   lists and the state power board. Search any player on 713, open an alliance's list, download it.
   Server 713 only, public fields only, each with how old the read is. */
(() => {
  'use strict';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => typeof v === 'number' && isFinite(v) ? new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(v) : '—';
  const age = iso => iso && window.POWFresh ? POWFresh.ago(iso, Date.now()) : '';
  const norm = s => (window.AllianceDirectory ? AllianceDirectory.normalizeName(s) : String(s || '').toLowerCase());

  // Everyone the site knows on the server: the state intel alliances, POW and POWX from their own
  // lists, and players on the power board who are in neither. One row per player ID.
  function players(doc, own, board) {
    const out = new Map();
    (own || []).forEach(a => (a.members || []).forEach(m => out.set(m.uid, { uid: m.uid, name: m.name, tag: a.tag, power: m.power, kills: m.kills, hq: m.hq, at: a.at, ours: true })));
    ((doc && doc.alliances) || []).forEach(a => a.members.forEach(m => { if (!out.has(m.uid)) out.set(m.uid, { uid: m.uid, name: m.name, tag: a.tag, power: m.power, kills: m.kills, hq: m.hq, at: a.readAt }); }));
    ((board && board.rows) || []).forEach(r => { const uid = String(r.uid || ''); if (uid && !out.has(uid)) out.set(uid, { uid, name: r.name, tag: r.abbr || '', power: r.power, at: board.at, board: true }); });
    return [...out.values()];
  }
  function csv(a) {
    const cell = window.POWExport.cell, head = ['Name', 'Player ID', 'Rank', 'Power', 'Kills', 'HQ', 'Home state'];
    return '\ufeff' + [head, ...a.members.map(m => [m.name, m.uid, m.allianceRank ? 'R' + m.allianceRank : '', m.power, m.kills, m.hq, m.homeServer])].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
  }

  async function mount(el, opts) {
    el.classList.add('pow-intel');
    el.innerHTML = '<p>Loading state 713…</p>';
    const get = url => fetch(url, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null);
    const [doc, map] = await Promise.all([get('data/intel/server713.json'), get('data/intel/map713.json')]);
    if (!el.isConnected) return;
    const own = opts.own || [], all = players(doc, own, opts.board);
    let q = '', open = null;
    const alliances = [...own.map(a => ({ id: a.id, tag: a.tag, name: a.name, power: a.power, rank: a.rank, members: a.members, readAt: a.at, ours: true })), ...((doc && doc.alliances) || [])]
      .sort((a, b) => (a.rank || 999) - (b.rank || 999));
    const draw = () => {
      const hits = q.length >= 2 ? all.filter(p => norm(p.name).includes(norm(q)) || p.uid === q).sort((a, b) => (b.power || 0) - (a.power || 0)).slice(0, 30) : [];
      const a = open && alliances.find(x => x.id === open);
      el.innerHTML = `<div class="eyebrow">State 713 · live data</div><h1 class="heading">Who’s who on 713.</h1>`
        + `<p class="subhead">${alliances.length} alliances and ${all.length} players from the daily game read. Not real time: each list says how old it is.</p>`
        + (doc ? '' : '<p class="notice small">Only POW, POWX and the state power board so far. The other alliances’ lists appear once the state read is switched on in the daily run.</p>')
        + `<div class="search-row"><input id="intelFind" type="search" placeholder="Find any player on 713, by name or player ID" value="${esc(q)}" aria-label="Find a player on 713"></div>`
        + (q.length >= 2 ? `<ol class="board norank">${hits.map(p => `<li class="${p.ours ? 'this' : ''}"><div><span class="who-name" dir="auto">${esc(p.name)}<small>${esc(p.tag || 'no alliance')} · ${p.hq ? 'HQ ' + esc(p.hq) + ' · ' : ''}${p.kills ? num(p.kills) + ' kills · ' : ''}read ${esc(age(p.at))}${p.board ? ' (power board)' : ''}</small></span><b>${num(p.power)}</b></div></li>`).join('') || '<li><div>No player on 713 by that name in the saved reads.</div></li>'}</ol>` : '')
        + (a ? `<section class="panel"><div class="row spread"><h3>${esc(a.tag)} · ${esc(a.name)}</h3><button class="btn quiet" data-intel-close>All alliances</button></div><p class="small muted">#${esc(a.rank)} on 713 · ${num(a.power)} power · ${a.members.length} members · read ${esc(age(a.readAt))}</p><div class="row"><button class="btn" data-intel-csv="${esc(a.id)}">Download spreadsheet (CSV)</button></div></section>`
          + `<ol class="board">${a.members.map((m, i) => `<li><div><span class="rank">${i + 1}</span><span class="who-name" dir="auto">${esc(m.name)}<small>${m.allianceRank ? 'R' + m.allianceRank + ' · ' : ''}HQ ${esc(m.hq ?? '?')} · ${num(m.kills)} kills</small></span><b>${num(m.power)}</b></div></li>`).join('')}</ol>`
          : `<div class="section-head"><h2>Alliances on 713</h2></div><ol class="board">${alliances.map(x => `<li class="${x.ours ? 'this' : ''}"><button data-intel-open="${esc(x.id)}"><span class="rank">#${esc(x.rank ?? '–')}</span><span class="who-name" dir="auto">${esc(x.tag)} · ${esc(x.name)}<small>${x.members.length} members · read ${esc(age(x.readAt))}</small></span><b>${num(x.power)}</b></button></li>`).join('')}</ol>`)
        + (a ? '' : '<section class="pow-statemap"></section>')
        + (doc && Object.keys(doc.errors || {}).length ? `<p class="small muted">${Object.keys(doc.errors).length} alliance list${Object.keys(doc.errors).length === 1 ? '' : 's'} could not be read in the last run.</p>` : '');
      const mapBox = el.querySelector('.pow-statemap');
      if (mapBox && window.POWStateMap) window.POWStateMap.mount(mapBox, map);
      const box = el.querySelector('#intelFind');
      box.oninput = e => { q = e.target.value.trim(); const pos = e.target.selectionStart; draw(); const n = el.querySelector('#intelFind'); n.focus(); n.setSelectionRange(pos, pos); };
    };
    el.onclick = ev => { const b = ev.target.closest('button'); if (!b) return;
      if (b.dataset.intelOpen) { open = b.dataset.intelOpen; draw(); window.scrollTo(0, 0); }
      else if ('intelClose' in b.dataset) { open = null; draw(); }
      else if (b.dataset.intelCsv) { const a = alliances.find(x => x.id === b.dataset.intelCsv), l = document.createElement('a');
        l.href = URL.createObjectURL(new Blob([csv(a)], { type: 'text/csv;charset=utf-8' })); l.download = `${String(a.tag).replace(/[^A-Za-z0-9_-]/g, '') || 'alliance'}-713-members.csv`; document.body.appendChild(l); l.click(); l.remove(); } };
    draw();
  }
  window.POWIntel = { mount, players };
})();

/* The Player tracker: find any player seen on 713 by their name, an old name or their player ID, and the
   leaders' public watchlist of problem players, followed by player ID so a new name never loses them.
   Spots come from the daily map sweep (each HQ with its player ID), so a watched player's spot is at most
   about a day old. Leaders add and remove players with the leaders' key (war-room board "watch").
   Rules: tracker-core.js. Data: collector/pow_collector/players.py and watch.py. */
(() => {
  'use strict';
  const Core = window.POWTrackerCore, Boards = window.POWBoards, KIND = 'watch', SLOT = 'main', NAME_KEY = 'pow713.gameName';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => typeof v === 'number' && isFinite(v) ? new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(v) : '—';
  const age = iso => iso && window.POWFresh ? POWFresh.ago(iso, Date.now()) : '';
  const day = iso => iso ? new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '';
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
  const get = url => fetch(url, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null);

  function copy(text, said) {
    const ok = () => { if (said) said.textContent = 'Copied ' + text + '.'; };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, () => { if (said) said.textContent = text; });
    else if (said) said.textContent = text;
  }
  const spotLine = p => p && p.spot ? `${esc(Core.spotText(p.spot))} · seen ${esc(age(p.spot.at))}` : 'No spot seen yet';
  const flagHtml = list => list.length ? `<span class="tr-flags">${list.map(f => `<em>${esc(f)}</em>`).join('')}</span>` : '';

  async function mount(el, o) {
    el.classList.add('pow-tracker');
    el.innerHTML = '<p>Loading the tracker…</p>';
    const [index, watchDoc, board, map] = await Promise.all([get('data/intel/players713.json'), get('data/intel/watch713.json'),
      Boards.read(KIND, SLOT), get('data/intel/map713.json')]);
    if (!el.isConnected) return;
    const players = Core.list(index);
    let wb = Core.cleanWatch(board.data), q = '', open = o.id || null, said = '';
    const byId = Object.fromEntries(players.map(p => [p.uid, p]));

    const draw = () => {
      const rows = Core.watched(wb, players, watchDoc), hits = Core.search(players, q);
      const p = open ? byId[open] || { uid: open, name: '', names: [], tags: [] } : null;
      const onList = open && wb.players.find(w => w.uid === open);
      el.innerHTML = `<div class="eyebrow">War room · player tracker</div><h1 class="heading">Follow a player by ID.</h1>`
        + `<p class="subhead">The game ID never changes, so a new name can't hide anyone. Spots come from the daily map sweep of 713${map && map.collectedAt ? `, last read ${esc(age(map.collectedAt))}` : ''}.</p>`
        + (board.source === 'offline' ? '<p class="notice small">The watchlist couldn’t be read from the alliance’s web app (it may not be switched on there yet), so this list may be out of date or empty.</p>' : '')
        + (p ? detail(p, onList) : '')
        + `<div class="section-head"><h2>Watchlist (${rows.length} of ${Core.MAX})</h2></div>`
        + (rows.length ? `<ol class="board norank tr-watch">${rows.map(r => `<li class="${r.flags.length ? 'tr-alert' : ''}"><button data-tr-open="${esc(r.entry.uid)}"><span class="who-name" dir="auto">${esc(r.name || 'Player ' + r.entry.uid)}${r.player && r.player.tag ? ' [' + esc(r.player.tag) + ']' : ''}${flagHtml(r.flags)}<small>${spotLine(r.player)}${r.entry.note ? ' · ' + esc(r.entry.note) : ''}</small></span><b>${r.player && r.player.hq ? 'HQ ' + esc(r.player.hq) : ''}</b></button></li>`).join('')}</ol>`
          : '<section class="panel empty"><strong>Nobody on the watchlist.</strong>Leaders add a problem player from their page below: search them, open them, then Add to watchlist.</section>')
        + `<div class="section-head"><h2>Find a player</h2></div>`
        + `<div class="search-row"><input id="trFind" type="search" placeholder="Name, an old name, or player ID" value="${esc(q)}" aria-label="Find a player by name, old name or player ID"></div>`
        + (q ? (hits.length ? `<ol class="board norank">${hits.map(h => `<li><button data-tr-open="${esc(h.uid)}"><span class="who-name" dir="auto">${esc(h.name)}${h.tag ? ' [' + esc(h.tag) + ']' : ''}<small>${h.matchedOld ? 'was ' + esc(h.matchedOld) + ' · ' : ''}${h.spot ? esc(Core.spotText(h.spot)) + ' · ' : ''}seen ${esc(age(h.seen))}</small></span><b>${num(h.power)}</b></button></li>`).join('')}</ol>`
          : `<p class="small muted">No player on 713 by that ${/^\d+$/.test(q) ? 'ID' : 'name'} in the saved reads.${/^\d{6,24}$/.test(q) ? ` <button class="link-button" data-tr-open="${esc(q)}">Open ID ${esc(q)} anyway</button>` : ''}</p>`) : '')
        + `<p class="small muted tr-said" role="status">${esc(said)}</p>`
        + `<p class="small muted">${players.length.toLocaleString()} players seen on 713${index && index.collectedAt ? ', index updated ' + esc(age(index.collectedAt)) : ''}. Not real time: a player who moved shows their new spot after the sweep passes it, usually the same day. A player visiting another state isn't on the 713 map.</p>`;
      const box = el.querySelector('#trFind');
      box.oninput = e => { q = e.target.value.trim(); const pos = e.target.selectionStart; draw(); const n = el.querySelector('#trFind'); n.focus(); n.setSelectionRange(pos, pos); };
    };

    function detail(p, onList) {
      const hist = p.names.length > 1 ? `<h3>Names</h3><ol class="tr-hist">${p.names.slice().reverse().map(n => `<li dir="auto"><b>${esc(n.name)}</b> <small>${esc(day(n.first))}${n.last !== n.first ? ' to ' + esc(day(n.last)) : ''}</small></li>`).join('')}</ol>` : '';
      const tags = p.tags.length > 1 ? `<h3>Alliances</h3><ol class="tr-hist">${p.tags.slice().reverse().map(t => `<li><b>${esc(t.tag === 'none' ? 'no alliance' : t.tag)}</b> <small>${esc(day(t.first))}${t.last !== t.first ? ' to ' + esc(day(t.last)) : ''}</small></li>`).join('')}</ol>` : '';
      const leaders = onList
        ? `<h3>Watchlist</h3><p class="small">${onList.note ? esc(onList.note) + ' · ' : ''}added by ${esc(onList.by || 'a leader')} ${esc(day(onList.at))}</p>${keyFields()}<div class="row"><button class="btn" data-tr-remove="${esc(p.uid)}">Take off the watchlist</button></div>`
        : `<h3>Add to the watchlist (leaders)</h3><label class="field">Why (members see this)<input id="trNote" maxlength="120" placeholder="e.g. hitting farms, changes name"></label>${keyFields()}<div class="row"><button class="btn primary" data-tr-add="${esc(p.uid)}">Add to watchlist</button></div>`;
      return `<section class="panel tr-detail"><div class="row spread"><h2 dir="auto">${esc(p.name || 'Player ' + p.uid)}${p.tag ? ' [' + esc(p.tag) + ']' : ''}</h2><button class="btn quiet" data-tr-close>Close</button></div>`
        + `<div class="detail-grid"><div><b class="tr-id">${esc(p.uid)}</b><span>Player ID <button class="link-button" data-tr-copy="${esc(p.uid)}">Copy</button></span></div>`
        + `<div><b>${p.spot ? esc(Core.spotText(p.spot)) : '—'}</b><span>${p.spot ? 'Seen ' + esc(age(p.spot.at)) + (p.onMap === false ? ' · not on the map now' : '') + ` <button class="link-button" data-tr-copy="${esc(Core.spotText(p.spot))}">Copy</button>` : 'No spot seen yet'}</span></div>`
        + `<div><b>${p.hq ? 'HQ ' + esc(p.hq) : '—'}</b><span>${num(p.power)} power</span></div></div>`
        + (p.prevSpot ? `<p class="small muted">Before that: ${esc(Core.spotText(p.prevSpot))}, seen ${esc(day(p.prevSpot.at))}.</p>` : '')
        + (p.seen ? '' : '<p class="small muted">The daily read hasn’t seen this player ID on 713 yet.</p>')
        + hist + tags + leaders + '</section>';
    }
    const keyFields = () => `<label class="field">Your game name<input id="trEditor" maxlength="24" value="${esc(store.get(NAME_KEY) || '')}"></label><label class="field">Leaders’ key<input id="trKey" type="password" autocomplete="off"></label>`;

    async function save(next, done) {
      const editor = (el.querySelector('#trEditor') || {}).value?.trim() || '', key = (el.querySelector('#trKey') || {}).value || '';
      if (editor) store.set(NAME_KEY, editor);
      said = 'Saving…'; el.querySelector('.tr-said').textContent = said;
      const r = await Boards.save({ kind: KIND, slot: SLOT, key, editor, text: JSON.stringify(next) });
      said = r.ok ? done : r.error;
      if (r.ok) wb = Core.cleanWatch(next);
      draw();
    }

    el.onclick = ev => {
      const b = ev.target.closest('button'); if (!b) return;
      if (b.dataset.trOpen) { open = b.dataset.trOpen; said = ''; o.onRoute && o.onRoute({ id: open }); draw(); window.scrollTo(0, 0); }
      else if ('trClose' in b.dataset) { open = null; o.onRoute && o.onRoute({ id: null }); draw(); }
      else if (b.dataset.trCopy) copy(b.dataset.trCopy, el.querySelector('.tr-said'));
      else if (b.dataset.trAdd) {
        const p = byId[b.dataset.trAdd] || {}, editor = (el.querySelector('#trEditor') || {}).value?.trim() || '';
        const r = Core.add(wb, { uid: b.dataset.trAdd, note: el.querySelector('#trNote').value, by: editor, at: new Date().toISOString(), name: p.name, tag: p.tag });
        if (r.error) { said = r.error; el.querySelector('.tr-said').textContent = said; return; }
        save(r.board, 'Added. The daily read follows them from the next watch run.');
      } else if (b.dataset.trRemove) save(Core.remove(wb, b.dataset.trRemove), 'Taken off the watchlist.');
    };
    draw();
  }
  window.POWPlayerTracker = { mount };
})();

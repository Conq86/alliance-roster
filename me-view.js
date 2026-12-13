/* POW 713 "My Player" page.
   window.POWMeView draws, as plain HTML strings, the page a member sees once they say which player they
   are (me-core.js keeps that choice), and the steps to link one. headquarters.js gathers the numbers and
   handles the clicks: every button here carries a data-me action (pick, confirm, cancel, change, unlink,
   copy), or one of the site's usual actions (go, member, compare, events, canyon).
   No data is loaded here, so tests/me-view.test.js can check it all without a browser. */
(() => {
  'use strict';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => Number.isFinite(v) ? new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(v) : '—';
  const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v));
  const tone = v => v > 0 ? ' me-up' : v < 0 ? ' me-down' : '';
  const PART = { building: 'Buildings', research: 'Research', army: 'Army', hero: 'Heroes', vehicle: 'Vehicle' };
  const GIFT_CENTER = 'https://last-z.com/#/en/order';

  // Linking: type a name or paste the player ID, pick yourself, then confirm.
  // o: { query, hits: [{ uid, key, label, name, power, hq, rank }], pick: one of hits | null, changing, readAt }
  function linkHtml(o = {}) {
    const q = String(o.query || '');
    const intro = o.changing
      ? '<p class="subhead">Pick the player this device should show. Only this device changes.</p>'
      : '<p class="subhead">Tell the site which player you are and it shows your numbers first: where you stand, how you’re growing, and where your power is behind players at your HQ.</p>';
    if (o.pick) {
      const p = o.pick;
      return `<div class="eyebrow">My Player</div><h1 class="heading">Is this you?</h1>`
        + `<section class="panel me-confirm"><h2 dir="auto">${esc(p.name)}</h2><p>${esc(p.label)}${Number.isInteger(p.rank) ? ' · R' + p.rank : ''} · HQ ${p.hq ?? '—'} · ${num(p.power)} power</p>`
        + `<p class="small muted">Player ID ${esc(p.uid)}. It should match the ID on your profile in the game.</p>`
        + `<div class="row"><button class="btn primary" data-me="confirm">That’s me</button><button class="btn quiet" data-me="cancel">Not me</button></div></section>`
        + '<p class="small muted me-note">Saved on this device only. There’s no password and nothing is sent anywhere; it only decides whose numbers this site shows first.</p>';
    }
    const list = hitsHtml(o);
    return `<div class="eyebrow">My Player</div><h1 class="heading">${o.changing ? 'Change your player' : 'Make this site yours.'}</h1>${intro}`
      + `<section class="panel me-link"><label for="meFind"><b>Your name in game, or your player ID</b></label>`
      + `<input id="meFind" type="search" autocomplete="off" spellcheck="false" placeholder="Name or player ID" value="${esc(q)}">`
      + `<div id="meHits">${list}</div><p class="small muted">Your player ID is the long number on your profile in the game. Copy it there and paste it here to find yourself exactly.</p>`
      + `${o.changing ? '<div class="row"><button class="btn quiet" data-me="cancel">Keep my player</button></div>' : ''}</section>`
      + (o.readAt ? `<p class="small muted me-note">Members from the ${esc(o.readAt)} read of POW and its sister alliances.</p>` : '');
  }
  // The results under the search box, redrawn on their own as the member types.
  function hitsHtml(o = {}) {
    const hits = o.hits || [], q = String(o.query || '').trim();
    if (q.length < 2) return '<p class="small muted">Type at least 2 letters of your name, or paste your player ID.</p>';
    if (hits.length) return `<div class="me-hits">${hits.map(p => `<button data-me="pick" data-pick="${esc(p.key)}|${esc(p.uid)}"><b dir="auto">${esc(p.name)}</b><small>${esc(p.label)} · HQ ${p.hq ?? '—'} · ${num(p.power)}</small></button>`).join('')}</div>`;
    return `<p class="small muted">${/^\D*\d{10,}/.test(q) ? 'No member with that player ID is in the latest read. Check the number, or search by name.' : 'No member with that name is in the latest read. Names change in game, so try part of it, or paste your player ID.'}</p>`;
  }

  // Linked, but the player is in none of the latest reads (left the alliance, or a new name not read yet).
  function missingHtml(o = {}) {
    const me = o.me || {};
    return `<div class="eyebrow">My Player</div><h1 class="heading" dir="auto">${esc(me.name || 'Your player')}</h1>`
      + `<section class="panel"><h3>Not in the latest member lists</h3><p>The ${esc(o.readAt || 'latest')} read of POW and its sister alliances has no player with ID ${esc(me.uid)}. If you left the alliance, your numbers stop here. If you just joined, they show after the next daily read.</p>`
      + `<div class="row"><button class="btn" data-me="change">Change player</button><button class="btn quiet" data-me="unlink">Unlink</button></div></section>`;
  }

  // The power you have in each part next to the average at your HQ, worst gap first.
  function behindHtml(pe) {
    if (!pe) return '<section class="panel me-behind"><h3>Where you’re behind</h3><p class="small muted">This shows once your profile has been read and at least 3 members near your HQ level have one too. Profiles are read a few at a time, so it can take a few days.</p></section>';
    const rows = pe.rows.slice().sort((a, b) => (a.ratio ?? 9) - (b.ratio ?? 9));
    const who = `${pe.count} members at HQ ${pe.spread ? (pe.hq - 1) + ' to ' + (pe.hq + 1) : pe.hq}`;
    const low = rows[0], pct = r => Math.round(Math.abs(1 - r.ratio) * 100);
    const lead = pe.behind.length
      ? `<p class="me-callout"><b>${esc(PART[pe.behind[0]])}</b> is your biggest gap: ${num(-rows[0].gap)} under the average of ${esc(who)}.${pe.behind.length > 1 ? ' ' + pe.behind.slice(1).map(k => esc(PART[k])).join(' and ') + (pe.behind.length > 2 ? ' are' : ' is') + ' behind too.' : ''}</p>`
      : `<p class="me-callout">You’re at or near the average of ${esc(who)} in every part.${low && low.ratio < 1 ? ` ${esc(PART[low.part])} is closest to falling behind, ${pct(low)}% under.` : ''}</p>`;
    const top = Math.max(...rows.map(r => Math.max(r.mine, r.avg))) || 1, w = v => (100 * v / top).toFixed(1);
    return `<section class="panel me-behind"><h3>Where you’re behind</h3>${lead}<div class="me-split">${rows.map(r => `<div class="me-part${pe.behind.includes(r.part) ? ' me-lag' : ''}"><span>${esc(PART[r.part])}</span>`
      + `<div class="me-bars"><i class="me-you" style="width:${w(r.mine)}%"></i><i class="me-avg" style="width:${w(r.avg)}%"></i></div><b class="${tone(r.gap).trim()}">${signed(r.gap)}</b></div>`).join('')}</div>`
      + `<p class="small muted"><span class="me-key me-you"></span>You <span class="me-key me-avg"></span>Average of ${esc(who)}. From profile reads; yours is from ${esc(pe.atDay || 'the latest read')}, and theirs rotate every few days.</p></section>`;
  }

  // Where Canyon Clash sends the linked player this week. c: null while the plans load, else
  // { teams: [{ team, spots: [{ phase, phaseLabel, title, placeLabel, note }] }], stale } or { error: true }.
  // The section keeps its id so the page can swap the loading version for the answer.
  function canyonHtml(c) {
    const open = t => `<button class="btn" data-canyon="${t}">Team ${t} plan →</button>`;
    const shell = body => `<section class="panel me-canyon" id="meCanyon"><h3>Canyon Clash</h3>${body}</section>`;
    if (!c) return shell('<p class="small muted">Checking this week’s plans…</p>');
    if (c.error) return shell(`<p>The Canyon plans couldn’t be checked right now.</p><div class="row">${open(1)}${open(2)}</div>`);
    const stale = c.stale ? '<p class="small muted">A plan came from this device’s saved copy, so it may be out of date.</p>' : '';
    if (!c.teams.length) return shell(`<p>You’re not named in either team’s plan this week. Follow your squad’s orders.</p>${stale}<div class="row">${open(1)}${open(2)}</div>`);
    return shell(c.teams.map(t => `<p class="me-canyon-team"><b>Team ${t.team}</b></p><ul class="me-spots">${t.spots.map(s => `<li><span>Phase ${s.phase + 1}${s.phaseLabel ? ' · ' + esc(s.phaseLabel) : ''}</span><strong>${esc(s.placeLabel)}</strong>${s.note ? `<small>${esc(s.note)}</small>` : ''}</li>`).join('')}</ul>`).join('')
      + stale + `<div class="row">${c.teams.map(t => `<button class="btn primary" data-canyon="${t.team}">Open my spot on Team ${t.team} →</button>`).join('')}</div>`);
  }

  // The linked player's page.
  // o: { me, player: { name, label, rank, power, kills, hq, readAt }, badge: html from the page, standing, sinceDay, peers, boards: [{ label, text }],
  //      canyon: html | '', details: the member pop-up can open, closest: uid | null, copied }
  function pageHtml(o = {}) {
    const p = o.player || {}, st = o.standing || {}, me = o.me || {};
    const place = st.place ? `#${st.place} of ${st.of}` : '—';
    const change = Number.isFinite(st.change)
      ? `<span class="me-delta${tone(st.change)}">${signed(st.change)} since ${esc(o.sinceDay)}</span>`
      : '<span class="me-delta">Change shows after a second daily read</span>';
    const progress = st.series && st.series.length > 1
      ? `<div class="growth-history">${st.series.slice(-8).reverse().map(x => `<div><span>${esc(x.day || x.at)}</span><strong>${num(x.power)}</strong></div>`).join('')}</div>`
        + (Number.isFinite(st.killsChange) ? `<p class="small muted">Kills ${signed(st.killsChange)} over the same days.</p>` : '')
      : '<p class="small muted">Your first read is saved. Growth shows once there is a second one; nothing is guessed from a single read.</p>';
    const boards = (o.boards || []).length ? `<section class="panel"><h3>State rankings</h3><div class="growth-history">${o.boards.map(b => `<div><span>${esc(b.label)}</span><strong>${esc(b.text)}</strong></div>`).join('')}</div></section>` : '';
    return `<header class="me-head">${o.badge || ''}<div><div class="eyebrow">My Player</div><h1 class="heading" dir="auto">${esc(p.name || me.name)}</h1>`
      + `<p class="subhead">${esc(p.label)}${Number.isInteger(p.rank) ? ' · R' + p.rank : ''} · HQ ${p.hq ?? '—'}${p.readAt ? ' · read ' + esc(p.readAt) : ''}</p></div></header>`
      + `<div class="me-stats"><div><b>${num(p.power)}</b><span>Power</span>${change}</div><div><b>${num(p.kills)}</b><span>Kills</span></div><div><b>${place}</b><span>In ${esc(p.label)} by power</span></div></div>`
      + (o.canyon || '')
      + behindHtml(o.peers)
      + `<section class="panel"><h3>Your progress</h3>${progress}</section>`
      + boards
      + `<section class="panel me-tools"><h3>Your planner</h3><p>Your planner starts from your HQ level in the daily read and offers the newer level when the game shows one.</p><button class="btn primary" data-go="planner">Open my planner →</button></section>`
      + `<section class="panel me-tools"><h3>Gift codes</h3><p>The gift center asks for your player ID.</p><p class="me-id"><code>${esc(me.uid)}</code><button class="btn" data-me="copy">${o.copied ? 'Copied ✓' : 'Copy my player ID'}</button></p>`
      + `<div class="row"><a class="btn" href="${GIFT_CENTER}" target="_blank" rel="noopener">Gift center ↗</a><button class="btn quiet" data-events="codes">This week’s codes →</button></div></section>`
      + `<div class="row me-foot">${o.details ? `<button class="btn" data-member="${esc(me.uid)}">All my details</button>` : ''}${o.closest ? `<button class="btn" data-compare="${esc(me.uid)}|${esc(o.closest)}">Compare me with a member</button>` : ''}`
      + `<button class="btn quiet" data-me="change">Change player</button><button class="btn quiet" data-me="unlink">Unlink this device</button></div>`;
  }

  window.POWMeView = { linkHtml, hitsHtml, missingHtml, behindHtml, canyonHtml, pageHtml, PART };
})();

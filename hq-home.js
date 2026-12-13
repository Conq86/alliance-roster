/* POW 713 home page and navigation ("Command Grid").
   window.POWHome draws, as plain HTML strings, the HQ page, the top and bottom navigation, the
   "Everything POW" menu sheet and its search results. headquarters.js puts them on the page and
   handles the clicks: every button here carries one of the data-* actions its click handler knows
   (go, canyon, hqtab, community, alliancego, submit, appinstall, menu, events, member, membersearch).
   No data is loaded here, so tests/hq-home.test.js can check it all without a browser. */
(() => {
  'use strict';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Line icons on a 24 by 24 grid, drawn with the text colour (.ic in headquarters.css).
  const ICONS = {
    home: 'M4 11l8-7 8 7v9H4z', planner: 'M8 4h8v3H8z M6 5H5v16h14V5h-1 M8 12h8 M8 16h5', map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z M9 3v15 M15 6v15',
    members: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M3 20c0-3 3-5 6-5s6 2 6 5 M16 5a3 3 0 0 1 0 6 M18 15c2 1 3 3 3 5', menu: 'M4 7h16 M4 12h16 M4 17h16',
    events: 'M4 5h16v15H4z M4 9h16 M8 3v4 M16 3v4', gift: 'M3 8h18v4H3z M5 12v8h14v-8 M12 8v12 M12 8c-2-4-6-4-6-1s6 1 6 1 M12 8c2-4 6-4 6-1s-6 1-6 1',
    trophy: 'M8 4h8v5a4 4 0 0 1-8 0z M8 6H5a3 3 0 0 0 3 4 M16 6h3a3 3 0 0 1-3 4 M12 13v4 M8 20h8', find: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M16 16l4 4',
    growth: 'M4 19h16 M5 15l4-4 3 3 6-7 M14 7h4v4', history: 'M4 12a8 8 0 1 0 3-6 M4 4v4h4 M12 8v4l3 2', city: 'M4 20V9l5-3v14 M9 20V4l7 4v12 M16 20v-8l4 2v6 M3 20h18',
    shield: 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z', book: 'M4 5c3-1 6-1 8 1 2-2 5-2 8-1v14c-3-1-6-1-8 1-2-2-5-2-8-1z M12 6v14',
    art: 'M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M15 9h.01', play: 'M6 4l13 8-13 8z', upload: 'M12 16V5 M7 10l5-5 5 5 M5 20h14', app: 'M12 4v11 M7 10l5 5 5-5 M5 20h14',
    clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z M12 8v4l3 2', me: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21c0-4 4-6 8-6s8 2 8 6' };
  const icon = k => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${ICONS[k]}"/></svg>`;
  const act = ([attr, value]) => `data-${attr}="${esc(value)}"`;

  // Every place the menu can take a member. words: other names a member might search for.
  function places(o = {}) {
    const sister = (o.sisters || []).map(s => ({ id: 'ally-' + s.key, label: s.label, icon: 'shield', act: ['alliancego', s.key], group: 'alliance',
      words: `${s.label} ${s.tag || ''} sister alliance` }));
    return [
      { id: 'canyon1', label: 'Canyon Team 1', icon: 'map', act: ['canyon', '1'], group: 'war', tone: 'canyon', words: 'canyon clash team 1 plan map building desert' },
      { id: 'canyon2', label: 'Canyon Team 2', icon: 'map', act: ['canyon', '2'], group: 'war', tone: 'canyon', words: 'canyon clash team 2 plan map building desert' },
      { id: 'events', label: 'Events', icon: 'events', act: ['go', 'events'], group: 'war', words: 'calendar duel reset server time schedule preparedness' },
      { id: 'codes', label: 'Codes and roses', icon: 'gift', act: ['events', 'codes'], group: 'war', words: 'gift codes lucky rose redeem number' },
      { id: 'members', label: 'Members', icon: 'members', act: ['hqtab', 'roster'], group: 'alliance', words: 'roster list players power kills' },
      { id: 'rankings', label: 'Rankings', icon: 'trophy', act: ['hqtab', 'rankings'], group: 'alliance', words: 'leaderboard top server board' },
      { id: 'growth', label: 'Growth', icon: 'growth', act: ['hqtab', 'growth'], group: 'alliance', words: 'gainers power change progress' },
      { id: 'history', label: 'Joined and left', icon: 'history', act: ['hqtab', 'history'], group: 'alliance', words: 'history membership new left renamed' },
      { id: 'cities', label: 'Cities', icon: 'city', act: ['hqtab', 'cities'], group: 'alliance', words: 'territory towns buildings map' },
      ...sister,
      { id: 'me', label: 'My player', icon: 'me', act: ['go', 'me'], group: 'tools', words: 'me my profile player id uid link dashboard my numbers' },
      { id: 'planner', label: 'POW Planner', icon: 'planner', act: ['go', 'planner'], group: 'tools', words: 'upgrades research buildings heroes resources' },
      { id: 'warbook', label: 'Warbook and guides', icon: 'book', act: ['go', 'resources'], group: 'tools', words: 'resources guide season field' },
      { id: 'artwork', label: 'Artwork', icon: 'art', act: ['go', 'artwork'], group: 'creative', words: 'character badge gallery' },
      { id: 'videos', label: 'Videos and music', icon: 'play', act: ['community', 'videos'], group: 'creative', words: 'community youtube songs fan art' },
      { id: 'submit', label: 'Submit', icon: 'upload', act: ['submit', ''], group: 'creative', words: 'share upload send music fan art video' },
      ...(o.installed ? [] : [{ id: 'app', label: 'Get the app', icon: 'app', act: ['appinstall', ''], group: 'creative', words: 'install download phone home screen' }]),
      { id: 'hq', label: 'Headquarters', icon: 'home', act: ['go', 'hq'], group: null, words: 'home hq start main' }
    ];
  }
  const GROUPS = [['war', 'War room'], ['alliance', 'Alliance'], ['tools', 'Tools'], ['creative', 'Creative']];
  const tile = p => `<button class="ms-tile${p.tone ? ' ' + p.tone : ''}" ${act(p.act)}>${icon(p.icon)}<span>${esc(p.label)}</span></button>`;

  // The menu sheet before anything is typed: every place, in four groups.
  function menuHtml(o = {}) {
    const all = places(o);
    return GROUPS.map(([g, t]) => `<section class="ms-group" aria-label="${t}"><h3>${t}</h3><div class="ms-grid">${all.filter(p => p.group === g).map(tile).join('')}</div></section>`).join('');
  }

  // What the search box finds: pages by name or other words, and current members by name.
  // players: [{ id, name, search, power }]; power is already formatted for the page.
  const LIMIT = 6;
  function searchHtml(query, players = [], o = {}) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return menuHtml(o);
    const pages = places(o).filter(p => (p.label + ' ' + p.words).toLowerCase().includes(q));
    const people = players.filter(p => ((p.search || '') + ' ' + p.name).toLowerCase().includes(q));
    const shown = people.slice(0, LIMIT);
    let html = '';
    if (pages.length) html += `<section class="ms-group" aria-label="Pages"><h3>Pages</h3><div class="ms-list">${pages.map(p => `<button class="ms-row${p.tone ? ' ' + p.tone : ''}" ${act(p.act)}>${icon(p.icon)}<span>${esc(p.label)}</span></button>`).join('')}</div></section>`;
    if (shown.length) html += `<section class="ms-group" aria-label="Members"><h3>Members</h3><div class="ms-list">${shown.map(p => `<button class="ms-row" data-member="${esc(p.id)}">${icon('members')}<span>${esc(p.name)}</span><small>${esc(p.power || '')}</small></button>`).join('')}`
      + (people.length > LIMIT ? `<button class="ms-row ms-all" data-membersearch="${esc(String(query).trim())}">${icon('find')}<span>All ${people.length} members matching “${esc(String(query).trim())}”</span></button>` : '') + '</div></section>';
    return html || `<p class="ms-none">Nothing matches “${esc(String(query).trim())}”. Try a player name or a page like Rankings.</p>`;
  }

  // The navigation. Top: every main page by name (wide screens). Bottom: the five a phone needs most,
  // with Menu lit for the pages that live in the menu.
  const TOP = [['hq', 'HQ', ['go', 'hq']], ['planner', 'Planner', ['go', 'planner']], ['canyon', 'Canyon Clash', null], ['members', 'Members', ['go', 'members']],
    ['events', 'Events', ['go', 'events']], ['artwork', 'Artwork', ['go', 'artwork']], ['resources', 'Resources', ['go', 'resources']], ['community', 'Community', ['go', 'community']]];
  // The Canyon button goes back to the team last opened, or with none yet, to the team that names the player
  // (the linked player, or the name this device last looked up).
  const canyonAct = o => ['canyon', o.canyonTeam === 1 || o.canyonTeam === 2 ? String(o.canyonTeam) : 'mine'];
  const cur = on => on ? ' aria-current="page"' : '';
  function topHtml(view, o = {}) {
    return TOP.map(([k, t, a]) => `<button ${act(a || canyonAct(o))}${cur(view === k)}>${t}</button>`).join('');
  }
  const BOTTOM = [['hq', 'HQ', 'home'], ['planner', 'Planner', 'planner'], ['canyon', 'Canyon', 'map'], ['members', 'Members', 'members']];
  function bottomHtml(view, o = {}) {
    const inMenu = !BOTTOM.some(([k]) => k === view);
    return BOTTOM.map(([k, t, i]) => `<button ${act(k === 'canyon' ? canyonAct(o) : ['go', k])}${cur(view === k)}>${icon(i)}<span>${t}</span></button>`).join('')
      + `<button data-menu="open" aria-haspopup="dialog"${cur(inMenu)}>${icon('menu')}<span>Menu</span></button>`;
  }

  // The linked player's own parts of the HQ page (me-core.js keeps the link; headquarters.js gathers the numbers).
  // me: { uid, name, label, rank, hq, power, change: { text, up } | null, place, of } with numbers already
  // formatted, or { uid, name, missing: true } when the player is in none of the latest reads.
  function meCardHtml(me) {
    if (me.missing) return `<button class="cg-me" data-go="me">${icon('me')}<span class="cg-me-name"><b dir="auto">${esc(me.name)}</b><small>Not in the latest member lists</small></span><span class="cg-me-go">My Player →</span></button>`;
    const role = [me.label, Number.isInteger(me.rank) ? 'R' + me.rank : '', me.hq != null ? 'HQ ' + me.hq : ''].filter(Boolean).map(esc).join(' · ');
    return `<button class="cg-me" data-go="me">${icon('me')}<span class="cg-me-name"><b dir="auto">${esc(me.name)}</b><small>${role}</small></span>`
      + `<span class="cg-me-num"><b>${esc(me.power ?? '—')}</b><small${me.change ? ` class="me-delta ${me.change.up ? 'me-up' : me.change.down ? 'me-down' : ''}"` : ''}>${me.change ? esc(me.change.text) : 'Power'}</small></span>`
      + (me.place ? `<span class="cg-me-num"><b>#${esc(me.place)}</b><small>of ${esc(me.of)} by power</small></span>` : '')
      + '<span class="cg-me-go">My Player →</span></button>';
  }
  // Next to this week's codes: the player ID the gift center asks for, ready to copy.
  function meIdHtml(me, copied) {
    return `<p class="cg-id me-id"><span>Your player ID</span><code>${esc(me.uid)}</code><button class="btn" data-me="copy">${copied ? 'Copied ✓' : 'Copy'}</button></p>`;
  }
  // Canyon Clash for the linked player: where this week's plans send them, one tap to that team's map.
  // c: null while the plans load, { error: true }, or { teams: [{ team, spots: [{ phase, phaseLabel, placeLabel }] }], stale }.
  // The section keeps its id so the page can swap the loading version for the answer.
  function meCanyonHtml(c, last) {
    const team = (t, main) => `<button class="cg-team${main ? ' last' : ''}" data-canyon="${t}">${main ? `Open my spot on Team ${t}` : `Team ${t} plan`}</button>`;
    const both = () => `<div class="cg-canyon-teams">${team(1, last === 1)}${team(2, last === 2)}</div>`;
    const head = sub => `<div class="cg-canyon-head"><span class="cg-badge">${icon('map')}</span><div><h2 id="cgCanyon">Canyon Clash</h2><p>${sub}</p></div></div>`;
    const shell = body => `<section class="cg-canyon" id="cgCanyonMe" aria-labelledby="cgCanyon">${body}</section>`;
    if (!c) return shell(head('Checking this week’s plans for your spot…') + both());
    if (c.error) return shell(head('This week’s plans couldn’t be checked right now.') + both());
    if (!c.teams || !c.teams.length) return shell(head('You’re not named in either team’s plan this week. Follow your squad’s orders.') + both());
    const named = c.teams.map(t => t.team);
    const spots = c.teams.map(t => `<ul class="cg-spots">${t.spots.map(s => `<li><span>${c.teams.length > 1 ? `Team ${t.team} · ` : ''}Phase ${s.phase + 1}${s.phaseLabel ? ' · ' + esc(s.phaseLabel) : ''}</span><b>${esc(s.placeLabel)}</b></li>`).join('')}</ul>`).join('');
    return shell(head(c.teams.length > 1 ? 'You’re in both teams’ plans this week' : `Your spot on Team ${c.teams[0].team} this week`) + spots
      + (c.stale ? '<p class="cg-stale">From this device’s saved copy of the plan, so it may be out of date.</p>' : '')
      + `<div class="cg-canyon-teams">${[1, 2].map(t => team(t, named.includes(t))).join('')}</div>`);
  }
  // The planner button's second line for the linked player: their next goal in the plan they have open.
  // plan: POWPlannerCore.planSummary of this device's planner save, or null.
  function planLine(plan) {
    if (!plan) return 'Your upgrades';
    if (!plan.upgrades) return 'Set your next upgrades';
    const more = plan.next ? plan.upgrades - 1 : plan.upgrades;
    return (plan.next ? `Next: ${plan.next.name} ${plan.next.from} → ${plan.next.to}` : '')
      + (more ? `${plan.next ? ' · ' : ''}${more} ${plan.next ? 'more' : 'upgrade' + (more === 1 ? '' : 's')} planned` : '');
  }

  // The HQ page. Live parts are slots that events.js (#powToday) and gifts.js (#powGifts) fill.
  // o: { members, power, rank, server, freshness, changes: { since, joined, left } | null, artwork: { done, of } | null,
  //      installed, canyonTeam, rosterMissing: html shown instead of the alliance line,
  //      me: the linked player (see meCardHtml) or null, meCanyon, plan, copied, linkHidden: the member hid the "link" line }
  // Linked, the page leads with the player and each part fills in with them. Unlinked, it is the alliance's
  // page, with one line, which can be hidden, that offers to link.
  const TOOLS = ['events', 'rankings', 'find', 'growth', 'warbook', 'artwork', 'videos', 'submit', 'cities'];
  function homeHtml(o = {}) {
    const me = o.me && o.me.uid ? o.me : null;
    const all = Object.fromEntries(places(o).map(p => [p.id, p]));
    all.find = me ? { label: 'My player', icon: 'me', act: ['go', 'me'] } : { label: 'Find my player', icon: 'find', act: ['menu', 'find'] };
    const meta = o.rosterMissing || `<p class="cg-meta"><span><b>${esc(o.members ?? '—')}</b> members</span><span><b>${esc(o.power ?? '—')}</b> power</span><span><b>${o.rank ? '#' + esc(o.rank) : '—'}</b> on server ${esc(o.server ?? '')}</span>${o.freshness ? `<small class="freshness">${esc(o.freshness)}</small>` : ''}</p>`;
    const team = o.canyonTeam;
    const art = o.artwork ? `${o.artwork.done} of ${o.artwork.of} drawn` : 'Characters and badges';
    const c = o.changes;
    const link = me || o.linkHidden ? '' : `<p class="cg-linkme">${icon('me')}<span>Link your player to make this page yours.</span><button class="link-button" data-go="me">Link my player →</button><button class="link-button cg-hide" data-me="hidehome">Hide</button></p>`;
    const canyon = me && !me.missing ? meCanyonHtml(o.meCanyon || null, team)
      : `<section class="cg-canyon" aria-labelledby="cgCanyon"><div class="cg-canyon-head"><span class="cg-badge">${icon('map')}</span><div><h2 id="cgCanyon">Canyon Clash</h2><p>This week’s plan and your building</p></div></div>`
        + `<div class="cg-canyon-teams"><button class="cg-team${team === 1 ? ' last' : ''}" data-canyon="1">Team 1 plan</button><button class="cg-team${team === 2 ? ' last' : ''}" data-canyon="2">Team 2 plan</button></div></section>`;
    const memberLine = me && me.place ? `You’re #${esc(me.place)} of ${esc(me.of)} by power` : `${o.members != null ? esc(o.members) + ' · ' : ''}stats and art`;
    return `<h1 class="sr-only">POW 713 Headquarters</h1>${me ? meCardHtml(me) : link}${meta}`
      + '<div id="powGifts" class="cg-live"></div>' + (me ? meIdHtml(me, o.copied) : '') + '<div id="powToday"></div>'
      + canyon
      + `<div class="cg-big"><button data-go="planner">${icon('planner')}<span><b>POW Planner</b><small>${esc(me ? planLine(o.plan) : 'Your upgrades')}</small></span></button>`
      + `<button data-hqtab="roster">${icon('members')}<span><b>Members</b><small>${memberLine}</small></span></button></div>`
      + `<div class="cg-tools-head"><h2>More tools</h2><small>One tap to any page</small></div>`
      + `<div class="cg-tools">${TOOLS.map(k => all[k]).map(p => `<button ${act(p.act)}>${icon(p.icon)}<span>${esc(p.id === 'warbook' ? 'Warbook' : p.label)}</span>${p.id === 'artwork' ? `<small>${esc(art)}</small>` : ''}</button>`).join('')}</div>`
      + `<p class="cg-change"><span>${c && c.since ? `Since ${esc(c.since)}: ${esc(c.joined)} joined · ${esc(c.left)} left` : 'Membership changes show after the next verified comparison.'}</span><button class="link-button" data-hqtab="history">Joined and left →</button></p>`;
  }

  window.POWHome = { icon, places, menuHtml, searchHtml, topHtml, bottomHtml, homeHtml, meCanyonHtml, planLine, TOOLS };
})();

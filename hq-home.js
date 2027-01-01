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
      { id: 'svs', label: 'SvS plan', icon: 'map', act: ['go', 'svs'], group: 'war', words: 'svs state war capital turret missile hq teleport plan export' },
      { id: 'attendance', label: 'Participation', icon: 'members', act: ['go', 'attendance'], group: 'war', words: 'participation attendance who showed up svs nap threshold percent turnout' },
      { id: 'duelplan', label: 'Duel planner', icon: 'events', act: ['go', 'duelplan'], group: 'war', words: 'alliance duel vs points score planner speedups which day spend save' },
      { id: 'events', label: 'Events', icon: 'events', act: ['go', 'events'], group: 'war', words: 'calendar duel reset server time schedule preparedness' },
      { id: 'codes', label: 'Codes and roses', icon: 'gift', act: ['events', 'codes'], group: 'war', words: 'gift codes lucky rose redeem number' },
      { id: 'members', label: 'Members', icon: 'members', act: ['hqtab', 'roster'], group: 'alliance', words: 'roster list players power kills' },
      { id: 'rankings', label: 'Rankings', icon: 'trophy', act: ['hqtab', 'rankings'], group: 'alliance', words: 'leaderboard top server board' },
      { id: 'growth', label: 'Growth', icon: 'growth', act: ['hqtab', 'growth'], group: 'alliance', words: 'gainers power change progress' },
      { id: 'history', label: 'Joined and left', icon: 'history', act: ['hqtab', 'history'], group: 'alliance', words: 'history membership new left renamed' },
      { id: 'cities', label: 'Cities', icon: 'city', act: ['hqtab', 'cities'], group: 'alliance', words: 'territory towns buildings map' },
      ...sister,
      { id: 'state', label: 'State 713', icon: 'trophy', act: ['go', 'state'], group: 'alliance', words: 'state 713 live data intel search any player rival alliance enemy who is who export' },
      { id: 'tracker', label: 'Player tracker', icon: 'find', act: ['go', 'tracker'], group: 'war', words: 'player tracker watchlist watch list wanted problem player troublemaker hunt target name change old name id location where find spot coordinates' },
      { id: 'recruit', label: 'Join POW', icon: 'members', act: ['go', 'recruit'], group: 'alliance', words: 'join apply recruit recruiting migration migrate transfer invite code application' },
      { id: 'me', label: 'My player', icon: 'me', act: ['go', 'me'], group: 'tools', words: 'me my profile player id uid link dashboard my numbers' },
      { id: 'planner', label: 'POW Planner', icon: 'planner', act: ['go', 'planner'], group: 'tools', words: 'upgrades research buildings heroes resources' },
      { id: 'warbook', label: 'Warbook and guides', icon: 'book', act: ['go', 'resources'], group: 'tools', words: 'resources guide season field' },
      { id: 'text', label: 'Coloured text', icon: 'art', act: ['go', 'text'], group: 'creative', words: 'coloured colored text colour color signature name gradient rainbow mail tags font art' },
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

  // The navigation. Top (tablets and computers): the main pages by name, then Menu, which opens the same
  // "Everything POW" sheet as the phone's Menu, so every screen reaches everything (Get the app included).
  // The last four pages (extra) step back into the menu on medium screens, where the bar is short of room;
  // Menu is lit for those there, and for any page that has no name on the bar.
  // Bottom (phones): the five a phone needs most, with Menu lit for the pages that live in the menu.
  const TOP = [['hq', 'HQ', ['go', 'hq']], ['planner', 'Planner', ['go', 'planner']], ['canyon', 'Canyon Clash', null], ['members', 'Members', ['go', 'members']],
    ['events', 'Events', ['go', 'events'], 1], ['artwork', 'Artwork', ['go', 'artwork'], 1], ['resources', 'Resources', ['go', 'resources'], 1], ['community', 'Community', ['go', 'community'], 1]];
  // The Canyon button goes back to the team last opened, or with none yet, to the team that names the player
  // (the linked player, or the name this device last looked up).
  const canyonAct = o => ['canyon', o.canyonTeam === 1 || o.canyonTeam === 2 ? String(o.canyonTeam) : 'mine'];
  const cur = on => on ? ' aria-current="page"' : '';
  function topHtml(view, o = {}) {
    const top = TOP.find(([k]) => k === view), menuOn = !top ? cur(true) : top[3] ? ' data-extra-on' : '';
    return TOP.map(([k, t, a, extra]) => `<button${extra ? ' class="top-extra"' : ''} ${act(a || canyonAct(o))}${cur(view === k)}>${t}</button>`).join('')
      + `<button class="top-menu" data-menu="open" aria-haspopup="dialog"${menuOn}>${icon('menu')}<span>Menu</span></button>`;
  }
  const BOTTOM = [['hq', 'HQ', 'home'], ['planner', 'Planner', 'planner'], ['canyon', 'Canyon', 'map'], ['members', 'Members', 'members']];
  function bottomHtml(view, o = {}) {
    const inMenu = !BOTTOM.some(([k]) => k === view);
    return BOTTOM.map(([k, t, i]) => `<button ${act(k === 'canyon' ? canyonAct(o) : ['go', k])}${cur(view === k)}>${icon(i)}<span>${t}</span></button>`).join('')
      + `<button data-menu="open" aria-haspopup="dialog"${cur(inMenu)}>${icon('menu')}<span>Menu</span></button>`;
  }

  // The linked player's own parts of the HQ page (me-core.js keeps the link; headquarters.js gathers the numbers).
  // me: { uid, name, label, rank, hq, power, change: { text, up, down } | null, place, of, pic } with numbers already
  // formatted, or { uid, name, missing: true } when the player is in none of the latest reads.
  // pic: { src, kind: 'ch' | 'bd' } — the member's character art, else their badge — or null.
  // No box: the name and power sit on the page with the picture fading in behind them on the right.
  // A member with no art yet gets the first letter of their name in its place.
  function meCardHtml(me) {
    const pic = me.pic && me.pic.src
      ? `<img class="cg-me-pic cg-me-${me.pic.kind === 'bd' ? 'bd' : 'ch'}" src="${esc(me.pic.src)}" alt="" decoding="async">`
      : `<span class="cg-me-pic cg-me-letter" aria-hidden="true">${esc([...String(me.name || '?')][0].toUpperCase())}</span>`;
    const go = '<span class="cg-me-go">My Player →</span>';
    if (me.missing) return `<button class="cg-me" data-go="me">${pic}<span class="cg-me-text"><b class="cg-me-name" dir="auto">${esc(me.name)}</b><span class="cg-me-sub">Not in the latest member lists</span>${go}</span></button>`;
    const delta = me.change ? ` <small class="me-delta ${me.change.up ? 'me-up' : me.change.down ? 'me-down' : ''}">${esc(me.change.text)}</small>` : '';
    return `<button class="cg-me" data-go="me">${pic}<span class="cg-me-text"><b class="cg-me-name" dir="auto">${esc(me.name)}</b>`
      + `<span class="cg-me-power"><strong>${esc(me.power ?? '—')}</strong>${delta}</span>`
      + `<span class="cg-me-go">${me.place ? `#${esc(me.place)} of ${esc(me.of)} · ` : ''}My Player →</span></span></button>`;
  }
  // Canyon Clash on HQ: the header and the two team buttons, nothing more. Linked, the team whose plan names
  // the player is lit and marked as theirs; until that's known, or if neither names them, the last team
  // opened on this device is lit. c: null while the plans load, { error: true }, or { teams: [{ team }] }.
  // The section keeps its id when linked so the page can swap the loading version for the answer.
  function canyonHtml(c, last, linked) {
    const mine = c && c.teams ? c.teams.map(t => t.team) : [];
    const lit = t => mine.length ? mine.includes(t) : last === t;
    const btn = t => `<button class="cg-team${lit(t) ? ' last' : ''}" data-canyon="${t}">Team ${t}${mine.includes(t) ? ' · yours' : ' plan'}</button>`;
    return `<section class="cg-canyon"${linked ? ' id="cgCanyonMe"' : ''} aria-labelledby="cgCanyon"><div class="cg-canyon-head"><span class="cg-badge">${icon('map')}</span>`
      + `<div><h2 id="cgCanyon">Canyon Clash</h2><p>This week’s plan and your building</p></div></div>`
      + `<div class="cg-canyon-teams">${btn(1)}${btn(2)}</div></section>`;
  }
  const meCanyonHtml = (c, last) => canyonHtml(c, last, true);
  // Unlinked, the banner's place holds the box to link: type a name or paste the player ID, pick yourself,
  // then confirm. Once linked the page redraws with the banner here instead.
  // l: { query, hits: the results html (POWMeView.hitsHtml, so typing can redraw #meHits on its own),
  //      pick: { uid, name, label, rank, hq, power } with power formatted, or null }
  function linkBoxHtml(l = {}) {
    const hide = '<button class="link-button cg-hide" data-me="hidehome">Hide</button>';
    const head = (title, sub, extra) => `<div class="cg-link-head">${icon('me')}<div><h2 id="cgLink">${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div>${extra || ''}</div>`;
    const shell = body => `<section class="cg-link" aria-labelledby="cgLink">${body}</section>`;
    if (l.pick) {
      const p = l.pick, role = [p.label, Number.isInteger(p.rank) ? 'R' + p.rank : '', p.hq != null ? 'HQ ' + p.hq : '', p.power ? p.power + ' power' : ''].filter(Boolean).map(esc).join(' · ');
      return shell(head('Is this you?', '')
        + `<p class="cg-link-who"><b dir="auto">${esc(p.name)}</b><span>${role}</span></p>`
        + `<p class="cg-link-note">Player ID ${esc(p.uid)}. It should match the ID on your profile in the game.</p>`
        + '<div class="cg-link-row"><button class="btn primary" data-me="confirm">That’s me</button><button class="btn quiet" data-me="cancel">Not me</button></div>'
        + '<p class="cg-link-note">Saved on this device only. No password, and nothing is sent anywhere.</p>');
    }
    return shell(head('Make this page yours', 'Find your player to see your power, your Canyon team and your next upgrade here.', hide)
      + '<label class="sr-only" for="meFind">Your name in game, or your player ID</label>'
      + `<input id="meFind" class="cg-link-find" type="search" autocomplete="off" spellcheck="false" enterkeyhint="search" placeholder="Your name or player ID" value="${esc(l.query || '')}">`
      + `<div id="meHits">${l.hits || '<p class="small muted">Type at least 2 letters of your name, or paste your player ID.</p>'}</div>`);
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
  //      me: the linked player (see meCardHtml) or null, meCanyon, plan, link: the link box (see linkBoxHtml),
  //      linkHidden: the member hid the link box }
  // This week's rose and code lead for everyone. Linked, the player comes next and each part fills in with
  // them. Unlinked, it is the alliance's page, with the box to link, which can be hidden, where the player goes.
  const TOOLS = ['events', 'rankings', 'find', 'growth', 'warbook', 'artwork', 'videos', 'submit', 'cities'];
  // The war room: the pages added for SvS and the state, on the HQ page itself so nobody has to find them in
  // the menu. Each tile says in a few words what it is for. Join POW stays in the menu: 713 needs no
  // recruiting (Shawn, Jan 1 2027), so its tile gave way to the Player tracker.
  const WAR = [['svs', 'Capital and turrets'], ['attendance', 'Who showed up'], ['duelplan', 'Best day to spend'],
    ['state', 'Map and shields'], ['tracker', 'Hunt the watchlist'], ['text', 'For your signature']];
  function homeHtml(o = {}) {
    const me = o.me && o.me.uid ? o.me : null;
    const all = Object.fromEntries(places(o).map(p => [p.id, p]));
    all.find = me ? { label: 'My player', icon: 'me', act: ['go', 'me'] } : { label: 'Find my player', icon: 'find', act: ['menu', 'find'] };
    const meta = o.rosterMissing || `<p class="cg-meta"><span><b>${esc(o.members ?? '—')}</b> members</span><span><b>${esc(o.power ?? '—')}</b> power</span><span><b>${o.rank ? '#' + esc(o.rank) : '—'}</b> on server ${esc(o.server ?? '')}</span>${o.freshness ? `<small class="freshness">${esc(o.freshness)}</small>` : ''}</p>`;
    const team = o.canyonTeam;
    const art = o.artwork ? `${o.artwork.done} of ${o.artwork.of} drawn` : 'Characters and badges';
    const c = o.changes;
    const link = me || o.linkHidden ? '' : linkBoxHtml(o.link);
    const canyon = canyonHtml(me && !me.missing ? o.meCanyon || null : null, team, !!(me && !me.missing));
    const memberLine = me && me.place ? `You’re #${esc(me.place)} of ${esc(me.of)} by power` : `${o.members != null ? esc(o.members) + ' · ' : ''}stats and art`;
    return '<h1 class="sr-only">POW 713 Headquarters</h1><div id="powGifts" class="cg-live"></div>'
      + `${me ? meCardHtml(me) : link}${meta}<div id="powToday"></div>`
      + canyon
      + `<div class="cg-big"><button data-go="planner">${icon('planner')}<span><b>POW Planner</b><small>${esc(me ? planLine(o.plan) : 'Your upgrades')}</small></span></button>`
      + `<button data-hqtab="roster">${icon('members')}<span><b>Members</b><small>${memberLine}</small></span></button></div>`
      + `<div class="cg-tools-head"><h2>War room</h2><small>SvS, the state and recruiting</small></div>`
      + `<div class="cg-tools cg-war">${WAR.filter(([k]) => all[k]).map(([k, line]) => `<button ${act(all[k].act)}>${icon(all[k].icon)}<span>${esc(all[k].label)}</span><small>${esc(line)}</small></button>`).join('')}</div>`
      + `<div class="cg-tools-head"><h2>More tools</h2><small>One tap to any page</small></div>`
      + `<div class="cg-tools">${TOOLS.map(k => all[k]).map(p => `<button ${act(p.act)}>${icon(p.icon)}<span>${esc(p.id === 'warbook' ? 'Warbook' : p.label)}</span>${p.id === 'artwork' ? `<small>${esc(art)}</small>` : ''}</button>`).join('')}</div>`
      + `<p class="cg-change"><span>${c && c.since ? `Since ${esc(c.since)}: ${esc(c.joined)} joined · ${esc(c.left)} left` : 'Membership changes show after the next verified comparison.'}</span><button class="link-button" data-hqtab="history">Joined and left →</button></p>`;
  }

  window.POWHome = { icon, places, menuHtml, searchHtml, topHtml, bottomHtml, homeHtml, meCanyonHtml, linkBoxHtml, planLine, TOOLS, WAR };
})();

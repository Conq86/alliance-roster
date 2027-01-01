(async () => {
'use strict';
// POW 713 Alliance Headquarters: the five pages (HQ, Members, Artwork, Resources, Community), the
// planner, the Events calendar (events.js) and the Canyon Clash plans (canyon.js). The HQ page, the
// navigation and the menu sheet are drawn by hq-home.js. Every page and pop-up has its own address (hq-route.js), so Back steps back through
// what was opened and links can be shared. Each part loads its own data, so one file failing to
// load only affects the part of the site that uses it.

// Control Deck ring on the HQ POW Planner button (headquarters.css): turn only where the browser can animate
// the ring's angle, and pause while the tab is hidden, as the Deck's own app.js does.
const rootEl = document.documentElement;
if (window.CSS && typeof CSS.registerProperty === 'function') rootEl.classList.add('deck-ring-motion');
document.addEventListener('visibilitychange', () => rootEl.classList.toggle('deck-hidden', document.hidden));
const page = document.getElementById('page');
const dlg = document.getElementById('dialog'), db = document.getElementById('dialogBody');
const Route = window.POWRoute;

// ---------- small helpers ----------
const json = async p => { const r = await fetch(p, { cache: 'no-cache' }); if (!r.ok) throw Error('Could not load ' + p); return r.json(); };
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => typeof v === 'number' ? new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(v) : '—';
const full = v => typeof v === 'number' ? v.toLocaleString('en') : '—';
const when = v => v ? new Date(v).toLocaleString() : '';
// A reading's time with how old it is (fresh-core.js), for every number that comes from the daily game read.
const readAt = v => v ? when(v) + (window.POWFresh && POWFresh.ago(v, Date.now()) ? ' (' + POWFresh.ago(v, Date.now()) + ')' : '') : '';
const id = p => p.uid || p.slug;
const asset = p => './' + p;
// Small WebP copies of member artwork (thumbs/, made by tools/make_thumbs.py). Lists and grids use the copy
// when one exists and the original otherwise; the artwork pop-up and Full size always use the original.
let THUMBS = {};
const small = src => THUMBS[src] ? 'thumbs/' + src.replace(/\.[a-z0-9]+$/i, '.webp') : src;
const image = (src, alt, cls = '', lazy = true, original = false) => src ? `<img class="${cls}" src="${esc(asset(original ? src : small(src)))}" alt="${esc(alt)}" ${lazy ? 'loading="lazy"' : ''} decoding="async">` : '';
const btn = (text, action, value = '', cls = 'btn') => `<button class="${cls}" data-${action}="${esc(value)}">${text}</button>`;
const badge = p => p.bd ? image(p.bd, '', 'badge') : `<span class="badge empty-badge" aria-hidden="true">${esc(p.name.slice(0, 1))}</span>`;
const unavailable = what => `<section class="panel load-error" role="status"><h3>${esc(what)} could not load right now.</h3><p>The rest of the site still works. Check your connection and try again.</p><button class="btn" data-retry>Try again</button></section>`;

// ---------- data ----------
// Every alliance comes from data/alliances.json (written by the collector); the first is the main one.
const index = await AllianceDirectory.alliances(), MAIN = index[0];
function makeCtx(a, d, r, g, log) {
  const roster = r.roster.data || {}, status = r.status.data || {};
  const people = d.people.map(p => ({ uid: p.uid, slug: p.slug, name: p.name, artName: p.artName, alias: p.aliasNames, status: p.status,
    ch: p.character && p.character.src, bd: p.badge && p.badge.src, renamed: p.renamed, search: p.search, ctx: a.key,
    m: p.member ? { r: p.member.allianceRank, p: p.member.power, k: p.member.kills, hq: p.member.hq } : null }));
  const at = roster.collectedAt ? readAt(roster.collectedAt) : 'Unavailable';
  return { a, dir: d, roster, status, growth: g, membership: log, published: !!r.roster.data, P: people, live: people.filter(p => p.status === 'current'),
    C: d.counts || { members: 0, characters: 0, badges: 0, both: 0, characterPct: 0, badgePct: 0 },
    freshness: d.membership === 'live' ? 'Daily snapshot · ' + at : r.roster.data ? 'Roster outdated · last snapshot: ' + at : 'Not read from the game yet' };
}
async function loadCtx(a) {
  try {
    const [d, r] = await Promise.all([AllianceDirectory.get(a.key), AllianceDirectory.raw(a.key)]);
    if (!d || !Array.isArray(d.people)) return null;
    const [g, log] = r.roster.data ? await Promise.all([json(a.dir + '/growth.json').catch(() => ({ days: [] })),
      json(a.dir + '/membership.json').catch(() => null)]) : [{ days: [] }, null];
    return makeCtx(a, d, r, g, log);
  } catch (e) { console.error(e); return null; }
}
// The extra files load alongside the member lists; a missing one leaves only its own part out.
const soft = (p, fallback) => json(p).catch(e => { console.error(e); return fallback; });
const [ctxList, rankingDoc, territoryDoc, heroNamesDoc, guides, media, fanart, thumbDoc, coverDoc, cityNamesDoc] = await Promise.all([
  Promise.all(index.map(loadCtx)).then(l => l.filter(Boolean)),
  soft('data/rankings/latest.json', { boards: {} }), soft('data/territory/server713.json', null), soft('data/hero-names.json', null),
  soft('guides.json', null), soft('media.json', null), soft('fanart.json', null), soft('thumbs/manifest.json', {}), soft('thumbs/videos/index.json', []), soft('data/territory/city-names.json', null)]);
THUMBS = thumbDoc && typeof thumbDoc === 'object' ? thumbDoc : {};
const COVERS = new Set(Array.isArray(coverDoc) ? coverDoc : []);
const CTX = Object.fromEntries(ctxList.map(c => [c.a.key, c]));
const M = CTX[MAIN.key] || null;
const heroNames = heroNamesDoc?.heroes || {};
const powerBoard = rankingDoc.boards?.['server713-power'], powerRows = powerBoard?.data?.serverRanking || [];
// The leaderboards the daily read saves for each server: [key, label, field, players or alliances].
const BOARDS = [['power', 'Power', 'power', 'player'], ['kills', 'Kills', 'armyKill', 'player'], ['hq', 'HQ level', 'level', 'player'],
  ['hero-power', 'Hero power', 'power', 'player'], ['strongest-hero', 'Strongest hero', 'power', 'player'],
  ['alliance-power', 'Alliance power', 'fightpower', 'alliance'], ['alliance-kills', 'Alliance kills', 'armyKill', 'alliance']];
const boardOf = (server, key) => { const b = rankingDoc.boards?.[`server${server}-${key}`], d = b?.data; return d && d.server === server ? { at: b.receivedAt, coverage: d.coverage, rows: d.serverRanking || d.alliances || [], failed: !!rankingDoc.errors?.[`server${server}-${key}`] } : null; };
const day = v => v ? new Date(v).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v));

// ---------- state and the address bar ----------
const names = { hq: 'Headquarters', me: 'My Player', events: 'Events', svs: 'SvS plan', attendance: 'Participation', recruit: 'Join POW', state: 'State 713', tracker: 'Player tracker', text: 'Coloured text', duelplan: 'Duel planner', members: 'Members', artwork: 'Artwork', resources: 'Resources', community: 'Community' };
const Home = window.POWHome;
const tabNames = { roster: 'Members', rankings: 'Rankings', growth: 'Growth', history: 'History', cities: 'Cities' };
const slugOf = a => a.label.toLowerCase().replace(/[^a-z0-9]/g, '');
const routeOpts = { main: MAIN.key, alliances: Object.fromEntries(index.map(a => [a.key, true])),
  shortNames: Object.fromEntries(index.filter(a => a.key !== MAIN.key).flatMap(a => [[a.key, a.key], [slugOf(a), a.key]])) };
const state = { view: 'hq', alliance: MAIN.key, tab: 'roster', query: '', sort: 'power', role: 'all', art: 'ch', filter: 'completed',
  artQuery: '', display: 'grid', showIndex: 0, community: 'videos', creator: '', board: 'power', canyonTeam: null, canyonEdit: false, svsEdit: false, ptEvent: '', ptEdit: false, trackerId: null,
  meQuery: '', mePick: null, meChanging: false, meCopied: false };
// The pop-up on screen: { kind: 'member', key } | { kind: 'compare', key, other } | { kind: 'art', key, t } | { kind: 'page', season, i }
let open = null;
let quietCloses = 0; // closes made by the page itself, which must not step Back
const cur = () => CTX[state.alliance] || M;

function routeNow() {
  const r = { view: state.view, alliance: state.alliance, tab: state.tab, board: state.board, community: state.community, art: state.art,
    team: state.canyonTeam, edit: state.view === 'svs' ? state.svsEdit : state.view === 'attendance' ? state.ptEdit : state.canyonEdit, event: state.ptEvent,
    find: state.view === 'tracker' ? state.trackerId : null };
  if (open?.kind === 'compare') { r.player = open.key; r.compare = open.other; return r; }
  const p = open && (open.kind === 'member' || open.kind === 'art') ? person(open.key) : null;
  if (open?.kind === 'member' && p) { if (p.uid) r.player = p.uid; else if (p.slug) { r.artwork = p.slug; r.art = p.ch ? 'ch' : 'bd'; } }
  else if (open?.kind === 'art' && p) { if (p.slug) { r.artwork = p.slug; r.art = open.t; } else if (p.uid) r.player = p.uid; }
  else if (open?.kind === 'page') { r.season = open.season; r.page = open.i + 1; }
  return r;
}
function title() {
  if (open?.kind === 'member' || open?.kind === 'art') { const p = person(open.key); if (p) return p.name + ' | POW 713'; }
  if (open?.kind === 'page') return 'Warbook page ' + (open.i + 1) + ' | POW 713';
  if (open?.kind === 'compare') { const a = person(open.key), b = person(open.other); if (a && b) return a.name + ' vs ' + b.name + ' | POW 713'; }
  if (state.view === 'planner') return 'POW Planner | POW 713';
  if (state.view === 'me') { const me = Me && Me.get(); return (me ? me.name : 'My Player') + ' | POW 713'; }
  if (state.view === 'events') return 'Events and server time | POW 713';
  if (state.view === 'attendance') return 'Participation' + (state.ptEvent && state.ptEvent !== 'new' ? ' · ' + state.ptEvent : '') + ' | POW 713';
  if (state.view === 'svs') return 'SvS plan' + (state.svsEdit ? ' editor' : '') + ' | POW 713';
  if (state.view === 'canyon') return `Canyon Clash${state.canyonTeam ? ' Team ' + state.canyonTeam : ''}${state.canyonEdit ? ' editor' : ''} | POW 713`;
  if (state.view === 'members') return (state.alliance !== MAIN.key ? cur().a.label + ' ' : '') + tabNames[state.tab] + ' | POW 713';
  return names[state.view] + ' | POW 713';
}
// push: a new step that Back returns from. replace: the same step, updated.
function writeUrl(mode, extra = {}) {
  const url = Route.build(routeNow(), routeOpts);
  const data = { pow: 1, dialog: !!open, ...extra };
  if (mode === 'push') { history.replaceState({ ...(history.state || {}), y: window.scrollY }, '', location.href); history.pushState(data, '', url); }
  else history.replaceState({ ...(history.state || {}), ...data }, '', url);
  document.title = title();
}

// ---------- navigation ----------
function appInstalled() { return !!(window.POWApp && window.POWApp.installed()); }
// The top bar (wide screens) names every main page; the phone's bottom bar holds HQ, Planner, Canyon,
// Members and Menu. Both come from hq-home.js; the menu sheet holds everything else.
function homeOpts() {
  return { installed: appInstalled(), canyonTeam: state.canyonTeam,
    sisters: ctxList.filter(c => c.a.key !== MAIN.key).map(c => ({ key: c.a.key, label: c.a.label, tag: c.a.tag })) };
}
function nav() {
  const o = homeOpts();
  document.querySelector('.desktop-nav').innerHTML = Home.topHtml(state.view, o);
  document.querySelector('.bottom-nav').innerHTML = Home.bottomHtml(state.view, o);
  document.getElementById('mobileTitle').textContent = state.view === 'planner' ? 'Planner' : state.view === 'canyon' ? 'Canyon Clash' : names[state.view];
}

// ---------- the menu sheet ("Everything POW") ----------
// Opening it adds a step to Back, so a phone's Back button closes it. Choosing something in it closes
// the sheet, takes that step off again, and only then acts, so Back history stays as if it was never open.
const sheet = document.getElementById('menuSheet'), sheetBody = document.getElementById('menuBody'), sheetSearch = document.getElementById('menuSearch');
let menuBacks = 0, afterMenu = null;
function menuPlayers() { return M ? M.live.map(p => ({ id: id(p), name: p.name, search: p.search, power: num(p.m?.p) })) : []; }
function fillMenu() { sheetBody.innerHTML = Home.searchHtml(sheetSearch.value, menuPlayers(), homeOpts()); }
function openMenu(find) {
  if (sheet.open) { if (find) sheetSearch.focus(); return; }
  dropDialog();
  sheetSearch.value = '';
  fillMenu();
  sheet.showModal();
  history.pushState({ ...(history.state || {}), menu: true }, '', location.href);
  if (find) sheetSearch.focus(); else sheet.querySelector('[data-menuclose]').focus();
}
// Close the sheet, then run then() once its Back step is gone.
function leaveMenu(then) {
  afterMenu = then || null;
  if (sheet.open) sheet.close(); else if (afterMenu) { afterMenu = null; then(); }
}
sheet.addEventListener('close', () => {
  if (history.state?.menu) { menuBacks++; history.back(); }
  else if (afterMenu) { const f = afterMenu; afterMenu = null; f(); }
});
sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
sheetSearch.addEventListener('input', fillMenu);
document.getElementById('menuFind').addEventListener('submit', e => {
  e.preventDefault();
  const q = sheetSearch.value.trim();
  if (q) leaveMenu(() => go('members', { query: q, tab: 'roster', alliance: MAIN.key, role: 'all' }));
});
function dropDialog() { if (dlg.open) { quietCloses++; dlg.close(); } open = null; }
function go(v, changes = {}) {
  dropDialog();
  AllianceSubmit.hide(); page.hidden = false;
  Object.assign(state, { meCopied: false }, changes, { view: v });
  writeUrl('push');
  nav(); render(); window.scrollTo(0, 0);
}

// ---------- pages ----------
function head(k, t, sub) { return `<div class="eyebrow">${k}</div><h1 class="heading">${t}</h1><p class="subhead">${sub}</p>`; }
function appPanel() { return appInstalled() ? '' : `<section class="panel app-panel"><div><div class="eyebrow">POW 713 app · Free</div><h3>Keep your planner progress safe.</h3><p>Install POW 713 on your phone or computer. It opens like a normal app, and your planner progress stays put. Progress saved in a browser can be cleared by the browser, or lost in links opened inside other apps.</p></div><button class="btn primary" data-appinstall>Get the app</button></section>`; }
function plannerPanel() { return `<section class="planner-launch panel"><div class="eyebrow">Made for POW · Upgrade planner</div><h2>Your next move, planned.</h2><p>Save your progress, set upgrade targets and see the resources you need. Research, buildings and vehicles, right here.</p>${btn('Open POW Planner →', 'go', 'planner', 'btn primary')}</section>`; }
// The newest season that has a warbook.
const book = () => { const s = (guides?.seasons || []).filter(s => s.book?.pages?.length); return s.length ? s[s.length - 1] : null; };

// HQ: the alliance line, then what members check most, live at the top (rose, newest code, today),
// then Canyon Clash, the planner and members, and one tap to every other page. hq-home.js draws it.
function hq() {
  const o = { ...homeOpts(), server: MAIN.server, ...homeMe() };
  if (!M || !M.published) return Home.homeHtml({ ...o, rosterMissing: unavailable('The member list') });
  const alliance = M.roster.alliance || {}, changes = M.roster.changes || {};
  // The member count comes from the roster itself; artwork counts only once the directory has joined the two.
  const joined = M.dir.membership !== 'unavailable', members = joined ? M.C.members : (M.roster.members || []).length;
  return Home.homeHtml({ ...o, members, power: num(alliance.power), rank: alliance.serverRank, server: M.a.server, freshness: M.freshness,
    artwork: joined ? { done: M.C.characters, of: M.C.members } : null,
    changes: changes.since ? { since: day(changes.since), joined: (changes.joined || []).length, left: (changes.left || []).length } : null });
}

// Members: the list comes first; rankings and cities have their own tabs.
function artCell(p) {
  if (!CTX[p.ctx].a.artwork && !p.ch && !p.bd) return '<span class="missing">Character and badge coming later</span>';
  return `${p.ch ? btn('Character ↗', 'openart', id(p) + '|ch', '') : '<span class="missing">Character needed</span>'}${p.bd ? btn('Badge ↗', 'openart', id(p) + '|bd', '') : '<span class="missing">Badge needed</span>'}`;
}
function memberRows() {
  const x = cur(), C = x.C, q = state.query.toLowerCase();
  const mine = Me && Me.get() ? Me.get().uid : null;   // the linked player's row is marked "You"
  const rows = x.live.filter(p => (p.search + ' ' + p.name).toLowerCase().includes(q) && (state.role === 'all' || (state.role === 'lead' ? p.m.r >= 4 : String(p.m.r) === state.role)));
  rows.sort((a, b) => state.sort === 'name' ? a.name.localeCompare(b.name) : state.sort === 'rank' ? (b.m.r - a.m.r || b.m.p - a.m.p) : b.m.p - a.m.p);
  return `<div class="info-line">${rows.length} of ${C.members} ${esc(x.a.label)} members · ${esc(x.freshness)} · not real-time presence <button class="btn small-btn" data-csv="${esc(x.a.key)}">Download spreadsheet (CSV)</button></div><div class="member-head" aria-hidden="true"><span>Member</span><div class="metrics"><span>Power</span><span>Kills</span><span>HQ</span></div><span>Artwork</span></div><div class="member-list">${rows.map(p => `<article class="member-row${p.uid === mine ? ' me-row' : ''}"><button class="who" data-member="${esc(id(p))}">${badge(p)}<span class="identity"><b>${esc(p.name)}</b><small>${p.uid === mine ? '<span class="you-tag">You</span> View your details' : 'View member details'}</small></span><span class="role" data-rank="${p.m.r}">R${p.m.r}</span></button><div class="metrics"><div class="metric"><strong>${num(p.m.p)}</strong><label>Power</label></div><div class="metric"><strong>${num(p.m.k)}</strong><label>Kills</label></div><div class="metric"><strong>${p.m.hq ?? '—'}</strong><label>HQ</label></div></div><div class="art-actions">${artCell(p)}</div></article>`).join('') || '<div class="empty">No member matches this search.</div>'}</div>`;
}
function allianceSwitch() { return index.length > 1 ? `<div class="alliance-switch segmented" role="group" aria-label="Choose an alliance">${index.map(a => `<button data-alliance="${esc(a.key)}" aria-pressed="${state.alliance === a.key}">${esc(a.label)}</button>`).join('')}</div>` : ''; }
function tabSwitch() { return `<div class="sub-tabs segmented" role="group" aria-label="Members sections">${Object.entries(tabNames).map(([k, t]) => `<button data-tab="${k}" aria-pressed="${state.tab === k}">${t}</button>`).join('')}</div>`; }
function boardRows(tag) { return tag ? powerRows.filter(x => x.abbr === tag) : []; }
function pendingMembers(x) {
  const seen = boardRows(x.a.tag), failed = x.status && x.status.result === 'failed';
  return `<section class="panel"><h3>${failed ? 'The first read did not finish' : 'Waiting for the first read'}</h3><p>${esc(x.a.label)}’s member list is read from the game once a day, the same way as POW’s. It appears here after the next daily read.</p>${failed ? `<p class="small muted">Last try ${esc(when(x.status.lastAttemptAt))}: it did not finish, so nothing is shown yet.</p>` : ''}</section>${seen.length ? `<div class="section-head"><h2>On the server ${esc(x.a.server)} power board</h2></div><div class="info-line">${seen.length} ${esc(x.a.tag)} player${seen.length === 1 ? '' : 's'} in the top 150${powerBoard ? ' · read ' + esc(when(powerBoard.receivedAt)) : ''}</div><ul class="board-list">${seen.map(r => `<li><span>#${r.rank} · ${esc(r.name)}</span><b>${num(r.power)}</b></li>`).join('')}</ul>` : ''}`;
}
function rankingsTab(x) {
  const server = x.a.server, have = BOARDS.filter(([k]) => boardOf(server, k));
  if (!have.length) return '<section class="panel"><h3>No leaderboard yet</h3><p>Server leaderboards appear after the next daily read.</p></section>';
  const pick = have.find(([k]) => k === state.board) || have[0], [key, label, field, kind] = pick, b = boardOf(server, key);
  const al = x.roster.alliance || {}, mine = r => kind === 'alliance' ? (al.id ? r.uid === al.id : r.abbr === x.a.tag) : r.abbr === x.a.tag;
  const ours = b.rows.filter(mine), value = r => key === 'hq' ? 'HQ ' + r[field] : num(r[field]);
  const summary = kind === 'alliance' ? (ours.length ? `${esc(x.a.label)} is #${ours[0].rank} of the ${b.rows.length} listed.` : `${esc(x.a.label)} is not in the ${b.rows.length} listed.`)
    : ours.length ? `${ours.length} ${esc(x.a.label)} player${ours.length === 1 ? '' : 's'} in the top ${b.rows.length}, best #${ours[0].rank}.` : `No ${esc(x.a.label)} player in the top ${b.rows.length}.`;
  const picker = `<div class="chips board-picker" role="group" aria-label="Choose a leaderboard">${have.map(([k, t]) => `<button class="chip" data-board="${k}" aria-pressed="${k === key}">${t}</button>`).join('')}</div>`;
  const rows = b.rows.map(r => {
    const p = kind === 'player' && r.uid && person(String(r.uid));
    const sub = kind === 'alliance' ? `${esc(r.abbr || '')}${r.members ? ' · ' + r.members + ' members' : ''}` : esc(r.abbr || '') + (r.heroId ? ' · ' + esc(heroNames[String(r.heroId)] || 'Hero ' + r.heroId) : '');
    const inner = `<span class="rank">#${r.rank}</span><span class="who-name" dir="auto">${esc(r.name)}<small>${sub}</small></span><b>${value(r)}</b>`;
    return `<li class="${mine(r) ? 'this' : ''}">${p ? `<button data-member="${esc(id(p))}">${inner}</button>` : `<div>${inner}</div>`}</li>`;
  }).join('');
  return picker + `<section class="panel"><h3>Server ${esc(server)} · ${esc(label)}</h3><p>${summary}</p><p class="small muted">Top ${b.rows.length} ${kind === 'alliance' ? 'alliances' : 'players'} as the game lists them, read ${esc(readAt(b.at))}${b.failed ? ' (the latest read failed, so this is the one before)' : ''}. ${kind === 'player' ? 'Tap a member for their details.' : ''}</p></section><ol class="board">${rows}</ol>`;
}
// Growth: power over the saved days, and who gained or dropped most. Read from growth.json, which the
// collector rebuilds from its daily snapshots. Nothing is guessed from a single reading.
function sparkline(values, label) {
  const w = 320, h = 72, min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const pts = values.map((v, i) => [values.length === 1 ? w / 2 : i * w / (values.length - 1), h - 6 - (v - min) / span * (h - 12)]);
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="${esc(label)}"><polyline points="${pts.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="currentColor" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>`;
}
function growthWindow(x) {
  const days = (x.growth.days || []).filter(d => d && d.collectedAt && Array.isArray(d.members));
  if (days.length < 2) return { days, base: null, last: days.at(-1) || null };
  const last = days.at(-1), weekAgo = Date.parse(last.collectedAt) - 7 * 864e5;
  // A week back when the days reach that far; otherwise the first saved day.
  const base = days.slice(0, -1).reverse().find(d => Date.parse(d.collectedAt) <= weekAgo + 6 * 36e5) || days[0];
  return { days, base, last };
}
function growthTab(x) {
  const { days, base, last } = growthWindow(x);
  if (!base) return `<section class="panel"><h3>Growth starts after the second read</h3><p>${last ? `The first daily read was saved ${esc(when(last.collectedAt))}. ` : ''}Each daily read adds a day, and changes appear once there are two to compare.</p></section>`;
  const span = Math.round((Date.parse(last.collectedAt) - Date.parse(base.collectedAt)) / 864e5);
  const since = `since ${day(base.collectedAt)} (${span} day${span === 1 ? '' : 's'})`;
  const before = new Map(base.members.map(m => [m.uid, m])), moved = [];
  for (const m of last.members) { const o = before.get(m.uid); if (o && Number.isFinite(m.power) && Number.isFinite(o.power)) moved.push({ uid: m.uid, d: m.power - o.power, pct: o.power ? (m.power - o.power) / o.power : 0 }); }
  moved.sort((a, b) => b.d - a.d);
  const row = (r, i) => { const p = person(r.uid); return `<li><${p ? `button data-member="${esc(r.uid)}"` : 'div'}><span class="rank">${i + 1}</span><span class="who-name" dir="auto">${esc(p ? p.name : r.uid)}<small>${(r.pct * 100).toFixed(1)}%</small></span><b class="${r.d < 0 ? 'down' : 'up'}">${signed(r.d)}</b></${p ? 'button' : 'div'}></li>`; };
  const gainers = moved.filter(r => r.d > 0).slice(0, 10), drops = moved.filter(r => r.d < 0).reverse().slice(0, 5);
  const powers = days.map(d => d.alliancePower).filter(Number.isFinite);
  const total = Number.isFinite(last.alliancePower) && Number.isFinite(base.alliancePower) ? last.alliancePower - base.alliancePower : null;
  return `<section class="panel"><h3>${esc(x.a.label)} power ${since}</h3><div class="detail-grid"><div><b>${num(last.alliancePower)}</b><span>Alliance power</span></div><div><b class="${total < 0 ? 'down' : 'up'}">${total === null ? '—' : signed(total)}</b><span>Change</span></div><div><b>${days.length}</b><span>Days saved</span></div></div>${powers.length >= 3 ? sparkline(powers, 'Alliance power by day') : '<p class="small muted">A chart appears once three days are saved.</p>'}<p class="small muted">Compared with the read of ${esc(when(base.collectedAt))}; latest ${esc(when(last.collectedAt))}. Members who joined since then are left out of the lists below.</p></section>`
    + `<div class="section-head"><h2>Top gainers</h2></div>${gainers.length ? `<ol class="board">${gainers.map(row).join('')}</ol>` : '<p class="small muted">No member gained power over these days.</p>'}`
    + `<div class="section-head"><h2>Biggest drops</h2></div>${drops.length ? `<ol class="board">${drops.map(row).join('')}</ol><p class="small muted">Power drops when troops are lost in battle, so a drop can mean a member fought, not that they stopped playing.</p>` : '<p class="small muted">No member lost power over these days.</p>'}`;
}
// History: who joined, left or changed name (membership.json, rebuilt by the collector from its daily
// reads), and the newest members by the join date the game itself records.
function historyTab(x) {
  const log = x.membership, events = (log && Array.isArray(log.events) ? log.events : []).slice().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const name = uid => { const p = person(uid); return p ? p.name : null; };
  const line = e => {
    const who = e.type === 'renamed' ? `${esc(e.from)} → ${esc(e.to)}` : esc(e.name || name(e.uid) || e.uid);
    const what = e.type === 'joined' ? `Joined${e.joinedAt ? ' ' + esc(when(e.joinedAt)) : ''}` : e.type === 'left' ? `Left between ${esc(day(e.after))} and ${esc(day(e.at))}${Number.isFinite(e.power) ? ' · ' + num(e.power) + ' power' : ''}` : `New name, seen ${esc(day(e.at))}`;
    const link = e.type !== 'left' && person(e.uid);
    const inner = `<span class="tag ${esc(e.type)}">${e.type === 'joined' ? 'Joined' : e.type === 'left' ? 'Left' : 'Renamed'}</span><span class="who-name" dir="auto">${who}<small>${what}</small></span>`;
    return `<li>${link ? `<button data-member="${esc(e.uid)}">${inner}</button>` : `<div>${inner}</div>`}</li>`;
  };
  const reads = log && Number.isInteger(log.reads) ? log.reads : 0;
  const head2 = reads < 2 ? `<p>Changes are listed from the second daily read on.${log?.from ? ` The first was saved ${esc(when(log.from))}.` : ''}</p>`
    : events.length ? `<p>${events.length} change${events.length === 1 ? '' : 's'} across ${reads} daily reads, ${esc(day(log.from))} to ${esc(day(log.to))}.</p>` : `<p>No one joined, left or changed name across ${reads} daily reads, ${esc(day(log.from))} to ${esc(day(log.to))}.</p>`;
  const newest = x.live.map(p => ({ p, row: (x.roster.members || []).find(m => m.uid === p.uid) })).filter(r => r.row && r.row.joinedAt).sort((a, b) => Date.parse(b.row.joinedAt) - Date.parse(a.row.joinedAt)).slice(0, 10);
  const ago = t => { const n = Math.floor((Date.parse(x.roster.collectedAt) - Date.parse(t)) / 864e5); return n < 1 ? 'today' : n === 1 ? '1 day before the read' : n + ' days before the read'; };
  return `<section class="panel"><h3>Joined, left and renamed</h3>${head2}</section>${events.length ? `<ol class="board events">${events.slice(0, 100).map(line).join('')}</ol>` : ''}`
    + (newest.length ? `<div class="section-head"><h2>Newest members</h2></div><p class="small muted">By the join date the game records for each current member.</p><ol class="board">${newest.map(({ p, row }, i) => `<li><button data-member="${esc(id(p))}"><span class="rank">${i + 1}</span><span class="who-name" dir="auto">${esc(p.name)}<small>R${p.m.r} · ${num(p.m.p)} power</small></span><b>${esc(day(row.joinedAt))}<small>${esc(ago(row.joinedAt))}</small></b></button></li>`).join('')}</ol>` : '');
}
// A city's name: the one set in the game, else the one POW leaders keep in data/territory/city-names.json,
// else its number. The game leaves many cities unnamed.
function cityName(c) {
  const own = (c.name || '').trim();
  if (own) return { text: own, note: '' };
  const kept = cityNamesDoc && cityNamesDoc.server === territoryDoc?.server && cityNamesDoc.names ? cityNamesDoc.names[String(c.cityId)] : null;
  if (typeof kept === 'string' && kept.trim()) return { text: kept.trim(), note: 'POW name' };
  return { text: 'Unnamed city', note: 'No. ' + c.cityId };
}
function citiesTab(x) {
  const t = POWTracker.territory(territoryDoc, x.roster.alliance || {});
  if (!t) return '<section class="panel"><h3>No city report yet</h3><p>Alliance cities appear after the next daily read.</p></section>';
  const ours = t.cities.slice().sort((a, b) => a.cityId - b.cityId);
  const holders = {};
  territoryDoc.cities.forEach(c => { if (!c.allianceId) return; const h = holders[c.allianceId] || (holders[c.allianceId] = { tag: c.tag || '', name: c.allianceName || '', n: 0 }); h.n++; });
  const board = Object.entries(holders).sort((a, b) => b[1].n - a[1].n || a[1].tag.localeCompare(b[1].tag));
  const rank = board.findIndex(([k]) => k === x.roster.alliance.id) + 1;
  return `<section class="panel"><h3>${esc(x.a.label)} holds ${ours.length} ${ours.length === 1 ? 'city' : 'cities'}</h3><p>${rank ? `#${rank} of ${board.length} alliances holding cities on server ${esc(territoryDoc.server)} · ` : ''}read ${esc(readAt(t.at))}</p><ul class="city-list">${ours.map(c => { const n = cityName(c); return `<li><span dir="auto">${esc(n.text)}</span>${n.note ? `<small>${esc(n.note)}</small>` : ''}</li>`; }).join('') || '<li>None reported.</li>'}</ul></section>`
    + `<section class="panel"><h3>City holders on server ${esc(territoryDoc.server)}</h3><p>${territoryDoc.cities.length} cities held in the latest read.</p><ol class="board">${board.slice(0, 15).map(([k, h], i) => `<li class="${k === x.roster.alliance.id ? 'this' : ''}"><div><span class="rank">#${i + 1}</span><span class="who-name" dir="auto">${esc(h.name || h.tag)}<small>${esc(h.tag)}</small></span><b>${h.n} ${h.n === 1 ? 'city' : 'cities'}</b></div></li>`).join('')}</ol></section>`;
}
function members() {
  const x = cur();
  if (!x) return unavailable('The member list');
  const C = x.C, main = x.a.key === MAIN.key;
  if (!x.published) return head('Sister alliance · server ' + esc(x.a.server), esc(x.a.label) + '.', 'Find a player, see their stats.') + allianceSwitch() + pendingMembers(x);
  const top = head(main ? 'The alliance' : 'Sister alliance · server ' + esc(x.a.server), main ? 'Our people.' : esc(x.a.label) + '.', `${C.members} members. Find a player, see their stats${main ? ', open their artwork' : ''}.`) + allianceSwitch() + tabSwitch();
  if (state.tab === 'rankings') return top + rankingsTab(x);
  if (state.tab === 'growth') return top + growthTab(x);
  if (state.tab === 'history') return top + historyTab(x);
  if (state.tab === 'cities') return top + citiesTab(x);
  return top + `<div class="search-row"><input id="memberSearch" type="search" aria-label="Search ${esc(x.a.label)} members" placeholder="Name or previous artwork name…" value="${esc(state.query)}"><select id="memberSort" aria-label="Sort members"><option value="power">Power ↓</option><option value="name">Name A–Z</option><option value="rank">Rank ↓</option></select></div><div class="filters">${[['all', 'Everyone'], ['lead', 'Leadership'], ['3', 'R3'], ['2', 'R2'], ['1', 'R1']].map(([v, t]) => `<button class="chip" data-role="${v}" aria-pressed="${state.role === v}">${t}</button>`).join('')}</div><div id="memberResults">${memberRows()}</div>`;
}

// Artwork belongs to the main alliance.
const allPeople = () => M ? M.P : [];
function artList() {
  return allPeople().filter(p => { const a = p[state.art]; return (state.filter === 'current' ? p.status === 'current' : state.filter === 'completed' ? p.status === 'current' && a : state.filter === 'needed' ? p.status === 'current' && !a : state.filter === 'both-missing' ? p.status === 'current' && !p.ch && !p.bd : p.status === state.filter && a) && (p.search + ' ' + p.name).toLowerCase().includes(state.artQuery.toLowerCase()); }).sort((a, b) => a.name.localeCompare(b.name));
}
function artCard(p) {
  return p[state.art] ? `<button class="art-card ${state.art === 'bd' ? 'badge-card' : ''}" data-artdetail="${esc(id(p))}|${state.art}"><div class="picture">${image(p[state.art], p.name + ' ' + (state.art === 'bd' ? 'badge' : 'character'))}</div><b>${esc(p.name)}</b><small>${p.status === 'current' ? esc((CTX[p.ctx] || M).a.label) + ' member' : p.status === 'former' ? 'Former member' : 'Unmatched artwork'} · view artwork ↗</small></button>`
    : `<article class="needed-card"><button data-member="${esc(id(p))}">${esc(p.name)}<small>${state.art === 'ch' ? 'Character' : 'Badge'} still needed →</small></button></article>`;
}
function artResults() {
  const list = artList();
  if (!list.length) return '<div class="empty"><strong>No artwork in this filter.</strong>All saved artwork is kept when membership changes.</div>';
  if (state.display === 'showcase') { state.showIndex = Math.min(state.showIndex, list.length - 1); return `<div class="showcase">${artCard(list[state.showIndex])}<div class="showcase-controls">${btn('← Previous', 'step', '-1', 'btn quiet')}<span class="small muted">${state.showIndex + 1} / ${list.length}</span>${btn('Next →', 'step', '1', 'btn quiet')}</div></div>`; }
  return `<div class="art-grid">${list.map(artCard).join('')}</div>`;
}
function artwork() {
  if (!M) return unavailable('Artwork');
  const C = M.C;
  return head('Our identity', 'Made for POW.', 'Member-created artwork. Always connected to the current player name.') + `<div class="art-controls"><div class="segmented">${[['ch', 'Characters'], ['bd', 'Badges']].map(([k, t]) => `<button data-arttype="${k}" aria-pressed="${state.art === k}">${t}</button>`).join('')}</div><select id="artDisplay" aria-label="Gallery layout"><option value="grid">Gallery grid</option><option value="showcase">Single showcase</option></select></div><div class="art-summary"><div><strong>${C.characters}<span class="muted"> / ${C.members}</span></strong><small>CHARACTERS · ${C.characterPct}%</small></div><div><strong>${C.badges}<span class="muted"> / ${C.members}</span></strong><small>BADGES · ${C.badgePct}%</small></div><div><strong>${C.both}</strong><small>HAVE BOTH</small></div></div><input id="artSearch" type="search" aria-label="Search artwork" placeholder="Find your character or badge…" value="${esc(state.artQuery)}"><div class="filters">${[['completed', 'Completed'], ['needed', 'Still needed'], ['current', 'All members'], ['both-missing', 'Missing both'], ['former', 'Former'], ['unmatched', 'Unmatched']].map(([k, t]) => `<button class="chip" data-filter="${k}" aria-pressed="${state.filter === k}">${t}</button>`).join('')}</div><div id="artResults">${artResults()}</div>`;
}

// Resources: built from guides.json, newest season first. Nothing about a season is hard-coded here.
function chapterButton(s, i) { const p = s.book.pages[i]; return `<button class="chapter" data-guide="${esc(s.id)}|${i}"><span class="num">${String(i + 1).padStart(2, '0')}</span><span><b>${esc(p.title)}</b><small>${esc(p.chapter)}</small></span></button>`; }
function seasonBlock(s) {
  const b = s.book, pages = b?.pages || [];
  let html = `<section class="season" id="season-${esc(s.id)}">`;
  if (pages.length) {
    const picks = (b.highlights || []).filter(i => Number.isInteger(i) && pages[i]);
    const pdf = b.pdf && POWGuides.fileSrc(b.pdf);
    html += `<section class="resource-hero"><div><div class="eyebrow">${esc(s.label)}${s.title ? ' · ' + esc(s.title) : ''}</div><h2>The POW<br>Warbook.</h2><p>${pages.length} illustrated pages.<br>Find the chapter you need.</p>${btn('Start reading →', 'guide', s.id + '|0', 'btn primary')}</div>${image(pages[0].thumb, s.label + ' warbook cover')}</section>`
      + `<div class="section-head"><h2>${picks.length ? 'Jump to a chapter' : 'All pages'}</h2>${pdf ? `<a class="link-button" href="${esc(pdf)}" target="_blank" rel="noopener">Full PDF ↗</a>` : ''}</div>`
      + (picks.length ? `<div class="chapter-grid">${picks.map(i => chapterButton(s, i)).join('')}</div><details class="all-pages"><summary>All ${pages.length} pages</summary><div class="chapter-grid">${pages.map((p, i) => chapterButton(s, i)).join('')}</div></details>`
        : `<div class="chapter-grid">${pages.map((p, i) => chapterButton(s, i)).join('')}</div>`);
  } else html += `<div class="eyebrow">${esc(s.label)}${s.title ? ' · ' + esc(s.title) : ''}</div>`;
  return html + `<div class="season-extra" data-season="${esc(s.id)}"></div></section>`;
}
function resources() {
  const seasons = (guides?.seasons || []).filter(POWGuides.hasContent).slice().reverse();
  return head('Knowledge & planning', 'Ready for what’s next.', 'Alliance guides and trusted tools, together.') + plannerPanel() + appPanel()
    + (guides ? (seasons.map(seasonBlock).join('') || '<section class="panel"><h3>No guides yet</h3><p>Season guides appear here once they are added.</p></section>') : unavailable('The season guides'))
    + `<div class="section-head"><h2>Tools & trackers</h2></div><section class="panel"><div class="eyebrow">Built by POW xD3V3LOP3Rx</div><h3>Plan your next upgrade.</h3><p>Research, buildings, heroes and vehicles. Keep your plans in one place.</p><a class="btn" href="https://lastztools.xd3v3lop3rx.dev/" target="_blank" rel="noopener">Open Last Z Tools ↗</a><p class="small muted">Opens the external Last Z Tools website.</p></section>`;
}
// Graphics, written sections and sources are built as elements, text only, once the page is drawn.
function fillSeasons() {
  for (const box of page.querySelectorAll('.season-extra')) {
    const s = guides.seasons.find(x => x.id === box.dataset.season);
    if (!s) continue;
    const g = s.graphic && POWGuides.graphic(s.graphic, s.id);
    if (g) box.append(g);
    for (const sec of s.sections || []) { const node = POWGuides.section(sec, s.id); if (node) box.append(node); }
    const src = POWGuides.sources(s);
    if (src) box.append(src);
  }
}

// Community
function communityContent() {
  if (state.community === 'fanart') {
    if (!fanart) return unavailable('Fan art');
    if ((fanart.art || []).length) return `<div class="art-grid">${fanart.art.map(a => `<a class="art-card" href="${esc(a.src)}" target="_blank" rel="noopener"><div class="picture">${image(a.src, a.title)}</div><b>${esc(a.title)}</b><small>By ${esc(a.creator)}</small></a>`).join('')}</div>`;
  } else {
    if (!media) return unavailable('Videos and music');
    if (state.community === 'music') { const tracks = (media.music || []).flatMap(c => (c.tracks || []).map(t => ({ ...t, creator: c.creator }))); if (tracks.length) return tracks.map(t => `<article class="panel"><h3>${esc(t.title)}</h3><p>${esc(t.creator)}</p><audio controls preload="none" src="${esc(t.src)}"></audio></article>`).join(''); }
    if (state.community === 'videos') {
      const all = (media.videos || []).flatMap(c => (c.items || []).map(v => ({ ...v, creator: c.creator, member: c.member }))).sort((a, b) => String(b.published || '').localeCompare(String(a.published || '')));
      const creators = [...new Set(all.map(v => v.creator))];
      if (!creators.includes(state.creator)) state.creator = '';
      const vs = state.creator ? all.filter(v => v.creator === state.creator) : all;
      const chips = creators.length > 1 ? `<div class="chips" role="group" aria-label="Filter videos by creator">${[['', 'Everyone (' + all.length + ')'], ...creators.map(c => [c, c + ' (' + all.filter(v => v.creator === c).length + ')'])].map(([k, t]) => `<button class="chip" data-creator="${esc(k)}" aria-pressed="${state.creator === k}">${esc(t)}</button>`).join('')}</div>` : '';
      if (vs.length) return chips + `<div class="community-grid">${vs.map(v => { const p = allPeople().find(p => p.slug === v.member); const cover = COVERS.has(v.youtubeId) ? `<img class="video-thumb" src="./thumbs/videos/${encodeURIComponent(v.youtubeId)}.jpg" alt="" loading="lazy" decoding="async">` : (p ? badge(p) : ''); return `<article class="video${COVERS.has(v.youtubeId) ? ' with-thumb' : ''}"><a class="video-cover${COVERS.has(v.youtubeId) ? ' has-thumb' : ''}" href="https://www.youtube.com/watch?v=${encodeURIComponent(v.youtubeId)}" target="_blank" rel="noopener" aria-label="Watch ${esc(v.title)} on YouTube">${cover}<span class="playmark" aria-hidden="true">▷</span>${v.duration ? `<span class="duration">${Math.floor(v.duration / 60)}:${String(v.duration % 60).padStart(2, '0')}</span>` : ''}</a><div class="video-text"><h3 dir="auto">${esc(v.title)}</h3><p>${esc(v.creator)}${v.published ? ' · ' + esc(v.published) : ''}</p><a class="link-button" href="https://www.youtube.com/watch?v=${encodeURIComponent(v.youtubeId)}" target="_blank" rel="noopener">Watch on YouTube ↗</a></div></article>`; }).join('')}</div>`;
    }
  }
  return `<div class="panel empty"><strong>${state.community === 'music' ? 'The POW soundtrack.' : 'Made by our members.'}</strong>${state.community === 'music' ? 'No published music tracks yet.' : state.community === 'videos' ? 'No videos yet.' : 'No approved fan art yet.'}<p>Share something with the alliance.</p>${btn('Submit your work →', 'submit', '', 'btn primary')}</div>`;
}
// Community sections with something in them. Videos always shows (with its own empty or error panel);
// Music and Fan art appear once there is something to play or see, or when their file failed to load.
function communityTabs() {
  const tabs = [['videos', 'Videos']];
  if (!media || (media.music || []).some(c => (c.tracks || []).length)) tabs.push(['music', 'Music']);
  if (!fanart || (fanart.art || []).length) tabs.push(['fanart', 'Fan art']);
  return tabs;
}
function community() { return head('Beyond the battlefield', 'This is our community.', 'Videos, music and art from the people behind POW.') + `<div class="row spread">${communityTabs().length > 1 ? `<div class="segmented">${communityTabs().map(([k, t]) => `<button data-community="${k}" aria-pressed="${state.community === k}">${t}</button>`).join('')}</div>` : '<h2 class="community-only">Videos</h2>'}${btn('Submit +', 'submit', '', 'btn quiet')}</div><div class="notice">Member-created. Owner-reviewed. Shared with the alliance.</div><div id="communityResults">${communityContent()}</div>`; }

// My Player: the member this device is linked to (me-core.js), drawn by me-view.js. Unlinked, it is the
// steps to link; linked, it is their numbers next to the alliance's.
const Me = window.POWMe, MeView = window.POWMeView;
const meLists = () => Me.people(ctxList.filter(c => c.published).map(c => ({ key: c.a.key, label: c.a.label, members: c.roster.members || [] })));
const readDay = () => M && M.roster.collectedAt ? day(M.roster.collectedAt) : '';
// The linked player as Canyon Clash looks for them: their ID and every name they have gone by, so a plan
// written before a name change still finds them.
function meWho() {
  if (!Me) return null;
  const me = Me.get(); if (!me) return null;
  const found = Me.locate(me, meLists()), name = found ? found.name : me.name;
  const names = Me.names(me.uid, name, found && CTX[found.key] ? CTX[found.key].membership : null);
  if (me.name && !names.includes(me.name)) names.push(me.name);
  return { uid: me.uid, name, names };
}
// Where this week's Canyon plans send the linked player, kept for five minutes so a redraw (copying the
// ID, say) doesn't ask the plan service again.
let meCanyon = null;
const meCanyonFresh = uid => meCanyon && meCanyon.uid === uid && Date.now() - meCanyon.at < 300000;
// Both My Player (#meCanyon) and the HQ page (#cgCanyonMe) show it; whichever is on screen when the answer
// comes is swapped for the answer.
const CANYON_SLOTS = { me: ['meCanyon', d => MeView.canyonHtml(d)], hq: ['cgCanyonMe', d => Home.meCanyonHtml(d, state.canyonTeam)] };
function fillCanyon() {
  const who = meWho(), slot = CANYON_SLOTS[state.view];
  if (!slot || !document.getElementById(slot[0]) || !who || !window.POWCanyon || !window.POWCanyon.mine || meCanyonFresh(who.uid)) return;
  window.POWCanyon.mine(who)
    .then(data => { meCanyon = { uid: who.uid, at: Date.now(), data }; },
      () => { meCanyon = { uid: who.uid, at: Date.now() - 240000, data: { error: true } }; })   // try again after a minute
    .then(() => {
      const now = CANYON_SLOTS[state.view], el = now && document.getElementById(now[0]);
      if (el && !page.hidden && Me.get() && Me.get().uid === who.uid) el.outerHTML = now[1](meCanyon.data);
    });
}
// The HQ page for the linked player: their card, their Canyon spot, their planner goal and their place in
// the alliance. Unlinked, the box to link (or that they hid it).
const LINK_HIDDEN = 'pow713.home.linkHidden';
function homeMe() {
  if (!Me || !MeView) return { linkHidden: true };   // My Player didn't load: nothing to link with
  const me = Me.get();
  if (!me) {
    let linkHidden = false; try { linkHidden = !!localStorage.getItem(LINK_HIDDEN); } catch (_) { /* storage blocked: show the box */ }
    if (linkHidden) return { linkHidden };
    // The box to link, in the banner's place: the same search and confirm as My Player, kept in the same state.
    const all = meLists(), p = state.mePick && all.find(x => x.key === state.mePick.key && x.uid === state.mePick.uid);
    return { link: { query: state.meQuery, hits: MeView.hitsHtml({ query: state.meQuery, hits: Me.search(all, state.meQuery) }),
      pick: p ? { uid: p.uid, name: p.name, label: p.label, rank: p.rank, hq: p.hq, power: num(p.power) } : null } };
  }
  const found = Me.locate(me, meLists());
  if (!found) return { me: { uid: me.uid, name: me.name, missing: true } };
  const x = CTX[found.key], st = Me.standing(found.uid, x.roster.members || [], x.growth.days);
  let plan = null;
  try { const saved = localStorage.getItem('pow713.planner.v1'); plan = saved && window.POWPlannerCore ? window.POWPlannerCore.planSummary(JSON.parse(saved)) : null; } catch (_) { plan = null; }
  // The picture behind their name on HQ: their character art, else their badge (small copies, as lists use).
  const p = person(found.uid), art = p && (p.ch ? ['ch', p.ch] : p.bd ? ['bd', p.bd] : null);
  return { plan, meCanyon: meCanyonFresh(me.uid) ? meCanyon.data : null,
    me: { uid: me.uid, name: found.name, label: x.a.label, rank: found.rank, hq: found.hq, power: num(found.power),
      pic: art ? { kind: art[0], src: asset(small(art[1])) } : null,
      change: Number.isFinite(st.change) ? { text: `${signed(st.change)} since ${day(st.since)}`, up: st.change > 0, down: st.change < 0 } : null,
      place: st.place, of: st.of } };
}
function meLink() {
  const all = meLists(), hits = Me.search(all, state.meQuery);
  return MeView.linkHtml({ query: state.meQuery, hits, pick: state.mePick && all.find(p => p.key === state.mePick.key && p.uid === state.mePick.uid) || null,
    changing: state.meChanging, readAt: readDay() });
}
function myPlayer() {
  if (!Me || !MeView) return unavailable('My Player');
  const me = Me.get();
  if (!me || state.meChanging) return meLink();
  const found = Me.locate(me, meLists());
  if (!found) return MeView.missingHtml({ me, readAt: readDay() });
  const x = CTX[found.key], rows = x.roster.members || [], p = person(found.uid);
  const st = Me.standing(found.uid, rows, x.growth.days);
  st.series = st.series.map(s => ({ ...s, day: day(s.at) }));
  const pe = Me.peers(found.uid, rows);
  if (pe) pe.atDay = day(pe.at);
  const near = p && p.m ? closest(p) : null;
  return MeView.pageHtml({ me, badge: p ? badge(p) : '', standing: st, sinceDay: day(st.since), peers: pe, copied: state.meCopied,
    player: { name: found.name, label: x.a.label, rank: found.rank, power: found.power, kills: found.kills, hq: found.hq, readAt: day(x.roster.collectedAt) },
    boards: POWTracker.playerBoards(rankingDoc, found.uid, x.a.server, heroNames).map(b => ({ label: b.label, text: b.text })),
    canyon: window.POWCanyon && window.POWCanyon.mine ? MeView.canyonHtml(meCanyonFresh(me.uid) ? meCanyon.data : null) : '',
    details: !!p, closest: near ? near.uid : null });
}
// Linking, changing and unlinking happen here or in the planner; either way every page redraws.
// The planner, Canyon Clash and Events draw themselves and read the link on their own, so only the pages
// drawn here are redrawn.
window.addEventListener('pow:me', () => {
  state.mePick = null; state.meChanging = false; state.meQuery = ''; state.meCopied = false;
  if (['hq', 'me', 'members'].includes(state.view) && !page.hidden) { render(); document.title = title(); }
});
function meAct(b) {
  const a = b.dataset.me;
  if (a === 'pick') {
    const [key, uid] = (b.dataset.pick || '').split('|'); state.mePick = { key, uid }; render();
    // My Player is the confirm page, so start at its top; on HQ the box stays where it is, ready to confirm.
    if (state.view === 'me') window.scrollTo(0, 0); else { const c = page.querySelector('[data-me="confirm"]'); if (c) c.focus({ preventScroll: true }); }
  }
  else if (a === 'confirm') {
    const p = state.mePick && meLists().find(x => x.key === state.mePick.key && x.uid === state.mePick.uid);
    if (p) Me.set({ uid: p.uid, alliance: p.key, name: p.name });
  }
  else if (a === 'cancel') { if (state.mePick) state.mePick = null; else state.meChanging = false; render(); }
  else if (a === 'change') { state.meChanging = true; state.mePick = null; state.meQuery = ''; render(); window.scrollTo(0, 0); }
  else if (a === 'unlink') Me.unlink();
  // Hiding the HQ box that offers to link: kept on this device, and linking later makes it moot.
  else if (a === 'hidehome') { try { localStorage.setItem(LINK_HIDDEN, String(Date.now())); } catch (_) { /* can't keep it: hide for now */ } state.meQuery = ''; state.mePick = null; render(); if (state.view === 'hq') { const l = page.querySelector('.cg-link'); if (l) l.remove(); } }
  else if (a === 'copy') {
    const me = Me.get(); if (!me) return;
    const done = () => { state.meCopied = true; render(); };
    // Without clipboard access (an older browser or an in-app one), select the number so it can be copied by hand.
    const select = () => { const c = page.querySelector('.me-id code'); if (c) { const r = document.createRange(); r.selectNodeContents(c); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); } };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(me.uid).then(done, select); else select();
  }
}

function render() {
  if (state.view === 'planner') { page.innerHTML = '<div id="powPlanner"></div>'; window.POWPlanner.mount(document.getElementById('powPlanner')); document.title = title(); return; }
  if (state.view === 'events') {
    page.innerHTML = '<div id="powEvents"></div>';
    window.POWEvents.mount(document.getElementById('powEvents'), { focus: state.eventsFocus });
    state.eventsFocus = null; document.title = title(); return;
  }
  if (state.view === 'duelplan') {
    page.innerHTML = '<div id="powDuel"></div>';
    window.POWDuel.mount(document.getElementById('powDuel'));
    document.title = title(); return;
  }
  if (state.view === 'text') {
    page.innerHTML = '<div id="powText"></div>';
    window.POWTextGen.mount(document.getElementById('powText'));
    document.title = title(); return;
  }
  if (state.view === 'state') {
    page.innerHTML = '<div id="powIntel"></div>';
    const own = ctxList.filter(c => c.published).map(c => { const al = c.roster.alliance || {}, row = (boardOf(c.a.server, 'alliance-power') || { rows: [] }).rows.find(r => r.uid === al.id);
      return { id: al.id || c.a.key, tag: c.a.tag, name: c.a.name || al.name || '', power: row ? row.fightpower : al.power, rank: row ? row.rank : al.serverRank, members: c.roster.members || [], at: c.roster.collectedAt }; });
    window.POWIntel.mount(document.getElementById('powIntel'), { own, board: boardOf(MAIN.server, 'power') });
    document.title = title(); return;
  }
  if (state.view === 'tracker') {
    page.innerHTML = '<div id="powTracker"></div>';
    // Opening a player changes the address (so Back closes it and a link opens them) without reloading the page.
    window.POWPlayerTracker.mount(document.getElementById('powTracker'), { id: state.trackerId,
      onRoute: c => { state.trackerId = c.id || null; writeUrl('push'); } });
    document.title = title(); return;
  }
  if (state.view === 'recruit') {
    page.innerHTML = '<div id="powRecruit"><p>Loading…</p></div>';
    Promise.all(index.map(a => soft(a.dir + '/info.json', null).then(info => ({ key: a.key, label: a.label, info })))).then(alliances => {
      const box = document.getElementById('powRecruit');
      if (box && state.view === 'recruit') window.POWRecruit.mount(box, { alliances, people: Me ? meLists() : [] });
    });
    document.title = title(); return;
  }
  if (state.view === 'attendance') {
    page.innerHTML = '<div id="powPt"></div>';
    window.POWParticipation.mount(document.getElementById('powPt'), { event: state.ptEvent, edit: state.ptEdit, who: meWho(), people: Me ? meLists() : [],
      onRoute: c => go('attendance', { ptEvent: c.event || '', ptEdit: !!c.edit }) });
    document.title = title(); return;
  }
  if (state.view === 'svs') {
    page.innerHTML = '<div id="powSvs"></div>';
    window.POWSvs.mount(document.getElementById('powSvs'), { edit: state.svsEdit, who: meWho(), people: Me ? meLists() : [], onRoute: c => go('svs', { svsEdit: !!c.edit }) });
    document.title = title(); return;
  }
  if (state.view === 'canyon') {
    page.innerHTML = '<div id="powCanyon"></div>';
    window.POWCanyon.mount(document.getElementById('powCanyon'), { team: state.canyonTeam, edit: state.canyonEdit, who: meWho(), people: Me ? meLists() : [],
      onRoute: c => go('canyon', { canyonTeam: c.canyonTeam === 2 ? 2 : 1, canyonEdit: !!c.canyonEdit }) });
    document.title = title(); return;
  }
  page.innerHTML = ({ hq, me: myPlayer, members, artwork, resources, community }[state.view])();
  if (state.view === 'me' || state.view === 'hq') fillCanyon();
  const today = document.getElementById('powToday');
  if (today) window.POWEvents.mountToday(today);
  const gifts = document.getElementById('powGifts');
  if (gifts && window.POWGifts) window.POWGifts.live(gifts);
  if (state.view === 'resources' && guides) fillSeasons();
  const sortBox = document.getElementById('memberSort'), artBox = document.getElementById('artDisplay');
  if (sortBox) sortBox.value = state.sort;
  if (artBox) artBox.value = state.display;
  document.title = title();
}

// ---------- pop-ups ----------
// A person by ID: the alliance on screen first, then the main alliance (artwork), then the rest.
function person(k) { for (const c of [cur(), M, ...ctxList]) { if (!c) continue; const f = c.P.find(p => id(p) === k); if (f) return f; } return null; }
// Opening a pop-up adds a step to Back; moving inside one (next page, member to artwork) replaces it.
// mode null: the address already says it (first load, Back or Forward), so nothing is written.
function openDialog(o, label, html, mode) {
  const wasOpen = dlg.open && !!open;
  open = o;
  document.getElementById('dialogLabel').textContent = label;
  db.innerHTML = html;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0; db.scrollTop = 0;
  if (mode !== null) writeUrl(wasOpen ? 'replace' : 'push');
  else document.title = title();
}
dlg.addEventListener('close', () => {
  if (quietCloses) { quietCloses--; return; }
  if (!open) return;
  open = null;
  // Opened here: step Back to the page under it. Opened from a link: drop it from the address.
  if (history.state?.pow && history.state.dialog) history.back(); else writeUrl('replace');
});

function playerStats(p) {
  const x = CTX[p.ctx] || M, row = (x.roster.members || []).find(m => m.uid === p.uid), profile = row && row.profile;
  if (!row) return '';
  const points = (x.growth.days || []).map(d => ({ date: d.collectedAt, m: d.members.find(m => m.uid === p.uid) })).filter(x => x.m && Number.isFinite(x.m.power));
  const current = points.at(-1), previous = points.at(-2), diff = v => v > 0 ? '+' + num(v) : num(v);
  const boards = POWTracker.playerBoards(rankingDoc, p.uid, x.a.server, heroNames);
  let html = boards.length ? '<h3>State rankings</h3><div class="growth-history">' + boards.map(r => `<div><span>${esc(r.label)}<small>${r.at ? 'Read ' + esc(readAt(r.at)) : ''}${r.failed ? ' · latest read failed; previous result shown' : ''}</small></span><strong>${esc(r.text)}</strong></div>`).join('') + '</div><p class="small muted">Captured boards only, not every player. Strongest hero is one observed hero, not a squad or full roster.</p>' : '';
  html += '<h3>Power growth</h3>';
  if (previous) {
    html += `<p><strong>${diff(current.m.power - previous.m.power)}</strong> since ${esc(new Date(previous.date).toLocaleDateString())}</p><div class="growth-history">${points.slice(-30).map(x => `<div><span>${esc(new Date(x.date).toLocaleDateString())}</span><strong>${num(x.m.power)}</strong></div>`).join('')}</div>`;
    if (Number.isFinite(current.m.kills) && Number.isFinite(previous.m.kills)) html += `<p class="small muted">Kills change: ${diff(current.m.kills - previous.m.kills)} over the same days.</p>`;
  } else html += '<p class="small muted">Baseline saved. Growth appears after a second daily snapshot; no change is guessed from a single reading.</p>';
  if (profile) {
    html += `<h3>Power breakdown</h3><p class="small muted">Profile read ${esc(readAt(profile.collectedAt))}. Profiles rotate separately from daily roster updates.</p><div class="growth-history">${Object.entries(profile.powerBreakdown || {}).filter(([, v]) => Number.isFinite(v)).map(([k, v]) => `<div><span>${esc(k[0].toUpperCase() + k.slice(1))}</span><strong>${num(v)}</strong></div>`).join('')}</div>`;
    if (Number.isFinite(profile.maxPower)) html += `<p class="small muted">Recorded peak power: ${num(profile.maxPower)}</p>`;
    html += '<h3>Profile details</h3><div class="growth-history">' + POWTracker.profileFields(profile).map(([label, value]) => `<div><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('') + '</div>';
    const extra = profile.extra || {}, known = v => Number.isFinite(v) && v >= 0;
    const fields = [['Battles won', extra.battleWin], ['Battles lost', extra.battleLose], ['Troops lost', extra.armyDead], ['Scouts', extra.scoutCount], ['King wins', extra.kingWinNum], ['Likes', extra.likecount], ['Gift level', extra.giftLevel], ['Career level', extra.careerLv], ['Migration power', extra.migratePower]].filter(([, v]) => known(v));
    if (fields.length) html += `<h3>Recorded player statistics</h3><p class="small muted">Lifetime counters from the profile read above.</p><div class="growth-history">${fields.map(([label, value]) => `<div><span>${esc(label)}</span><strong>${full(value)}</strong></div>`).join('')}</div>`;
    if (known(extra.battleWin) && known(extra.battleLose) && extra.battleWin + extra.battleLose > 0) html += `<p class="small muted">Recorded battle win rate: ${(100 * extra.battleWin / (extra.battleWin + extra.battleLose)).toFixed(1)}%</p>`;
  }
  return html;
}
function member(k, mode) {
  const p = person(k);
  if (!p) return false;
  const x = CTX[p.ctx] || M;
  openDialog({ kind: 'member', key: id(p) }, 'MEMBER DETAILS', `<div class="profile-title">${p.bd ? image(p.bd, '') : ''}<div><h2>${esc(p.name)}</h2><p>${p.status === 'current' ? 'Current ' + esc(x.a.label) + ' member · R' + p.m.r : esc(p.status) + ' artwork'}${p.renamed ? ' · artwork kept through name changes' : ''}</p></div></div>${p.m ? `<div class="detail-grid"><div><b>${num(p.m.p)}</b><span>Power</span></div><div><b>${num(p.m.k)}</b><span>Kills</span></div><div><b>${p.m.hq ?? '—'}</b><span>HQ level</span></div></div><p class="small muted">${esc(x.freshness)}</p>${p.uid && closest(p) ? `<div class="row">${btn('Compare with another member →', 'compare', p.uid + '|' + closest(p).uid, 'btn')}</div>` : ''}` : ''}${playerStats(p)}<div class="detail-art">${!x.a.artwork && !p.ch && !p.bd ? '<div class="empty small">Character and badge coming later</div>' : ['ch', 'bd'].map(t => p[t] ? `<button data-artdetail="${esc(id(p))}|${t}">${image(p[t], p.name)}Open ${t === 'ch' ? 'character' : 'badge'} →</button>` : `<div class="empty small">${t === 'ch' ? 'Character' : 'Badge'} needed</div>`).join('')}</div>`, mode);
  return true;
}
// Two members side by side. The first comparison is with the member closest in power, the case the
// power split helps with most: two players at a similar total who got there differently.
const rosterRow = p => ((CTX[p.ctx] || M).roster.members || []).find(m => m.uid === p.uid) || null;
function closest(p) {
  const pool = (CTX[p.ctx] || M).live.filter(q => q.uid && q.uid !== p.uid && q.m);
  return pool.sort((a, b) => Math.abs(a.m.p - p.m.p) - Math.abs(b.m.p - p.m.p))[0] || null;
}
function powerChange(p) {
  const { base, last } = growthWindow(CTX[p.ctx] || M);
  if (!base) return null;
  const a = base.members.find(m => m.uid === p.uid), b = last.members.find(m => m.uid === p.uid);
  return a && b && Number.isFinite(a.power) && Number.isFinite(b.power) ? { d: b.power - a.power, since: base.collectedAt } : null;
}
function compare(k, other, mode) {
  const a = person(k), b = person(other);
  if (!a || !b || !a.m || !b.m || !a.uid || !b.uid || a.uid === b.uid) return false;
  const pa = rosterRow(a)?.profile, pb = rosterRow(b)?.profile;
  const rows = [['Power', a.m.p, b.m.p], ['Kills', a.m.k, b.m.k], ['HQ level', a.m.hq, b.m.hq]];
  const parts = ['building', 'research', 'army', 'hero', 'vehicle'];
  const split = pa?.powerBreakdown && pb?.powerBreakdown ? parts.filter(k => Number.isFinite(pa.powerBreakdown[k]) && Number.isFinite(pb.powerBreakdown[k])).map(k => [k[0].toUpperCase() + k.slice(1), pa.powerBreakdown[k], pb.powerBreakdown[k]]) : [];
  const ca = powerChange(a), cb = powerChange(b);
  // kind: 'level' shows whole numbers, 'change' shows a signed gain or drop.
  const bar = ([label, va, vb], kind) => {
    if (!Number.isFinite(va) || !Number.isFinite(vb)) return '';
    const top = Math.max(Math.abs(va), Math.abs(vb)) || 1, show = v => kind === 'level' ? String(v) : kind === 'change' ? signed(v) : num(v);
    const lead = va === vb ? 'Even' : (va > vb ? esc(a.name) : esc(b.name)) + ' ' + (kind === 'level' ? '+' + Math.abs(va - vb) : '+' + num(Math.abs(va - vb)));
    const side = (v, w) => `<div class="cmp-side${w ? ' lead' : ''}${v < 0 ? ' neg' : ''}"><b>${show(v)}</b><i style="width:${(100 * Math.abs(v) / top).toFixed(1)}%"></i></div>`;
    return `<div class="cmp-row"><div class="cmp-label">${esc(label)}<small dir="auto">${lead}</small></div>${side(va, va >= vb)}${side(vb, vb >= va)}</div>`;
  };
  const options = ctxList.map(c => `<optgroup label="${esc(c.a.label)}">${c.live.filter(q => q.uid && q.uid !== a.uid).sort((x, y) => x.name.localeCompare(y.name)).map(q => `<option value="${esc(q.uid)}" ${q.uid === b.uid ? 'selected' : ''}>${esc(q.name)}</option>`).join('')}</optgroup>`).join('');
  const tag = p => esc((CTX[p.ctx] || M).a.label) + ' · R' + p.m.r;
  openDialog({ kind: 'compare', key: a.uid, other: b.uid }, 'COMPARE MEMBERS',
    `<div class="cmp-head"><div><h2 dir="auto">${esc(a.name)}</h2><p class="small muted">${tag(a)}</p></div><div><h2 dir="auto">${esc(b.name)}</h2><p class="small muted">${tag(b)}</p></div></div>`
    + `<label class="cmp-pick">Compare ${esc(a.name)} with<select id="compareSelect" aria-label="Choose the member to compare with">${options}</select></label>`
    + `<div class="cmp">${rows.map((r, i) => bar(r, i === 2 ? 'level' : '')).join('')}${ca && cb ? bar(['Power change since ' + day(ca.since), ca.d, cb.d], 'change') : ''}</div>`
    + (split.length ? `<h3>Where the power comes from</h3><div class="cmp">${split.map(r => bar(r)).join('')}</div><p class="small muted">From each member's profile read (${esc(day(pa.collectedAt))} and ${esc(day(pb.collectedAt))}). Profiles rotate, so the two reads can be days apart.</p>` : '<p class="small muted">The power split shows once both members have a profile read.</p>')
    + `<div class="row">${btn('Swap sides', 'compare', b.uid + '|' + a.uid, 'btn')}${btn('← ' + esc(a.name), 'member', a.uid, 'btn quiet')}</div>`, mode);
  return true;
}
function artdetail(k, t, mode) {
  const p = person(k);
  if (!p || !p[t]) return false;
  const other = t === 'ch' ? 'bd' : 'ch';
  openDialog({ kind: 'art', key: id(p), t }, t === 'ch' ? 'CHARACTER ORIGINAL' : 'BADGE ORIGINAL', `${image(p[t], p.name + ' artwork', 'full-art', false, true)}<h2>${esc(p.name)}</h2><p class="small muted">${p.status === 'current' ? 'Current ' + esc((CTX[p.ctx] || M).a.label) + ' member' : 'Preserved artwork'} · original artwork</p><div class="row">${p.uid ? btn('Member details', 'member', id(p), 'btn primary') : ''}${p[other] ? btn('See ' + (t === 'ch' ? 'badge' : 'character'), 'artdetail', id(p) + '|' + other, 'btn') : ''}<a class="btn quiet" href="${esc(asset(p[t]))}" target="_blank" rel="noopener">Full size ↗</a></div>`, mode);
  return true;
}
// Warbook reader: swipe or use the arrow keys to turn pages; Full size opens the page image to zoom in.
function guide(seasonId, i, mode) {
  const s = (guides?.seasons || []).find(x => x.id === seasonId && x.book?.pages?.length);
  if (!s) return false;
  const pages = s.book.pages, last = pages.length - 1;
  i = Math.max(0, Math.min(last, i));
  if (open?.kind === 'page' && open.season === s.id && open.i === i && dlg.open) return true;
  const p = pages[i];
  openDialog({ kind: 'page', season: s.id, i }, 'WARBOOK · PAGE ' + (i + 1) + ' / ' + pages.length,
    `<div class="row spread reader-nav">${btn('← Previous', 'guide', s.id + '|' + (i - 1), 'btn quiet')}<a class="btn quiet" href="${esc(asset(p.image))}" target="_blank" rel="noopener">Full size ↗</a>${btn('Next →', 'guide', s.id + '|' + (i + 1), 'btn quiet')}</div><div class="reader-page" data-reader="${esc(s.id)}|${i}">${image(p.image, p.title, 'guide-page', false)}</div><h3>${esc(p.title)}</h3><p class="small muted">${esc(p.chapter)} · swipe or use the arrow keys to turn pages</p><select id="chapterSelect" data-season="${esc(s.id)}" aria-label="Jump to warbook page">${pages.map((q, j) => `<option value="${j}" ${j === i ? 'selected' : ''}>${j + 1}. ${esc(q.title)}</option>`).join('')}</select>`, mode);
  db.querySelector('[data-guide$="|' + (i - 1) + '"]').disabled = i === 0;
  db.querySelector('[data-guide$="|' + (i + 1) + '"]').disabled = i === last;
  return true;
}
function submit() { go('community'); page.hidden = true; AllianceSubmit.show(); window.scrollTo(0, 0); }

// ---------- reading an address (first load, Back and Forward) ----------
function applyRoute(r, first) {
  const alliance = CTX[r.alliance] ? r.alliance : MAIN.key;
  const pageChanged = first || r.view !== state.view || (r.view === 'members' && (alliance !== state.alliance || r.tab !== state.tab || (r.tab === 'rankings' && r.board !== state.board))) || (r.view === 'community' && r.community !== state.community)
    || (r.view === 'canyon' && (r.team !== state.canyonTeam || r.edit !== state.canyonEdit)) || (r.view === 'svs' && r.edit !== state.svsEdit) || (r.view === 'attendance' && (r.event !== state.ptEvent || r.edit !== state.ptEdit))
    || (r.view === 'tracker' && (r.find || null) !== state.trackerId);
  if (alliance !== state.alliance) { state.query = ''; state.role = 'all'; }
  Object.assign(state, { view: r.view, alliance, tab: r.tab, board: r.board || 'power', community: communityTabs().some(([k]) => k === r.community) ? r.community : 'videos',
    canyonTeam: r.team === 1 || r.team === 2 ? r.team : null, canyonEdit: r.view === 'canyon' && !!r.edit, svsEdit: r.view === 'svs' && !!r.edit, ptEvent: r.view === 'attendance' ? r.event || '' : state.ptEvent, ptEdit: r.view === 'attendance' && !!r.edit,
    trackerId: r.view === 'tracker' ? r.find || null : null });
  if (first) { state.art = r.art; if (r.filter) state.filter = r.filter; }
  if (pageChanged) { AllianceSubmit.hide(); page.hidden = false; nav(); render(); }
  const want = Route.dialogOf(r);
  let shown = false;
  if (want === 'compare') shown = compare(r.player, r.compare, null) || member(r.player, null);
  else if (want === 'member') shown = member(r.player, null);
  else if (want === 'art') {
    const p = [M, ...ctxList].filter(Boolean).flatMap(c => c.P).find(p => p.slug === r.artwork);
    if (p) shown = state.view === 'artwork' && p[r.art] ? artdetail(id(p), r.art, null) : member(id(p), null);
  } else if (want === 'page') shown = guide(r.season, r.page - 1, null);
  if (!shown) dropDialog();
  document.title = title();
  return want && !shown; // the address named something that is no longer there
}
window.addEventListener('popstate', e => {
  // The menu sheet's own Back step: closed by the page (then run what was chosen) or by the Back button.
  if (menuBacks) { menuBacks--; const f = afterMenu; afterMenu = null; if (f) f(); return; }
  if (sheet.open) { sheet.close(); return; }
  const r = Route.parse(location.search, routeOpts);
  applyRoute(r, false);
  if (!Route.dialogOf(r) && Number.isFinite(e.state?.y)) requestAnimationFrame(() => window.scrollTo(0, e.state.y));
});
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

// ---------- events ----------
let touch = null;
dlg.addEventListener('touchstart', e => { const r = e.target.closest('[data-reader]'); touch = r && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
dlg.addEventListener('touchend', e => {
  if (!touch || !e.changedTouches.length || open?.kind !== 'page') return;
  const dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y;
  touch = null;
  if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) guide(open.season, open.i + (dx < 0 ? 1 : -1));
}, { passive: true });
document.addEventListener('keydown', e => {
  if (!dlg.open || open?.kind !== 'page' || e.target.closest?.('select,input,textarea')) return;
  if (e.key === 'ArrowRight') { e.preventDefault(); guide(open.season, open.i + 1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); guide(open.season, open.i - 1); }
});
document.addEventListener('click', e => {
  const b = e.target.closest('button[data-go],button[data-alliance],button[data-alliancego],button[data-tab],button[data-member],button[data-openart],button[data-artdetail],button[data-role],button[data-filter],button[data-arttype],button[data-step],button[data-guide],button[data-community],button[data-creator],button[data-submit],button[data-retry],button[data-board],button[data-compare],button[data-hqtab],button[data-canyon],button[data-menu],button[data-menuclose],button[data-events],button[data-membersearch],button[data-me],button[data-csv]');
  if (!b) return;
  // Anything chosen in the menu sheet closes it first (see leaveMenu).
  if (b.closest('#menuSheet') && b.dataset.menuclose === undefined) { leaveMenu(() => act(b)); return; }
  act(b);
});
// Members: the whole list as a spreadsheet file (export-core.js), straight from the daily read.
function downloadCsv(key) {
  const x = CTX[key];
  if (!x || !x.published || !window.POWExport) return;
  const blob = new Blob([POWExport.rosterCsv(x.roster)], { type: 'text/csv;charset=utf-8' }), url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: url, download: POWExport.fileName(x.a.tag, x.roster) });
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function act(b) {
  const a = b.dataset;
  if (a.retry !== undefined) location.reload();
  else if (a.go) go(a.go, a.go === 'svs' ? { svsEdit: false } : a.go === 'attendance' ? { ptEvent: '', ptEdit: false } : a.go === 'tracker' ? { trackerId: null } : {});
  else if (a.canyon) go('canyon', { canyonTeam: a.canyon === '2' ? 2 : a.canyon === '1' ? 1 : null, canyonEdit: false });
  else if (a.alliance || a.alliancego) { const k = a.alliance || a.alliancego; if (CTX[k]) go('members', { alliance: k, query: '', role: 'all', tab: a.alliancego ? 'roster' : state.tab }); }
  else if (a.tab) go('members', { tab: a.tab });
  else if (a.member) member(a.member);
  else if (a.openart) {
    // From the member list: open the artwork on the Artwork page, ready to browse around it.
    const [k, t] = a.openart.split('|'), p = person(k);
    if (!p) return;
    if (p.ctx !== MAIN.key) { artdetail(k, t); return; }
    go('artwork', { art: t, artQuery: p.name, filter: p.status === 'current' ? 'current' : p.status, display: 'grid' });
    artdetail(k, t);
  }
  else if (a.artdetail) { const [k, t] = a.artdetail.split('|'); artdetail(k, t); }
  else if (a.role) { state.role = a.role; render(); }
  else if (a.filter) { state.filter = a.filter; state.showIndex = 0; render(); }
  else if (a.arttype) { state.art = a.arttype; state.showIndex = 0; render(); writeUrl('replace'); }
  else if (a.step) { const n = artList().length; state.showIndex = (state.showIndex + Number(a.step) + n) % n; document.getElementById('artResults').innerHTML = artResults(); }
  else if (a.guide !== undefined) { const [s, i] = a.guide.split('|'); guide(s, Number(i)); }
  else if (a.community) go('community', { community: a.community });
  else if (a.creator !== undefined) { state.creator = a.creator; document.getElementById('communityResults').innerHTML = communityContent(); }
  else if (a.submit !== undefined) submit();
  else if (a.board) { state.board = a.board; render(); writeUrl('replace'); }
  else if (a.compare) { const [k, o] = a.compare.split('|'); compare(k, o); }
  else if (a.hqtab) go('members', { alliance: MAIN.key, tab: a.hqtab, query: '', role: 'all' });
  else if (a.menu) openMenu(a.menu === 'find');
  else if (a.menuclose !== undefined) sheet.close();
  else if (a.events) go('events', { eventsFocus: a.events });
  else if (a.me) meAct(b);
  else if (a.csv) downloadCsv(a.csv);
  else if (a.membersearch !== undefined) go('members', { query: a.membersearch, tab: 'roster', alliance: MAIN.key, role: 'all' });
}
document.addEventListener('input', e => {
  if (e.target.id === 'memberSearch') { state.query = e.target.value; document.getElementById('memberResults').innerHTML = memberRows(); }
  if (e.target.id === 'meFind') { state.meQuery = e.target.value; state.mePick = null; const box = document.getElementById('meHits'); if (box) box.innerHTML = MeView.hitsHtml({ query: state.meQuery, hits: Me.search(meLists(), state.meQuery) }); }
  if (e.target.id === 'artSearch') { state.artQuery = e.target.value; state.showIndex = 0; document.getElementById('artResults').innerHTML = artResults(); }
});
document.addEventListener('change', e => {
  if (e.target.id === 'memberSort') { state.sort = e.target.value; document.getElementById('memberResults').innerHTML = memberRows(); }
  if (e.target.id === 'artDisplay') { state.display = e.target.value; state.showIndex = 0; document.getElementById('artResults').innerHTML = artResults(); }
  if (e.target.id === 'chapterSelect') guide(e.target.dataset.season, Number(e.target.value));
  if (e.target.id === 'compareSelect' && open?.kind === 'compare') compare(open.key, e.target.value);
});
dlg.querySelector('.close').onclick = () => dlg.close();
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
document.addEventListener('error', e => { if (e.target.tagName === 'IMG') { e.target.classList.add('photo-error'); e.target.alt = 'Image temporarily unavailable'; } }, true);

// ---------- start ----------
const first = Route.parse(location.search, routeOpts);
const missing = applyRoute(first, true);
// Tidy the address (old names, a pop-up that no longer exists) without adding a step.
history.replaceState({ pow: 1, dialog: false, y: 0 }, '', Route.build(routeNow(), routeOpts));
if (missing || first.canonical) document.title = title();
if (first.submit) { page.hidden = true; AllianceSubmit.show(); }
})().catch(error => { document.getElementById('page').innerHTML = '<section class="panel"><h3>POW could not load right now.</h3><p>Check your connection and refresh to try again.</p></section>'; console.error(error); });

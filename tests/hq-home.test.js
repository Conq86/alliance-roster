'use strict';
// The HQ page, the top and bottom navigation and the "Everything POW" menu (hq-home.js), and how
// index.html and headquarters.js wire them up. Checks what a member sees and that every button works.
const assert = require('node:assert/strict'), { test } = require('node:test');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

const ctx = { String, Object, Array, Math, JSON };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('hq-home.js'), ctx, { filename: 'hq-home.js' });
const H = ctx.POWHome;
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const buttons = html => [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map(m => ({ attrs: m[1], label: text(m[2]) }));
const actions = html => buttons(html).map(b => (b.attrs.match(/data-([a-z]+)=/) || [])[1]);

const sisters = [{ key: 'p0wx', label: 'POWX', tag: 'P0WX' }];
const home = (o = {}) => H.homeHtml({ members: 98, power: '23B', rank: 1, server: 713, freshness: 'Daily snapshot · today', sisters,
  artwork: { done: 61, of: 98 }, changes: { since: 'Dec 11', joined: 0, left: 0 }, ...o });

test('the phone bar is HQ, Planner, Canyon, Members and Menu, and lights the page you are on', () => {
  const html = H.bottomHtml('hq', {});
  assert.deepEqual(buttons(html).map(b => b.label), ['HQ', 'Planner', 'Canyon', 'Members', 'Menu']);
  assert.match(html, /data-canyon="mine"/);   // no team opened yet: the linked player's own team
  assert.match(H.bottomHtml('canyon', { canyonTeam: 2 }), /data-canyon="2" aria-current="page"/);
  assert.match(H.bottomHtml('hq', { canyonTeam: 1 }), /data-canyon="1"/);
  for (const v of ['events', 'artwork', 'resources', 'community']) assert.match(H.bottomHtml(v, {}), /data-menu="open" aria-haspopup="dialog" aria-current="page"/, v);
  assert.equal((H.bottomHtml('planner', {}).match(/aria-current/g) || []).length, 1);
});

test('the top bar names every main page, Canyon Clash included, then Menu', () => {
  const html = H.topHtml('planner', {});
  assert.deepEqual(buttons(html).map(b => b.label), ['HQ', 'Planner', 'Canyon Clash', 'Members', 'Events', 'Artwork', 'Resources', 'Community', 'Menu']);
  assert.match(html, /data-go="planner" aria-current="page"/);
  assert.equal((html.match(/aria-current/g) || []).length, 1);
});

test('the top bar Menu opens the same sheet as the phone Menu, which holds Get the app', () => {
  assert.match(H.topHtml('hq', {}), /<button class="top-menu" data-menu="open" aria-haspopup="dialog">/);
  assert.match(H.bottomHtml('hq', {}), /data-menu="open" aria-haspopup="dialog"/);
  assert.match(H.menuHtml({}), /data-appinstall=""[^>]*>.*Get the app/);
  assert.doesNotMatch(H.menuHtml({ installed: true }), /Get the app/);
});

test('on medium screens the last four pages step into Menu, which is lit while on one of them', () => {
  const html = H.topHtml('events', {});
  for (const k of ['events', 'artwork', 'resources', 'community']) assert.match(html, new RegExp(`class="top-extra" data-go="${k}"`), k);
  for (const k of ['hq', 'planner', 'members']) assert.doesNotMatch(html, new RegExp(`class="top-extra" data-go="${k}"`), k);
  assert.match(html, /class="top-menu"[^>]*data-extra-on/);
  assert.doesNotMatch(H.topHtml('hq', {}), /data-extra-on/);
  // A page with no name on the bar (My Player, say) lights Menu at every width.
  assert.match(H.topHtml('me', {}), /class="top-menu" data-menu="open" aria-haspopup="dialog" aria-current="page"/);
});

test('every place in the phone menu can be reached from the top bar too', () => {
  const css = read('headquarters.css');
  // Medium screens keep Get the app and only hide the extra links, never Menu.
  const blocks = [...css.matchAll(/@container \(min-width:701px\)[^{]*\{([\s\S]*?)\n\}/g)].map(m => m[1]);
  assert.ok(blocks.length >= 2);
  for (const b of blocks) { assert.doesNotMatch(b, /\.get-app\{display:none/); assert.doesNotMatch(b, /top-menu\{display:none/); }
  assert.ok(blocks.some(b => /\.top-extra\{display:none\}/.test(b)));
  assert.doesNotMatch(css, /\.top-menu\{display:none/);
});

test('HQ opens with the rose and code, then the alliance line, today, Canyon Clash, Planner and Members', () => {
  const html = home();
  const at = s => { const i = html.indexOf(s); assert.ok(i >= 0, s); return i; };
  const order = [at('id="powGifts"'), at('class="cg-meta"'), at('id="powToday"'), at('class="cg-canyon"'), at('data-go="planner"'), at('data-hqtab="roster"'), at('class="cg-tools"'), at('class="cg-change"')];
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.match(text(html), /98 members 23B power #1 on server 713/);
  assert.match(text(html), /Canyon Clash This week’s plan and your building Team 1 plan Team 2 plan/);
  assert.match(html, /data-canyon="1"[^>]*>Team 1 plan/);
  assert.match(text(html), /Members 98 · stats and art/);
  assert.match(text(html), /Since Dec 11: 0 joined · 0 left Joined and left →/);
  assert.match(html, /<h1 class="sr-only">/);
});

test('HQ has no hero picture, no POWX card and no Get the app button', () => {
  const html = home();
  assert.doesNotMatch(html, /THIS IS|hero|<img/);
  assert.doesNotMatch(html, /POWX|alliancego/);
  assert.doesNotMatch(html, /Get the app|appinstall/);
});

test('More tools has nine tiles, each page once, Rankings and Cities included', () => {
  const tools = home().match(/<div class="cg-tools">([\s\S]*?)<\/div>/)[1];
  const labels = buttons(tools).map(b => b.label);
  assert.deepEqual(labels, ['Events', 'Rankings', 'Find my player', 'Growth', 'Warbook', 'Artwork 61 of 98 drawn', 'Videos and music', 'Submit', 'Cities']);
  assert.equal(new Set(buttons(tools).map(b => b.attrs)).size, 9);
  assert.match(tools, /data-menu="find"/);
  // The same with the app installed or not: Get the app lives in the menu only.
  assert.equal(home({ installed: true }).match(/<div class="cg-tools">[\s\S]*?<\/div>/)[0], home({ installed: false }).match(/<div class="cg-tools">[\s\S]*?<\/div>/)[0]);
});

test('the war room on HQ has the six new pages, each once, with a line on what it is for', () => {
  const war = home().match(/<div class="cg-tools cg-war">([\s\S]*?)<\/div>/)[1];
  assert.deepEqual(buttons(war).map(b => b.label), ['SvS plan Capital and turrets', 'Participation Who showed up', 'Duel planner Best day to spend',
    'State 713 Map and shields', 'Player tracker Hunt the watchlist', 'Coloured text For your signature']);
  for (const v of ['svs', 'attendance', 'duelplan', 'state', 'tracker', 'text']) assert.match(war, new RegExp(`data-go="${v}"`));
  assert.match(H.menuHtml(), /data-go="recruit"/);   // Join POW is still one tap away in the menu
  assert.equal(H.WAR.length % 3, 0);
  assert.match(read('headquarters.css'), /\.cg-tools\.cg-war\{grid-template-columns:repeat\(6/);
});

test('HQ without a member list still has the live parts, Canyon and every tool', () => {
  const html = H.homeHtml({ server: 713, rosterMissing: '<section class="panel load-error">The member list could not load</section>' });
  assert.match(html, /could not load/);
  for (const s of ['id="powGifts"', 'id="powToday"', 'data-canyon="2"', 'data-go="planner"', 'data-hqtab="cities"']) assert.ok(html.includes(s), s);
  assert.match(text(html), /Members stats and art/);
  assert.match(text(html), /Membership changes show after the next verified comparison\./);
});

test('the menu has every page in four groups, Canyon and SvS first, and Get the app only when it is not installed', () => {
  const html = H.menuHtml({ sisters });
  const groups = [...html.matchAll(/<h3>([^<]+)<\/h3>/g)].map(m => m[1]);
  assert.deepEqual(groups, ['War room', 'Alliance', 'Tools', 'Creative']);
  const labels = buttons(html).map(b => b.label);
  assert.deepEqual(labels.slice(0, 6), ['Canyon Team 1', 'Canyon Team 2', 'SvS plan', 'Participation', 'Duel planner', 'Events']);
  for (const l of ['Members', 'Rankings', 'Growth', 'Joined and left', 'Cities', 'POWX', 'POW Planner', 'Warbook and guides', 'Artwork', 'Videos and music', 'Submit', 'Get the app']) assert.ok(labels.includes(l), l);
  assert.match(html, /class="ms-tile canyon" data-canyon="1"/);
  assert.match(html, /data-alliancego="p0wx"/);
  assert.match(html, /data-events="codes"/);
  assert.doesNotMatch(H.menuHtml({ installed: true }), /Get the app/);
});

test('search finds pages by other names and members by name', () => {
  const players = [{ id: '1', name: 'Conq86', search: 'conq', power: '412M' }, { id: '2', name: 'Kat', search: '', power: '90M' }];
  const canyon = buttons(H.searchHtml('desert', players, {})).map(b => b.label);
  assert.deepEqual(canyon, ['Canyon Team 1', 'Canyon Team 2']);
  assert.deepEqual(buttons(H.searchHtml('leaderboard', players, {})).map(b => b.label), ['Rankings']);
  const who = H.searchHtml('  CONQ ', players, {});
  assert.match(who, /data-member="1"/);
  assert.match(text(who), /Conq86 412M/);
  assert.doesNotMatch(who, /data-member="2"/);
  assert.equal(H.searchHtml('', players, {}), H.menuHtml({}));
  assert.match(text(H.searchHtml('zzzz', players, {})), /Nothing matches “zzzz”/);
});

test('search lists six members and offers the rest on the Members page', () => {
  const players = Array.from({ length: 9 }, (_, i) => ({ id: String(i), name: 'Pow' + i, search: '', power: '' }));
  const html = H.searchHtml('pow', players, {});
  assert.equal((html.match(/data-member=/g) || []).length, 6);
  assert.match(html, /data-membersearch="pow">[\s\S]*All 9 members matching “pow”/);
});

test('names and searches are escaped before they reach the page', () => {
  const bad = '<img src=x onerror=alert(1)>';
  const html = H.searchHtml(bad, [{ id: '"x', name: bad, search: '<img', power: '' }], { sisters: [{ key: 'a"b', label: bad }] });
  assert.doesNotMatch(html, /<img|data-member=""x/);
  assert.doesNotMatch(home({ freshness: bad, power: bad }), /<img/);
});

test('every button the home page, the bars and the menu draw is one the site handles', () => {
  const hq = read('headquarters.js'), sel = hq.match(/e\.target\.closest\('(button\[data-[^']+)'\)/)[1];
  const handled = new Set([...sel.matchAll(/data-([a-z]+)/g)].map(m => m[1]));
  handled.add('appinstall'); // app-install.js handles its own buttons
  assert.match(read('app-install.js'), /closest\('\[data-appinstall\]'\)/);
  const players = [{ id: '1', name: 'Pow1' }, ...Array.from({ length: 8 }, (_, i) => ({ id: 'p' + i, name: 'Pow' + i }))];
  const all = [home(), H.topHtml('hq', {}), H.bottomHtml('hq', {}), H.menuHtml({ sisters }), H.searchHtml('pow', players, { sisters }), read('index.html')].join('');
  for (const a of new Set(actions(all).filter(Boolean))) assert.ok(handled.has(a), 'data-' + a + ' has no handler');
  // And each new action does what its name says.
  for (const s of ["a.menu) openMenu(a.menu === 'find')", "a.events) go('events', { eventsFocus: a.events })", "a.membersearch !== undefined) go('members'", 'a.menuclose !== undefined) sheet.close()'])
    assert.ok(hq.includes(s), s);
});

test('index.html has the search button and the menu sheet, and no old drop-down menu', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /mobile-menu|mobile-links|☰/);
  assert.match(html, /<button class="find-btn" type="button" data-menu="find"/);
  for (const id of ['menuSheet', 'menuFind', 'menuSearch', 'menuBody']) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(html, /<dialog class="menu-sheet" id="menuSheet" aria-labelledby="menuTitle">/);
  assert.match(html, /data-menuclose aria-label="Close menu"/);
  const scripts = [...html.matchAll(/<script src="([^"?]+)/g)].map(m => m[1]);
  assert.ok(scripts.indexOf('hq-home.js') >= 0 && scripts.indexOf('hq-home.js') < scripts.indexOf('headquarters.js'));
  for (const [, f] of html.matchAll(/(?:src|href)="\.?\/?([a-z0-9-]+\.(?:js|css))\?v=/g)) assert.ok(fs.existsSync(path.join(root, f)), f);
  // Nothing on the site still looks for the old menu.
  for (const f of ['headquarters.js', 'app-install.js', 'headquarters.css']) assert.doesNotMatch(read(f), /mobile-menu|mobile-links/, f);
});

test('every class the home page and menu use has a style', () => {
  const css = ['headquarters.css', 'gifts.css', 'events.css'].map(read).join('');
  const html = [home(), H.menuHtml({ sisters }), H.searchHtml('pow', [{ id: '1', name: 'Pow' }, ...Array.from({ length: 8 }, (_, i) => ({ id: 'p' + i, name: 'Pow' + i }))], {}), H.searchHtml('zz', [], {}), H.bottomHtml('hq', {}), read('index.html')].join('');
  const used = new Set([...html.matchAll(/class="([^"]+)"/g)].flatMap(m => m[1].split(/\s+/)).filter(c => /^(cg|ms|ic|find|menu|gf-live|sr)/.test(c)));
  for (const c of used) assert.match(css, new RegExp(`\\.${c.replace(/-/g, '\\-')}\\b`), c);
});

test('the nine tools sit in rows of three or one row of nine, so no tile is left alone', () => {
  const css = read('headquarters.css');
  const cols = [...css.matchAll(/\.cg-tools\{[^}]*grid-template-columns:repeat\((\d+)/g)].map(m => Number(m[1]));
  assert.ok(cols.length >= 2);
  for (const n of cols) assert.equal(H.TOOLS.length % n, 0, `${H.TOOLS.length} tiles in rows of ${n}`);
});

// ---------- the personal HQ page, once a player is linked ----------
const ME = { uid: '1871970987000713', name: 'Conq86', label: 'P0W', rank: 3, hq: 32, power: '1.2B', change: { text: '+12M since Dec 6', up: true, down: false }, place: 14, of: 98 };
const PLAN = { plan: 'My next upgrades', upgrades: 3, next: { name: 'HQ', from: 32, to: 33 }, hq: 32 };

test('linked, HQ leads with the rose and code, then the player, the alliance line, today, Canyon, Planner and Members', () => {
  const html = home({ me: { ...ME, pic: { kind: 'ch', src: './thumbs/characters/conq86.webp' } }, plan: PLAN });
  const at = s => { const i = html.indexOf(s); assert.ok(i >= 0, s); return i; };
  const order = [at('id="powGifts"'), at('class="cg-me"'), at('class="cg-meta"'), at('id="powToday"'), at('id="cgCanyonMe"'), at('data-go="planner"'), at('data-hqtab="roster"'), at('class="cg-tools"')];
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  const card = html.match(/<button class="cg-me"[\s\S]*?<\/button>/)[0];
  assert.match(card, /data-go="me"/);
  assert.equal(text(card), 'Conq86 1.2B +12M since Dec 6 #14 of 98 · My Player →');
  assert.match(card, /<img class="cg-me-pic cg-me-ch" src="\.\/thumbs\/characters\/conq86\.webp" alt=""/);
  assert.match(card, /me-delta me-up/);
  // The player ID and its Copy button live on My Player now, not on HQ.
  assert.doesNotMatch(html, /data-me="copy"|cg-id|Your player ID/);
  assert.match(text(html), /POW Planner Next: HQ 32 → 33 · 2 more planned/);
  assert.match(text(html), /Members You’re #14 of 98 by power/);
  assert.doesNotMatch(html, /cg-link\b|meFind/);
});

test('the player banner shows their character, else their badge, else the first letter of their name', () => {
  const card = me => home({ me }).match(/<button class="cg-me"[\s\S]*?<\/button>/)[0];
  assert.match(card({ ...ME, pic: { kind: 'bd', src: './thumbs/badges/x.webp' } }), /class="cg-me-pic cg-me-bd" src="\.\/thumbs\/badges\/x\.webp"/);
  const none = card({ ...ME, name: 'ŁIØN', pic: null });
  assert.match(none, /<span class="cg-me-pic cg-me-letter" aria-hidden="true">Ł<\/span>/);
  assert.doesNotMatch(none, /<img/);
  assert.match(card({ ...ME, pic: { kind: 'ch', src: '"><script>' } }), /src="&quot;&gt;&lt;script&gt;"/);
});

test('linked, the Find my player tile becomes My player; unlinked it opens search', () => {
  const tools = h => buttons(h.match(/<div class="cg-tools">([\s\S]*?)<\/div>/)[1]);
  const linked = tools(home({ me: ME })), plain = tools(home());
  assert.equal(linked[2].label, 'My player'); assert.match(linked[2].attrs, /data-go="me"/);
  assert.equal(plain[2].label, 'Find my player'); assert.match(plain[2].attrs, /data-menu="find"/);
  assert.equal(linked.length, 9);
});

test('unlinked, the box to link sits where the banner goes and can be hidden; hidden, the page is as it was', () => {
  const html = home();
  assert.match(text(html), /Make this page yours Find your player to see your power, your Canyon team and your next upgrade here\. Hide/);
  assert.match(html, /<input id="meFind" class="cg-link-find" type="search"[^>]*placeholder="Your name or player ID" value="">/);
  assert.match(html, /<label class="sr-only" for="meFind">/);
  assert.match(html, /<div id="meHits"><p class="small muted">Type at least 2 letters/);
  assert.match(html, /data-me="hidehome"/);
  assert.ok(html.indexOf('powGifts') < html.indexOf('cg-link') && html.indexOf('cg-link') < html.indexOf('cg-meta'));
  assert.doesNotMatch(html, /class="cg-me"/);
  const hidden = home({ linkHidden: true });
  assert.doesNotMatch(hidden, /cg-link|data-me=|meFind/);
  assert.doesNotMatch(hidden, /cg-me\b|cg-id|cgCanyonMe/);
});

test('the link box keeps the search, shows the results it is given, and confirms the pick in place', () => {
  const typed = home({ link: { query: 'Con"q', hits: '<div class="me-hits"><button data-me="pick" data-pick="pow|1">Conq86</button></div>' } });
  assert.match(typed, /value="Con&quot;q"/);
  assert.match(typed, /<div id="meHits"><div class="me-hits"><button data-me="pick"/);
  const pick = H.linkBoxHtml({ query: 'conq', pick: { uid: '1871970987000713', name: 'Conq<86>', label: 'POW', rank: 4, hq: 30, power: '1.2B' } });
  assert.equal(text(pick), 'Is this you? Conq&lt;86&gt; POW · R4 · HQ 30 · 1.2B power Player ID 1871970987000713. It should match the ID on your profile in the game. That’s me Not me Saved on this device only. No password, and nothing is sent anywhere.');
  assert.match(pick, /data-me="confirm">That’s me/);
  assert.match(pick, /data-me="cancel">Not me/);
  assert.doesNotMatch(pick, /meFind|hidehome/);   // confirming, not searching
  const linked = home({ me: ME, link: { query: 'x' } });
  assert.doesNotMatch(linked, /cg-link|meFind/);  // once linked, the banner takes its place
  assert.match(linked, /class="cg-me"/);
});

test('Canyon Clash on HQ is the clean header and two team buttons; linked, the player’s team is lit and marked', () => {
  const C = (c, last) => H.meCanyonHtml(c, last);
  const head = 'Canyon Clash This week’s plan and your building';
  assert.equal(text(C(null)), head + ' Team 1 plan Team 2 plan');
  assert.match(C(null, 2), /class="cg-team last" data-canyon="2">Team 2 plan/);
  assert.equal(text(C({ error: true }, 1)), head + ' Team 1 plan Team 2 plan');
  assert.equal(text(C({ teams: [] })), head + ' Team 1 plan Team 2 plan');
  const one = C({ teams: [{ team: 2, spots: [{ phase: 1, phaseLabel: 'Before the military bases open', placeLabel: 'Our Field Hospital' }] }] }, 1);
  assert.equal(text(one), head + ' Team 1 plan Team 2 · yours');
  assert.match(one, /class="cg-team" data-canyon="1">Team 1 plan/);   // the last team opened gives way to theirs
  assert.match(one, /class="cg-team last" data-canyon="2">Team 2 · yours/);
  assert.match(one, /id="cgCanyonMe"/);
  assert.doesNotMatch(one, /Field Hospital|cg-spots/);
  const both = C({ teams: [{ team: 1, spots: [] }, { team: 2, spots: [] }], stale: true });
  assert.equal(text(both), head + ' Team 1 · yours Team 2 · yours');
  assert.equal((both.match(/class="cg-team last"/g) || []).length, 2);
  // Unlinked, the same section without the id, lit on the last team opened.
  const plain = home({ canyonTeam: 2 }).match(/<section class="cg-canyon"[\s\S]*?<\/section>/)[0];
  assert.doesNotMatch(plain, /id="cgCanyonMe"/);
  assert.equal(text(plain), head + ' Team 1 plan Team 2 plan');
  assert.match(plain, /class="cg-team last" data-canyon="2"/);
});

test('the planner line names the next goal it can, counts the rest, and never shows a code', () => {
  assert.equal(H.planLine(null), 'Your upgrades');
  assert.equal(H.planLine({ upgrades: 0, next: null }), 'Set your next upgrades');
  assert.equal(H.planLine({ upgrades: 1, next: { name: 'HQ', from: 32, to: 33 } }), 'Next: HQ 32 → 33');
  assert.equal(H.planLine({ upgrades: 5, next: null }), '5 upgrades planned');
  assert.equal(H.planLine({ upgrades: 1, next: null }), '1 upgrade planned');
  // Unlinked, the planner button keeps its plain line even with a saved plan.
  assert.match(text(home({ plan: PLAN })), /POW Planner Your upgrades/);
});

test('a linked player missing from the latest reads gets a card that says so and no Canyon lookup', () => {
  const html = home({ me: { uid: '1', name: 'Gone', missing: true } });
  assert.equal(text(html.match(/<button class="cg-me"[\s\S]*?<\/button>/)[0]), 'G Gone Not in the latest member lists My Player →');
  assert.doesNotMatch(html, /cgCanyonMe|cg-link\b/);
  assert.match(html, /data-canyon="1"[^>]*>Team 1 plan/);
});

test('the personal parts are styled, and headquarters.js wires them', () => {
  const css = ['headquarters.css', 'gifts.css', 'events.css'].map(read).join('');
  const html = [home({ me: { ...ME, pic: { kind: 'bd', src: 'x' } }, plan: PLAN }), home({ me: ME }), home(), H.linkBoxHtml({ pick: { uid: '1', name: 'A' } }), H.meCanyonHtml({ teams: [{ team: 1, spots: [] }] })].join('');
  for (const c of new Set([...html.matchAll(/class="([^"]+)"/g)].flatMap(m => m[1].split(/\s+/)).filter(c => /^cg/.test(c)))) assert.match(css, new RegExp(`\\.${c.replace(/-/g, '\\-')}\\b`), c);
  for (const c of ['member-row.me-row', 'you-tag']) assert.match(css, new RegExp(`\\.${c.replace(/[-.]/g, m => '\\' + m)}`), c);
  const js = read('headquarters.js');
  assert.match(js, /\.\.\.homeMe\(\)/);                                    // HQ gets the player
  assert.match(js, /a === 'hidehome'/);                                    // Hide is handled
  assert.match(js, /state\.view === 'me' \|\| state\.view === 'hq'\) fillCanyon\(\)/);   // HQ fills its Canyon card
  assert.match(js, /member-row\$\{p\.uid === mine \? ' me-row' : ''\}/);     // Members marks You
  assert.match(js, /planSummary/);
});

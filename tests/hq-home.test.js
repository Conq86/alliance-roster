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

test('the top bar names every main page, Canyon Clash included', () => {
  const html = H.topHtml('planner', {});
  assert.deepEqual(buttons(html).map(b => b.label), ['HQ', 'Planner', 'Canyon Clash', 'Members', 'Events', 'Artwork', 'Resources', 'Community']);
  assert.match(html, /data-go="planner" aria-current="page"/);
});

test('HQ opens with the alliance line, then the rose and code, today, Canyon Clash, Planner and Members', () => {
  const html = home();
  const at = s => { const i = html.indexOf(s); assert.ok(i >= 0, s); return i; };
  const order = [at('class="cg-meta"'), at('id="powGifts"'), at('id="powToday"'), at('class="cg-canyon"'), at('data-go="planner"'), at('data-hqtab="roster"'), at('class="cg-tools"'), at('class="cg-change"')];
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

test('HQ without a member list still has the live parts, Canyon and every tool', () => {
  const html = H.homeHtml({ server: 713, rosterMissing: '<section class="panel load-error">The member list could not load</section>' });
  assert.match(html, /could not load/);
  for (const s of ['id="powGifts"', 'id="powToday"', 'data-canyon="2"', 'data-go="planner"', 'data-hqtab="cities"']) assert.ok(html.includes(s), s);
  assert.match(text(html), /Members stats and art/);
  assert.match(text(html), /Membership changes show after the next verified comparison\./);
});

test('the menu has every page in four groups, Canyon first, and Get the app only when it is not installed', () => {
  const html = H.menuHtml({ sisters });
  const groups = [...html.matchAll(/<h3>([^<]+)<\/h3>/g)].map(m => m[1]);
  assert.deepEqual(groups, ['War room', 'Alliance', 'Tools', 'Creative']);
  const labels = buttons(html).map(b => b.label);
  assert.deepEqual(labels.slice(0, 4), ['Canyon Team 1', 'Canyon Team 2', 'Events', 'Codes and roses']);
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

test('linked, HQ leads with the player, then the alliance line, codes with the player ID, Canyon, Planner and Members', () => {
  const html = home({ me: ME, plan: PLAN });
  const at = s => { const i = html.indexOf(s); assert.ok(i >= 0, s); return i; };
  const order = [at('class="cg-me"'), at('class="cg-meta"'), at('id="powGifts"'), at('class="cg-id'), at('id="powToday"'), at('id="cgCanyonMe"'), at('data-go="planner"'), at('data-hqtab="roster"'), at('class="cg-tools"')];
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  const card = html.match(/<button class="cg-me"[\s\S]*?<\/button>/)[0];
  assert.match(card, /data-go="me"/);
  assert.equal(text(card), 'Conq86 P0W · R3 · HQ 32 1.2B +12M since Dec 6 #14 of 98 by power My Player →');
  assert.match(card, /me-delta me-up/);
  assert.match(text(html), /Your player ID 1871970987000713 Copy/);
  assert.match(html, /data-me="copy"/);
  assert.match(text(home({ me: ME, copied: true })), /Copied ✓/);
  assert.match(text(html), /POW Planner Next: HQ 32 → 33 · 2 more planned/);
  assert.match(text(html), /Members You’re #14 of 98 by power/);
  assert.doesNotMatch(html, /cg-linkme/);
});

test('linked, the Find my player tile becomes My player; unlinked it opens search', () => {
  const tools = h => buttons(h.match(/<div class="cg-tools">([\s\S]*?)<\/div>/)[1]);
  const linked = tools(home({ me: ME })), plain = tools(home());
  assert.equal(linked[2].label, 'My player'); assert.match(linked[2].attrs, /data-go="me"/);
  assert.equal(plain[2].label, 'Find my player'); assert.match(plain[2].attrs, /data-menu="find"/);
  assert.equal(linked.length, 9);
});

test('unlinked, one line offers to link and can be hidden; hidden, the page is as it was', () => {
  const html = home();
  assert.match(text(html), /Link your player to make this page yours\. Link my player → Hide/);
  assert.match(html, /data-go="me"[^>]*>Link my player/);
  assert.match(html, /data-me="hidehome"/);
  assert.ok(html.indexOf('cg-linkme') < html.indexOf('cg-meta'));
  const hidden = home({ linkHidden: true });
  assert.doesNotMatch(hidden, /cg-linkme|data-me=/);
  assert.doesNotMatch(hidden, /cg-me\b|cg-id|cgCanyonMe/);
});

test('the linked Canyon card says where the plans send the player, then opens that team', () => {
  const C = (c, last) => H.meCanyonHtml(c, last);
  assert.match(text(C(null)), /Checking this week’s plans for your spot… Team 1 plan Team 2 plan/);
  assert.match(C(null, 2), /class="cg-team last" data-canyon="2"/);
  assert.match(text(C({ error: true })), /couldn’t be checked right now/);
  assert.match(text(C({ teams: [] })), /You’re not named in either team’s plan this week\. Follow your squad’s orders\./);
  const one = C({ teams: [{ team: 2, spots: [{ phase: 1, phaseLabel: 'Before the military bases open', placeLabel: 'Our Field Hospital' }] }] });
  assert.equal(text(one), 'Canyon Clash Your spot on Team 2 this week Phase 2 · Before the military bases open Our Field Hospital Team 1 plan Open my spot on Team 2');
  assert.match(one, /class="cg-team last" data-canyon="2">Open my spot on Team 2/);
  assert.match(one, /id="cgCanyonMe"/);
  const both = C({ teams: [{ team: 1, spots: [{ phase: 0, placeLabel: 'Our Base' }] }, { team: 2, spots: [{ phase: 2, placeLabel: 'Energy Station' }] }], stale: true });
  assert.match(text(both), /both teams’ plans this week Team 1 · Phase 1 Our Base Team 2 · Phase 3 Energy Station From this device’s saved copy/);
  assert.equal((both.match(/class="cg-team last"/g) || []).length, 2);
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
  assert.equal(text(html.match(/<button class="cg-me"[\s\S]*?<\/button>/)[0]), 'Gone Not in the latest member lists My Player →');
  assert.doesNotMatch(html, /cgCanyonMe|cg-linkme/);
  assert.match(html, /data-canyon="1"[^>]*>Team 1 plan/);
});

test('the personal parts are styled, and headquarters.js wires them', () => {
  const css = ['headquarters.css', 'gifts.css', 'events.css'].map(read).join('');
  const html = [home({ me: ME, plan: PLAN }), home(), H.meCanyonHtml({ teams: [{ team: 1, spots: [{ phase: 0, placeLabel: 'X' }] }], stale: true })].join('');
  for (const c of new Set([...html.matchAll(/class="([^"]+)"/g)].flatMap(m => m[1].split(/\s+/)).filter(c => /^cg/.test(c)))) assert.match(css, new RegExp(`\\.${c.replace(/-/g, '\\-')}\\b`), c);
  for (const c of ['member-row.me-row', 'you-tag']) assert.match(css, new RegExp(`\\.${c.replace(/[-.]/g, m => '\\' + m)}`), c);
  const js = read('headquarters.js');
  assert.match(js, /\.\.\.homeMe\(\)/);                                    // HQ gets the player
  assert.match(js, /a === 'hidehome'/);                                    // Hide is handled
  assert.match(js, /state\.view === 'me' \|\| state\.view === 'hq'\) fillCanyon\(\)/);   // HQ fills its Canyon card
  assert.match(js, /member-row\$\{p\.uid === mine \? ' me-row' : ''\}/);     // Members marks You
  assert.match(js, /planSummary/);
});

'use strict';
// The My Player page (me-view.js) and how headquarters.js and index.html wire it up: linking yourself,
// the page once linked, and every button reaching a handler. Uses the real reads for the numbers.
const assert = require('node:assert/strict'), { test } = require('node:test');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const Me = require('../me-core.js');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const roster = JSON.parse(read('data/roster/latest.json')), growth = JSON.parse(read('data/roster/growth.json'));
const ctx = { String, Object, Array, Math, JSON, Number, Intl };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('me-view.js'), ctx, { filename: 'me-view.js' });
const V = ctx.POWMeView;
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const SHAWN = '1871970987000713';
const list = Me.people([{ key: 'p0w', label: 'POW', members: roster.members }]);

test('linking starts with one box for a name or the player ID, and says what it saves', () => {
  const html = V.linkHtml({ query: '', hits: [], readAt: 'Dec 12' });
  assert.match(html, /<input id="meFind"/);
  assert.match(text(html), /Make this site yours/);
  assert.match(text(html), /Type at least 2 letters/);
  const found = V.linkHtml({ query: 'conq', hits: Me.search(list, 'conq') });
  assert.match(found, new RegExp(`data-me="pick" data-pick="p0w\\|${SHAWN}"`));
  assert.match(text(V.linkHtml({ query: '1234567890123', hits: [] })), /No member with that player ID/);
  assert.match(text(V.linkHtml({ query: 'zzzz', hits: [] })), /No member with that name/);
  assert.equal(V.hitsHtml({ query: 'conq', hits: Me.search(list, 'conq') }).includes('Conq86'), true);
});

test('picking yourself asks once, with the ID to check against the game', () => {
  const pick = Me.search(list, SHAWN)[0];
  const html = V.linkHtml({ query: SHAWN, hits: [pick], pick });
  assert.match(text(html), /Is this you\? Conq86 POW · R3 · HQ 32/);
  assert.match(text(html), new RegExp('Player ID ' + SHAWN));
  assert.match(html, /data-me="confirm">That’s me/);
  assert.match(html, /data-me="cancel">Not me/);
  assert.match(text(html), /Saved on this device only/);
  assert.match(V.linkHtml({ changing: true }), /data-me="cancel">Keep my player/);
});

test('a linked player who is in no read gets a plain explanation and a way out', () => {
  const html = V.missingHtml({ me: { uid: '1000000000000001', name: 'Gone<b>', alliance: 'p0w' }, readAt: 'Dec 12' });
  assert.match(html, /Gone&lt;b&gt;/);
  assert.match(html, /data-me="change"/);
  assert.match(html, /data-me="unlink"/);
});

test('the linked page: numbers, place, progress, where you are behind, planner, codes and actions', () => {
  const row = roster.members.find(m => m.uid === SHAWN);
  const st = Me.standing(SHAWN, roster.members, growth.days), pe = Me.peers(SHAWN, roster.members);
  const html = V.pageHtml({ me: { uid: SHAWN, name: 'Conq86', alliance: 'p0w' }, player: { name: row.name, label: 'POW', rank: row.allianceRank, power: row.power, kills: row.kills, hq: row.hq, readAt: 'Dec 12' },
    standing: st, sinceDay: 'Dec 11', peers: pe, boards: [{ label: 'Power', text: '#40 on server 713' }], details: true, closest: '1601671101000713' });
  const t = text(html);
  assert.match(t, /My Player Conq86 POW · R3 · HQ 32 · read Dec 12/);
  assert.match(t, new RegExp(`#${st.place} of ${st.of} In POW by power`));
  assert.match(t, /since Dec 11/);
  assert.match(t, /Where you’re behind/);
  if (pe) assert.match(t, new RegExp(`${pe.count} members at HQ 32`));
  assert.match(t, /State rankings Power #40 on server 713/);
  assert.match(html, /data-go="planner"/);
  assert.match(html, new RegExp(`<code>${SHAWN}</code><button class="btn" data-me="copy">Copy my player ID`));
  assert.match(html, /href="https:\/\/last-z\.com\/#\/en\/order"/);
  assert.match(html, new RegExp(`data-member="${SHAWN}"`));
  assert.match(html, new RegExp(`data-compare="${SHAWN}\\|1601671101000713"`));
  assert.match(html, /data-me="change"/);
  assert.match(html, /data-me="unlink"/);
  assert.match(V.pageHtml({ me: { uid: SHAWN }, player: {}, copied: true }), /Copied ✓/);
  // Without the artwork join the member pop-up can't open, so the page offers no button that does nothing.
  assert.doesNotMatch(V.pageHtml({ me: { uid: SHAWN }, player: {} }), /data-member=|data-compare=/);
});

test('where you are behind names the biggest gap, or says you are even, and waits for data', () => {
  const rows = (mine) => ['building', 'research', 'army', 'hero', 'vehicle'].map((part, i) => ({ part, mine: mine[i], avg: 100, gap: mine[i] - 100, ratio: mine[i] / 100 }));
  const behind = V.behindHtml({ hq: 30, spread: 0, count: 5, rows: rows([100, 60, 80, 100, 100]), behind: ['research', 'army'], atDay: 'Dec 11' });
  assert.match(text(behind), /Research is your biggest gap: 40 under the average of 5 members at HQ 30\. Army is behind too\./);
  assert.match(behind, /class="me-part me-lag"><span>Research/);
  const even = V.behindHtml({ hq: 30, spread: 1, count: 4, rows: rows([100, 95, 120, 100, 100]), behind: [] });
  assert.match(text(even), /at or near the average of 4 members at HQ 29 to 31 in every part\. Research is closest to falling behind, 5% under\./);
  assert.match(text(V.behindHtml(null)), /shows once your profile has been read/);
});

test('every My Player button reaches a handler, and the scripts load in order', () => {
  const hq = read('headquarters.js'), sel = hq.match(/e\.target\.closest\('(button\[data-[^']+)'\)/)[1];
  assert.match(sel, /button\[data-me\]/);
  for (const a of ['pick', 'confirm', 'cancel', 'change', 'unlink', 'copy']) assert.match(hq, new RegExp(`a === '${a}'`), a);
  assert.match(hq, /e\.target\.id === 'meFind'/);
  const scripts = [...read('index.html').matchAll(/<script src="([^"?]+)/g)].map(m => m[1]);
  const at = f => { const i = scripts.indexOf(f); assert.ok(i >= 0, f); return i; };
  assert.ok(at('me-core.js') < at('planner.js'));
  assert.ok(at('me-view.js') < at('headquarters.js'));
});

test('the menu lists My player under Tools', () => {
  const H = (() => { const c = { String, Object, Array, Math, JSON }; c.window = c; vm.createContext(c); vm.runInContext(read('hq-home.js'), c); return c.POWHome; })();
  const me = H.places({}).find(p => p.id === 'me');
  assert.deepEqual([me.label, me.group, me.act[0], me.act[1]], ['My player', 'tools', 'go', 'me']);
  assert.match(H.searchHtml('uid', [], {}), /data-go="me"/);
});

test('the planner keeps one link with the rest of the site', () => {
  const src = read('planner.js');
  const pick = src.slice(src.indexOf('function pickProfile('), src.indexOf('\n  }', src.indexOf('function pickProfile(')));
  assert.match(pick, /window\.POWMe\.set\(\{uid:p\.uid,name:p\.name,alliance:p\.key\}\)/);
  for (const f of ['function save() {', 'function render() {']) {
    const body = src.slice(src.indexOf(f), src.indexOf(f) + 200);
    assert.match(body, /syncMe\(\)/, f);
  }
  assert.match(src, /if\(restored\.player&&window\.POWMe&&!window\.POWMe\.get\(\)\)window\.POWMe\.set\(restored\.player\)/);
});

test('My Player shows the Canyon spots, says when you are not named, and never invents one', () => {
  const loading = V.canyonHtml(null);
  assert.match(loading, /id="meCanyon"/);
  assert.match(text(loading), /Checking this week’s plans/);
  const found = V.canyonHtml({ teams: [{ team: 2, spots: [{ phase: 1, phaseLabel: 'Before the military bases open', placeLabel: 'Our Field Hospital', note: '' }] }], stale: false });
  assert.match(text(found), /Team 2 Phase 2 · Before the military bases open Our Field Hospital/);
  assert.match(found, /data-canyon="2">Open my spot on Team 2/);
  const none = V.canyonHtml({ teams: [], stale: true });
  assert.match(text(none), /not named in either team’s plan/);
  assert.match(text(none), /saved copy, so it may be out of date/);
  assert.match(none, /data-canyon="1"/);
  assert.match(text(V.canyonHtml({ error: true })), /couldn’t be checked/);
  assert.match(V.pageHtml({ me: { uid: SHAWN, name: 'Conq86' }, player: { name: 'Conq86' }, canyon: loading }), /id="meCanyon"/);
});

test('the site hands Canyon Clash the linked player and the roster, and fills My Player’s Canyon part', () => {
  const hq = read('headquarters.js');
  assert.match(hq, /who: meWho\(\), people: Me \? meLists\(\) : \[\]/);
  assert.match(hq, /if \(state\.view === 'me' \|\| state\.view === 'hq'\) fillCanyon\(\);/);
  assert.match(hq, /Me\.names\(me\.uid, name,/);   // old names from the membership log come along
  assert.match(hq, /a\.canyon === '2' \? 2 : a\.canyon === '1' \? 1 : null/);
});

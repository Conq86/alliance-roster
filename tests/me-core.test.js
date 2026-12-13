'use strict';
// "This is me" (me-core.js): the one saved player every page reads, carried over from the planner's old
// link, finding yourself by name or pasted ID, and the numbers on My Player, checked on the real reads.
const assert = require('node:assert/strict'), { test } = require('node:test');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const Me = require('../me-core.js');
const root = path.join(__dirname, '..');
const json = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const roster = json('data/roster/latest.json'), sister = json('data/alliances/p0wx/latest.json'), growth = json('data/roster/growth.json');
const SHAWN = '1871970987000713';

function memory(seed) {
  const m = new Map(Object.entries(seed || {}));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), dump: () => Object.fromEntries(m) };
}
const list = Me.people([{ key: 'p0w', label: 'POW', members: roster.members }, { key: 'p0wx', label: 'POWX', members: sister.members }]);

test('the ID the game copies is read whole, with or without spaces or a label', () => {
  assert.equal(Me.parseUid(SHAWN), SHAWN);
  assert.equal(Me.parseUid('  ID: 1871 9709 8700 0713 '), SHAWN);
  assert.equal(Me.parseUid('1871-9709-8700-0713'), SHAWN);
  for (const notId of ['Conq86', 'Wolf2024', '12345', '', null, '1871970987000713 and 1871970987000714']) assert.equal(Me.parseUid(notId), null, String(notId));
});

test('saving keeps only a real player, and a broken save reads as nobody', () => {
  const s = memory();
  assert.equal(Me.write(s, { uid: 'abc', alliance: 'p0w', name: 'x' }), null);
  assert.equal(Me.write(s, { uid: SHAWN, alliance: 'P0W!', name: 'x' }), null);
  const saved = Me.write(s, { uid: SHAWN, alliance: 'p0w', name: ' Conq86 ' }, new Date('2026-12-13T10:00:00Z'));
  assert.deepEqual(saved, { v: 1, uid: SHAWN, alliance: 'p0w', name: 'Conq86', linkedAt: '2026-12-13T10:00:00.000Z' });
  assert.deepEqual(Me.read(s), saved);
  Me.clear(s);
  assert.equal(Me.read(s), null);
  assert.equal(Me.read(memory({ [Me.KEY]: '{not json' })), null);
  assert.equal(Me.read(memory({ [Me.KEY]: JSON.stringify({ uid: '1', alliance: 'p0w', name: 'x' }) })), null);
});

test('a player who linked in the planner before is carried over once, and the planner save is left alone', () => {
  const planner = JSON.stringify({ v: 1, hq: 32, player: { uid: SHAWN, name: 'Conq86', alliance: 'p0w' } });
  const s = memory({ 'pow713.planner.v1': planner });
  const got = Me.migrate(s, new Date('2026-12-13T10:00:00Z'));
  assert.equal(got.uid, SHAWN);
  assert.equal(s.dump()['pow713.planner.v1'], planner);
  assert.equal(JSON.parse(s.dump()[Me.KEY]).uid, SHAWN);
  // Once linked here, this link decides, and unlinking stays unlinked: the planner's copy goes too,
  // with the rest of the planner save untouched.
  Me.write(s, { uid: '1234567890123', alliance: 'p0wx', name: 'Other' });
  assert.equal(Me.migrate(s).uid, '1234567890123');
  Me.clear(s);
  assert.equal(Me.migrate(s), null);
  assert.deepEqual(JSON.parse(s.dump()['pow713.planner.v1']), { v: 1, hq: 32 });
  assert.equal(Me.migrate(memory()), null);
  assert.equal(Me.migrate(memory({ 'pow713.planner.v1': '{"player":{"uid":"bad"}}' })), null);
});

test('finding yourself: part of a name, or the pasted ID, across both alliances', () => {
  const byId = Me.search(list, 'ID 1871970987000713');
  assert.equal(byId.length, 1);
  assert.deepEqual([byId[0].name, byId[0].key, byId[0].label], ['Conq86', 'p0w', 'POW']);
  assert.equal(Me.search(list, 'conq')[0].uid, SHAWN);
  assert.deepEqual(Me.search(list, 'c'), []);
  assert.deepEqual(Me.search(list, '9999999999999999'), []);
  assert.ok(Me.search(list, 'a').length === 0 && Me.search(list, 'an').length <= 6);
  assert.ok(list.some(p => p.key === 'p0wx'));
});

test('the linked player is found in the latest read by ID, even after a rename', () => {
  assert.equal(Me.locate({ uid: SHAWN, alliance: 'p0w', name: 'Old name' }, list).name, 'Conq86');
  assert.equal(Me.locate({ uid: '1000000000000001', alliance: 'p0w', name: 'Gone' }, list), null);
  assert.equal(Me.locate(null, list), null);
});

test('where you stand: place by power, and the change over the saved days', () => {
  const st = Me.standing(SHAWN, roster.members, growth.days);
  const ranked = roster.members.filter(m => Number.isFinite(m.power)).sort((a, b) => b.power - a.power);
  assert.equal(st.place, ranked.findIndex(m => m.uid === SHAWN) + 1);
  assert.equal(st.of, ranked.length);
  assert.equal(st.series.length, growth.days.length);
  const first = growth.days[0].members.find(m => m.uid === SHAWN), last = growth.days.at(-1).members.find(m => m.uid === SHAWN);
  assert.equal(st.change, last.power - first.power);
  assert.equal(st.since, growth.days[0].collectedAt);

  // With a fortnight saved, the change is over the last week, not since the first day.
  const day = (d, p) => ({ collectedAt: `2026-12-${String(d).padStart(2, '0')}T12:00:00Z`, members: [{ uid: 'u1', power: p, kills: p / 10 }] });
  const fortnight = Array.from({ length: 15 }, (_, i) => day(i + 1, 1000 + i * 10));
  const wk = Me.standing('u1', [{ uid: 'u1', power: 1140 }], fortnight);
  assert.equal(wk.since, '2026-12-08T12:00:00Z');
  assert.equal(wk.change, 70);
  assert.equal(wk.killsChange, 7);
  assert.equal(Me.standing('u1', [{ uid: 'u1', power: 1 }], [day(1, 1)]).change, null);
});

test('where you are behind: your power split next to members at your HQ', () => {
  const p = Me.peers(SHAWN, roster.members);
  const me = roster.members.find(m => m.uid === SHAWN);
  if (!me.profile || !me.profile.powerBreakdown) return assert.equal(p, null);
  assert.ok(p.count >= 3);
  assert.ok(p.hq === me.hq && (p.spread === 0 || p.spread === 1));
  assert.deepEqual(p.rows.map(r => r.part), Me.PARTS);
  for (const r of p.rows) assert.equal(r.gap, r.mine - r.avg);
  for (const k of p.behind) assert.ok(p.rows.find(r => r.part === k).ratio < 0.9);

  const split = (b, r, a, h, v) => ({ powerBreakdown: { building: b, research: r, army: a, hero: h, vehicle: v }, collectedAt: '2026-12-12T00:00:00Z' });
  const team = [
    { uid: 'me', hq: 30, profile: split(100, 50, 100, 100, 100) },
    { uid: 'a', hq: 30, profile: split(100, 100, 100, 100, 100) },
    { uid: 'b', hq: 31, profile: split(100, 100, 100, 100, 100) },
    { uid: 'c', hq: 29, profile: split(100, 100, 100, 100, 100) },
    { uid: 'd', hq: 33, profile: split(1, 1, 1, 1, 1) }
  ];
  const wide = Me.peers('me', team);
  assert.deepEqual([wide.spread, wide.count, wide.behind], [1, 3, ['research']]);
  assert.equal(Me.peers('me', team.slice(0, 3)), null);
  assert.equal(Me.peers('nobody', team), null);
});

test('the names you went by, so an older plan still finds you', () => {
  const log = { events: [
    { type: 'renamed', uid: 'u1', from: 'Wolfy', to: 'Wolf', at: '2026-12-10T00:00:00Z' },
    { type: 'renamed', uid: 'u1', from: 'Wolf', to: 'Lone Wolf', at: '2026-12-12T00:00:00Z' },
    { type: 'joined', uid: 'u1', name: 'Wolfy', at: '2026-12-01T00:00:00Z' },
    { type: 'renamed', uid: 'u2', from: 'X', to: 'Y', at: '2026-12-12T00:00:00Z' }] };
  assert.deepEqual(Me.names('u1', 'Lone Wolf', log), ['Lone Wolf', 'Wolf', 'Wolfy']);
  assert.deepEqual(Me.names('u3', 'Solo', log), ['Solo']);
});

test('in the browser it tells every page when the link changes', () => {
  const events = [];
  const ctx = { localStorage: memory(), CustomEvent: function (t, o) { this.type = t; this.detail = o.detail; }, dispatchEvent: e => events.push(e) };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'me-core.js'), 'utf8'), ctx);
  assert.equal(ctx.POWMe.get(), null);
  ctx.POWMe.set({ uid: SHAWN, alliance: 'p0w', name: 'Conq86' });
  assert.equal(ctx.POWMe.get().uid, SHAWN);
  ctx.POWMe.unlink();
  assert.equal(ctx.POWMe.get(), null);
  assert.deepEqual(events.map(e => [e.type, e.detail && e.detail.uid]), [['pow:me', SHAWN], ['pow:me', null]]);
});

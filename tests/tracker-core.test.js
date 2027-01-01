'use strict';
// The Player tracker: find a player by name, an old name or ID; the watchlist board stays at most 10
// distinct player IDs; a watched player's new name, alliance or move shows; the web app refuses bad lists.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const T = require('../tracker-core.js');
const root = path.join(__dirname, '..');

const index = { players: {
  '1710576364000713': { name: 'Trip2ER', tag: 'ZRPX', power: 517171361, hq: 35, seen: '2027-01-01T12:00:00Z',
    names: [{ name: 'Trip2ER', first: '2026-12-01T00:00:00Z', last: '2027-01-01T12:00:00Z' }], tags: [{ tag: 'ZRPX', first: '2026-12-01T00:00:00Z', last: '2027-01-01T12:00:00Z' }],
    spot: { x: 500, y: 480, at: '2027-01-01T12:00:00Z' }, onMap: true },
  '9000000000713': { name: 'N3wName', tag: 'BAD', power: 1000, hq: 20, seen: '2027-01-02T12:00:00Z',
    names: [{ name: 'Trouble', first: '2026-12-20T00:00:00Z', last: '2026-12-31T00:00:00Z' }, { name: 'N3wName', first: '2027-01-02T00:00:00Z', last: '2027-01-02T12:00:00Z' }],
    tags: [{ tag: 'ZZZ', first: '2026-12-20T00:00:00Z', last: '2026-12-31T00:00:00Z' }, { tag: 'BAD', first: '2027-01-02T00:00:00Z', last: '2027-01-02T12:00:00Z' }],
    spot: { x: 400, y: 600, at: '2027-01-02T12:00:00Z' }, prevSpot: { x: 100, y: 200, at: '2027-01-01T12:00:00Z' }, onMap: false } } };
const players = T.list(index);

test('search finds a player by ID, by current name, and by an old name', () => {
  assert.deepEqual(T.search(players, '9000000000713').map(p => p.uid), ['9000000000713']);
  assert.deepEqual(T.search(players, 'trip').map(p => p.name), ['Trip2ER']);
  const old = T.search(players, 'troub');
  assert.equal(old.length, 1); assert.equal(old[0].name, 'N3wName'); assert.equal(old[0].matchedOld, 'Trouble');
  assert.deepEqual(T.search(players, 't'), []);
  // Ø, as in MØRAX, is found by a plain O (found on the PC test, Jan 1 2027).
  const morax = T.list({ players: { '1188285064000713': { name: 'MØRAX', names: [{ name: 'MØRAX LIMBUS', first: 'a', last: 'a' }, { name: 'MØRAX', first: 'b', last: 'b' }] } } });
  assert.deepEqual(T.search(morax, 'morax').map(p => p.uid), ['1188285064000713']);
  assert.equal(T.search(morax, 'morax limbus')[0].matchedOld, 'MØRAX LIMBUS');
  assert.deepEqual(T.search(players, '123456789'), []);
});

test('the watchlist is at most 10 distinct player IDs, and adding or removing keeps it that way', () => {
  const many = { players: Array.from({ length: 12 }, (_, i) => ({ uid: String(1000000000000 + i) })).concat([{ uid: 'x1' }, { uid: '1000000000000' }]) };
  const b = T.cleanWatch(many);
  assert.equal(b.players.length, 10);
  assert.match(T.add(b, { uid: '2000000000000' }).error, /holds 10/);
  assert.match(T.add(b, { uid: '1000000000000' }).error, /already/);
  assert.match(T.add({ players: [] }, { uid: 'abc' }).error, /player ID/);
  const one = T.add({ players: [] }, { uid: '9000000000713', note: 'hits farms', by: 'Conq', at: '2027-01-01T00:00:00Z', name: 'Trouble', tag: 'ZZZ' }).board;
  assert.deepEqual(one.players[0], { uid: '9000000000713', note: 'hits farms', by: 'Conq', at: '2027-01-01T00:00:00Z', name: 'Trouble', tag: 'ZZZ' });
  assert.deepEqual(T.remove(one, '9000000000713').players, []);
});

test('a watched player who changed name and alliance and moved is flagged', () => {
  const board = { players: [{ uid: '9000000000713', at: '2027-01-01T00:00:00Z', name: 'Trouble', tag: 'ZZZ' }, { uid: '1710576364000713', at: '2026-12-30T00:00:00Z', name: 'Trip2ER', tag: 'ZRPX' }, { uid: '5555555555713' }] };
  const rows = T.watched(board, players, { players: { '5555555555713': { name: 'Profile only' } } });
  assert.deepEqual(rows[0].flags, ['new name', 'changed alliance', 'moved', 'not on the map now']);
  assert.deepEqual(rows[1].flags, []);
  assert.deepEqual([rows[2].name, rows[2].flags], ['Profile only', ['not seen by the daily read yet']]);
  assert.equal(T.spotText(rows[1].player.spot), 'X:500 Y:480');
});

test('the web app refuses a watchlist that is too long, has a bad ID or a repeat, and keeps only its fields', () => {
  // A Windows checkout can have CRLF line endings; the file means the same either way.
  const gs = fs.readFileSync(path.join(root, 'apps-script', 'submissions', 'Code.gs'), 'utf8').replace(/\r\n/g, '\n');
  const ctx = { fail_: m => { throw new Error(m); } };
  vm.createContext(ctx);
  vm.runInContext(gs.match(/function text_\([\s\S]*?\n}\n/)[0] + gs.match(/var WATCH_MAX[\s\S]*?\nfunction watchCheck_\([\s\S]*?\n}\n/)[0], ctx);
  const ok = { players: [{ uid: '9000000000713', note: 'x', extra: 'dropped', name: 'Trouble' }], junk: 1 };
  ctx.watchCheck_(ok);
  assert.deepEqual(JSON.parse(JSON.stringify(ok)), { players: [{ uid: '9000000000713', note: 'x', by: '', at: '', name: 'Trouble', tag: '' }] });
  assert.throws(() => ctx.watchCheck_({ players: Array.from({ length: 11 }, (_, i) => ({ uid: String(1000000 + i) })) }), /at most 10/);
  assert.throws(() => ctx.watchCheck_({ players: [{ uid: '12a' }] }), /player ID/);
  assert.throws(() => ctx.watchCheck_({ players: [{ uid: '1234567' }, { uid: '1234567' }] }), /twice/);
  assert.match(gs, /watch: \{ tab: 'Watch', keyProp: 'WARROOM_KEY', slot: \/\^main\$\/, check: watchCheck_ \}/);
  assert.match(gs, /if \(k\.check\) k\.check\(data\);/);
});

test('the page is on the site: its address, its HQ tile and its scripts', () => {
  const R = require('../hq-route.js');
  assert.equal(R.parse('?view=tracker&id=9000000000713').find, '9000000000713');
  assert.equal(R.build(R.parse('?view=tracker&id=9000000000713')), '?view=tracker&id=9000000000713');
  assert.equal(R.parse('?view=tracker&id=abc').find, null);
  for (const old of ['watchlist', 'wanted', 'hunt', 'players']) assert.equal(R.parse('?view=' + old).view, 'tracker', old);
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /tracker-core\.js\?v=[^"]+"><\/script><script src="tracker\.js\?v=/);
  assert.match(html, /tracker\.css\?v=/);
  assert.match(fs.readFileSync(path.join(root, 'hq-home.js'), 'utf8'), /\['tracker', 'Hunt the watchlist'\]/);
});

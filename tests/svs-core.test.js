'use strict';
// The SvS plan: the map file, HQ placement rules, painted ground, missile zones and cleaning a plan.
const assert = require('node:assert/strict'), { test } = require('node:test');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const S = require('../svs-core.js');
const root = path.join(__dirname, '..');
const read = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const map = S.checkMap(read('data/svs/map.json'));
const empty = () => S.clean({ alliances: [{ tag: 'P0W' }, { tag: 'ENEMY', color: '#ff0000' }] }, map).plan;

test('the shipped map is the one measured in the game', () => {
  assert.equal(map.hqRadius, 1); assert.equal(map.minHqDistance, 3); assert.equal(map.confirmed, true);
  assert.deepEqual(map.landmarks.map(l => [l.id, l.x, l.y, l.radius]),
    [['capital', 500, 500, 4], ['turret-1', 492, 516, 2], ['turret-2', 492, 484, 2], ['turret-3', 515, 499, 2]]);
  const r = S.clean(read('data/svs/plan.json'), map);
  assert.equal(r.dropped, 0); assert.deepEqual(r.plan.alliances.map(a => a.tag), ['P0W', 'P0WX']);
});

test('hex distance matches every tile tapped in the game on Dec 31', () => {
  // Inside the capital (radius 4) and just outside it.
  for (const [x, y] of [[504, 500], [500, 504]]) assert.equal(S.landmarkAt(map, x, y).id, 'capital', `${x},${y}`);
  for (const [x, y] of [[505, 500], [495, 500], [500, 505], [503, 504]]) assert.notEqual((S.landmarkAt(map, x, y) || {}).id, 'capital', `${x},${y}`);
  // Turret 1 (radius 2).
  for (const [x, y] of [[494, 516], [492, 518]]) assert.equal(S.landmarkAt(map, x, y).id, 'turret-1');
  for (const [x, y] of [[495, 516], [489, 516], [492, 519], [494, 518]]) assert.equal(S.landmarkAt(map, x, y), null, `${x},${y}`);
  // Every turret is 16 tiles from the capital; the zone corners are 35 out and the next tiles 36.
  for (const l of map.landmarks.slice(1)) assert.equal(S.dist(500, 500, l.x, l.y), 16);
  for (const [x, y] of [[482, 465], [517, 465], [465, 500], [535, 500], [482, 535], [517, 535]]) assert.equal(S.dist(500, 500, x, y), 35);
  for (const [x, y] of [[482, 464], [482, 536], [464, 500]]) assert.equal(S.dist(500, 500, x, y), 36);
  assert.equal(S.inZone(map, 482, 465), true); assert.equal(S.inZone(map, 482, 464), false);
  // The pointId the map requests use for Turret 1 is Y * 1000 + X + 1.
  assert.equal(516 * 1000 + 492 + 1, 516493);
  assert.deepEqual([S.ring(0, 0, 4).length, S.ring(9, 9, 2).length, S.ring(0, 1, 1).length], [61, 19, 7]);
});

test('a broken map file stops with a plain reason', () => {
  assert.throws(() => S.checkMap({ bounds: { x0: 0, y0: 0, x1: 0, y1: 10 }, hqRadius: 1 }), /bounds must be a box/);
  assert.throws(() => S.checkMap({ bounds: { x0: 0, y0: 0, x1: 10, y1: 10 }, hqRadius: 9 }), /hqRadius/);
  assert.throws(() => S.checkMap({ bounds: { x0: 0, y0: 0, x1: 10, y1: 10 }, hqRadius: 1, landmarks: [{ id: 'a', x: 1, y: 1, radius: 1 }, { id: 'a', x: 2, y: 2, radius: 1 }] }), /twice/);
});

test('an HQ needs free ground inside the area, off landmarks, and 3 tiles from other HQs', () => {
  const plan = empty();
  assert.equal(S.hqProblem(plan, map, 470, 470, -1), '');
  assert.match(S.hqProblem(plan, map, 540, 470, -1), /runs off/);
  assert.match(S.hqProblem(plan, map, 505, 500, -1), /Capital/, 'its edge would sit on the capital');
  plan.hqs.push({ x: 470, y: 470, name: 'Conq86', uid: '', tag: 'P0W' });
  assert.match(S.hqProblem(plan, map, 472, 470, -1), /overlaps Conq86/);
  assert.equal(S.hqProblem(plan, map, 472, 470, 0), '', 'an HQ being moved does not block itself');
  assert.equal(S.hqProblem(plan, map, 473, 470, -1), '', 'three tiles apart is fine');
  assert.equal(S.hqAt(plan, map, 471, 470), 0); assert.equal(S.hqAt(plan, map, 472, 470), -1);
});

test('missile zones mark the HQs they reach', () => {
  const plan = empty();
  plan.hqs.push({ x: 470, y: 470, name: 'A', uid: '', tag: 'P0W' }, { x: 480, y: 470, name: 'B', uid: '', tag: 'P0W' });
  plan.strikes.push({ x: 474, y: 470, r: 3 });
  assert.equal(S.hqHit(plan, map, plan.hqs[0]), true);   // its edge (471) is 3 steps from 474
  assert.equal(S.hqHit(plan, map, plan.hqs[1]), false);
  assert.equal(S.inStrike(plan.strikes[0], 477, 470), true); assert.equal(S.inStrike(plan.strikes[0], 478, 470), false);
});

test('painted ground saves short, reads back the same, and one tile has one owner', () => {
  const sets = {};
  assert.equal(S.paint(sets, map, 480, 480, 1, 'P0W'), 7);
  S.paint(sets, map, 481, 480, 0, 'ENEMY');
  assert.equal(sets.P0W.size, 6); assert.equal(sets.ENEMY.size, 1);
  assert.equal(S.paint(sets, map, 480, 480, 0, null), 1, 'erase');
  const text = S.encodeTiles(sets.P0W);
  assert.deepEqual([...S.decodeTiles(text, map)].sort(), [...sets.P0W].sort());
  assert.equal(S.decodeTiles('479:1-5;bad;480:470', map).size, 1, 'tiles outside the map and bad pieces are skipped');
  assert.ok(S.paint(sets, map, 460, 460, 2, 'P0W') < 19, 'the brush stops at the map edge');
});

test('cleaning drops what does not fit and keeps the rest', () => {
  const r = S.clean({ title: '  War\u0007 one ', alliances: [{ tag: 'P0W', color: 'red' }, { tag: 'P0W' }, { tag: '<b>' }],
    hqs: [{ x: 470, y: 470, name: 'Conq86', uid: '1871970987000713', tag: 'P0W' }, { x: 470.4, y: 470, name: 'dup' }, { x: 999, y: 1 }, { x: 476, y: 476, uid: 'x', tag: 'NOPE' }],
    strikes: [{ x: 480, y: 480, r: 99 }, { x: 480, y: 480, r: 4 }], flags: [{ x: 490, y: 490, label: 'Rally', color: '#00FF00' }],
    zones: [{ tag: 'P0W', tiles: '470:470-472' }, { tag: 'GHOST', tiles: '470:480' }],
    turrets: { 'turret-1': { tag: 'P0W', note: 'hold' }, 'made-up': { tag: 'P0W' } }, notes: ['a', '', 'b'] }, map);
  const p = r.plan;
  assert.equal(p.title, 'War one');
  assert.deepEqual(p.alliances, [{ tag: 'P0W', color: S.PALETTE[0] }]);
  assert.deepEqual(p.hqs.map(h => [h.x, h.y, h.uid, h.tag]), [[470, 470, '1871970987000713', 'P0W'], [476, 476, '', '']]);
  assert.deepEqual(p.strikes, [{ x: 480, y: 480, r: 4 }]);
  assert.equal(p.flags[0].color, '#00ff00');
  assert.deepEqual(p.zones, [{ tag: 'P0W', tiles: '470:470-472' }]);
  assert.deepEqual(Object.keys(p.turrets), ['turret-1']);
  assert.deepEqual(p.notes, ['a', 'b']);
  assert.ok(r.dropped >= 6, String(r.dropped));
});

test('a linked player finds their HQ by ID first, then by any name they have gone by', () => {
  const p = empty();
  p.hqs.push({ x: 470, y: 470, name: 'OldName', uid: '1871970987000713', tag: 'P0W' }, { x: 480, y: 480, name: 'Typed', uid: '', tag: 'P0W' });
  assert.equal(S.findMine(p, { uid: '1871970987000713', names: ['NewName'] }).length, 1);
  assert.equal(S.findMine(p, { uid: '9', names: ['typed'] })[0].name, 'Typed');
  assert.equal(S.findMine(p, null).length, 0);
});

test('a plan too big to store is refused before it is sent', () => {
  const p = empty(); p.notes = [];
  for (let i = 0; i < 400; i++) p.notes.push('x'.repeat(300));
  assert.throws(() => S.serialize(p), /too big/);
  assert.doesNotThrow(() => S.serialize(empty()));
});

test('the SvS page has its own address, and the editor too', () => {
  const ctx = { URLSearchParams }; ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'hq-route.js'), 'utf8'), ctx);
  const R = ctx.POWRoute;
  assert.equal(R.parse('?view=svs').view, 'svs'); assert.equal(R.parse('?view=svs&edit=1').edit, true);
  assert.equal(R.parse('?view=war').view, 'svs');
  assert.equal(R.build({ view: 'svs', edit: true }), '?view=svs&edit=1');
  assert.equal(R.build({ view: 'svs', edit: false }), '?view=svs');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  for (const f of ['board-store.js', 'svs-core.js', 'svs.js']) assert.ok(html.indexOf('src="' + f) > 0 && html.indexOf('src="' + f) < html.indexOf('src="headquarters.js'), f);
  assert.match(fs.readFileSync(path.join(root, 'hq-home.js'), 'utf8'), /id: 'svs', label: 'SvS plan'/);
});

test('a tap on the drawn hex map lands on the tile drawn there', () => {
  const ctx = { Math, Object, Array, JSON, Set, Number, String, Promise }; ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'svs-core.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'svs.js'), 'utf8'), ctx);
  const m = ctx.POWSvsCore.checkMap(read('data/svs/map.json'));
  for (const px of [4, 10, 23]) {
    const G = ctx.POWSvs.geo(m, px);
    for (let y = 461; y < 540; y += 7) for (let x = 461; x < 540; x += 5) {
      const t = ctx.POWSvs.tileAtPoint(m, px, G.cx(x, y) + px * .2, G.cy(y) - px * .2);
      assert.deepEqual([t.x, t.y], [x, y], `${x},${y} at ${px}px`);
    }
  }
});

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const S = require('../statemap-core.js');

const doc = { tiles: { '516493': { x: 492, y: 516, name: 'A', tag: 'P0W' }, '1': { x: 0, y: 0, name: 'B', tag: 'ZZZ' }, '2': { x: 1, y: 0, tag: 'ZZZ' }, '3': { x: 2, y: 0, tag: 'YYY' }, bad: { x: 'q' } } };

test('tiles keep id, x and y and skip broken rows', () => {
  const t = S.tiles(doc);
  assert.strictEqual(t.length, 4);
  assert.deepStrictEqual(t.find(x => x.id === 516493), { id: 516493, x: 492, y: 516, name: 'A', tag: 'P0W' });
});

test('odd rows sit half a tile right', () => {
  assert.deepStrictEqual(S.centre(0, 0), { cx: 0.5, cy: 0.5 * S.ROW });
  assert.strictEqual(S.centre(0, 1).cx, 1);
});

test('our alliances keep their colours; others by tiles held', () => {
  const c = S.colours(S.tiles(doc));
  assert.strictEqual(c.P0W, '#ffc83d');
  assert.notStrictEqual(c.ZZZ, c.YYY);
});

test('shields still up, soonest first, with time left', () => {
  const now = Date.parse('2026-12-31T20:00:00Z');
  const list = [{ x: 0, y: 0, shieldEnd: '2026-12-31T23:00:00Z' }, { x: 1, y: 0, shieldEnd: '2026-12-31T20:30:00Z' }, { x: 2, y: 0, shieldEnd: '2026-12-31T19:00:00Z' }];
  const up = S.shields(list, now);
  assert.deepStrictEqual(up.map(t => t.x), [1, 0]);
  assert.strictEqual(S.leftText(up[0].left), '30 min');
  assert.strictEqual(S.leftText(3 * 3600e3 + 5 * 60e3), '3 h 5 min');
  assert.strictEqual(S.leftText(2 * 86400e3 + 3600e3), '2 d 1 h');
  assert.strictEqual(S.leftText(-1), 'down');
});

test('nearest finds the tapped tile on the hex grid', () => {
  const t = S.tiles(doc), c = S.centre(492, 516);
  assert.strictEqual(S.nearest(t, c.cx + .2, c.cy, 1).id, 516493);
  assert.strictEqual(S.nearest(t, 300, 300, 1), null);
});

test('turret protection still on, and turret labels', () => {
  const now = Date.parse('2026-12-31T20:00:00Z');
  const list = [{ x: 492, y: 516, kind: 11, protectEnd: '2027-01-01T14:00:00Z' }, { x: 1, y: 1, kind: 11, protectEnd: '2026-12-29T02:00:00Z' }, { x: 2, y: 2, kind: 6, protectEnd: '2027-01-02T00:00:00Z' }];
  const on = S.protections(list, now);
  assert.deepStrictEqual(on.map(t => t.x), [492]);
  assert.strictEqual(S.label(on[0]), 'Turret · 492,516');
  assert.strictEqual(S.label({ x: 418, y: 698, name: '1stnotlast', tag: 'LyNx', level: 26 }), '1stnotlast [LyNx] · HQ 26 · 418,698');
});

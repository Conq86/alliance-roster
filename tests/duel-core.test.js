'use strict';
const test = require('node:test');
const assert = require('node:assert');
const D = require('../duel-core.js');

// Made-up points for the tests only; the real ones come from the game's tables.
const raw = { source: 'test', days: {
  2: [{ id: 'speed-build', label: 'Construction speed-up', unit: 'min', points: 10 }, { id: 'speed-any', label: 'Any speed-up', unit: 'min', points: 5 }],
  5: [{ id: 'speed-any', label: 'Any speed-up', unit: 'min', points: 8 }, { id: 'bad', label: 'x', points: -1 }],
  9: [{ id: 'x', label: 'x', points: 1 }] } };

test('clean keeps valid days and actions only', () => {
  const d = D.clean(raw);
  assert.deepStrictEqual(Object.keys(d.days), ['2', '5']);
  assert.strictEqual(d.days[5].length, 1);
  assert.ok(D.hasData(d));
  assert.ok(!D.hasData(D.clean({ days: {} })));
});

test('score adds points for what is planned that day', () => {
  const s = D.score(D.clean(raw), 2, { 'speed-build': 60, 'speed-any': 10 });
  assert.strictEqual(s.total, 650);
  assert.strictEqual(D.score(D.clean(raw), 3, { 'speed-build': 60 }).total, 0);
});

test('each item goes to the day it scores most', () => {
  const d = D.clean(raw), best = D.bestDays(d);
  assert.deepStrictEqual(best.find(b => b.id === 'speed-any').days.map(x => x.weekday), [5, 2]);
  assert.deepStrictEqual(D.plan(d, { 'speed-any': 100, 'speed-build': 10 }), { 2: 100, 5: 800 });
});

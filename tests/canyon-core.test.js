'use strict';
// Canyon Clash plans: what a plan may hold, finding your name, and the pins on the map.
const assert = require('node:assert/strict'), { test } = require('node:test');
const fs = require('node:fs'), path = require('node:path');
const C = require('../canyon-core.js');
const root = path.join(__dirname, '..');
const map = JSON.parse(fs.readFileSync(path.join(root, 'data', 'canyon', 'map.json'), 'utf8'));
const plans = JSON.parse(fs.readFileSync(path.join(root, 'data', 'canyon', 'plans.json'), 'utf8'));
const ids = map.places.map(p => p.id);

test('the map has unique places inside the drawing, and both teams have a starting plan', () => {
  assert.equal(new Set(ids).size, ids.length);
  for (const p of map.places) {
    assert.ok(p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100, p.id);
    assert.ok(['hq', 'core', 'captain', 'hospital', 'base', 'zone', 'water'].includes(p.kind), p.id);
    assert.ok(p.label, p.id);
  }
  assert.deepEqual(Object.keys(plans.teams).sort(), ['1', '2']);
  for (const t of ['1', '2']) assert.equal(C.clean(plans.teams[t], ids).dropped, 0, 'team ' + t);
});

test('MED’s Team 2 plan reads back whole', () => {
  const plan = C.clean(plans.teams['2'], ids).plan;
  assert.equal(plan.team, 2);
  assert.equal(plan.phases.length, 3);
  assert.equal(C.isEmpty(plan), false);
  assert.deepEqual(C.findName(plan, 'fawaz o').map(f => [f.phase, f.place]), [[1, 'enemy-military-base']]);
  assert.deepEqual(C.findName(plan, 'STATON').map(f => [f.phase, f.place]), [[2, 'core']]);
  assert.deepEqual(C.findName(plan, 'nobody here'), []);
});

test('Team 1’s May 8 plan reads back whole and every order fits the editor', () => {
  const plan = C.clean(plans.teams['1'], ids).plan;
  assert.equal(plan.team, 1);
  assert.deepEqual(plan.phases.map(p => p.label), ['0 to 5 min', '5 to 10 min', '10 to 15 min', '15 to 20 min']);
  for (const ph of plan.phases) {
    assert.deepEqual(ph.orders.map(o => o.squad), ['A', 'B', 'C', 'D'], ph.title);
    // The editor offers two places per order, so a starting plan must not hold more, or a save would drop them.
    for (const o of ph.orders) assert.ok(o.places.length >= 1 && o.places.length <= 2, ph.title + ' ' + o.squad);
  }
  assert.deepEqual(plan.phases[1].orders.filter(o => o.places[0] === 'captain').map(o => o.squad), ['A', 'D']);
  assert.deepEqual(plan.phases[3].orders.filter(o => o.places[0] === 'captain').map(o => o.squad), ['A', 'D']);
  assert.deepEqual(plan.phases.map(p => p.timers[0].at), ['00:00', '05:00', '10:00', '15:00']);
  assert.match(plan.notes.join(' '), /3 minute cooldown/);
});

test('bad entries are dropped, not fatal, and text is cut to size', () => {
  const r = C.clean({ team: 2, phases: [{ title: 'x'.repeat(500), orders: [{ squad: 'E', places: [] }, { squad: 'A', places: ['nowhere', 'core'], text: 'Go\n\tnow' }, { squad: 'B', places: [], text: '' }],
    timers: [{}, { at: '05:00', title: 'Captain', squads: ['A', 'Z'] }], assign: [{ place: 'moon', names: ['a'] }, { place: 'core', names: ['  Bob ', '', 7] }] }], notes: ['ok', 3] }, ids);
  const p = r.plan.phases[0];
  assert.equal(p.title.length, C.LIMITS.title);
  assert.deepEqual(p.orders, [{ squad: 'A', places: ['core'], text: 'Go now' }]); // the empty B line is left out quietly
  assert.deepEqual(p.timers[0].squads, ['A']);
  assert.deepEqual(p.assign, [{ place: 'core', names: ['Bob'], note: '' }]);
  assert.deepEqual(r.plan.notes, ['ok']);
  assert.equal(r.dropped, 4); // squad E, place nowhere, the empty timer and place moon; a blank name is just skipped
  assert.equal(C.clean({ team: 5 }, ids).plan.team, null);
  assert.equal(C.clean(null, ids).plan.phases.length, 0);
});

test('pins: one per place, squads in order, and your own place marked', () => {
  const phase = C.clean({ phases: [{ orders: [{ squad: 'C', places: ['core'] }, { squad: 'A', places: ['core', 'captain'] }],
    assign: [{ place: 'core', names: ['Conq86'] }, { place: 'our-hospital', names: ['MED'] }] }] }, ids).plan.phases[0];
  const pins = C.pins(phase, 'conq 86');
  assert.deepEqual(pins.map(p => [p.place, p.squads.join(''), p.you]), [['core', 'AC', true], ['captain', 'A', false], ['our-hospital', '', false]]);
});

test('a plan too big to store is refused before it is sent', () => {
  const big = { phases: [{ note: 'x'.repeat(41000) }] };
  assert.throws(() => C.serialize(big), /too long/);
  assert.doesNotThrow(() => C.serialize(C.clean(plans.teams['2'], ids).plan));
});

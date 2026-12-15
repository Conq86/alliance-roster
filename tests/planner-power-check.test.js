// Checks the planner's "Check against the game" totals and comparison (planner-core.js sectionPower, powerCheck).
// No dependencies:  node tests/planner-power-check.test.js
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var C = require('../planner-core.js');

var ROOT = path.resolve(__dirname, '..');
var DATA = path.join(ROOT, 'data', 'planner');
var ref = require(path.join(DATA, 'reference.json'));
var combat = require(path.join(DATA, 'combat.json'));
var failures = 0, passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failures++; console.log('FAIL ' + name + '\n     ' + (e && e.stack || e)); }
}
var reader = function (levels) { return function (k) { return levels[k] || 0; }; };
var PROFILE = {collectedAt: '2026-12-11T09:15:32Z', powerBreakdown: {building: 74613720, research: 17625521, army: 113230600, hero: 64352614, vehicle: 11609347}};
var NOW = Date.parse('2026-12-15T21:00:00Z');

test('research power is read straight off the level, not added up step by step', function () {
  var tree = ref.research.find(function (t) { return t.nodes.some(function (n) { return n.maxLevel >= 3 && n.stats.some(function (s) { return s.key === 'power'; }); }); });
  var node = tree.nodes.find(function (n) { return n.maxLevel >= 3 && n.stats.some(function (s) { return s.key === 'power'; }); });
  var stat = node.stats.find(function (s) { return s.key === 'power'; });
  var lv = {}; lv['r:' + tree.id + ':' + node.id] = 3;
  assert.strictEqual(C.sectionPower(ref, combat, reader(lv)).research, stat.values[2]);
  assert.ok(stat.values[2] > stat.values[1], 'power rises with level');
});

test('every building copy counts, at the power of its own level', function () {
  var res = ref.buildings.find(function (b) { return b.id === 'residence'; });
  var row = function (n) { return res.costs.find(function (c) { return c.level === n; }).power; };
  var got = C.sectionPower(ref, combat, reader({'b:residence': 10, 'b:residence:6': 4})).building;
  assert.strictEqual(got, row(10) + row(4));
  assert.strictEqual(C.BUILDING_COPIES.residence, 6);
  assert.strictEqual(C.BUILDING_COPIES.formation, 4);
});

test('season buildings count as building power, as in the game', function () {
  var got = C.sectionPower(ref, combat, reader({'a:season:season-1/virus-lab': 3}));
  assert.strictEqual(got.seasonBuilding, combat.buildingPower['season-1/virus-lab'][2]);
  assert.strictEqual(got.building, got.seasonBuilding);
});

test('every season building the planner lists has a power table', function () {
  var ids = combat.sources.find(function (s) { return s.key === 'season'; }).items.map(function (i) { return i.id; })
    .concat(Object.keys(combat.buildingSteps).filter(function (id) { return id.indexOf('season-') === 0; }));
  ids.forEach(function (id) { assert.ok(Array.isArray(combat.buildingPower[id]), id + ' has no power table'); });
});

test('no comparison without a full power split from the profile read', function () {
  assert.strictEqual(C.powerCheck({}, null, {}, NOW), null);
  assert.strictEqual(C.powerCheck({}, {collectedAt: PROFILE.collectedAt, powerBreakdown: {building: 1}}, {}, NOW), null);
});

test('within 1% is a match, below is short, above is above, nothing entered is empty', function () {
  var c = C.powerCheck({building: 71841375, research: 17694259, hero: 0, vehicle: 12000000}, PROFILE, {}, NOW);
  var by = {}; c.rows.forEach(function (r) { by[r.part] = r; });
  assert.strictEqual(by.research.status, 'match');
  assert.strictEqual(by.building.status, 'short');
  assert.strictEqual(by.building.gap, 71841375 - 74613720);
  assert.strictEqual(by.hero.status, 'empty');
  assert.strictEqual(by.vehicle.status, 'above');
  assert.deepStrictEqual(by.vehicle.hints, [], 'above gets no "missing" hints');
  assert.strictEqual(c.short, 2);
  assert.strictEqual(c.army, 113230600, 'army is passed through from the game only');
  assert.deepStrictEqual(c.rows.map(function (r) { return r.section; }), ['buildings', 'research', 'heroes', 'vehicle']);
});

test('the read date and its age travel with the check', function () {
  var c = C.powerCheck({building: 1, research: 1, hero: 1, vehicle: 1}, PROFILE, {}, NOW);
  assert.strictEqual(c.at, PROFILE.collectedAt);
  assert.strictEqual(c.days, 4);
  assert.strictEqual(c.old, false);
  assert.strictEqual(C.powerCheck({building: 1, research: 1, hero: 1, vehicle: 1}, PROFILE, {}, NOW + 5 * 864e5).old, true);
});

test('a short row names what is likely missing', function () {
  var facts = {season: 4, seasonBuildings: 0, zeroBuildings: ['Emergency Center', 'Steel Plant 3'], heroes: 3, pluginSlots: [4, 2, 0, 0], modulesAtZero: 0};
  var c = C.powerCheck({building: 1, research: 1, hero: 1, vehicle: 1}, PROFILE, facts, NOW), by = {};
  c.rows.forEach(function (r) { by[r.part] = r; });
  assert.ok(/season buildings/.test(by.building.hints[0]));
  assert.strictEqual(by.building.hints[1], 'Emergency Center and Steel Plant 3 are at level 0 here.');
  assert.ok(/entered 3 heroes/.test(by.hero.hints[0]));
  assert.strictEqual(by.vehicle.hints[0], 'Tactical Plugins are not all entered: Squad 2 has 2 of 4 and Squads 3 and 4 have none. The game counts the plugins in all four formations.');
});

test('no season hint before seasons start, or once season buildings are in', function () {
  var hint = function (f) { return C.powerCheck({building: 1, research: 1, hero: 1, vehicle: 1}, PROFILE, f, NOW).rows[0].hints.join(' '); };
  assert.ok(!/season/.test(hint({season: 0, seasonBuildings: 0})));
  assert.ok(!/season/.test(hint({season: 4, seasonBuildings: 2})));
});

test('the planner wires the check to the profile read and the shared building copies', function () {
  var src = fs.readFileSync(path.join(ROOT, 'planner.js'), 'utf8');
  assert.ok(/Object\.entries\(Core\.BUILDING_COPIES\)/.test(src), 'catalogue should use the shared copy counts');
  assert.ok(!/const duplicates=/.test(src), 'no second copy table');
  assert.ok(/profile:m\.profile&&m\.profile\.powerBreakdown/.test(src), 'loadPeople keeps the profile read');
  assert.ok(/Core\.powerCheck\(mine,me\.profile,powerFacts\(\)\)/.test(src));
  assert.ok(/function plannerPower\(read=current\)/.test(src), 'the check always uses recorded progress, not plan targets');
  assert.ok(/\$\{profilePanel\(\)\}\$\{powerCheckPanel\(\)\}/.test(src));
  var html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.indexOf('planner-core.js') < html.indexOf('planner.js?'), 'core loads before the planner');
});

console.log('\n' + passed + ' passed, ' + failures + ' failed');
if (failures) process.exit(1);

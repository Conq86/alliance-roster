// Checks for planner-core.js (POW planner calculations) and the planner data files.
// No dependencies:  node tests/planner-core.test.js
'use strict';
var assert = require('assert');
var path = require('path');
var C = require('../planner-core.js');

var DATA = path.resolve(__dirname, '..', 'data', 'planner');
var ref = require(path.join(DATA, 'reference.json'));
var extras = require(path.join(DATA, 'extras.json'));
var combat = require(path.join(DATA, 'combat.json'));
var failures = 0, passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failures++; console.log('FAIL ' + name + '\n     ' + (e && e.stack || e)); }
}
var up = extras.vehicle.upgrade;
var EXPERT = up.ranks.findIndex(function (r) { return r.super; });

test('durations read as years/days, not raw seconds', function () {
  assert.strictEqual(C.formatDuration(0), '0m');
  assert.strictEqual(C.formatDuration(45), '45s');
  assert.strictEqual(C.formatDuration(5 * 60), '5m');
  assert.strictEqual(C.formatDuration(3 * 3600 + 20 * 60), '3h 20m');
  assert.strictEqual(C.formatDuration(213 * 86400 + 2 * 3600 + 20 * 60 + 54), '213d 2h');
  assert.strictEqual(C.formatDuration(58465 * 86400 + 12 * 3600), '160y 65d');
});

test('speed bonus and free timer apply per upgrade', function () {
  assert.strictEqual(C.adjustTime(3600, 0, 0), 3600);
  assert.strictEqual(C.adjustTime(3600, 100, 0), 1800);
  assert.strictEqual(C.adjustTime(3600, 100, 30), 0); // 30 free minutes covers a 30 minute timer
  assert.strictEqual(C.adjustTime(3600, 100, 29), 1800);
});

test('cost reductions round up per level, never below zero', function () {
  assert.strictEqual(C.reduce(15, 10), 14);
  assert.strictEqual(C.reduce(1000, 0), 1000);
  assert.strictEqual(C.reduce(1000, 150), 0);
  // Per level is not the same as once on the total: 3 x ceil(15 x 0.9) = 42, ceil(45 x 0.9) = 41.
  assert.strictEqual([15, 15, 15].reduce(function (s, v) { return s + C.reduce(v, 10); }, 0), 42);
});

test('research data: 21 trees, 430 nodes, 21,861,224 badges (matches reference catalogue)', function () {
  assert.strictEqual(ref.research.length, 21);
  var nodes = 0, badges = 0;
  ref.research.forEach(function (t) { t.nodes.forEach(function (n) { nodes++; (n.badgeCost || []).forEach(function (b) { badges += b || 0; }); }); });
  assert.strictEqual(nodes, 430);
  assert.strictEqual(badges, 21861224);
});

test('Hero Training base time is 213d 2h like the reference tree page', function () {
  var t = ref.research.find(function (t) { return t.id === 'hero-training'; }), s = 0;
  t.nodes.forEach(function (n) { (n.researchTime || []).forEach(function (v) { s += v || 0; }); });
  assert.strictEqual(C.formatDuration(s), '213d 2h');
});

test('every tree unlock gate is understood (no hardcoded gates needed)', function () {
  ref.research.forEach(function (t) {
    (t.unlockRequirements || []).forEach(function (g) {
      var p = C.parseGate(g, ref.research);
      assert.notStrictEqual(p.type, 'text', t.id + ': ' + g);
    });
  });
  assert.deepStrictEqual(C.parseGate('15% Military Strategies', ref.research), {type: 'tree', tree: 'military-strategies', percent: 15, label: '15% Military Strategies'});
  assert.strictEqual(C.parseGate('HQ Level 24').building, 'headquarters');
});

test('gate status checks lab, HQ and tree percent', function () {
  var gates = ['Lab Level 18', '15% Military Strategies'].map(function (g) { return C.parseGate(g, ref.research); });
  var st = C.gateStatus(gates, {building: function (id) { return id === 'laboratory' ? 18 : 0; }, treePercent: function () { return 14.9; }});
  assert.deepStrictEqual(st.map(function (g) { return g.met; }), [true, false]);
  assert.strictEqual(C.treePercent(199, 200), 99.5);
  assert.strictEqual(C.treePercent(0, 0), 0);
});

test('vehicle Super Upgrade matches the reference table (Expert rank, 100 upgrades)', function () {
  [[95, 108, 101702], [120, 132, 170168], [150, 157, 267247], [200, 207, 496500]].forEach(function (row) {
    var r = C.vehicleUpgrade(up, {from: row[0], rank: EXPERT, superUpgrades: 100, maxUpgrades: 100});
    assert.deepStrictEqual([r.level, r.blueprints], [row[1], row[2]], 'from ' + row[0]);
  });
});

test('vehicle base cost with no rank follows the level table (EXP carries over)', function () {
  var r = C.vehicleUpgrade(up, {from: 0, to: 350, rank: 0});
  var perLevel = extras.vehicle.baseCost.reduce(function (s, r) { return s + r[1]; }, 0);
  assert.strictEqual(r.level, 350);
  // Rounding each level up to whole upgrades (the old planner) slightly overstates the bill.
  assert.ok(r.blueprints <= perLevel && r.blueprints > perLevel * 0.999, r.blueprints + ' vs ' + perLevel);
  // A level whose EXP is a whole number of upgrades costs exactly upgrades x price.
  assert.strictEqual(C.vehicleUpgrade(up, {from: 0, to: 1, rank: 0}).blueprints, 45);
});

test('modifier rank and Mia lower the blueprint bill', function () {
  var plain = C.vehicleUpgrade(up, {from: 100, to: 150, rank: 0}).blueprints;
  var expert = C.vehicleUpgrade(up, {from: 100, to: 150, rank: EXPERT}).blueprints;
  var mia = C.vehicleUpgrade(up, {from: 100, to: 150, rank: EXPERT, mia: C.miaBonus(up.expert, 30)}).blueprints;
  assert.ok(expert < plain && mia < expert, [plain, expert, mia].join(' > '));
  assert.strictEqual(C.miaBonus(up.expert, 0), 0);
  assert.strictEqual(C.miaBonus(up.expert, 30), 15);
});

test('vehicle modification wrenches total 71,310 (reference milestone total)', function () {
  var w = ref.vehicle_modifications.nodes.reduce(function (s, n) { return s + (n.currency === 'token' ? 0 : n.perLevelWrench * n.maxLevel); }, 0);
  assert.strictEqual(w, 71310);
});

test('queue estimate: parallel queues, chains stay in order', function () {
  assert.strictEqual(C.queueFinish([10, 10, 10, 10], 2), 20);
  assert.strictEqual(C.queueFinish([30, 10, 10], 2), 30); // one long chain sets the finish
  assert.strictEqual(C.queueFinish([5, 5], 1), 10);
  assert.strictEqual(C.queueFinish([], 2), 0);
});

test('combat catalogue keeps its 36 heroes', function () {
  assert.strictEqual(combat.heroes.length, 36);
});

// Figures read from the in-game Promote screen for a D5 Submachine Gun (Lv.65, +1 mythic, 3 of 5 promotion stars).
var SMG = combat.equip.find(function (e) { return e.name === 'D5-Submachine Gun'; });
var CAP = combat.heroGates.gearCap;

test('hero stars: 5 pieces per star, then awakening and red stars', function () {
  assert.deepStrictEqual([C.heroStars(1).stars, C.heroStars(1).pieces], [0, 0]);
  assert.deepStrictEqual([C.heroStars(18).stars, C.heroStars(18).pieces], [3, 2]);
  assert.deepStrictEqual([C.heroStars(26).stars, C.heroStars(26).pieces, C.heroStars(26).awakened], [5, 0, false]);
  assert.strictEqual(C.heroStars(27).awakened, true);
  assert.deepStrictEqual([C.heroStars(52).redStars, C.heroStars(52).redPieces], [5, 0]);
});

test('equipment promotion: 6 pieces per star, 18 steps = 3 stars', function () {
  assert.deepStrictEqual(C.gearStars(18), {stars: 3, pieces: 0, steps: 18});
  assert.deepStrictEqual(C.gearStars(19), {stars: 3, pieces: 1, steps: 19});
  assert.strictEqual(CAP.promoteMax / 5, 6);
});

test('equipment matches the game Promote screen', function () {
  var g = C.gearState(SMG, CAP, {level: 65, promote: 18, mythic: 1});
  assert.strictEqual(Math.floor(g.power), 582491);
  assert.strictEqual(g.maxEnhance, 65);
  assert.strictEqual(g.promo[0], 4810);
  assert.strictEqual(g.effects[0].value, 11);
  var next = C.gearState(SMG, CAP, {level: 65, promote: 19, mythic: 1});
  assert.strictEqual(next.maxEnhance, 65);
  assert.strictEqual(next.promo[0], 4984);
  assert.strictEqual(next.effects[0].value, 11.3);
  assert.strictEqual(combat.effectNames[g.effects[0].id][0], 'Troop DMG');
  var cost = Object.fromEntries(combat.costs.promote[18]);
  assert.deepStrictEqual([cost.zent, cost['power-core']], [2500000, 1000]);
});

test('enhancement above the max for the promotion is clamped', function () {
  var g = C.gearState(SMG, CAP, {level: 80, promote: 0, mythic: 0});
  assert.strictEqual(g.maxEnhance, 50);
  assert.strictEqual(g.level, 50);
  assert.strictEqual(g.clamped, true);
});

test('hero power from equipment matches the gear helper', function () {
  var engine = require('../planner-combat.js').create(combat);
  var base = {heroId: 'nyx', level: 160, rank: 26, skills: [1, 1, 1, 1], gear: [], ex: {}, intensify: 0, outfits: []};
  var withGun = Object.assign({}, base, {gear: [{id: 'd5-submachine-gun', level: 65, promote: 18, mythic: 1}]});
  var a = engine.hero(base, {}), b = engine.hero(withGun, {});
  assert.strictEqual(Math.round(b.lines.equip - a.lines.equip), Math.round(C.gearState(SMG, CAP, {level: 65, promote: 18, mythic: 1}).power));
  var over = engine.hero(Object.assign({}, base, {gear: [{id: 'd5-submachine-gun', level: 90, promote: 0, mythic: 0}]}), {});
  var capped = engine.hero(Object.assign({}, base, {gear: [{id: 'd5-submachine-gun', level: 50, promote: 0, mythic: 0}]}), {});
  assert.strictEqual(over.power, capped.power, 'engine must not count enhancement above the cap');
});

console.log('\n' + passed + ' passed, ' + failures + ' failed');
process.exit(failures ? 1 : 0);

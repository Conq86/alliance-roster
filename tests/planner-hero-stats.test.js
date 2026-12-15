'use strict';
// Hero ATK, DEF and troop capacity on the hero screen: faction buffs from owned heroes,
// decoration troops, and the plugin set bonus counted once. Hero power must not change.
var assert = require('assert');
var combat = require('../data/planner/combat.json');
var engine = require('../planner-combat.js').create(combat);
var passed = 0, failed = 0;
function test(name, fn) { try { fn(); passed++; console.log('ok - ' + name); } catch (e) { failed++; console.log('not ok - ' + name + '\n  ' + e.message); } }

var g = function (id, my) { return {id: id, level: 60, promote: 12, mythic: my}; };
var alma = {heroId: 'alma', level: 160, rank: 26, skills: [30, 30, 30, 30], outfits: [], intensify: 6, ex: {star: 25},
  gear: [g('d5-submachine-gun', 1), g('d5-helmet', 2), g('d5-heavy-armor', 1), g('d5-power-boots', 1)]};
var helper = function (id, extra) { return Object.assign({heroId: id, level: 160, rank: 26, skills: [30, 30, 30, 30], outfits: [], intensify: 0, ex: {}, gear: []}, extra || {}); };

test('owned Wings of Dawn 4-star skills raise Alma ATK and DEF by their percent of her base stats', function () {
  var alone = engine.hero(alma, {owned: {alma: alma}});
  var team = engine.hero(alma, {owned: {alma: alma, fiona: helper('fiona'), isabella: helper('isabella'), angelina: helper('angelina')}});
  assert.strictEqual(Math.round((team.atk - alone.atk) * 100) / 100, Math.round(alone.core[0] * 0.10 * 100) / 100);
  assert.strictEqual(Math.round((team.def - alone.def) * 100) / 100, Math.round(alone.core[1] * 0.15 * 100) / 100);
  assert.strictEqual(team.power, alone.power, 'faction buffs are not part of the game hero power panel');
});

test('a hero of another faction does not get Wings of Dawn buffs', function () {
  var bloodRose = combat.heroes.find(function (h) { return h.camp === 1; }).key;
  var x = helper(bloodRose);
  var alone = engine.hero(x, {owned: {}}), team = engine.hero(x, {owned: {fiona: helper('fiona'), isabella: helper('isabella')}});
  assert.strictEqual(team.atk, alone.atk);
  assert.strictEqual(team.def, alone.def);
});

test('Guard of Order decorations add units led to every hero', function () {
  var k = combat.keys.decor;
  var decor = {}; decor[k['400003']] = 4; decor[k['300003']] = 5;
  var alone = engine.hero(alma, {}), deco = engine.hero(alma, {decor: decor});
  assert.strictEqual(deco.troops - alone.troops, 45);
});

function ultra(type, stars) {
  var ids = [1, 2, 3, 4].map(function (slot) { return combat.chips.find(function (c) { return c.slot === slot && c.type === type && c.quality === 5; }).id; });
  return {items: ids.map(function (id) { return {id: id, rank: stars, grade: 0}; })};
}

test('Plugin Resonance counts once in hero ATK and DEF, as it does in the vehicle power line', function () {
  var none = engine.hero(alma, {}), plug = engine.hero(alma, {vehicle: {chips: [ultra(2, 1)]}});
  var bonus = combat.vehicle.chips['wings-of-dawn'][1];
  assert.strictEqual(Math.round(plug.atk - none.atk), bonus[0]);
  assert.strictEqual(Math.round(plug.def - none.def), bonus[1]);
  assert.strictEqual(plug.lines.vehicle - none.lines.vehicle, (bonus[0] + bonus[1]) * 25);
});

test('every squad adds its own Plugin Resonance, any faction mix, only for orange plugins', function () {
  var none = engine.hero(alma, {});
  // KelGris, 2026-12-15: squads at 1, 2 (Blood Rose and Wings of Dawn mixed), 1 and 1 stars = 40+60+40+40.
  var mixed = ultra(1, 2); mixed.items[1] = ultra(2, 2).items[1]; mixed.items[3] = ultra(2, 2).items[3];
  var four = engine.hero(alma, {vehicle: {chips: [ultra(2, 1), mixed, ultra(3, 1), ultra(1, 1)]}});
  assert.strictEqual(four.lines.vehicle - none.lines.vehicle, (180 + 180) * 25);
  var purple = combat.chips.filter(function (c) { return c.type === 2 && c.quality === 4; });
  var low = engine.hero(alma, {vehicle: {chips: [{items: purple.slice(0, 4).map(function (c) { return {id: c.id, rank: 3, grade: 0}; })}]}});
  assert.strictEqual(low.lines.vehicle, none.lines.vehicle);
});

test('Alma power still matches the game panel', function () {
  var l = engine.hero(alma, {owned: {alma: alma, fiona: helper('fiona')}}).lines;
  assert.strictEqual(l.level + l.star + l.skill + l.equip + l.exclusive + l.hoh + 411250 + 19250 + 35000, 4158329);
});

console.log(passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);

// Checks for Alliance Tech in the POW planner: game data wiring, POW's shared levels, and what it changes.
// No dependencies:  node tests/planner-alliance.test.js
'use strict';
var assert = require('assert');
var path = require('path');
var DATA = path.resolve(__dirname, '..', 'data', 'planner');
var combat = require(path.join(DATA, 'combat.json'));
var extras = require(path.join(DATA, 'extras.json'));
var engine = require('../planner-combat.js').create(combat);
var failures = 0, passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failures++; console.log('FAIL ' + name + '\n     ' + (e && e.stack || e)); }
}
var source = combat.sources.find(function (s) { return s.key === 'alliance'; });
var byId = {}; source.items.forEach(function (i) { byId[i.id] = i; });
var g = function (id, my) { return {id: id, level: 60, promote: 12, mythic: my}; };
var alma = {heroId: 'alma', level: 160, rank: 26, skills: [30, 30, 30, 30], outfits: [], intensify: 6, ex: {star: 25},
  gear: [g('d5-submachine-gun', 1), g('d5-helmet', 2), g('d5-heavy-armor', 1), g('d5-power-boots', 1)]};
var powAccount = {levels: {alliance: extras.alliance.pow}};

test('the four game rows list all 12 Combat tab techs once, Rider, Shooter, Assaulter left to right', function () {
  var seen = [];
  extras.alliance.rows.forEach(function (r) {
    assert.strictEqual(r.ids.length, 3);
    var names = r.ids.map(function (id) { var fx = Object.keys(byId[id].fx)[0]; return combat.effectNames[fx][0].split(' ')[0]; });
    assert.deepStrictEqual(names, ['Rider', 'Shooter', 'Assaulter'], r.label);
    seen = seen.concat(r.ids);
  });
  assert.deepStrictEqual(seen.slice().sort(), Object.keys(byId).sort());
});

test("POW's saved levels are real techs and within each tech's maximum", function () {
  var ids = Object.keys(extras.alliance.pow);
  assert.strictEqual(ids.length, 12);
  ids.forEach(function (id) {
    assert.ok(byId[id], id + ' is not an alliance tech');
    var lv = extras.alliance.pow[id];
    assert.ok(Number.isInteger(lv) && lv >= 0 && lv <= byId[id].max, id + ' level ' + lv);
  });
  // Game screen, 2026-12-12: row 1 4/5 each, row 2 4/10 each, row 3 3/10 each, row 4 2/10, 3/10, 3/10.
  assert.deepStrictEqual(extras.alliance.rows.map(function (r) { return r.ids.map(function (id) { return extras.alliance.pow[id]; }); }),
    [[4, 4, 4], [4, 4, 4], [3, 3, 3], [2, 3, 3]]);
});

test("alliance tech does not change hero power, so Alma's match stays exact", function () {
  var plain = engine.hero(alma, {}), withTech = engine.hero(alma, powAccount);
  assert.strictEqual(withTech.power, plain.power);
  assert.deepStrictEqual(withTech.lines, plain.lines);
  assert.strictEqual(withTech.atk, plain.atk);
  assert.strictEqual(withTech.def, plain.def);
  assert.strictEqual(withTech.troops, plain.troops);
});

test("POW's levels add troop ATK and DEF to squad power for each troop type", function () {
  // Shooter +4+3 ATK and +4+3 DEF; Assaulter the same; Rider +7 ATK and +4+2 DEF.
  var expect = {1: [7, 7], 2: [7, 7], 3: [7, 6]};
  [1, 2, 3].forEach(function (line) {
    var a = engine.squad([alma], {}, 1, line, 10, true), b = engine.squad([alma], powAccount, 1, line, 10, true);
    assert.ok(Math.abs(b.factors.atk - a.factors.atk - expect[line][0]) < 1e-9, 'ATK line ' + line);
    assert.ok(Math.abs(b.factors.def - a.factors.def - expect[line][1]) < 1e-9, 'DEF line ' + line);
    assert.ok(b.power > a.power, 'power line ' + line);
    assert.strictEqual(b.troops, a.troops, 'troop capacity is not an alliance tech effect here');
  });
});

console.log('\n' + passed + ' passed, ' + failures + ' failed');
process.exit(failures ? 1 : 0);

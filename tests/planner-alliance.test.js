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

// The collector's file (data/alliance-tech-p0w.json) is used when present; extras.json is only the fallback.
var Core = require('../planner-core.js');
var fs = require('fs');
var TECH_FILE = path.resolve(__dirname, '..', 'data', 'alliance-tech-p0w.json');
// Each node's [row, column] on the game's Combat tab, from the client's alliance tech table (alScienceTab).
var POSITION = {2030100: [6, 1], 2030200: [6, 4], 2030300: [6, 7], 2050100: [7, 1], 2050200: [7, 4], 2050300: [7, 7],
  2070100: [9, 1], 2070200: [9, 4], 2070300: [9, 7], 2090100: [10, 1], 2090200: [10, 4], 2090300: [10, 7]};
function techFile(levels, over) {
  var ids = extras.alliance.gameIds, nodes = Object.keys(ids).map(function (slug) {
    return {id: ids[slug], level: levels[slug], maxLevel: byId[slug].max, tab: 'Combat', position: POSITION[ids[slug]]};
  });
  nodes.push({id: 1010100, level: 1, maxLevel: 1, tab: 'Develop'});  // nodes the planner doesn't use are ignored
  return Object.assign({schema: 1, alliance: {key: 'p0w', tag: 'P0W'}, collectedAt: '2026-12-20T07:00:00Z',
    validation: {ok: true}, nodes: nodes}, over || {});
}
var maxed = {}; Object.keys(byId).forEach(function (id) { maxed[id] = byId[id].max; });

test('every planner tech has its game node ID, and the rows follow the game screen (top to bottom, left to right)', function () {
  var ids = extras.alliance.gameIds;
  assert.deepStrictEqual(Object.keys(ids).sort(), Object.keys(byId).sort());
  var order = extras.alliance.rows.reduce(function (all, r) { return all.concat(r.ids); }, []).map(function (slug) { return POSITION[ids[slug]]; });
  var sorted = order.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
  assert.deepStrictEqual(order, sorted);
  extras.alliance.rows.forEach(function (r) { assert.strictEqual(new Set(r.ids.map(function (s) { return POSITION[ids[s]][0]; })).size, 1, r.label); });
});

test("with the collector's file, POW's levels come from it", function () {
  var got = Core.allianceLevels(extras.alliance, techFile(maxed), 'P0W');
  assert.strictEqual(got.source, 'game');
  assert.strictEqual(got.asOf, '2026-12-20');
  assert.deepStrictEqual(got.levels, maxed);
});

test('without the file, or with a file that is not good, the hard-coded levels are the fallback', function () {
  var bad = [null, undefined, {}, techFile(maxed, {validation: {ok: false}}), techFile(maxed, {alliance: {tag: 'P0WX'}}),
    techFile(Object.assign({}, maxed, {'melee-combat': 6})), techFile(Object.assign({}, maxed, {'alloy-plate': -1})),
    techFile(maxed, {nodes: techFile(maxed).nodes.slice(1)}), techFile(maxed, {nodes: 'x'})];
  bad.forEach(function (file, i) {
    var got = Core.allianceLevels(extras.alliance, file, 'P0W');
    assert.strictEqual(got.source, 'saved', 'case ' + i);
    assert.deepStrictEqual(got.levels, extras.alliance.pow, 'case ' + i);
    assert.strictEqual(got.asOf, extras.alliance.asOf);
  });
});

test('the committed file, if the collector has saved one, is good and for P0W', function () {
  if (!fs.existsSync(TECH_FILE)) return;  // the observer account can't read P0W's tech yet
  var file = JSON.parse(fs.readFileSync(TECH_FILE, 'utf8'));
  assert.strictEqual(Core.allianceLevels(extras.alliance, file, 'P0W').source, 'game');
});

test("levels from the file give the same squad power as the same levels typed in, and Alma's hero power is unchanged", function () {
  var fromFile = {levels: {alliance: Core.allianceLevels(extras.alliance, techFile(maxed), 'P0W').levels}};
  var typed = {levels: {alliance: maxed}};
  assert.strictEqual(engine.hero(alma, fromFile).power, engine.hero(alma, {}).power);
  [1, 2, 3].forEach(function (line) {
    assert.strictEqual(engine.squad([alma], fromFile, 1, line, 10, true).power, engine.squad([alma], typed, 1, line, 10, true).power);
    assert.ok(engine.squad([alma], fromFile, 1, line, 10, true).power > engine.squad([alma], powAccount, 1, line, 10, true).power);
  });
});

console.log('\n' + passed + ' passed, ' + failures + ' failed');
process.exit(failures ? 1 : 0);

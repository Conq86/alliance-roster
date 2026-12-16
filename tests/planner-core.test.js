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

// Shawn's Alma (game screenshot, 2026-12-12): Lv.160, 5 stars, all skills 30, D5 gear at enhancement 60 with
// 2 promotion stars each and mythic +1/+2/+1/+1, exclusive weapon 5 full stars, Hall of Honor 6.
// Game panel: Level Power 383,750, Star Power 525,000, Skill Power 294,240, Equipment Power 1,987,624,
// Mod Vehicle Bonus 411,250, Structure 19,250, Techs 35,000, Hall of Honor 15,000, Exclusive Equipment 487,215,
// total 4,158,329.
test('Alma matches the game hero power panel line for line', function () {
  var engine = require('../planner-combat.js').create(combat);
  var g = function (id, my) { return {id: id, level: 60, promote: 12, mythic: my}; };
  var alma = {heroId: 'alma', level: 160, rank: 26, skills: [30, 30, 30, 30], outfits: [], intensify: 6, ex: {star: 25},
    gear: [g('d5-submachine-gun', 1), g('d5-helmet', 2), g('d5-heavy-armor', 1), g('d5-power-boots', 1)]};
  var l = engine.hero(alma, {}).lines;
  assert.strictEqual(l.level, 383750);
  assert.strictEqual(l.star, 525000);
  assert.strictEqual(l.skill, 294240);
  assert.strictEqual(l.equip, 1987624);
  assert.strictEqual(l.exclusive, 487215);
  assert.strictEqual(l.hoh, 15000);
  // Vehicle, Structure and Techs come from the account and already matched in Shawn's planner.
  assert.strictEqual(l.level + l.star + l.skill + l.equip + l.exclusive + l.hoh + 411250 + 19250 + 35000, 4158329);
  // Lv.60 (the gear level) instead of Lv.160 is what produced his 192,350 Level Power.
  assert.strictEqual(engine.hero(Object.assign({}, alma, {level: 60}), {}).lines.level, 192350);
});

test('gear enhancement typed before promotion is kept, and counts once promotion allows it', function () {
  assert.strictEqual(C.gearMax(CAP, 5), 100);
  assert.strictEqual(C.gearMax(CAP, 4), 30);
  var early = C.gearState(SMG, CAP, {level: 60, promote: 0, mythic: 1});
  assert.strictEqual(early.level, 50);
  assert.strictEqual(early.clamped, true);
  assert.deepStrictEqual(C.gearUnlock(CAP, 5, 60, 0, 1), {promote: 12, mythic: 1});
  assert.deepStrictEqual(C.gearUnlock(CAP, 5, 90, 30, 0), {promote: 30, mythic: 6});
  assert.strictEqual(C.gearUnlock(CAP, 5, 60, 12, 1), null);
  var later = C.gearState(SMG, CAP, {level: 60, promote: 12, mythic: 1});
  assert.strictEqual(later.level, 60);
  assert.strictEqual(later.power, 481849);
});

var MASTER = up.ranks.findIndex(function (r) { return r.name === 'Master Modifier'; });

test('vehicle Upgrade screen matches the game at level 184, Master Modifier', function () {
  // Game: Lv.184, ATK and DEF 7080 -> 7200, Upgrade costs 4.4K blueprints.
  assert.deepStrictEqual(combat.vehicle.levels[184], [7080, 7080]);
  assert.deepStrictEqual(combat.vehicle.levels[185], [7200, 7200]);
  var n = C.vehicleNext(up, {level: 184, rank: MASTER});
  assert.strictEqual(n.perUpgrade, 4470);
  assert.strictEqual(n.expPer, 270);
  assert.strictEqual(n.upgrades, 19);
  assert.strictEqual(n.blueprints, 19 * 4470);
  assert.strictEqual(C.vehicleNext(up, {level: 350}).max, true);
});

test('Destroyer modification matches the game (6/10, Lv.145, DEF 90 -> 105, 149 wrenches)', function () {
  var node = ref.vehicle_modifications.nodes.find(function (n) { return n.name === 'Destroyer'; });
  var mod = combat.vehicle.mods.find(function (m) { return m.id === 'destroyer-145'; });
  assert.strictEqual(node.needCarLevel, 145);
  assert.strictEqual(node.perLevelWrench, 149);
  assert.strictEqual(mod.v[5][1], 90);
  assert.strictEqual(mod.v[6][1], 105);
  var rewards = C.phaseRewards(mod.st, 6);
  assert.deepStrictEqual(rewards.map(function (r) { return [r.phase, r.gain, r.done]; }),
    [[3, 0.4, true], [5, 0.4, true], [8, 0.4, false], [10, 4, false]]);
  assert.strictEqual(combat.effectNames[rewards[0].id][0], 'Troop HP');
});

test('modification chain: done, current, locked in game order', function () {
  var nodes = [{maxLevel: 1}, {maxLevel: 10, needCarLevel: 145}, {maxLevel: 1}];
  var lv = [1, 6, 0];
  var c = C.modChain(nodes, function (n) { return lv[nodes.indexOf(n)]; }, 184);
  assert.strictEqual(c.current, 1);
  assert.deepStrictEqual(c.states, ['done', 'current', 'locked']);
  assert.strictEqual(c.blocked, false);
  assert.strictEqual(C.modChain(nodes, function (n) { return lv[nodes.indexOf(n)]; }, 140).blocked, true);
  assert.strictEqual(C.modChain(nodes, function (n) { return n.maxLevel; }, 0).current, -1);
});

test('exterior module EXP matches the game (Lv.8 needs 21,870) and costs count in Lv.1 modules', function () {
  var parts = up.parts;
  var s = C.partState(parts, 8, 14475);
  assert.strictEqual(s.need, 21870);
  assert.strictEqual(s.pct, 66);
  assert.strictEqual(s.milestones, 2);
  assert.strictEqual(C.partState(parts, 7, 500).barOpen, false);
  assert.strictEqual(C.partState(parts, 15, 0).max, 15);
  assert.strictEqual(C.partCost(parts, 0, 1).parts, 1);
  assert.strictEqual(C.partCost(parts, 0, 2).parts, 3);
  assert.strictEqual(C.partCost(parts, 0, 3).parts, 9);
  assert.strictEqual(C.partCost(parts, 0, 15).parts, 236196);
  // EXP already in the bar comes off the bill.
  assert.strictEqual(C.partCost(parts, 8, 9, 14475).exp, 21870 - 14475);
});

test('plugin resonance: four orange (Ultra) plugins of any faction, level is the lowest star', function () {
  assert.deepStrictEqual(C.formationSet([{type: 2, rank: 2, quality: 5}, {type: 2, rank: 2, quality: 5}, {type: 2, rank: 1, quality: 5}, {type: 2, rank: 1, quality: 5}]), {type: 2, level: 1, active: true});
  // A mix of factions still resonates (KelGris's Squad 2, checked against her game Mod Vehicle Bonus on 2026-12-15).
  assert.deepStrictEqual(C.formationSet([{type: 1, rank: 2, quality: 5}, {type: 2, rank: 2, quality: 5}, {type: 1, rank: 2, quality: 5}, {type: 2, rank: 2, quality: 5}]), {type: 0, level: 2, active: true});
  // Below orange quality, or an empty slot, there is no resonance.
  assert.deepStrictEqual(C.formationSet([{type: 2, rank: 2, quality: 5}, {type: 2, rank: 2, quality: 4}, {type: 2, rank: 1, quality: 5}, {type: 2, rank: 1, quality: 5}]), {type: 0, level: 0, active: false});
  assert.deepStrictEqual(C.formationSet([{type: 2, rank: 2, quality: 5}, null, {type: 2, rank: 1, quality: 5}, {type: 2, rank: 1, quality: 5}]), {type: 0, level: 0, active: false});
});

test('exterior module stats and power match the game and the Wild Hoggs table', function () {
  var mods = extras.vehicle.modules;
  // Start of each level is the table value.
  assert.strictEqual(C.moduleStats(mods, 'def', 1, 0).power, 9000);
  assert.strictEqual(C.moduleStats(mods, 'def', 15, 0).power, 1950000);
  assert.strictEqual(C.moduleStats(mods, 'atk', 6, 0).third, 1.25);
  assert.strictEqual(C.moduleStats(mods, 'def', 6, 0).third, 0.5);
  assert.strictEqual(C.moduleStats(mods, 'def', 0, 0).power, 0);
  // The power formula gives every row of the table for both kinds.
  mods.levels.forEach(function (r) {
    assert.strictEqual(r[1] * 3000 + r[2] * 6000 + r[3] * 30000, r[0]);
    assert.strictEqual(r[1] * 3000 + r[2] * 6000 + r[4] * 12000, r[0]);
  });
  // Game: Tactical Radar Lv.8 at 66% shows 33.2% siege DEF, 26.6% DEF, 1.9% HP and 316,200 power.
  var s = C.moduleStats(mods, 'def', 8, 66);
  assert.strictEqual(s.slot, 33.2);
  assert.strictEqual(s.main, 26.6);
  assert.strictEqual(s.third, 1.9);
  assert.strictEqual(s.power, 316200);
  assert.strictEqual(s.thirdExact, true);
  // Game, Dec 16: all six of Shawn's Lv.8 modules, power as each popup shows it.
  [['def', 68, 33.6, 26.8, 1.9, 318600], ['def', 39, 27.8, 23.9, 1.7, 277800], ['def', 44, 28.8, 24.4, 1.7, 283800],
    ['atk', 51, 30.2, 25.1, 4.75, 298200], ['atk', 61, 32.2, 26.1, 4.75, 310200], ['atk', 12, 22.4, 21.2, 3.75, 239400]].forEach(function (g) {
    var m = C.moduleStats(mods, g[0], 8, g[1]);
    assert.deepStrictEqual([m.slot, m.main, m.third, m.power, m.thirdExact], [g[2], g[3], g[4], g[5], true]);
  });
  // Past the 50% mark, or off Lv.8, the third-stat step is the same rule but not yet checked in the game.
  assert.strictEqual(C.moduleStats(mods, 'def', 8, 80).third, 2.1);
  assert.strictEqual(C.moduleStats(mods, 'def', 8, 80).thirdExact, false);
  assert.strictEqual(C.moduleStats(mods, 'atk', 9, 30).thirdExact, false);
  // Bar does nothing below Lv.8 or at the top level.
  assert.strictEqual(C.moduleStats(mods, 'def', 7, 50).slot, 15);
  assert.strictEqual(C.moduleStats(mods, 'def', 15, 50).power, 1950000);
});

test('tactical plugin power: table at whole stars, 300 x stat between stars for I to III', function () {
  var pp = extras.vehicle.pluginPower;
  combat.chips.forEach(function (ch) {
    var flat = Object.keys(ch.fx).filter(function (id) { return !(combat.effectNames[id] || [])[1]; })[0];
    ch.lv.forEach(function (row, i) {
      var r = C.pluginPower(pp, ch.quality, row[0], row[1], ch.fx[flat][Math.min(i, ch.fx[flat].length - 1)]);
      if (!row[1]) assert.strictEqual(r.power, pp.byQuality[ch.quality][row[0]], ch.id + ' star ' + row[0]);
      if (!row[1] && ch.quality < 5) assert.strictEqual(r.power, 300 * ch.fx[flat][Math.min(i, ch.fx[flat].length - 1)], ch.id);
      if (row[1] && ch.quality === 5) assert.strictEqual(r.exact, true);
    });
  });
  assert.strictEqual(C.pluginPower(pp, 5, 10, 0, 0).power, 1654000);
});

test('Ultra plugin power between stars matches the game (Shawn, 2026-12-15)', function () {
  var pp = extras.vehicle.pluginPower, p = function (star, step) { return C.pluginPower(pp, 5, star, step, 0).power; };
  assert.strictEqual(p(1, 7), 286000); // Capacitor Armor and Electro Pulse, 1 star 7/8
  assert.strictEqual(p(2, 0), 294000); // their next step
  assert.strictEqual(p(2, 4), 342000); // EM Shield, 2 stars 4/8
  assert.strictEqual(p(2, 5), 354000);
  assert.strictEqual(p(2, 7), 378000); // Fire Amplifier, 2 stars 7/8
  assert.strictEqual(p(3, 0), 390000);
  assert.strictEqual(p(1, 7) * 2 + p(2, 4) + p(2, 7), 1292000);
  // The stored level is stars x 8 + progress, so his levels 15, 15, 20 and 23 are these rows.
  var ch = combat.chips.filter(function (c) { return c.id && c.quality === 5 && /Fire Amplifier.*Wings/.test(c.name); })[0];
  assert.deepStrictEqual(ch.lv[23], [2, 7]);
  assert.strictEqual(ch.fx['35000'][23], 15.25);
  assert.strictEqual(ch.fx['35216'][23], 932);
});

test('exclusive weapon matches the game (Ms. Wrecker at 2 stars and 1 piece)', function () {
  var h = combat.heroes.filter(function (x) { return x.key === 'harleyna'; })[0];
  var s = C.exclusiveState(h.ex, 11);
  assert.strictEqual(s.stars, 2);
  assert.strictEqual(s.pieces, 1);
  assert.strictEqual(s.power, 146164);
  assert.strictEqual(s.atk, 2150);
  assert.strictEqual(s.def, 2150);
  assert.strictEqual(s.next.atk, 2508);
  assert.strictEqual(s.extra[0].id, '35012');
  assert.strictEqual(s.extra[0].value, 3);
  assert.strictEqual(C.exclusiveShards(h.cost.ex, 11, 12), 20);
  assert.strictEqual(C.exclusiveShards(h.cost.ex, 0, 25), 20 + 5 * 4 + 10 * 5 + 20 * 5 + 30 * 5 + 50 * 5);
  assert.strictEqual(C.exclusiveState(h.ex, 25).next, null);
  assert.strictEqual(C.exclusiveState(h.ex, 0).power, 0);
  assert.strictEqual(C.exclusiveState(h.ex, 0).extra[0].value, 0);
  assert.strictEqual(C.exclusiveState(h.ex, 0).next.extra[0].value, h.ex.starX['35012'][0]);
});

test('an old save keeps every known entry when one entry no longer fits', function () {
  var max = {'r:a:1': 10, 'h:alma:level': 175, 'v:level': 350};
  var r = C.cleanLevels({'r:a:1': 4, 'h:alma:level': 160, 'gone:item': 3, 'v:level': 400, 'r:a:1x': 'bad'}, function (k) { return max[k]; });
  assert.deepStrictEqual(r.out, {'r:a:1': 4, 'h:alma:level': 160, 'v:level': 350});
  assert.strictEqual(r.dropped, 2);
  assert.strictEqual(r.clamped, 1);
  var neg = C.cleanLevels({'r:a:1': -2, 'h:alma:level': 12.6}, function (k) { return max[k]; });
  assert.deepStrictEqual(neg.out, {'r:a:1': 0, 'h:alma:level': 13});
  assert.strictEqual(neg.clamped, 2);
  assert.deepStrictEqual(C.cleanLevels(undefined, function () { return 1; }), {out: {}, dropped: 0, clamped: 0});
  assert.strictEqual(C.cleanLevels('junk', function () { return 1; }).dropped, 1);
});

test('planSummary: the plan that is open, how many upgrades it raises, and the next one it can name', () => {
  const S = C.planSummary;
  assert.equal(S(null), null);
  assert.equal(S({ plans: [] }), null);
  const save = { selected: 'b', current: { 'b:headquarters': 32, 'b:lab-no-2': 2, 'r:econ:node': 3, 'v:level': 40 },
    plans: [{ id: 'a', name: 'Other', targets: { 'b:headquarters': 40 } },
            { id: 'b', name: 'My next upgrades', targets: { 'b:headquarters': 33, 'b:lab-no-2': 4, 'r:econ:node': 5, 'cfg:season': 3, 'v:level': 39 } }] };
  assert.deepEqual(JSON.parse(JSON.stringify(S(save))), { plan: 'My next upgrades', upgrades: 3, next: { name: 'HQ', from: 32, to: 33 }, hq: 32 });
  // Without an HQ goal: the smallest named step first. Research has no name here, so it only counts.
  save.plans[1].targets['b:headquarters'] = 32;
  assert.deepEqual(JSON.parse(JSON.stringify(S(save).next)), { name: 'Lab No 2', from: 2, to: 4 });
  save.plans[1].targets = { 'r:econ:node': 9 };
  assert.equal(S(save).next, null); assert.equal(S(save).upgrades, 1);
  // A broken save never throws, and a missing selection falls back to the first plan.
  assert.equal(S({ plans: [{ id: 'x', name: 'A', targets: { 'b:headquarters': 'lots' } }] }).upgrades, 0);
  assert.equal(S({ selected: 'nope', plans: [{ id: 'x', name: 'First', targets: {} }] }).plan, 'First');
});

console.log('\n' + passed + ' passed, ' + failures + ' failed');
process.exit(failures ? 1 : 0);

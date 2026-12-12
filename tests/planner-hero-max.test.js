// Guards the hero editor's Max button and the hero level HQ rule in planner.js.
// No dependencies:  node tests/planner-hero-max.test.js
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var src = fs.readFileSync(path.join(__dirname, '..', 'planner.js'), 'utf8');
var combat = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'planner', 'combat.json'), 'utf8'));
var failures = 0, passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failures++; console.log('FAIL ' + name + '\n     ' + (e && e.stack || e)); }
}
function body(name) {
  var start = src.indexOf('function ' + name + '(');
  assert.ok(start >= 0, 'missing function ' + name);
  var end = src.indexOf('\n  }', start);
  return src.slice(start, end);
}

test('Max lives in the shared stepper and piece stepper, so every hero section gets it', function () {
  assert.ok(/maxButton\(e,lv\)/.test(body('stepper')), 'stepper has no Max');
  assert.ok(/maxButton\(e,lv\)/.test(body('pieceStep')), 'pieceStep has no Max');
});

test('Max taps reach the click handler and never lower a value', function () {
  assert.ok(/closest\('[^']*\[data-p-max\]/.test(src), 'data-p-max is not in the click selector');
  assert.ok(/d\.pMax\?Math\.max\(value\(key\),maxFor\(/.test(src), 'Max must use maxFor and never go below the current value');
});

test('Max is only for heroes', function () {
  assert.ok(/if\(e\.kind!=='heroes'\)return '';/.test(body('maxButton')));
});

test('Max for hero level follows HQ, and skills follow stars', function () {
  var m = body('maxFor');
  assert.ok(/heroLevelHq/.test(m) && /b:headquarters/.test(m), 'level Max must read HQ');
  assert.ok(/f\.startsWith\('skill'\)\)return out\(cap/.test(m), 'skill Max must use the star cap');
});

test('the "next level needs HQ" note reads the next level, not the current one', function () {
  assert.ok(/needs HQ \$\{combatData\.heroGates\.heroLevelHq\[lv\]\}/.test(src));
  assert.strictEqual(combat.heroGates.heroLevelHq.length, 175, 'one HQ need per hero level 1 to 175');
  assert.strictEqual(combat.heroGates.heroLevelHq[25], 6, 'level 26 needs HQ 6');
});

test('game data caps skills by stars only (hero level just unlocks a skill)', function () {
  var caps = combat.heroGates.skillCapByRank;
  assert.strictEqual(caps[25], 30, '5 stars allow skill level 30');
  combat.heroes.forEach(function (h) {
    h.skills.forEach(function (s) { assert.ok(typeof s.level === 'number' && typeof s.unlock === 'number', h.key + ' skill gate'); });
  });
});

test('Max row wraps on a narrow card instead of spilling out', function () {
  var b = body('stepper');
  assert.ok(/p-has-max/.test(b), 'stepper should mark rows that carry a Max button');
  var css = fs.readFileSync(path.join(__dirname, '..', 'planner-v2.css'), 'utf8');
  assert.ok(/\.p-stepper\.p-has-max\{[^}]*flex-wrap:wrap/.test(css), 'a stepper with Max should wrap');
  assert.ok(/\.p-stepper\.p-has-max input\{[^}]*min-width:58px/.test(css), 'the number box keeps room for three digits');
  assert.ok(/\.p-piece-step\{[^}]*flex-wrap:wrap/.test(css), 'the piece row should wrap too');
});

console.log('\n' + passed + ' passed, ' + failures + ' failed');
process.exit(failures ? 1 : 0);

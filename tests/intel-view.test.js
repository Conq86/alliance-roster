'use strict';
// State 713: everyone the site knows on the server, one row per player ID, our own lists first.
const assert = require('node:assert/strict'), { test } = require('node:test');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..');
const ctx = { String, Object, Array, Map, Math, JSON, Intl, Number, isFinite }; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'intel.js'), 'utf8'), ctx);

test('players merge our lists, the state read and the power board without doubles', () => {
  const own = [{ tag: 'P0W', at: 't1', members: [{ uid: '1', name: 'Conq86', power: 5 }] }];
  const doc = { alliances: [{ tag: 'ZRPX', readAt: 't2', members: [{ uid: '2', name: 'Rival', power: 9 }, { uid: '1', name: 'Conq86 (old)', power: 4 }] }] };
  const board = { at: 't3', rows: [{ uid: 3, name: 'Solo', abbr: '', power: 7 }, { uid: '2', name: 'Rival', power: 9 }] };
  const list = JSON.parse(JSON.stringify(ctx.POWIntel.players(doc, own, board)));
  assert.deepEqual(list.map(p => [p.uid, p.tag, !!p.ours, !!p.board]), [['1', 'P0W', true, false], ['2', 'ZRPX', false, false], ['3', '', false, true]]);
  assert.equal(ctx.POWIntel.players(null, [], null).length, 0);
});

test('state 713 has an address and a menu entry, and the daily read keeps it off until switched on', () => {
  const r = { URLSearchParams }; r.window = r; vm.createContext(r);
  vm.runInContext(fs.readFileSync(path.join(root, 'hq-route.js'), 'utf8'), r);
  assert.equal(r.POWRoute.parse('?view=intel').view, 'state');
  assert.match(fs.readFileSync(path.join(root, 'hq-home.js'), 'utf8'), /id: 'state', label: 'State 713'/);
  const c = JSON.parse(fs.readFileSync(path.join(root, 'collector', 'config.json'), 'utf8'));
  assert.equal(c.intel.enabled, false); assert.equal(c.intel.server, 713);
  assert.equal(c.pacing.gap_min_s, 4); assert.equal(c.pacing.gap_max_s, 12); assert.equal(c.profiles.max_per_run, 20);
});

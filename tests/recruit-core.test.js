'use strict';
// Recruiting: an alliance's needs from the daily read, checking the form, and the leaders' list.
const assert = require('node:assert/strict'), { test } = require('node:test');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const R = require('../recruit-core.js'), X = require('../export-core.js');
const root = path.join(__dirname, '..');

test('POW’s needs come from the game’s own alliance settings', () => {
  const n = R.needs(JSON.parse(fs.readFileSync(path.join(root, 'data', 'roster', 'info.json'), 'utf8')));
  assert.equal(n.tag, 'P0W'); assert.equal(n.power, 200000000); assert.equal(n.hq, 29);
  assert.equal(typeof n.full, 'boolean'); assert.equal(R.needs(null), null);
});

test('power is read the way players write it', () => {
  assert.equal(R.parsePower('412M'), 412000000); assert.equal(R.parsePower('1.25b'), 1250000000);
  assert.equal(R.parsePower('412,000,000'), 412000000); assert.equal(R.parsePower('lots'), null);
});

test('the form needs a real player ID and a name, and says what is wrong in plain words', () => {
  const bad = R.checkForm({ uid: 'abc', gameName: '', power: 'lots', state: '99999' });
  assert.equal(bad.ok, false); assert.equal(bad.problems.length, 4);
  const good = R.checkForm({ uid: ' 1871970987000713 ', gameName: 'Conq86', power: '412M', migration: '180M', state: '702', alliance: 'P0W', code: ' POW-ABC234 ' });
  assert.equal(good.ok, true);
  assert.deepEqual([good.data.uid, good.data.power, good.data.migration, good.data.state, good.data.code], ['1871970987000713', 412000000, 180000000, 702, 'POW-ABC234']);
});

test('an application is checked against the line, and a check that can’t be made says unknown', () => {
  const need = { power: 200000000, hq: 29 };
  assert.deepEqual(R.meets({ power: 412000000 }, need), { power: 'yes', hq: 'unknown', from: 'typed' });
  assert.equal(R.meets({ power: 100 }, need).power, 'no');
  assert.equal(R.meets({}, need).power, 'unknown');
  assert.deepEqual(R.meets({ power: 1 }, need, { power: 3e8, hq: 30 }), { power: 'yes', hq: 'yes', from: 'game' });
});

test('an applicant already in POW or POWX is recognised by player ID, and the list downloads', () => {
  const list = R.annotate([{ uid: 1871970987000713, gameName: 'Conq86' }, { uid: '5', gameName: '=bad' }], [{ uid: '1871970987000713', name: 'Conq86', label: 'POWX', power: 5, hq: 30 }]);
  assert.equal(list[0].known.label, 'POWX'); assert.equal(list[1].known, null);
  const csv = R.csv(list, X.cell);
  assert.ok(csv.includes("'=bad"), 'names can never become spreadsheet formulas');
  assert.match(R.newCode(() => 0), /^POW-A{6}$/);
  for (let i = 0; i < 50; i++) assert.match(R.newCode(), /^POW-[A-HJKMNP-Z2-9]{6}$/, 'no look-alike letters');
});

test('the recruiting page has an address, a menu entry, and the service answers privately', () => {
  const ctx = { URLSearchParams }; ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'hq-route.js'), 'utf8'), ctx);
  assert.equal(ctx.POWRoute.parse('?view=join').view, 'recruit');
  assert.equal(ctx.POWRoute.parse('?view=recruit').view, 'recruit');
  assert.match(fs.readFileSync(path.join(root, 'hq-home.js'), 'utf8'), /id: 'recruit', label: 'Join POW'/);
  const gs = fs.readFileSync(path.join(root, 'apps-script', 'submissions', 'Code.gs'), 'utf8');
  for (const a of ['recruitApply', 'recruitList', 'recruitStatus', 'recruitCodes', 'boardSave']) assert.match(gs, new RegExp(`p.action === '${a}'`), a);
  assert.match(gs, /function recruitList_\(p, nonce\) \{\n  leaderKey_\(p\);/, 'listing applications needs the leaders’ key');
  assert.doesNotMatch(gs, /q\.action === 'recruit/, 'applications are never readable by a plain link');
});

test('a game profile from the daily read is used over what the applicant typed, and only for that player ID', () => {
  const [a, b] = R.annotate([{ uid: '17', power: '1', profile: JSON.stringify({ uid: '17', power: 3e8, hq: 28 }) }, { uid: '18', profile: '{"uid":"99"}' }], []);
  assert.equal(a.read.power, 3e8); assert.equal(b.read, null);
  assert.deepEqual(R.meets(a, { power: 2e8, hq: 29 }, a.read), { power: 'yes', hq: 'no', from: 'game' });
});

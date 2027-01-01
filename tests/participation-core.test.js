'use strict';
// Participation: matching screenshot or pasted lines to members, the % per member and alliance, and
// cleaning a saved event.
const assert = require('node:assert/strict'), { test } = require('node:test');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const P = require('../participation-core.js');
const root = path.join(__dirname, '..');
const people = [{ uid: '1000001', name: 'Conq86' }, { uid: '1000002', name: 'KelGris' }, { uid: '1000003', name: 'MED' }, { uid: '1000004', name: 'Kel' },
  { uid: '1000005', name: 'Jessylvs' }, { uid: '1000006', name: 'JessyIvs' }];

test('a screenshot line finds the member inside its rank number, tag and points', () => {
  const m = P.matchLines(['12 [P0W]Conq86 1,234,567', 'KelGris 88,000', '#3 MED', 'Kel 5'], people);
  assert.deepEqual(m.matched.map(x => x.name), ['Conq86', 'KelGris', 'MED', 'Kel']);
  assert.deepEqual(m.unmatched, []);
});

test('a one-letter misread still finds the member, but only when one member is that close', () => {
  const m = P.matchLines(['KeIGris 9,001', 'Conq8b'], people);
  assert.deepEqual(m.matched.map(x => [x.name, x.how]), [['KelGris', 'close'], ['Conq86', 'close']]);
  // JessyIvs (capital i) and Jessylvs (small L) are both one letter from "Jessy1vs", so neither is guessed.
  assert.deepEqual(P.matchLines(['Jessy1vs'], people).matched, []);
  assert.equal(P.matchLines(['Jessylvs'], people).matched[0].uid, '1000005', 'an exact name always wins');
});

test('a short name is not found inside a longer word, and a member counts once', () => {
  const m = P.matchLines(['Medic 12', 'MED', 'MED 44'], people);
  assert.deepEqual(m.matched.map(x => x.name), ['MED']);
  assert.deepEqual(m.unmatched, ['Medic 12']);
  assert.deepEqual(P.splitText('A, B\nC;;\n'), ['A', 'B', 'C']);
});

const rec = () => P.clean({ id: 'svs-2027-01-03', title: 'SvS vs 702', kind: 'svs', date: '2027-01-03', threshold: 60,
  members: { 1000001: { name: 'Conq86', tag: 'POW' }, 1000002: { name: 'KelGris', tag: 'POW' }, 1000007: { name: 'X', tag: 'POWX' }, bad: { name: 'no' } },
  passes: [{ label: 'Start', uids: ['1000001', '1000002', '1000001', '999'] }, { label: 'Middle', uids: ['1000001'] }, { label: 'End', uids: ['1000001', '1000007'] }] });

test('each member scores the share of checks they were seen in', () => {
  const r = P.results(rec());
  assert.deepEqual(r.rows.map(x => [x.name, x.pct]), [['Conq86', 100], ['KelGris', 33], ['X', 33]]);
  assert.deepEqual(r.alliances, [{ tag: 'POW', members: 2, pct: 67, under: 1 }, { tag: 'POWX', members: 1, pct: 33, under: 1 }]);
  assert.equal(r.pct, 55); assert.equal(r.under.length, 2);
  assert.equal(P.chatText(rec()).split('\n')[0], 'SvS vs 702 (2027-01-03): 55% over 3 checks');
  assert.match(P.chatText(rec()), /Under 60%: KelGris 33%, X 33%/);
});

test('cleaning keeps IDs only, drops duplicates and unknown members, and the list sorts newest first', () => {
  const r = rec();
  assert.deepEqual(Object.keys(r.members), ['1000001', '1000002', '1000007']);
  assert.deepEqual(r.passes[0].uids, ['1000001', '1000002']);
  assert.equal(P.clean({ threshold: 400 }).threshold, 60);
  assert.equal(P.makeId('svs', '2027-01-03', ['svs-2027-01-03']), 'svs-2027-01-03-2');
  const idx = P.cleanIndex({ events: [{ id: 'a-1', date: '2027-01-01' }, { id: 'b-1', date: '2027-01-05' }, { id: 'a-1' }, { id: 'Bad!' }] });
  assert.deepEqual(idx.events.map(e => e.id), ['b-1', 'a-1']);
  assert.deepEqual(P.indexEntry(r), { id: 'svs-2027-01-03', title: 'SvS vs 702', kind: 'svs', date: '2027-01-03', pct: 55, members: 3, passes: 3 });
});

test('participation has its own addresses and is in the menu and the page', () => {
  const ctx = { URLSearchParams }; ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'hq-route.js'), 'utf8'), ctx);
  const R = ctx.POWRoute;
  assert.equal(R.parse('?view=participation').view, 'attendance');
  const r = R.parse('?view=attendance&event=svs-2027-01-03&edit=1');
  assert.equal(r.event, 'svs-2027-01-03'); assert.equal(r.edit, true);
  assert.equal(R.parse('?view=attendance&event=<x>').event, '');
  assert.equal(R.build({ view: 'attendance', event: 'new', edit: true }), '?view=attendance&event=new&edit=1');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(html.indexOf('src="directory.js') < html.indexOf('src="participation-core.js'), 'names are normalised the directory way');
  assert.match(fs.readFileSync(path.join(root, 'planner.js'), 'utf8'), /window\.POWOcr=/, 'the screenshot reader is shared, not loaded twice');
});

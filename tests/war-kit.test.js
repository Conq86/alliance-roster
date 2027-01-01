'use strict';
// The leaders' war kit helpers: how old a reading is (fresh-core.js), the member spreadsheet
// (export-core.js) and the text to paste into the game chat (events-core.js chatText).
const assert = require('node:assert/strict'), { test } = require('node:test');
const fs = require('node:fs'), path = require('node:path');
const F = require('../fresh-core.js'), X = require('../export-core.js'), E = require('../events-core.js');
const root = path.join(__dirname, '..');
const at = iso => Date.parse(iso);

test('ages read the way people say them', () => {
  const now = at('2026-12-31T18:00:00Z');
  assert.equal(F.ago('2026-12-31T17:59:30Z', now), 'just now');
  assert.equal(F.ago('2026-12-31T17:15:00Z', now), '45 min ago');
  assert.equal(F.ago('2026-12-31T12:00:00Z', now), '6 h ago');
  assert.equal(F.ago('2026-12-30T00:00:00Z', now), '42 h ago');
  assert.equal(F.ago('2026-12-27T18:00:00Z', now), '4 days ago');
  assert.equal(F.ago('not a time', now), '');
  assert.equal(F.ago('2027-01-02T00:00:00Z', now), '', 'a time in the future says nothing');
  assert.equal(F.level('2026-12-31T00:00:00Z', now), 'fresh');
  assert.equal(F.level('2026-12-29T18:00:00Z', now), 'old');
  assert.equal(F.level('2026-12-20T00:00:00Z', now), 'stale');
});

test('the spreadsheet has one row per member, power first, from the real roster file', () => {
  const roster = JSON.parse(fs.readFileSync(path.join(root, 'data', 'roster', 'latest.json'), 'utf8'));
  const csv = X.rosterCsv(roster);
  assert.ok(csv.startsWith('\ufeffName,Player ID,Rank,Power'));
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, roster.members.filter(m => m.uid).length + 1);
  const top = roster.members.slice().sort((a, b) => b.power - a.power)[0];
  assert.ok(lines[1].includes(top.uid) && lines[1].includes(String(top.power)));
  assert.equal(lines[0].split(',').length, X.COLUMNS.length);
});

test('empty values stay empty and names can never become spreadsheet formulas', () => {
  const csv = X.rosterCsv({ members: [
    { uid: '1', name: '=HYPERLINK("x")', power: 5, allianceRank: 4 },
    { uid: '2', name: 'Joe, the "Tank"', power: 9 },
    { uid: '3', name: '-Dash', power: 1, profile: { powerBreakdown: { hero: 7 }, extra: { migratePower: 3 } } }] });
  const rows = csv.trim().split('\r\n');
  assert.ok(rows[1].startsWith('"Joe, the ""Tank""",2,,9'), rows[1]);
  assert.ok(rows[2].startsWith(`"'=HYPERLINK(""x"")",1,R4,5`), rows[2]);
  assert.ok(rows[3].startsWith("'-Dash,3,,1"), rows[3]);
  assert.equal(X.cell(-5), '-5', 'a negative number is a number, not a formula');
  assert.equal(X.cell(NaN), '');
  assert.equal(X.fileName('P0W', { collectedAt: '2026-12-31T12:34:04Z' }), 'P0W-members-2026-12-31.csv');
  assert.equal(X.fileName('', {}), 'alliance-members.csv');
});

test('the chat text is in server time and lists today, the reset and the next events', () => {
  const schedule = E.check({ schema: 1, server: 713, serverTime: { utcOffsetHours: -2 },
    duel: { days: [{ weekday: 4, theme: 'Hero Initiative' }] },
    events: [{ title: 'Rally on the capital', start: '2026-12-31T22:00:00Z', end: '2026-12-31T23:00:00Z' },
      { title: 'Meeting', start: '2026-12-31T17:00:00Z', end: '2026-12-31T19:00:00Z' }] }).schedule;
  // 18:00 UTC Thursday is 16:00 on the UTC-2 server clock.
  const text = E.chatText(schedule, at('2026-12-31T18:00:00Z'));
  const lines = text.split('\n');
  assert.equal(lines[0], 'POW 713 | Thursday 16:00 server time');
  assert.equal(lines[1], 'Reset in 8h 00m');
  assert.equal(lines[2], 'Duel today: Hero Initiative');
  assert.equal(lines[3], '- Meeting: ON NOW, ends in 1h 00m');
  assert.equal(lines[4], '- Rally on the capital: Thu 20:00 (in 4h 00m)');
  assert.ok(!/<|>/.test(text));
});

test('the shipped schedule gives a chat text without errors', () => {
  const file = JSON.parse(fs.readFileSync(path.join(root, 'data', 'events', 'schedule.json'), 'utf8'));
  const t = E.chatText(E.check(file).schedule, at('2026-12-31T18:00:00Z'));
  assert.match(t, /^POW 713 \| Thursday 16:00 server time\nReset in 8h 00m\nDuel today: /);
});

test('the page loads the helpers before the views that use them, and the buttons are wired', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const pos = f => html.indexOf('src="' + f);
  for (const f of ['fresh-core.js', 'export-core.js']) assert.ok(pos(f) > 0 && pos(f) < pos('headquarters.js'), f);
  const hq = fs.readFileSync(path.join(root, 'headquarters.js'), 'utf8');
  assert.match(hq, /data-csv="/); assert.match(hq, /a\.csv\) downloadCsv/);
  assert.match(fs.readFileSync(path.join(root, 'events.js'), 'utf8'), /data-ev-chat/);
});

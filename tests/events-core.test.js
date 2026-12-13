'use strict';
// The server clock and alliance calendar. Anchored on a real moment: on server 713 the Alliance Duel
// ended Saturday Dec 12 2026 at about 8 PM Regina time (UTC-6), which is 02:00 UTC Sunday Dec 13,
// so Apocalypse Time is UTC-2.
const assert = require('node:assert/strict'), { test } = require('node:test');
const fs = require('node:fs'), path = require('node:path');
const E = require('../events-core.js');
const H = E.HOUR, D = E.DAY;
const file = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'events', 'schedule.json'), 'utf8'));
const S = E.check(file).schedule;
const at = iso => Date.parse(iso);

test('the shipped schedule file is valid and uses UTC-2', () => {
  const r = E.check(file);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.schedule.serverTime.utcOffsetHours, -2);
});

test('the duel reset Shawn saw lands on server midnight', () => {
  // One minute before 02:00 UTC Sunday is still Saturday on the server, and the last duel day.
  const before = E.serverParts(at('2026-12-13T01:59:00Z'), -2);
  assert.equal(before.weekday, 6);
  assert.equal(before.hour, 23);
  assert.equal(E.nextReset(at('2026-12-13T01:59:00Z'), -2), at('2026-12-13T02:00:00Z'));
  const after = E.serverParts(at('2026-12-13T02:00:00Z'), -2);
  assert.equal(after.weekday, 0);
  assert.equal(after.dayStart, at('2026-12-13T02:00:00Z'));
  // 8 PM Regina on Saturday is that same moment.
  assert.equal(at('2026-12-12T20:00:00-06:00'), at('2026-12-13T02:00:00Z'));
});

test('Monday to Saturday is the duel and Sunday is rest', () => {
  const w = E.week(S, at('2026-12-13T04:00:00Z')); // Sunday Dec 13, server time
  assert.deepEqual(w.map(d => d.name), ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
  assert.deepEqual(w.map(d => !!d.duel), [true, true, true, true, true, true, false]);
  assert.equal(w[6].today, true);
  assert.equal(w[0].start, at('2026-12-07T02:00:00Z'));
  assert.equal(w[0].duel.theme, 'Modded Vehicle Boost');
  assert.equal(w[5].duel.theme, 'Enemy Buster');
  // The new week starts Monday 02:00 UTC.
  const next = E.week(S, at('2026-12-14T02:00:00Z'));
  assert.equal(next[0].today, true);
  assert.equal(next[0].start, at('2026-12-14T02:00:00Z'));
});

test('Full Preparedness rounds are 4 hours from server midnight', () => {
  const r = E.prepRound(S, at('2026-12-14T07:30:00Z')); // 05:30 server time
  assert.equal(r.number, 2);
  assert.equal(r.of, 6);
  assert.equal(r.start, at('2026-12-14T06:00:00Z'));
  assert.equal(r.end, at('2026-12-14T10:00:00Z'));
  const last = E.prepRound(S, at('2026-12-15T01:59:59Z'));
  assert.equal(last.number, 6);
  assert.equal(last.end, at('2026-12-15T02:00:00Z'));
});

test('alliance events: running, upcoming, weekly and past', () => {
  const raw = { ...file, events: [
    { title: 'Zombie siege', start: '2026-12-14T19:00-06:00', end: '2026-12-14T19:30-06:00' },
    { title: 'Old event', start: '2026-12-01T19:00-06:00', end: '2026-12-01T20:00-06:00' },
    { title: 'Weekly rally', start: '2026-12-05T20:00-06:00', end: '2026-12-05T21:00-06:00', repeat: 'weekly' },
    { title: 'Running now', start: '2026-12-14T00:00Z', end: '2026-12-15T00:00Z' }] };
  const { schedule, warnings } = E.check(raw);
  assert.deepEqual(warnings, []);
  const now = at('2026-12-14T12:00:00Z');
  const list = E.upcoming(schedule, now);
  assert.deepEqual(list.map(e => e.title), ['Running now', 'Zombie siege', 'Weekly rally']);
  assert.equal(list[0].live, true);
  // Dec 5 + 2 weeks = Dec 19, 8 PM Regina.
  assert.equal(list[2].start, at('2026-12-19T20:00:00-06:00'));
  assert.equal(E.upcoming(schedule, now, 1).length, 1);
});

test('a weekly event that ended exactly a week ago moves to next week', () => {
  const { schedule } = E.check({ ...file, events: [{ title: 'W', start: '2026-12-01T00:00Z', end: '2026-12-01T01:00Z', repeat: 'weekly' }] });
  const list = E.upcoming(schedule, at('2026-12-08T01:00:00Z'));
  assert.equal(list[0].start, at('2026-12-15T00:00:00Z'));
});

test('hand-edited mistakes are caught with a clear message', () => {
  assert.throws(() => E.check({ ...file, serverTime: { utcOffsetHours: '-2' } }), /utcOffsetHours/);
  assert.throws(() => E.check({ ...file, duel: { days: [{ weekday: 1, theme: 'A' }, { weekday: 1, theme: 'B' }] } }), /Monday twice/);
  assert.throws(() => E.check({ ...file, duel: { days: [{ weekday: 7, theme: 'A' }] } }), /weekday/);
  assert.throws(() => E.check({ ...file, fullPreparedness: { blockHours: 5 } }), /divide the day/);
  const r = E.check({ ...file, events: [
    { title: 'No zone', start: '2026-12-19T20:00', end: '2026-12-19T21:00' },
    { title: 'Backwards', start: '2026-12-19T20:00Z', end: '2026-12-19T19:00Z' },
    { start: '2026-12-19T20:00Z', end: '2026-12-19T21:00Z' },
    { title: 'Daily', start: '2026-12-19T20:00Z', end: '2026-12-19T21:00Z', repeat: 'daily' },
    { title: 'Good', start: '2026-12-19T20:00Z', end: '2026-12-19T21:00Z' }] });
  assert.equal(r.warnings.length, 4);
  assert.deepEqual(r.schedule.events.map(e => e.title), ['Good']);
});

test('countdowns read naturally', () => {
  assert.equal(E.countdown(3 * H + 4 * 60000 + 5000), '3h 04m');
  assert.equal(E.countdown(12 * 60000 + 9000), '12m 09s');
  assert.equal(E.countdown(2 * D + 5 * H), '2d 5h');
  assert.equal(E.countdown(-5), '0m 00s');
});

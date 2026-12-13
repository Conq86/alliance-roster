'use strict';
// The Events page and the HQ "Today" panel, drawn at fixed moments with a stand-in page element.
// Checks what members read: today's duel or the rest day, the countdowns and the week list.
process.env.TZ = 'America/Regina'; // local times below are Saskatchewan's, like Shawn's
const assert = require('node:assert/strict'), { test } = require('node:test');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..');
const schedule = JSON.parse(fs.readFileSync(path.join(root, 'data', 'events', 'schedule.json'), 'utf8'));

function setup(nowIso, file = schedule) {
  const RealDate = Date, fixed = RealDate.parse(nowIso);
  class FakeDate extends RealDate { constructor(...a) { super(...(a.length ? a : [fixed])); } static now() { return fixed; } }
  const timers = [];
  const ctx = { Date: FakeDate, Intl, String, Number, Math, JSON, Error, Set, Object, Array, Promise, console,
    setInterval: (f) => { timers.push(f); return timers.length; }, clearInterval: () => {},
    fetch: async () => ({ ok: true, json: async () => JSON.parse(JSON.stringify(file)) }) };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of ['events-core.js', 'events.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
  const el = { innerHTML: '', isConnected: true, dataset: {}, classList: { add() {} }, querySelectorAll: () => [], querySelector: () => null };
  return { E: ctx.POWEvents, el, timers };
}
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('Sunday shows the rest day and when Monday’s duel starts', async () => {
  const { E, el, timers } = setup('2026-12-13T16:00:00Z');
  await E.mount(el);
  const t = text(el.innerHTML);
  assert.match(t, /Rest day\./);
  assert.match(t, /Monday: Modded Vehicle Boost\./);
  assert.match(t, /Server time \(UTC−2\) 14:00:00 Sunday/);
  assert.match(t, /Daily reset 10h 00m/);
  assert.match(el.innerHTML, /<li class="today" aria-current="date">.*?Rest day/);
  assert.match(t, /No alliance events posted yet\./);
  assert.equal(timers.length, 1);
});

test('a duel day shows its theme, what scores and tomorrow’s theme', async () => {
  const { E, el } = setup('2026-12-15T05:00:00Z'); // Tuesday 03:00 server time
  await E.mount(el);
  const t = text(el.innerHTML);
  assert.match(t, /Alliance Duel · Tuesday Shelter Upgrade/);
  assert.match(t, /Day ends in 21h 00m/);
  // Server dates, with each start in the viewer's own time (Regina: Wednesday starts Tuesday 8 PM).
  assert.match(t, /Mon Dec 14 Modded Vehicle Boost/);
  assert.match(t, /Wed Dec 16 Age of Science Research Starts Tue 8:00 PM/);
  assert.match(t, /Tomorrow: Age of Science\./);
  assert.match(t, /Round 1 of 6/);
  assert.equal((el.innerHTML.match(/class=" past"/g) || []).length, 1); // Monday is done
});

test('Saturday says the duel ends, and tomorrow is rest', async () => {
  const { E, el } = setup('2026-12-20T01:00:00Z'); // Saturday 23:00 server time
  await E.mount(el);
  const t = text(el.innerHTML);
  assert.match(t, /Enemy Buster/);
  assert.match(t, /Duel ends in 1h 00m/);
  assert.match(t, /Tomorrow is the rest day\./);
});

test('alliance events and file mistakes show up', async () => {
  const file = { ...schedule, events: [
    { title: 'Zombie siege', start: '2026-12-15T19:00-06:00', end: '2026-12-15T19:30-06:00', note: 'Walls up, heal before.' },
    { title: 'Broken', start: '2026-12-15T19:00', end: '2026-12-15T19:30' }] };
  const { E, el } = setup('2026-12-15T05:00:00Z', file);
  await E.mount(el);
  const t = text(el.innerHTML);
  assert.match(t, /Zombie siege/);
  assert.match(t, /Walls up, heal before\./);
  assert.match(t, /In 20h 00m/);
  assert.match(t, /1 event in the schedule file could not be shown/);
});

test('member-written text is escaped', async () => {
  const file = { ...schedule, events: [{ title: '<img src=x onerror=alert(1)>', start: '2026-12-15T19:00Z', end: '2026-12-15T20:00Z' }] };
  const { E, el } = setup('2026-12-15T05:00:00Z', file);
  await E.mount(el);
  assert.doesNotMatch(el.innerHTML, /<img/);
  assert.match(el.innerHTML, /&lt;img/);
});

test('the HQ bar shows today, the duel and the reset countdown, and opens the calendar', async () => {
  const { E, el, timers } = setup('2026-12-16T12:00:00Z'); // Wednesday 10:00 server time
  await E.mountToday(el);
  const t = text(el.innerHTML).trim();
  assert.equal(t, 'Today on 713 · Wednesday Duel: Age of Science Reset in 14h 00m');
  assert.match(el.innerHTML, /^<button class="ev-today" data-go="events">/);
  assert.match(el.innerHTML, /data-until="\d+"/); // the shared timer keeps the countdown running
  assert.equal(timers.length, 1);
});

test('the HQ bar on Sunday says rest day', async () => {
  const { E, el } = setup('2026-12-13T16:00:00Z');
  await E.mountToday(el);
  assert.match(text(el.innerHTML), /Today on 713 · Sunday Rest day, no duel Reset in 10h 00m/);
});

test('the Events page can open at the codes and roses', async () => {
  const { E, el } = setup('2026-12-13T16:00:00Z');
  let scrolled = null;
  const slot = { scrollIntoView: o => { scrolled = o; } };
  el.querySelector = sel => sel === '[data-gifts]' ? slot : null;
  await E.mount(el, { focus: 'codes' });
  assert.equal(scrolled && scrolled.block, 'start');
  scrolled = null;
  await E.mount(el);
  assert.equal(scrolled, null);
});

test('a broken schedule file says what is wrong instead of a wrong clock', async () => {
  const { E, el } = setup('2026-12-16T12:00:00Z', { ...schedule, serverTime: { utcOffsetHours: 'two' } });
  el.querySelector = () => ({});
  await E.mount(el);
  assert.match(text(el.innerHTML), /The calendar could not load right now\. serverTime\.utcOffsetHours/);
});

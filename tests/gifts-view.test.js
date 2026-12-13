'use strict';
// The Lucky Rose and gift code cards on the Events page and the HQ strip (gifts.js), drawn at fixed moments.
process.env.TZ = 'America/Regina';
const assert = require('node:assert/strict'), { test } = require('node:test');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..');
const roses = JSON.parse(fs.readFileSync(path.join(root, 'data', 'gifts', 'roses.json'), 'utf8'));
const schedule = JSON.parse(fs.readFileSync(path.join(root, 'data', 'events', 'schedule.json'), 'utf8'));

function setup(nowIso, codes = [], files = {}) {
  const RealDate = Date, fixed = RealDate.parse(nowIso);
  class FakeDate extends RealDate { constructor(...a) { super(...(a.length ? a : [fixed])); } static now() { return fixed; } }
  const data = { 'data/gifts/codes.json': { schema: 1, codes }, 'data/gifts/roses.json': roses, 'data/events/schedule.json': schedule, ...files };
  const ctx = { Date: FakeDate, Intl, String, Number, Math, JSON, Error, Set, Object, Array, Promise, console, isFinite,
    setInterval: () => 1, clearInterval: () => {}, setTimeout: () => 1, clearTimeout: () => {},
    fetch: async f => data[f] === undefined ? { ok: false, status: 404, json: async () => ({}) } : { ok: true, json: async () => JSON.parse(JSON.stringify(data[f])) } };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of ['events-core.js', 'events.js', 'gifts-core.js', 'gifts.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
  const el = () => ({ innerHTML: '', isConnected: true, dataset: {}, classList: { add() {} }, querySelectorAll: () => [], querySelector: () => null, contains: () => true });
  return { W: ctx.POWGifts, el };
}
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const code = (c, iso) => ({ code: c, postedAt: iso, id: '' });

test('Sunday morning shows this week’s rose and a fresh code with Copy and the gift center', async () => {
  const { W, el } = setup('2026-12-13T09:00:00Z', [code('MORERSS', '2026-12-07T15:00:00Z'), code('OLD12345', '2026-11-20T15:00:00Z')]);
  const e = el();
  await W.fill(e);
  const t = text(e.innerHTML);
  assert.match(t, /Lucky Rose · Dec 7 to 13 4 Yellow Roses This week’s lucky number/);
  assert.match(t, /Allied Help Duration \+120 seconds Buff lasts 24 hours/);
  assert.match(t, /Earlier weeks Nov 30 to Dec 6 6 Yellow Roses/);
  assert.match(t, /1 new code MORERSS Posted Mon, Dec 7 Copy/);
  assert.match(e.innerHTML, /data-copy="MORERSS"/);
  assert.match(e.innerHTML, /href="https:\/\/last-z\.com\/#\/en\/order" target="_blank" rel="noopener"/);
  assert.match(t, /Older codes \(may have expired\) OLD12345/);
  assert.equal(typeof e.onclick, 'function');
});

test('a new week before the new number is in shows last week’s number and says so', async () => {
  const { W, el } = setup('2026-12-14T15:00:00Z');
  const e = el();
  await W.fill(e);
  const t = text(e.innerHTML);
  assert.match(t, /Last week’s lucky number/);
  assert.match(t, /This week’s number isn’t in yet/);
  assert.match(t, /No new codes this week\./);
});

test('HQ shows the rose and the newest code live, with Copy, the gift center and the rest of the week', async () => {
  const a = setup('2026-12-13T09:00:00Z', [code('NEW2', '2026-12-12T15:00:00Z'), code('MORERSS', '2026-12-07T15:00:00Z')]), s = a.el();
  await a.W.live(s);
  const t = text(s.innerHTML);
  assert.match(t, /^Lucky Rose 4 Yellow Roses Allied Help Duration \+120 seconds Until Sun, Dec 13 Newest code NEW2 Copy code Gift center ↗ 1 more this week →$/);
  assert.match(s.innerHTML, /data-copy="NEW2"/);
  assert.match(s.innerHTML, /href="https:\/\/last-z\.com\/#\/en\/order" target="_blank" rel="noopener"/);
  assert.match(s.innerHTML, /data-events="codes"/);
  assert.equal(typeof s.onclick, 'function');
});

test('HQ keeps both cards when there is no new code or no rose yet, and says why', async () => {
  // Monday after the Dec 7 to 13 week: no rose for the new week yet, and the only code is a week old.
  const a = setup('2026-12-21T15:00:00Z', [code('MORERSS', '2026-12-07T15:00:00Z')]), s = a.el();
  await a.W.live(s);
  const t = text(s.innerHTML);
  assert.match(t, /Lucky Rose/);
  assert.match(t, /Newest code No new code this week\. New codes show here as soon as they are posted\. All codes →/);
  assert.doesNotMatch(s.innerHTML, /data-copy=/);
  const b = setup('2026-12-21T15:00:00Z'), s2 = b.el();
  await b.W.live(s2);
  assert.doesNotMatch(text(s2.innerHTML), /All codes/); // nothing older to show
  assert.notEqual(s2.innerHTML, '');
});

test('HQ says which part could not load, and still shows the other', async () => {
  const a = setup('2026-12-13T09:00:00Z', [], { 'data/gifts/codes.json': undefined }), s = a.el();
  await a.W.live(s);
  const t = text(s.innerHTML);
  assert.match(t, /4 Yellow Roses/);
  assert.match(t, /The codes couldn’t load right now\./);
});

test('a file that fails to load says so on the Events page instead of showing nothing', async () => {
  const { W, el } = setup('2026-12-13T09:00:00Z', [], { 'data/gifts/codes.json': undefined });
  const e = el();
  await W.fill(e);
  assert.match(text(e.innerHTML), /The codes couldn’t load right now/);
  assert.match(text(e.innerHTML), /4 Yellow Roses/);
});

test('post text is escaped before it reaches the page', async () => {
  const bad = { schema: 1, weeks: [{ from: '2026-12-07', to: '2026-12-13', number: 4, rose: '<img src=x>', buffs: [{ name: '<b>x</b>', value: '"y"' }], duration: '', postedAt: '2026-12-07T00:00:00Z' }] };
  const { W, el } = setup('2026-12-13T09:00:00Z', [], { 'data/gifts/roses.json': bad });
  const e = el();
  await W.fill(e);
  assert.doesNotMatch(e.innerHTML, /<img|<b>x/);
});

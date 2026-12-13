'use strict';
// tools/discord_feed.js against a stand-in Discord: what it saves, and what it says when setup is wrong.
const assert = require('node:assert/strict'), { test } = require('node:test');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { run, FeedError, pageDue, PAGE } = require('../tools/discord_feed.js');

const CODES = '111111111111111111', ROSES = '222222222222222222';
const env = { DISCORD_BOT_TOKEN: 'token', DISCORD_CODES_CHANNEL_ID: CODES, DISCORD_ROSES_CHANNEL_ID: ROSES };
function files() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gifts-'));
  return { codes: path.join(dir, 'codes.json'), roses: path.join(dir, 'roses.json') };
}
const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
function discord(pages) {
  const calls = [];
  const fetchFn = async (url, opts) => {
    calls.push({ url, auth: opts.headers.Authorization });
    const ch = url.match(/channels\/(\d+)\//)[1], step = calls.filter(c => c.url.includes(ch)).length - 1;
    const r = pages[ch][Math.min(step, pages[ch].length - 1)];
    return typeof r === 'function' ? r() : r;
  };
  return { fetchFn, calls };
}
const now = Date.parse('2026-12-13T09:00:00Z');

test('saves the new code and this week\'s rose, and a second run changes nothing', async () => {
  const f = files();
  const d = discord({
    [CODES]: [reply(200, [{ id: '5', timestamp: '2026-12-07T15:00:00Z', content: 'Limited Gift Code 👉 **MORERSS**' }, { id: '4', timestamp: '2026-12-06T15:00:00Z', content: 'Happy weekend!' }])],
    [ROSES]: [reply(200, [{ id: '9', timestamp: '2026-12-07T02:21:00Z', content: '[Rose Buff for Game Time (GT) 7 Dec- 13 Dec]\nLucky Number ~ 4 Yellow Roses\nAllied Help Duration ~ +120 seconds\nDuration ~ 24 hours' }])] });
  assert.deepEqual(await run({ env, fetchFn: d.fetchFn, now, files: f }), ['codes', 'roses']);
  const codes = JSON.parse(fs.readFileSync(f.codes, 'utf8')).codes, weeks = JSON.parse(fs.readFileSync(f.roses, 'utf8')).weeks;
  assert.deepEqual(codes, [{ code: 'MORERSS', postedAt: '2026-12-07T15:00:00.000Z', id: '5' }]);
  assert.equal(weeks[0].number, 4);
  assert.equal(d.calls[0].auth, 'Bot token');
  assert.match(d.calls[0].url, /^https:\/\/discord\.com\/api\/v10\/channels\/111111111111111111\/messages\?limit=100$/);
  assert.deepEqual(await run({ env, fetchFn: d.fetchFn, now, files: f }), []);
});

test('only the channels that are set are read', async () => {
  const f = files(), d = discord({ [ROSES]: [reply(200, [])] });
  assert.deepEqual(await run({ env: { DISCORD_BOT_TOKEN: 't', DISCORD_ROSES_CHANNEL_ID: ROSES }, fetchFn: d.fetchFn, now, files: f }), ['roses']);
  assert.equal(d.calls.length, 1);
  assert.equal(fs.existsSync(f.codes), false);
});

test('one channel can carry both feeds, and it is read once', async () => {
  const f = files(), ONE = '333333333333333333';
  const posts = [{ id: '9', timestamp: '2026-12-07T15:00:00Z', content: 'Limited Gift Code 👉 **MORERSS**' },
    { id: '8', timestamp: '2026-12-07T02:21:00Z', content: '[Rose Buff for Game Time (GT) 7 Dec- 13 Dec]\nLucky Number ~ 4 Yellow Roses\nAllied Help Duration ~ +120 seconds\nDuration ~ 24 hours' }];
  const d = discord({ [ONE]: [reply(200, posts)] });
  const e = { DISCORD_BOT_TOKEN: 't', DISCORD_CODES_CHANNEL_ID: ONE, DISCORD_ROSES_CHANNEL_ID: ONE };
  assert.deepEqual(await run({ env: e, fetchFn: d.fetchFn, now, files: f }), ['codes', 'roses']);
  assert.deepEqual(JSON.parse(fs.readFileSync(f.codes, 'utf8')).codes.map(c => c.code), ['MORERSS']);
  assert.equal(JSON.parse(fs.readFileSync(f.roses, 'utf8')).weeks[0].number, 4);
  assert.equal(d.calls.length, 1);
});

test('a busy Discord (429) is waited out', async () => {
  const f = files(), waits = [];
  const d = discord({ [CODES]: [reply(429, { retry_after: 1.5 }), reply(200, [])], [ROSES]: [reply(200, [])] });
  await run({ env, fetchFn: d.fetchFn, now, files: f, wait: async ms => { waits.push(ms); } });
  assert.deepEqual(waits, [1500]);
});

test('setup mistakes stop the run with a message that says what to fix, and leave the files alone', async () => {
  const cases = [
    [{ DISCORD_CODES_CHANNEL_ID: CODES }, /DISCORD_BOT_TOKEN secret is missing/],
    [{ ...env, DISCORD_CODES_CHANNEL_ID: '#all-gift-codes' }, /should be the channel's number/],
  ];
  for (const [e, re] of cases) await assert.rejects(run({ env: e, fetchFn: async () => { throw Error('no call'); }, now, files: files() }), re);
  const statuses = [[401, /refused the bot token/], [403, /can't read the gift codes channel/], [404, /no gift codes channel with that ID/]];
  for (const [status, re] of statuses) {
    const f = files();
    fs.writeFileSync(f.codes, 'keep');
    await assert.rejects(run({ env, fetchFn: discord({ [CODES]: [reply(status, {})], [ROSES]: [reply(status, {})] }).fetchFn, now, files: f }), e => e instanceof FeedError && re.test(e.message));
    assert.equal(fs.readFileSync(f.codes, 'utf8'), 'keep');
  }
});

test('a bot without Message Content Intent is told how to switch it on', async () => {
  const d = discord({ [CODES]: [reply(200, [{ id: '1', timestamp: '2026-12-07T00:00:00Z', content: '', embeds: [] }])], [ROSES]: [reply(200, [])] });
  await assert.rejects(run({ env, fetchFn: d.fetchFn, now, files: files() }), /Message Content Intent/);
});

test('a shared channel is read as deep as the roses need', async () => {
  const ONE = '333333333333333333';
  const full = Array.from({ length: 100 }, (_, i) => ({ id: String(1000 - i), timestamp: '2026-12-07T15:00:00Z', content: 'chat ' + i }));
  const d = discord({ [ONE]: [reply(200, full), reply(200, [])] });
  await run({ env: { DISCORD_BOT_TOKEN: 't', DISCORD_CODES_CHANNEL_ID: ONE, DISCORD_ROSES_CHANNEL_ID: ONE }, fetchFn: d.fetchFn, now, files: files() });
  assert.deepEqual(d.calls.map(c => c.url.replace(/^.*messages/, '')), ['?limit=100', '?limit=100&before=901']);
});

// ---- The public weekly rose log page ----
const PAGE_URL = 'https://roses.example/log/';
const row = (...cells) => '<tr>' + cells.map(c => `<td>${c}</td>`).join('') + '</tr>';
const LOG = '<html><body><h1>Lucky Rose</h1><table><thead><tr><th>Week of</th><th>Lucky #</th><th>Reward</th><th>Updated</th></tr></thead><tbody>'
  + row('14 Dec 2026', '7', 'Troop Load &mdash; +15% for 24 hours (Yellow Roses)', '14 Dec 2026, 03:10 UTC')
  + row('7 Dec 2026', '4', 'Allied Help Duration &#8212; +120 seconds for 24 hours (Yellow Roses)', '9 Dec 2026, 19:53 UTC')
  + '</tbody></table></body></html>';
const page = (status, body, url = PAGE_URL) => ({ ok: status >= 200 && status < 300, status, url, text: async () => body });
function web(responses) {
  const calls = [];
  const fetchFn = async (url, opts) => {
    calls.push({ url, opts });
    if (url.startsWith('https://discord.com/')) throw Error('discord not expected');
    const r = responses[Math.min(calls.length - 1, responses.length - 1)];
    if (r instanceof Error) throw r;
    return r;
  };
  return { fetchFn, calls };
}
const monday = Date.parse('2026-12-14T03:07:00Z');   // Monday after the change, at the :07 run; no rose for this week saved yet

test('the rose log page is read with a plain User-Agent and no cookies, and its new week is saved', async () => {
  const f = files(), w = web([page(200, LOG)]), warns = [];
  assert.deepEqual(await run({ env: { ROSE_PAGE_URL: PAGE_URL }, fetchFn: w.fetchFn, now: monday, files: f, warn: m => warns.push(m) }), ['roses']);
  const saved = JSON.parse(fs.readFileSync(f.roses, 'utf8'));
  assert.deepEqual(saved.weeks.map(x => [x.from, x.to, x.number]), [['2026-12-14', '2026-12-20', 7], ['2026-12-07', '2026-12-13', 4]]);
  assert.deepEqual(saved.weeks[0].buffs, [{ name: 'Troop Load', value: '+15%' }]);
  assert.equal(saved.weeks[0].via, 'web');
  assert.equal(w.calls[0].opts.headers['User-Agent'], PAGE.userAgent);
  assert.equal(w.calls[0].opts.credentials, 'omit');
  assert.doesNotMatch(PAGE.userAgent, /@|shawn|conqdye/i);
  assert.deepEqual(warns, []);
});

test('the page is only read a few times a day, and hourly while this week has no rose', () => {
  const thisWeek = [{ from: '2026-12-07', to: '2026-12-13', number: 4 }];
  const sat = h => Date.parse(`2026-12-12T${h}Z`);
  assert.equal(pageDue(thisWeek, sat('06:07:00'), false), true);     // every sixth hour
  assert.equal(pageDue(thisWeek, sat('07:07:00'), false), false);    // week already known
  assert.equal(pageDue(thisWeek, sat('06:27:00'), false), false);    // only the :07 run
  assert.equal(pageDue(thisWeek, monday, false), true);              // new week, not known yet
  assert.equal(pageDue(thisWeek, Date.parse('2026-12-14T03:47:00Z'), false), false);
  assert.equal(pageDue(thisWeek, sat('07:47:00'), true), true);      // a run started by hand
  // Server time is UTC-2: Monday 01:07 UTC is still Sunday there, so last week still counts.
  assert.equal(pageDue(thisWeek, Date.parse('2026-12-14T01:07:00Z'), false), false);
});

test('when the page fails or changes shape, the saved weeks are kept and the run warns', async () => {
  const bad = [new Error('ECONNRESET'), page(503, ''), page(200, '<html><p>Under maintenance</p></html>'),
    page(200, LOG, 'http://roses.example/log/'), page(200, 'x'.repeat(PAGE.maxBytes + 1))];
  for (const r of bad) {
    const f = files(), warns = [], kept = JSON.stringify({ schema: 1, weeks: [{ from: '2026-12-07', to: '2026-12-13', number: 4, buffs: [], postedAt: '2026-12-07T02:21:00Z' }] });
    fs.writeFileSync(f.roses, kept);
    assert.deepEqual(await run({ env: { ROSE_PAGE_URL: PAGE_URL }, fetchFn: web([r]).fetchFn, now: monday, files: f, warn: m => warns.push(m) }), []);
    assert.equal(fs.readFileSync(f.roses, 'utf8'), kept);
    assert.equal(warns.length, 1);
    assert.doesNotMatch(warns[0], /roses\.example/);           // the address is never printed
  }
});

test('Discord and the page together: the later word wins, and a Discord failure still saves the page', async () => {
  const f = files();
  const post = { id: '9', timestamp: '2026-12-14T02:30:00Z', content: '[Rose Buff for Game Time (GT) 14 Dec- 20 Dec]\nLucky Number ~ 5 Yellow Roses\nConstruction Speed ~ +20%\nDuration ~ 2 hours' };
  const sixAm = Date.parse('2026-12-14T06:07:00Z');   // the six-hourly look, after Discord already gave this week
  const both = async (url, opts) => url.startsWith('https://discord.com/') ? reply(200, [post]) : page(200, LOG);
  await run({ env: { DISCORD_BOT_TOKEN: 't', DISCORD_ROSES_CHANNEL_ID: ROSES, ROSE_PAGE_URL: PAGE_URL }, fetchFn: both, now: sixAm, files: f, warn: () => {} });
  let wk = JSON.parse(fs.readFileSync(f.roses, 'utf8')).weeks[0];
  assert.equal(wk.number, 7);                 // the page's 03:10 entry is newer than the 02:30 post
  assert.equal(wk.via, 'web');

  const f2 = files();
  const broken = async (url) => url.startsWith('https://discord.com/') ? reply(403, {}) : page(200, LOG);
  await assert.rejects(run({ env: { DISCORD_BOT_TOKEN: 't', DISCORD_ROSES_CHANNEL_ID: ROSES, ROSE_PAGE_URL: PAGE_URL }, fetchFn: broken, now: monday, files: f2, warn: () => {} }), /can't read the lucky roses channel/);
  assert.equal(JSON.parse(fs.readFileSync(f2.roses, 'utf8')).weeks[0].number, 7);
});

test('nothing set up is a quiet skip, and a bad page address is a setup mistake', async () => {
  const warns = [];
  assert.deepEqual(await run({ env: {}, fetchFn: async () => { throw Error('no call'); }, now, files: files(), warn: m => warns.push(m) }), []);
  assert.match(warns[0], /Nothing is set up yet/);
  await assert.rejects(run({ env: { ROSE_PAGE_URL: 'roses.example/log' }, fetchFn: async () => { throw Error('no call'); }, now, files: files() }), /full https:\/\/ address/);
});

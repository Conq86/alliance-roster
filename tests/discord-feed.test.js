'use strict';
// tools/discord_feed.js against a stand-in Discord: what it saves, and what it says when setup is wrong.
const assert = require('node:assert/strict'), { test } = require('node:test');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { run, FeedError } = require('../tools/discord_feed.js');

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
    [{}, /No channel IDs are set/],
    [{ DISCORD_CODES_CHANNEL_ID: CODES }, /DISCORD_BOT_TOKEN secret is missing/],
    [{ ...env, DISCORD_CODES_CHANNEL_ID: '#all-gift-codes' }, /should be the channel's number/],
  ];
  for (const [e, re] of cases) await assert.rejects(run({ env: e, fetchFn: async () => { throw Error('no call'); }, now, files: files() }), re);
  const statuses = [[401, /refused the bot token/], [403, /can't read the gift codes channel/], [404, /no gift codes channel with that ID/]];
  for (const [status, re] of statuses) {
    const f = files();
    fs.writeFileSync(f.codes, 'keep');
    await assert.rejects(run({ env, fetchFn: discord({ [CODES]: [reply(status, {})] }).fetchFn, now, files: f }), e => e instanceof FeedError && re.test(e.message));
    assert.equal(fs.readFileSync(f.codes, 'utf8'), 'keep');
  }
});

test('a bot without Message Content Intent is told how to switch it on', async () => {
  const d = discord({ [CODES]: [reply(200, [{ id: '1', timestamp: '2026-12-07T00:00:00Z', content: '', embeds: [] }])] });
  await assert.rejects(run({ env, fetchFn: d.fetchFn, now, files: files() }), /Message Content Intent/);
});

test('a shared channel is read as deep as the roses need', async () => {
  const ONE = '333333333333333333';
  const full = Array.from({ length: 100 }, (_, i) => ({ id: String(1000 - i), timestamp: '2026-12-07T15:00:00Z', content: 'chat ' + i }));
  const d = discord({ [ONE]: [reply(200, full), reply(200, [])] });
  await run({ env: { DISCORD_BOT_TOKEN: 't', DISCORD_CODES_CHANNEL_ID: ONE, DISCORD_ROSES_CHANNEL_ID: ONE }, fetchFn: d.fetchFn, now, files: files() });
  assert.deepEqual(d.calls.map(c => c.url.replace(/^.*messages/, '')), ['?limit=100', '?limit=100&before=901']);
});

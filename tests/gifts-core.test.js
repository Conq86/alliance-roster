'use strict';
// Reading gift codes and the Lucky Rose out of Discord posts (gifts-core.js), with posts written the way
// the official #all-gift-codes channel and POW's #lucky-roses channel write them.
const assert = require('node:assert/strict'), { test } = require('node:test');
const G = require('../gifts-core.js');
const msg = (content, timestamp = '2026-12-07T15:00:00Z', id = '1', extra = {}) => ({ id, timestamp, content, ...extra });
const DAY = 864e5;

const OFFICIAL = '📢 **[Limited-Time Drop!] Monday Boosts Are Here!**\nHey <@&1111> !\n\nBig man William popped by, giving me some extra supplies for everyone!\n\n**Snatch them before they disappear!**\n\nLimited Gift Code 👉 **MORERSS**\n\nRedeem on the official game website: https://last-z.com/#/en/order\n\nWe hope you had a great November, and let\'s welcome December together!\n\n<@&2222>';

test('the official post gives its one code', () => {
  assert.deepEqual(G.parseCodes(msg(OFFICIAL)), ['MORERSS']);
});
test('codes written other ways are found', () => {
  assert.deepEqual(G.parseCodes(msg('Gift Code 👉 MORERSS')), ['MORERSS']);
  assert.deepEqual(G.parseCodes(msg('Code: lastz2026')), ['lastz2026']);
  assert.deepEqual(G.parseCodes(msg('Code 2: ABC123')), ['ABC123']);
  assert.deepEqual(G.parseCodes(msg('Gift code 👇\n\n**XMAS2026**')), ['XMAS2026']);
  assert.deepEqual(G.parseCodes(msg('Codes: **AAA111** and `BBB222`')), ['AAA111', 'BBB222']);
  assert.deepEqual(G.parseCodes(msg('', undefined, '1', { embeds: [{ title: 'New code', fields: [{ name: 'Code', value: 'EMBED99' }] }] })), ['EMBED99']);
});
test('words beside "code" are never taken for a code', () => {
  for (const t of ['Redeem codes on the official website', 'Gift code expires soon', 'Use the code below', '<@&2222> Code Ping', '**New Code** coming tomorrow', 'Code: here'])
    assert.deepEqual(G.parseCodes(msg(t)), [], t);
  assert.deepEqual(G.parseCodes(msg('Big news today\nNo codes here')), []);
});

test('the four #lucky-roses posts are read in full', () => {
  const w = G.parseRose(msg('[Rose Buff for Game Time (GT) 7 Dec- 13 Dec]\n💛 Lucky Number ~ 4 Yellow Roses\n🤝  Allied Help Duration ~ +120 seconds\n⏰ Duration ~ 24 hours', '2026-12-07T02:21:00Z', '9'));
  assert.deepEqual(w, { from: '2026-12-07', to: '2026-12-13', number: 4, rose: 'Yellow', buffs: [{ name: 'Allied Help Duration', value: '+120 seconds' }], duration: '24 hours', postedAt: '2026-12-07T02:21:00.000Z', id: '9' });
  const r = G.parseRose(msg('[Rose Buff for Game Time (GT) 16 Nov - 22 Nov]\n💛 Lucky Number ~ 9 Yellow Roses\n🔬Research Speed ~ +20%\n⏰ Duration ~ 2 hours', '2026-11-16T02:07:00Z'));
  assert.equal(r.number, 9); assert.deepEqual(r.buffs, [{ name: 'Research Speed', value: '+20%' }]); assert.equal(r.duration, '2 hours');
  const t = G.parseRose(msg('[Rose Buff for Game Time (GT) 23 Nov - 29 Nov]\n💛 Lucky Number ~ 2 Yellow Roses\n🚚 Troop load capacity ~ +15%\n⏰ Duration ~ 24 hours', '2026-11-23T14:08:00Z'));
  assert.deepEqual(t.buffs, [{ name: 'Troop load capacity', value: '+15%' }]);
  const s = G.parseRose(msg('[Rose Buff for Game Time (GT) 30 Nov - 6 Dec]\n💛 Lucky Number ~ 6 Yellow Roses', '2026-11-30T02:09:00Z'));
  assert.equal(s.from, '2026-11-30'); assert.equal(s.to, '2026-12-06');
});
test('a week across New Year gets the right years, and "Dec 7 - 13" also reads', () => {
  const w = G.parseRose(msg('[Rose Buff (GT) 28 Dec - 3 Jan]\nLucky Number ~ 5 Yellow Roses', '2026-12-27T02:00:00Z'));
  assert.equal(w.from, '2026-12-28'); assert.equal(w.to, '2027-01-03');
  const j = G.parseRose(msg('[Rose Buff (GT) 4 Jan - 10 Jan]\nLucky Number ~ 3 Red Roses', '2027-01-03T02:00:00Z'));
  assert.equal(j.from, '2027-01-04'); assert.equal(j.rose, 'Red');
  const f = G.parseRose(msg('Rose Buff for Dec 7 - 13\nLucky Number: 4 Roses', '2026-12-07T02:00:00Z'));
  assert.equal(f.from, '2026-12-07'); assert.equal(f.to, '2026-12-13'); assert.equal(f.rose, '');
});
test('chat in the channel is not a week', () => {
  for (const t of ['Thanks Stetson!', 'Lucky Number ~ 4 Yellow Roses', 'Rose Buff for 7 Dec - 13 Dec, number soon', '[Rose Buff 1 Dec - 30 Dec]\nLucky Number ~ 4 Roses'])
    assert.equal(G.parseRose(msg(t)), null, t);
});

test('merging keeps each code once, newest first, and drops codes past 45 days', () => {
  const now = Date.parse('2026-12-13T09:00:00Z');
  const saved = [{ code: 'OLDONE1', postedAt: '2026-10-01T00:00:00Z', id: 'a' }, { code: 'MORERSS', postedAt: '2026-12-07T15:00:00Z', id: 'b' }];
  const out = G.mergeCodes(saved, [msg(OFFICIAL, '2026-12-08T15:00:00Z', 'c'), msg('Gift Code 👉 **NEW2**', '2026-12-12T15:00:00Z', 'd')], now);
  assert.deepEqual(out.map(c => c.code), ['NEW2', 'MORERSS']);
  assert.deepEqual([out[1].postedAt, out[1].id], ['2026-12-07T15:00:00Z', 'b']); // the first post wins
});
test('merging weeks lets a newer post for the same week correct it', () => {
  const first = msg('[Rose Buff (GT) 7 Dec - 13 Dec]\nLucky Number ~ 4 Yellow Roses', '2026-12-07T02:00:00Z', '1');
  const fix = msg('[Rose Buff (GT) 7 Dec - 13 Dec]\nLucky Number ~ 5 Yellow Roses', '2026-12-07T03:00:00Z', '2');
  const older = msg('[Rose Buff (GT) 30 Nov - 6 Dec]\nLucky Number ~ 6 Yellow Roses', '2026-11-30T02:00:00Z', '3');
  const out = G.mergeRoses([], [fix, first, older]);
  assert.deepEqual(out.map(w => [w.from, w.number]), [['2026-12-07', 5], ['2026-11-30', 6]]);
});

test('this week is picked by the server date (UTC-2), and an unposted week falls back to last week', () => {
  const weeks = require('../data/gifts/roses.json').weeks;
  // Sunday Dec 13, 3 AM Regina = 09:00 UTC = 07:00 server time: still the Dec 7 to 13 week.
  assert.deepEqual(G.currentRose(weeks, Date.parse('2026-12-13T09:00:00Z'), -2), { week: weeks[0], current: true });
  // Monday Dec 14 server time, before the new post.
  const r = G.currentRose(weeks, Date.parse('2026-12-14T03:00:00Z'), -2);
  assert.equal(r.week.from, '2026-12-07'); assert.equal(r.current, false);
  assert.equal(G.currentRose([], Date.now(), -2), null);
});
test('codes from the last week are new, older ones may have expired', () => {
  const now = Date.parse('2026-12-13T09:00:00Z');
  const s = G.splitCodes([{ code: 'A1111', postedAt: new Date(now - 2 * DAY).toISOString() }, { code: 'B2222', postedAt: new Date(now - 9 * DAY).toISOString() }], now, 7);
  assert.deepEqual([s.fresh.map(c => c.code), s.older.map(c => c.code)], [['A1111'], ['B2222']]);
});
test('a message with no words is spotted (the bot lacks Message Content Intent)', () => {
  assert.equal(G.hasText({ content: '', embeds: [] }), false);
  assert.equal(G.hasText({ content: '', embeds: [{ description: 'Code: X1234' }] }), true);
});

test('a forwarded #lucky-roses post reads like the original', () => {
  const fwd = { id: 'f1', timestamp: '2026-12-07T03:00:00Z', content: '', message_reference: { type: 1 },
    message_snapshots: [{ message: { content: '[Rose Buff for Game Time (GT) 7 Dec- 13 Dec]\nLucky Number ~ 4 Yellow Roses\nAllied Help Duration ~ +120 seconds\nDuration ~ 24 hours', embeds: [] } }] };
  assert.equal(G.hasText(fwd), true);
  const r = G.parseRose(fwd);
  assert.deepEqual([r.from, r.to, r.number, r.rose, r.duration], ['2026-12-07', '2026-12-13', 4, 'Yellow', '24 hours']);
  assert.equal(G.parseCodes(fwd).length, 0);
});

// ---- The public weekly rose log page ----
test('reads a weekly rose log table, skipping rows that are not real weeks', () => {
  const row = (...c) => '<tr>' + c.map(x => `<td>${x}</td>`).join('') + '</tr>';
  const html = '<table><tr><th>Week of</th><th>Lucky #</th><th>Reward</th><th>Updated</th></tr>'
    + row('21 Dec 2026', '3', 'Troop Load — +15% for 24 hours (Yellow Roses)', '21 Dec 2026, 03:00 UTC')       // later than tomorrow: skipped
    + row('7 Dec 2026', '4', 'Allied Help Duration &mdash; +120 seconds for 24 hours (Yellow Roses)', '9 Dec 2026, 19:53 UTC')
    + row('<a href="#">23 Nov 2026</a>', '2', 'Troop Load — +15% for 24 hours (Yellow Roses)', '23 Nov 2026, 10:40 UTC')
    + row('8 Jun 2026', '4', 'Fragrance Lingers — Allied Help Duration +120s for 24h (Yellow Roses)', '8 Jun 2026, 12:00 UTC')
    + row('3 Jun 2026', '6', '+120s Alliance Help boost for 24h', '3 Jun 2026, 21:15 UTC')                    // a Wednesday: skipped
    + row('9 Nov 2026', '25', 'Research Speed-Up — +20% for 2 hours (Yellow Roses)', '')                     // no such number: skipped
    + row('2 Nov 2026', '7', 'Troop Attack Buff — +10% for 2 hours (Yellow Roses)', '')
    + '</table>';
  const log = G.parseWeekLog(html, Date.parse('2026-12-13T09:00:00Z'));
  assert.deepEqual(log.weeks.map(w => [w.from, w.to, w.number]), [['2026-12-07', '2026-12-13', 4], ['2026-11-23', '2026-11-29', 2], ['2026-11-02', '2026-11-08', 7], ['2026-06-08', '2026-06-14', 4]]);
  assert.equal(log.skipped, 3);
  assert.deepEqual(log.weeks[0], { from: '2026-12-07', to: '2026-12-13', number: 4, rose: 'Yellow', buffs: [{ name: 'Allied Help Duration', value: '+120 seconds' }],
    duration: '24 hours', postedAt: '2026-12-09T19:53:00.000Z', id: '', via: 'web' });
  assert.deepEqual(log.weeks[3].buffs, [{ name: 'Allied Help Duration', value: '+120s' }]);
  assert.equal(log.weeks[2].postedAt, '2026-11-02T02:00:00.000Z');   // no log time: the week's start
  assert.deepEqual(G.parseWeekLog('<p>gone</p>', Date.now()).weeks, []);
});

test('reward wording in its different forms', () => {
  assert.deepEqual(G.parseReward('+120s Alliance Help boost for 24h'), { buffs: [{ name: 'Alliance Help boost', value: '+120s' }], duration: '24 hours', rose: '' });
  assert.deepEqual(G.parseReward('Construction Buff — 20% boost for 2 hours (Yellow Roses)'), { buffs: [{ name: 'Construction Buff', value: '20% boost' }], duration: '2 hours', rose: 'Yellow' });
  assert.equal(G.parseReward('—'), null);
  assert.equal(G.decodeEntities('A &amp; B &#x2014; &rsquo;s &bogus;'), 'A & B — ’s &bogus;');
});

test('weeks from two sources: one per week, the later word wins', () => {
  const a = { from: '2026-12-07', to: '2026-12-13', number: 4, buffs: [], postedAt: '2026-12-07T02:21:00Z', via: 'discord' };
  const b = { ...a, number: 5, postedAt: '2026-12-09T19:53:00Z', via: 'web' };
  assert.equal(G.mergeWeeks([a], [b])[0].number, 5);
  assert.equal(G.mergeWeeks([b], [a])[0].number, 5);
  assert.equal(G.mergeWeeks([a], [{ ...b, postedAt: 'soon' }])[0].number, 4);
  assert.equal(G.mergeWeeks([a, { ...a, from: '2026-11-30', to: '2026-12-06' }], []).length, 2);
});

'use strict';
// The site's addresses: every page and pop-up has one, old addresses still work, and anything
// that is not a known page, alliance, player ID or name is ignored.
const assert = require('node:assert/strict'), { test } = require('node:test');
const R = require('../hq-route.js');
const opts = { main: 'p0w', alliances: { p0w: true, p0wx: true }, shortNames: { p0wx: 'p0wx', powx: 'p0wx' } };
const parse = s => R.parse(s, opts), build = r => R.build(r, opts);

test('pages, sub-tabs and pop-ups read back from their own address', () => {
  for (const url of ['?view=hq', '?view=members', '?view=members&alliance=p0wx&tab=rankings', '?view=members&tab=cities',
    '?view=artwork&type=bd', '?view=community&community=fanart', '?view=planner', '?view=me', '?view=events', '?view=canyon', '?view=canyon&team=2', '?view=canyon&team=2&edit=1', '?view=canyon&edit=1', '?view=members&player=1601671101000713',
    '?view=artwork&art=conq86&type=bd', '?view=resources&season=s3&page=12', '?view=members&tab=rankings&board=alliance-kills',
    '?view=members&alliance=p0wx&tab=growth', '?view=members&tab=history', '?view=members&player=1601671101000713&compare=2030893170000713']) {
    assert.equal(build(parse(url)), url, url);
  }
  assert.equal(R.dialogOf(parse('?view=members&player=123')), 'member');
  assert.equal(R.dialogOf(parse('?view=artwork&art=conq86')), 'art');
  assert.equal(R.dialogOf(parse('?view=resources&season=s3&page=1')), 'page');
  assert.equal(R.dialogOf(parse('?view=resources&season=s3')), null);
  assert.equal(R.dialogOf(parse('?view=members&player=1&compare=2')), 'compare');
  assert.equal(R.dialogOf(parse('?view=members&player=1&compare=1')), 'member');
  assert.equal(build(parse('?view=members&tab=rankings&board=power')), '?view=members&tab=rankings');
  assert.equal(build(parse('?view=members&tab=roster&board=kills')), '?view=members');
  assert.equal(parse('?view=members&tab=rankings&board=evil').board, 'power');
});

test('old addresses and short alliance names open the right page', () => {
  assert.deepEqual([parse('?view=badges').view, parse('?view=badges').art], ['artwork', 'bd']);
  assert.equal(parse('?view=guides').view, 'resources');
  assert.deepEqual([parse('?view=fanart').view, parse('?view=fanart').community], ['community', 'fanart']);
  assert.equal(parse('?view=submit').submit, true);
  assert.deepEqual([parse('?view=powx').view, parse('?view=powx').alliance, parse('?view=powx').canonical], ['members', 'p0wx', true]);
  assert.equal(build(parse('?view=powx')), '?view=members&alliance=p0wx');
  for (const old of ['calendar', 'duel', 'schedule']) assert.deepEqual([parse('?view=' + old).view, parse('?view=' + old).canonical], ['events', true]);
  assert.equal(parse('?view=canyon-clash').view, 'canyon');
});

test('Canyon Clash team and editor only read on the Canyon page', () => {
  assert.deepEqual([parse('?view=canyon&team=3').team, parse('?view=canyon&edit=yes').edit], [null, false]);
  // No team named opens the linked player's team; a team picked stays in the address, Team 1 included.
  assert.equal(parse('?view=canyon').team, null);
  assert.equal(build(parse('?view=canyon&team=1')), '?view=canyon&team=1');
  assert.equal(build(parse('?view=events&team=2&edit=1')), '?view=events');
  // Other pages carry no team, so arriving on Canyon from them opens the linked player's team, not Team 1.
  for (const s of ['', '?view=me', '?view=hq', '?view=members']) assert.equal(parse(s).team, null, s);
});

test('unknown or unsafe values fall back to defaults', () => {
  const r = parse('?view=evil&alliance=zzz&tab=x&player=1%20OR%201&art=../x&season=s3&page=0&community=x');
  assert.deepEqual([r.view, r.alliance, r.tab, r.player, r.artwork, r.page, r.community], ['hq', 'p0w', 'roster', null, null, null, 'videos']);
  assert.equal(build({ view: 'members', alliance: 'p0w', tab: 'roster' }), '?view=members');
  assert.equal(build({ view: 'hq', alliance: 'p0wx', tab: 'rankings' }), '?view=hq');
});

test('My Player has its own address, and the spelled-out names open it', () => {
  assert.equal(parse('?view=me').view, 'me');
  for (const old of ['myplayer', 'my-player']) { const r = parse('?view=' + old); assert.equal(r.view, 'me'); assert.equal(r.canonical, true); assert.equal(build(r), '?view=me'); }
  assert.equal(build(parse('?view=me&player=1871970987000713')), '?view=me&player=1871970987000713');
});

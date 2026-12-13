// Checks for directory.js (the live roster <-> artwork join). No dependencies:
//   node tests/directory.test.js
// It also prints the join for the repo's real files (ROSTER.md, characters/, badges/,
// data/artwork/links.json, data/roster/latest.json).
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var D = require('../directory.js');

var ROOT = path.resolve(__dirname, '..');
var failures = 0, passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failures++; console.log('FAIL ' + name + '\n     ' + (e && e.stack || e)); }
}

// Same output as gallery-data.json's Jekyll template: ROSTER.md table rows + files in the folders.
function galleryData(root) {
  var members = [];
  fs.readFileSync(path.join(root, 'ROSTER.md'), 'utf8').split(/\r?\n/).forEach(function (line) {
    var cells = line.split('|');
    if (cells.length < 3) return;
    var name = cells[1].trim(), file = cells[2].trim(), folder = file.split('/')[0];
    if (folder === 'characters' || folder === 'badges') members.push({ name: name, path: file });
  });
  var assets = [];
  ['characters', 'badges'].forEach(function (folder) {
    fs.readdirSync(path.join(root, folder)).forEach(function (f) { if (f[0] !== '.') assets.push(folder + '/' + f); });
  });
  return { members: members, assets: assets };
}

var NOW = new Date('2026-12-11T12:00:00Z');
function lib(rows, extra) {
  var assets = [];
  rows.forEach(function (r) { assets.push(r[1]); });
  return { members: rows.map(function (r) { return { name: r[0], path: r[1] }; }), assets: assets.concat(extra || []) };
}
function roster(members, at) {
  return { schema: 2, collectedAt: at || '2026-12-11T09:00:00Z', members: members.map(function (m) { return { uid: m[0], name: m[1] }; }) };
}
function links(rows, notMembers) {
  return { schema: 1, notMembers: notMembers || [], links: rows.map(function (r) { return { slug: r[0], uid: r[1] }; }) };
}
function statusOf(dir, uid) { return dir.byUid[uid] && dir.byUid[uid].status; }

test('normalizeName: case, NFKC, spaces and invisible fillers, but distinct letters stay distinct', function () {
  assert.strictEqual(D.normalizeName('MED    ㅤ'), 'med');
  assert.strictEqual(D.normalizeName('  Queen  Bee '), 'queen bee');
  assert.strictEqual(D.normalizeName('KICKERS7'), D.normalizeName('Kickers7'));
  assert.strictEqual(D.normalizeName('Ａｃｅ'), 'ace');
  assert.strictEqual(D.normalizeName('a​b'), 'ab');
  assert.notStrictEqual(D.normalizeName('MØSA'), D.normalizeName('MOSA'));
  assert.notStrictEqual(D.normalizeName('M0rax'), D.normalizeName('Morax'));
  assert.notStrictEqual(D.normalizeName('Jessylvs'), D.normalizeName('JessyIvs'));
  assert.notStrictEqual(D.normalizeName('SugarBugga'), D.normalizeName('Sugar Bugga'));
});

var LIB = lib([['Alpha', 'characters/alpha.png'], ['Alpha', 'badges/alpha.png'], ['Bravo', 'characters/bravo.png']]);
var LINKS = links([['alpha', '111']]);

test('saved link keeps art after a rename (UID wins over name)', function () {
  var dir = D.build({ library: LIB, links: LINKS, roster: roster([['111', 'Alpha Renamed'], ['222', 'Bravo']]), now: NOW });
  var p = dir.byUid['111'];
  assert.strictEqual(p.status, 'current');
  assert.strictEqual(p.character.src, 'characters/alpha.png');
  assert.strictEqual(p.badge.src, 'badges/alpha.png');
  assert.strictEqual(p.renamed, true);
  assert.strictEqual(p.artName, 'Alpha');
  assert.strictEqual(dir.byUid['222'].character.src, 'characters/bravo.png'); // exact unique name match
  assert.strictEqual(dir.byUid['222'].linkedBy, 'name');
});

test('leave -> former with art kept; return -> current again', function () {
  var left = D.build({ library: LIB, links: LINKS, roster: roster([['222', 'Bravo']]), now: NOW });
  assert.strictEqual(statusOf(left, '111'), 'former');
  assert.strictEqual(left.byUid['111'].name, 'Alpha');
  assert.strictEqual(left.byUid['111'].character.src, 'characters/alpha.png');
  assert.strictEqual(left.counts.members, 1);
  assert.strictEqual(left.counts.formerCharacters, 1);
  var back = D.build({ library: LIB, links: LINKS, roster: roster([['111', 'Alpha'], ['222', 'Bravo']]), now: NOW });
  assert.strictEqual(statusOf(back, '111'), 'current');
  assert.strictEqual(back.counts.characters, 2);
});

test('art never matched to anyone is "unmatched", not a former member', function () {
  var dir = D.build({ library: LIB, links: links([]), roster: roster([['333', 'Charlie']]), now: NOW });
  ['alpha', 'bravo'].forEach(function (slug) {
    assert.strictEqual(dir.bySlug[slug].status, 'unmatched');
    assert.strictEqual(dir.bySlug[slug].uid, null);
  });
  assert.strictEqual(D.select(dir, 'characters', 'former').length, 0);
  assert.strictEqual(D.select(dir, 'characters', 'unmatched').length, 2);
  assert.strictEqual(D.select(dir, 'characters', 'needed').length, 1);
});

test('ambiguous names are not matched (two members, or two artworks, with the same name)', function () {
  var twoMembers = D.build({ library: lib([['Queen Bee', 'characters/queen-bee.png']]), links: links([]),
    roster: roster([['1', 'Queen Bee'], ['2', 'Queen  Bee']]), now: NOW });
  assert.strictEqual(twoMembers.bySlug['queen-bee'].status, 'unmatched');
  assert.strictEqual(twoMembers.counts.characters, 0);
  var twoArts = D.build({ library: lib([['Echo', 'characters/echo.png'], ['ECHO', 'badges/echo-2.png']]), links: links([]),
    roster: roster([['1', 'Echo']]), now: NOW });
  assert.strictEqual(twoArts.byUid['1'].slug, null);
  var twoNamesOneSlug = D.build({ library: lib([['Fox', 'characters/fox.png'], ['Foxtrot', 'badges/fox.png']]), links: links([]),
    roster: roster([['1', 'Fox']]), now: NOW });
  assert.strictEqual(twoNamesOneSlug.byUid['1'].slug, null);
});

test('no duplicate matching or counting', function () {
  var dir = D.build({
    library: LIB,
    links: { schema: 1, links: [{ slug: 'alpha', uid: '111' }, { slug: 'bravo', uid: '111' }, { slug: 'bad slug', uid: '9' }, { slug: 'x', uid: 'abc' }] },
    roster: { collectedAt: '2026-12-11T09:00:00Z', members: [{ uid: '111', name: 'Alpha' }, { uid: '111', name: 'Alpha' }, { uid: 'n/a', name: 'Bad' }] },
    now: NOW
  });
  assert.strictEqual(dir.counts.members, 1);
  assert.strictEqual(dir.ignoredLinks, 4); // uid linked twice (2 rows) + bad slug + bad uid
  // uid 111 is claimed by two link rows, so neither is used and it is not re-linked by name either.
  assert.strictEqual(dir.byUid['111'].slug, null);
  var keys = dir.people.map(function (p) { return p.key; });
  assert.strictEqual(new Set(keys).size, keys.length);
  var slugs = dir.people.filter(function (p) { return p.slug; }).map(function (p) { return p.slug; });
  assert.strictEqual(new Set(slugs).size, slugs.length);
});

test('counts: complete, needed, both, missing both, percentages', function () {
  var library = lib([['A', 'characters/a.png'], ['A', 'badges/a.png'], ['B', 'characters/b.png'], ['C', 'badges/c.gif'], ['C', 'badges/c.png']]);
  var dir = D.build({ library: library, links: links([]), roster: roster([['1', 'A'], ['2', 'B'], ['3', 'C'], ['4', 'D']]), now: NOW });
  var c = dir.counts;
  assert.deepStrictEqual([c.members, c.characters, c.badges, c.both, c.neither, c.needCharacters, c.needBadges, c.characterPct, c.badgePct, c.animatedBadges],
    [4, 2, 2, 1, 1, 2, 2, 50, 50, 1]);
  assert.strictEqual(dir.byUid['3'].badge.src, 'badges/c.gif'); // animated file preferred
  assert.strictEqual(D.select(dir, 'badges', 'missing-both').length, 1);
});

test('zero-member verified roster works; nobody is counted as needing art', function () {
  var dir = D.build({ library: LIB, links: LINKS, roster: { collectedAt: '2026-12-11T09:00:00Z', members: [] }, now: NOW });
  assert.strictEqual(dir.membership, 'live');
  assert.strictEqual(dir.counts.members, 0);
  assert.strictEqual(dir.counts.needCharacters, 0);
  assert.strictEqual(dir.counts.characterPct, null);
  assert.strictEqual(dir.bySlug.alpha.status, 'former');
  assert.strictEqual(dir.bySlug.bravo.status, 'unmatched');
});

test('unavailable feed: library only, no counts, nobody called current/former/missing', function () {
  var dir = D.build({ library: LIB, links: LINKS, roster: null, now: NOW });
  assert.strictEqual(dir.membership, 'unavailable');
  assert.strictEqual(dir.counts, null);
  assert.deepStrictEqual(D.filterNames(dir), ['library']);
  assert.ok(dir.people.every(function (p) { return p.status === 'library'; }));
  assert.strictEqual(D.select(dir, 'characters', 'library').length, 2);
  assert.strictEqual(D.select(dir, 'badges', 'library').length, 1);
  var garbage = D.build({ library: LIB, links: LINKS, roster: { members: 'nope' }, now: NOW });
  assert.strictEqual(garbage.membership, 'unavailable');
});

test('saved static list (library fetch failed): characters only, no membership claims', function () {
  var dir = D.build({ library: null, fallbackCards: [{ name: 'Alpha', file: 'alpha.png' }, { name: 'Bad', file: '../x.png' }], now: NOW });
  assert.strictEqual(dir.libraryState, 'saved');
  assert.strictEqual(dir.people.length, 1);
  assert.strictEqual(dir.counts, null);
  assert.strictEqual(dir.people[0].badgeGuess, 'badges/alpha.png');
});

test('stale membership is labelled stale (old data, or newest check failed)', function () {
  var old = D.build({ library: LIB, links: LINKS, roster: roster([['111', 'Alpha']], '2026-12-01T00:00:00Z'), now: NOW });
  assert.strictEqual(old.membership, 'stale');
  assert.strictEqual(old.staleReason, 'old');
  var failed = D.build({ library: LIB, links: LINKS, roster: roster([['111', 'Alpha']]),
    status: { result: 'failed', lastAttemptAt: '2026-12-11T10:00:00Z' }, now: NOW });
  assert.strictEqual(failed.staleReason, 'failed');
  assert.ok(failed.counts); // still the last good list, with its date shown
});

test('asset paths and extensions are validated', function () {
  var library = { members: [{ name: 'Ok', path: 'characters/ok.webp' }, { name: 'Up', path: 'characters/../up.png' }],
    assets: ['characters/ok.webp', 'characters/../up.png', 'badges/UPPER.PNG', 'badges/x.svg', 'badges/.gitkeep', 'media/a.png', 'badges/fine.png'] };
  var dir = D.build({ library: library, links: links([], ['fine']), roster: roster([]), now: NOW });
  assert.deepStrictEqual(dir.people.map(function (p) { return p.slug; }).sort(), ['ok']); // 'fine' is listed as not a member
  assert.strictEqual(dir.bySlug.ok.character.format, 'webp');
});

test('links and lookups are safe: encoded hrefs, digits-only player IDs', function () {
  var dir = D.build({ library: LIB, links: LINKS, roster: roster([['111', '<img src=x onerror=alert(1)>']]), now: NOW });
  var p = dir.byUid['111'];
  assert.strictEqual(D.href('badges', p), '?view=badges&player=111');
  assert.strictEqual(D.href('characters', dir.bySlug.bravo, 'unmatched'), '?filter=unmatched&art=bravo');
  assert.strictEqual(D.find(dir, { player: '111 OR 1' }), null);
  assert.strictEqual(D.find(dir, { art: '../alpha' }), null);
  assert.strictEqual(D.find(dir, { player: '111' }), p);
  assert.strictEqual(D.naturalFilter(dir, p, 'characters', 'needed'), 'current');
});

test('page scripts never show the old online flag; data-only scripts never build HTML', function () {
  var page = fs.readFileSync(path.join(ROOT, 'headquarters.js'), 'utf8').replace(/\/\/.*$/gm, '');
  assert.ok(!/\.online\b|lastOfflineAt/.test(page), 'headquarters.js must not read online/lastOfflineAt');
  // These scripts build pages from data files as elements and text only.
  ['directory.js', 'guide-render.js', 'hq-route.js', 'tracker-view.js'].forEach(function (f) {
    assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')), f + ' uses HTML strings');
  });
});

test('asset alias: one person, two file names, original paths kept, counted once', function () {
  var library = lib([['xHoneybeex', 'characters/xhoneybeex.png'], ['Honeybee', 'badges/honeybee.png']]);
  var doc = { schema: 1, links: [{ slug: 'xhoneybeex', uid: '7' }], assetAliases: [{ slug: 'honeybee', sameAs: 'xhoneybeex' }] };
  var dir = D.build({ library: library, links: doc, roster: roster([['7', 'xHoneybeex'], ['8', 'Honeybee']]), now: NOW });
  var p = dir.byUid['7'];
  assert.strictEqual(p.character.src, 'characters/xhoneybeex.png');
  assert.strictEqual(p.badge.src, 'badges/honeybee.png');
  assert.strictEqual(dir.bySlug.honeybee, p); // ?art=honeybee still finds the person
  assert.strictEqual(dir.byUid['8'].slug, null); // the alias name is never matched to someone else
  assert.deepStrictEqual([dir.counts.members, dir.counts.characters, dir.counts.badges, dir.counts.both, dir.counts.unmatchedBadges], [2, 1, 1, 1, 0]);
  assert.strictEqual(dir.people.length, 2);
  assert.ok(p.search.indexOf('honeybee') >= 0);
  // After leaving, both files stay with the former member.
  var left = D.build({ library: library, links: doc, roster: roster([]), now: NOW });
  assert.strictEqual(left.bySlug.xhoneybeex.status, 'former');
  assert.strictEqual(left.bySlug.xhoneybeex.badge.src, 'badges/honeybee.png');
  // A conflicting alias (both slugs have a badge) is ignored, not guessed.
  var clash = D.build({ library: lib([['A', 'badges/a.png'], ['B', 'badges/b.png']]),
    links: { schema: 1, links: [], assetAliases: [{ slug: 'b', sameAs: 'a' }] }, roster: roster([]), now: NOW });
  assert.strictEqual(clash.ignoredLinks, 1);
  assert.strictEqual(clash.people.length, 2);
});

test('real repo files: join is consistent', function () {
  var dir = D.build({
    library: galleryData(ROOT),
    links: JSON.parse(fs.readFileSync(path.join(ROOT, 'data/artwork/links.json'), 'utf8')),
    roster: JSON.parse(fs.readFileSync(path.join(ROOT, 'data/roster/latest.json'), 'utf8')),
    status: JSON.parse(fs.readFileSync(path.join(ROOT, 'data/roster/status.json'), 'utf8')),
    now: new Date('2026-12-11T12:00:00Z')
  });
  var c = dir.counts;
  assert.strictEqual(c.members, 98);
  assert.strictEqual(dir.ignoredLinks, 0);
  assert.ok(!dir.bySlug['alliance-pow-713'], 'the general alliance badge is not a member');
  var byName = dir.people.filter(function (p) { return p.linkedBy === 'name'; });
  assert.strictEqual(byName.length, 0, 'every current exact match is already saved in links.json');
  console.log('     real join: ' + JSON.stringify(c));
  ['former', 'unmatched'].forEach(function (s) {
    console.log('     ' + s + ': ' + dir.people.filter(function (p) { return p.status === s; })
      .map(function (p) { return p.name + (p.character ? ' [C]' : '') + (p.badge ? ' [B]' : '') + (p.registered === false ? ' (not in ROSTER.md)' : ''); }).join(', '));
  });
});

test('sister alliance: art only through saved player-ID links, and only its own members listed', function () {
  var dir = D.build({ library: LIB, links: LINKS, roster: roster([['111', 'Someone Else'], ['333', 'Bravo']]), now: NOW, artworkLibrary: false });
  assert.strictEqual(dir.byUid['111'].character.src, 'characters/alpha.png', 'a player who moved keeps their art');
  assert.strictEqual(dir.byUid['333'].character, null, 'a same-name player is not matched by name');
  assert.deepStrictEqual(dir.people.map(function (p) { return p.status; }), ['current', 'current']);
  assert.strictEqual(dir.counts.members, 2);
  assert.strictEqual(dir.counts.unmatchedCharacters, 0);
  var before = D.build({ library: LIB, links: LINKS, roster: null, now: NOW, artworkLibrary: false });
  assert.strictEqual(before.people.length, 0, 'nothing listed before the first read');
  assert.strictEqual(before.membership, 'unavailable');
});

test('readIndex: main alliance first, bad rows dropped, fallback when the file is missing', function () {
  var idx = D.readIndex({ schema: 1, alliances: [
    { key: 'p0wx', label: 'POWX', tag: 'P0WX', server: 713, dir: 'data/alliances/p0wx', main: false, artwork: false },
    { key: 'p0w', label: 'POW', tag: 'P0W', server: 713, dir: 'data/roster', main: true, artwork: true },
    { key: 'BAD KEY', label: 'x', dir: 'data/x' },
    { key: 'evil', label: 'x', dir: '../../etc' }] });
  assert.deepStrictEqual(idx.map(function (a) { return a.key + ':' + a.main + ':' + a.artwork; }), ['p0w:true:true', 'p0wx:false:false']);
  assert.strictEqual(D.readIndex(null)[0].dir, 'data/roster');
  assert.strictEqual(D.readIndex({ schema: 2, alliances: [] })[0].key, 'p0w');
});

test('the committed data/alliances.json reads back as POW then POWX', function () {
  var idx = D.readIndex(JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'alliances.json'), 'utf8')));
  assert.deepStrictEqual(idx.map(function (a) { return a.key + ' ' + a.dir; }), ['p0w data/roster', 'p0wx data/alliances/p0wx']);
});

console.log('\n' + passed + ' passed, ' + failures + ' failed');
process.exit(failures ? 1 : 0);

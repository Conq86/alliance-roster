'use strict';
// The Canyon Clash map data: every building on the map, inside it, named, and every place a starting
// plan sends a squad to is on it. The page's font ships with its licence.
const assert = require('node:assert/strict'), { test } = require('node:test');
const fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const map = read('data/canyon/map.json'), plans = read('data/canyon/plans.json');
const KINDS = ['hq', 'core', 'captain', 'hospital', 'base', 'water', 'zone'];

test('every place has a unique id, a known kind, names and a spot inside the map', () => {
  const ids = new Set();
  for (const p of map.places) {
    assert.ok(!ids.has(p.id), 'duplicate ' + p.id); ids.add(p.id);
    assert.ok(KINDS.includes(p.kind), p.id + ' kind');
    assert.ok(p.label && p.short && p.short.length <= p.label.length, p.id + ' names');
    assert.ok(p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100, p.id + ' position');
  }
});

test('the map has the in-game buildings: two Beacons, two Hospitals, two Bases, the Station, the Captain and 12 refineries', () => {
  const count = k => map.places.filter(p => p.kind === k).length;
  assert.deepEqual([count('hq'), count('hospital'), count('base'), count('core'), count('captain'), count('water')], [2, 2, 2, 1, 1, 12]);
  // Our side is top left, theirs bottom right: across the top-right to bottom-left line.
  for (const p of map.places.filter(q => q.side)) assert.equal(p.x + p.y < 100, p.side === 'ours', p.id);
});

test('every place in the starting plans is on the map', () => {
  const ids = new Set(map.places.map(p => p.id)), missing = [];
  for (const [team, plan] of Object.entries(plans.teams))
    plan.phases.forEach((ph, i) => {
      ph.orders.forEach(o => o.places.forEach(id => { if (!ids.has(id)) missing.push(`team ${team} phase ${i + 1} ${id}`); }));
      ph.assign.forEach(a => { if (!ids.has(a.place)) missing.push(`team ${team} phase ${i + 1} ${a.place}`); });
    });
  assert.deepEqual(missing, []);
});

test('the Teko font is on the site with its licence, and the page loads it from there', () => {
  assert.ok(fs.statSync(path.join(root, 'fonts/teko-latin.woff2')).size > 5000);
  assert.match(fs.readFileSync(path.join(root, 'fonts/Teko-OFL.txt'), 'utf8'), /SIL Open Font License/);
  assert.match(fs.readFileSync(path.join(root, 'canyon.css'), 'utf8'), /url\(fonts\/teko-latin\.woff2\)/);
});

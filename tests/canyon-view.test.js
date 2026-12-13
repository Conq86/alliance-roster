'use strict';
// The Canyon Clash page, drawn with a stand-in page element: the saved plan, the fallbacks when the
// save service doesn't answer, finding your name, and the editor.
const assert = require('node:assert/strict'), { test } = require('node:test');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const map = read('data/canyon/map.json'), plans = read('data/canyon/plans.json');
const ENDPOINT = 'https://script.google.com/macros/s/TEST/exec';
// The site file with Team 1 left blank, for the pages a team sees before any plan exists.
const blankTeam1 = { ...plans, teams: { ...plans.teams, 1: { schema: 1, team: 1, title: 'Canyon Clash plan', updatedAt: null, updatedBy: '', phases: [], notes: [] } } };

function setup({ service, stored = {}, seed } = {}) {
  const storage = { ...stored }, asked = [];
  const ctx = { Date, Intl, String, Number, Math, JSON, Error, Object, Array, Promise, console, AbortController, setTimeout, clearTimeout,
    localStorage: { getItem: k => (k in storage ? storage[k] : null), setItem: (k, v) => { storage[k] = String(v); }, removeItem: k => { delete storage[k]; } },
    AllianceSubmit: { endpoint: ENDPOINT, fromAppsScript: () => true },
    fetch: async url => {
      asked.push(url);
      if (url === 'data/canyon/map.json') return { ok: true, json: async () => JSON.parse(JSON.stringify(map)) };
      if (url === 'data/canyon/plans.json') return { ok: true, json: async () => JSON.parse(JSON.stringify(seed || plans)) };
      if (url.startsWith(ENDPOINT)) { if (!service) throw Error('offline'); return { ok: true, json: async () => service(url) }; }
      throw Error('unexpected ' + url);
    } };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of ['canyon-core.js', 'canyon.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
  const el = { innerHTML: '', isConnected: true, dataset: {}, classList: { add() {} }, querySelectorAll: () => [], querySelector: () => null, contains: () => true };
  const routes = [];
  return { K: ctx.POWCanyon, el, storage, asked, routes, onRoute: c => routes.push(c) };
}
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('a saved plan from the service is shown, with who saved it, and kept on the device', async () => {
  const saved = { ...plans.teams['2'], updatedBy: 'MED', updatedAt: '2026-12-13T18:00:00Z', team: 2 };
  const s = setup({ service: url => (url.endsWith('team=2') ? { ok: true, canyon: true, plan: JSON.stringify(saved) } : { ok: false }) });
  await s.K.mount(s.el, { team: 2, edit: false, onRoute: s.onRoute });
  const t = text(s.el.innerHTML);
  assert.match(t, /Canyon Clash · Team 2/);
  assert.match(t, /This week’s plan\./);
  assert.match(t, /Saved .* by MED\./);
  assert.ok(s.asked.includes(ENDPOINT + '?action=canyon&team=2'));
  assert.ok(s.storage['pow713.canyon.plan.2']);
  assert.match(s.el.innerHTML, /data-cc-phase="2"/);           // three phase tabs
  assert.match(s.el.innerHTML, /class="cc-pin[^"]*"[^>]*><i class="sq sq-A">A<\/i>/);
});

test('when the service is down, the device copy is used and labelled', async () => {
  const s = setup({ stored: { 'pow713.canyon.plan.2': JSON.stringify({ ...plans.teams['2'], team: 2, updatedAt: '2026-12-06T18:00:00Z' }) } });
  await s.K.mount(s.el, { team: 2, onRoute: s.onRoute });
  assert.match(text(s.el.innerHTML), /didn&#39;t answer, so this is the copy this device saved/);
});

test('with nothing saved and the service down, the starting plan says it may be out of date', async () => {
  const s = setup();
  await s.K.mount(s.el, { team: 2, onRoute: s.onRoute });
  assert.match(text(s.el.innerHTML), /This is the starting plan, which may be out of date\./);
});

test('an old service that knows nothing of plans counts as down, not as “nothing saved”', async () => {
  const s = setup({ service: () => ({ ok: true, service: 'alliance-submissions', version: 1 }) });
  await s.K.mount(s.el, { team: 2, onRoute: s.onRoute });
  assert.match(text(s.el.innerHTML), /starting plan, which may be out of date/);
});

test('Team 1 with no plan says so and points to the editor', async () => {
  const s = setup({ service: () => ({ ok: true, canyon: true, plan: null }), seed: blankTeam1 });
  await s.K.mount(s.el, { team: 1, onRoute: s.onRoute });
  const t = text(s.el.innerHTML);
  assert.match(t, /No plan posted yet\./);
  assert.match(t, /Team 1's leader can post this week's plan with Edit plan\./);
});

test('Team 1 with the service down says the plan could not be loaded, not that none was posted', async () => {
  const s = setup({ seed: blankTeam1 });
  await s.K.mount(s.el, { team: 1, onRoute: s.onRoute });
  const t = text(s.el.innerHTML);
  assert.match(t, /Couldn’t load the plan\./);
  assert.match(t, /Team 1&#39;s saved plan couldn&#39;t be loaded\. Try again in a minute\./);
  assert.doesNotMatch(t, /No plan posted yet|starting plan|Nothing here yet/);
});

test('a timer row keeps its time, its text and its squads in their own columns', async () => {
  const s = setup();
  await s.K.mount(s.el, { team: 2, onRoute: s.onRoute });
  assert.match(s.el.innerHTML, /<li><span class="cc-at">05:00<\/span><span class="cc-what"><b>First Captain<\/b><small>[^<]+<\/small><\/span><span class="cc-who"><i class="sq sq-B">B<\/i><i class="sq sq-D">D<\/i><\/span><\/li>/);
});

test('a saved game name is found and its place marked “You” on the map', async () => {
  const s = setup({ service: () => ({ ok: true, canyon: true, plan: null }), stored: { 'pow713.gameName': 'Conq86' } });
  await s.K.mount(s.el, { team: 2, onRoute: s.onRoute });
  const t = text(s.el.innerHTML);
  assert.match(t, /Phase 2: Our Field Hospital/);
  assert.match(s.el.innerHTML, /data-cc-phase="1" aria-selected="true"/); // opens on that phase
  assert.match(s.el.innerHTML, /class="cc-pin[^"]* you"[^>]*>.*?<b>Our Hospital<\/b><em>You<\/em>/);
  assert.match(s.el.innerHTML, /<span class="you">Conq86<\/span>/);
});

test('names typed into a plan are escaped', async () => {
  const evil = { team: 2, phases: [{ title: '<img src=x onerror=alert(1)>', assign: [{ place: 'core', names: ['<b>x</b>'] }] }] };
  const s = setup({ service: () => ({ ok: true, canyon: true, plan: JSON.stringify(evil) }) });
  await s.K.mount(s.el, { team: 2, onRoute: s.onRoute });
  assert.doesNotMatch(s.el.innerHTML, /<img|<b>x/);
  assert.match(s.el.innerHTML, /&lt;img src=x/);
});

test('the editor opens on the current plan with a row per squad and the save form', async () => {
  const s = setup({ service: () => ({ ok: true, canyon: true, plan: null }) });
  await s.K.mount(s.el, { team: 2, edit: true, onRoute: s.onRoute });
  const h = s.el.innerHTML;
  assert.match(text(h), /Post this week’s plan\./);
  assert.equal((h.match(/class="cc-order-row"/g) || []).length, 12); // 4 squads x 3 phases
  assert.match(h, /id="ccKey" type="password"/);
  assert.match(text(h), /Team 2 editor key/);
  assert.match(h, /data-names="1\.0" rows="2">KelGris, Conq86, MED, ceinna</);
});

test('Team 1 shows its May 8 plan until a leader saves a newer one', async () => {
  const s = setup({ service: () => ({ ok: true, canyon: true, plan: null }) });
  await s.K.mount(s.el, { team: 1, onRoute: s.onRoute });
  const t = text(s.el.innerHTML);
  assert.match(t, /This week’s plan\./);
  assert.match(t, /Find your name, then check your phase on the map\./);
  assert.doesNotMatch(t, /No plan posted yet|didn&#39;t answer/);
  assert.match(t, /0 to 5 min/);
  assert.match(t, /Take the Enemy Hospital and its water buildings/);
  assert.match(t, /This is Team 1&#39;s plan from May 8\./);
});

// Clicks a phase tab the way the page does: a button inside the page with data-cc-phase.
const pickPhase = (s, i) => s.el.onclick({ target: { closest: () => ({ dataset: { ccPhase: String(i) } }) } });
const routesIn = html => [...html.matchAll(/class="cc-route" data-squad="([A-D])" d="([^"]+)"/g)].map(m => ({ squad: m[1], d: m[2] }));

test('the map is the square painted canyon with every building drawn at its place', async () => {
  const s = setup({ service: () => ({ ok: true, canyon: true, plan: null }) });
  await s.K.mount(s.el, { team: 1, onRoute: s.onRoute });
  const h = s.el.innerHTML;
  assert.match(h, /<svg viewBox="0 0 100 100"/);
  const buildings = map.places.filter(p => p.kind !== 'zone');
  assert.equal((h.match(/<use href="#ccs-[a-z]+" x=/g) || []).length, buildings.length);
  const beacon = map.places.find(p => p.id === 'our-hq');
  assert.match(h, new RegExp(`<use href="#ccs-hq" x="${+(beacon.x - 7 * .9).toFixed(2)}" y="${+(beacon.y - 9 * .9).toFixed(2)}"[^>]*color="#2f7bff"`));
  assert.match(text(h), /Alliance Beacon Energy Station Field Hospital Military Base Water Refinery Canyon Captain/);
});

test('phase 1 sends every squad from our Beacon, with a ring on each place it is ordered to', async () => {
  const s = setup({ service: () => ({ ok: true, canyon: true, plan: null }) });
  await s.K.mount(s.el, { team: 1, onRoute: s.onRoute });
  const r = routesIn(s.el.innerHTML);
  assert.deepEqual(r.map(x => x.squad), ['A', 'B', 'C', 'D']);
  for (const { d } of r) {                       // each arrow leaves from beside our Beacon (6.8, 11.3)
    const [x, y] = d.slice(1).split(/[ Q]/).map(Number);
    assert.ok(Math.hypot(x - 6.8, y - 11.3) < 4, d);
  }
  // Squad A: a solid ring on the Enemy Hospital and a dashed one on Water 11.
  const hosp = map.places.find(p => p.id === 'enemy-hospital'), w11 = map.places.find(p => p.id === 'w11');
  assert.match(s.el.innerHTML, new RegExp(`<circle cx="${hosp.x}" cy="${hosp.y}" r="5.6" stroke="#ffc83d" stroke-width=".8"/>`));
  assert.match(s.el.innerHTML, new RegExp(`<circle cx="${w11.x}" cy="${w11.y}" r="3.8" stroke="#ffc83d" stroke-width=".8" stroke-dasharray`));
});

test('a later phase moves each squad on from where it was, and a squad that stays gets no arrow', async () => {
  const s = setup({ service: () => ({ ok: true, canyon: true, plan: null }) });
  await s.K.mount(s.el, { team: 1, onRoute: s.onRoute });
  pickPhase(s, 1);
  const r = routesIn(s.el.innerHTML);
  assert.deepEqual(r.map(x => x.squad), ['A', 'B', 'D']);   // C keeps its water buildings
  const a = r.find(x => x.squad === 'A'), [ax, ay] = a.d.slice(1).split(/[ Q]/).map(Number);
  const hosp = map.places.find(p => p.id === 'enemy-hospital');
  assert.ok(Math.hypot(ax - hosp.x, ay - hosp.y) < 7, 'A leaves from the Enemy Hospital');
  assert.match(text(s.el.innerHTML), /Phase 2 of 4 · 5 to 10 min First Captain/);
});

test('pins for buildings close together are put on different sides so they do not cover each other', async () => {
  const s = setup({ service: () => ({ ok: true, canyon: true, plan: null }) });
  await s.K.mount(s.el, { team: 1, onRoute: s.onRoute });
  const side = label => (s.el.innerHTML.match(new RegExp(`class="cc-pin at-([tbrl])[^"]*"[^>]*>(?:<i[^>]*>[A-D]</i>)+<b>${label}</b>`)) || [])[1];
  assert.ok(side('Our Hospital') && side('Water 2'));
  assert.notEqual(side('Our Hospital'), side('Water 2'));
  assert.notEqual(side('Enemy Hospital'), side('Water 11'));
});

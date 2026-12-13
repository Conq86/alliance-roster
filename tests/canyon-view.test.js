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
  // Each name on a building is its own chip that can be removed, with a box to add more.
  assert.deepEqual([...h.matchAll(/data-cc-unname="1\.0\.\d+" aria-label="Remove ([^"]+)"/g)].map(m => m[1]), ['KelGris', 'Conq86', 'MED', 'ceinna']);
  assert.match(h, /data-addname="1\.0"/);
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

// A player linked on My Player: the page opens on their team and phase without them typing anything.
const ME = { uid: '1871970987000713', name: 'Conq86', names: ['Conq86'] };
const ROSTER = [{ uid: ME.uid, name: 'Conq86', label: 'POW' }, { uid: '1028574237000705', name: 'JohnSteel', label: 'POW' }, { uid: '1111111111000713', name: 'Jay725', label: 'POW' }];

test('with no team picked, a linked player opens on the team and phase that name them', async () => {
  const s = setup({ service: () => ({ ok: true, canyon: true, plan: null }) });
  await s.K.mount(s.el, { team: null, who: ME, onRoute: s.onRoute });
  const h = s.el.innerHTML, t = text(h);
  assert.match(h, /data-cc-team="2" aria-pressed="true"/);
  assert.match(h, /data-cc-phase="1" aria-selected="true"/);
  assert.match(t, /Conq86 \(you\) · Phase 2: Our Field Hospital/);
  assert.match(t, /Find another name/);
  assert.doesNotMatch(t, /Link your player/);
  assert.match(h, /<span class="you">Conq86<\/span>/);
});

test('a linked player on a team that does not name them reads as one plain sentence', async () => {
  const s = setup({ service: () => ({ ok: true, canyon: true, plan: null }) });
  await s.K.mount(s.el, { team: 1, who: ME, onRoute: s.onRoute });
  const t = text(s.el.innerHTML);
  assert.match(t, /Conq86 \(you\) isn't named in Team 1's plan\. Follow your squad's orders\./);
  assert.doesNotMatch(t, /\(you\) ·/);
});

test('with no team picked and no link, the name this device looked up opens on its team', async () => {
  const s = setup({ service: () => ({ ok: true, canyon: true, plan: null }), stored: { 'pow713.gameName': 'Conq86' } });
  await s.K.mount(s.el, { team: null, onRoute: s.onRoute });
  assert.match(s.el.innerHTML, /data-cc-team="2" aria-pressed="true"/);
  assert.match(text(s.el.innerHTML), /Phase 2: Our Field Hospital/);
});

test('a plan names a player by ID even after they change their name', async () => {
  const plan = { ...plans.teams['2'], team: 2, phases: plans.teams['2'].phases.map((p, i) => i !== 2 ? p
    : { ...p, assign: [...p.assign, { place: 'captain', names: ['OldName'], ids: [ME.uid] }] }) };
  const s = setup({ service: url => (url.endsWith('team=2') ? { ok: true, canyon: true, plan: JSON.stringify(plan) } : { ok: true, canyon: true, plan: null }) });
  await s.K.mount(s.el, { team: 2, who: ME, onRoute: s.onRoute });
  assert.match(text(s.el.innerHTML), /Phase 2: Our Field Hospital · Phase 3: Canyon Captain/);
});

test('a linked player can look up someone else and come back', async () => {
  const s = setup({ service: () => ({ ok: true, canyon: true, plan: null }) });
  await s.K.mount(s.el, { team: 2, who: ME, onRoute: s.onRoute });
  s.el.querySelector = sel => (sel === '#ccName' ? { value: 'staton' } : null);
  s.el.onsubmit({ target: { matches: () => true }, preventDefault() {} });
  assert.match(text(s.el.innerHTML), /Phase 3: Energy Station/);
  assert.match(s.el.innerHTML, /data-cc-me>Back to Conq86</);
  assert.equal(s.storage['pow713.gameName'], undefined);   // a look at someone else isn't saved as your name
  s.el.onclick({ target: { closest: () => ({ dataset: { ccMe: '' } }) } });
  assert.match(text(s.el.innerHTML), /Conq86 \(you\) · Phase 2/);
});

test('unlinked, the page offers My Player so the spot opens by itself', async () => {
  const s = setup({ service: () => ({ ok: true, canyon: true, plan: null }) });
  await s.K.mount(s.el, { team: 2, onRoute: s.onRoute });
  assert.match(s.el.innerHTML, /data-go="me">My Player</);
});

test('the editor matches names to roster players and adds names from the member list', async () => {
  const s = setup({ service: () => ({ ok: true, canyon: true, plan: null }) });
  await s.K.mount(s.el, { team: 2, edit: true, onRoute: s.onRoute, people: ROSTER, who: ME });
  let h = s.el.innerHTML;
  assert.match(h, /<datalist id="ccPeople2"><option value="Conq86">POW<\/option>/);
  assert.match(h, /class="cc-chip cc-linked"[^>]*>Conq86</);   // matched to a roster player
  assert.match(h, /class="cc-chip" title="Not matched[^"]*">KelGris</);   // KelGris isn't in this test roster
  assert.match(h, /id="ccEditor" autocomplete="nickname" maxlength="24" value="Conq86"/);
  // Enter adds what was typed; commas split several names; a name already there isn't added twice.
  s.el.onkeydown({ key: 'Enter', target: { dataset: { addname: '1.0' }, value: 'Jay725, Somebody, conq86' }, preventDefault() {} });
  h = s.el.innerHTML;
  assert.deepEqual([...h.matchAll(/data-cc-unname="1\.0\.\d+" aria-label="Remove ([^"]+)"/g)].map(m => m[1]), ['KelGris', 'Conq86', 'MED', 'ceinna', 'Jay725', 'Somebody']);
  const draft = JSON.parse(s.storage['pow713.canyon.draft.2']);
  assert.deepEqual(draft.phases[1].assign[0].ids, ['', ME.uid, '', '', '1111111111000713', '']);
  // A pick from the member list adds at once; typing a name that happens to match waits for Enter.
  s.el.oninput({ inputType: 'insertText', target: { dataset: { addname: '1.1' }, value: 'JohnSteel' } });
  assert.doesNotMatch(s.el.innerHTML, /aria-label="Remove JohnSteel"/);
  s.el.oninput({ inputType: 'insertReplacementText', target: { dataset: { addname: '1.1' }, value: 'JohnSteel' } });
  assert.match(s.el.innerHTML, /data-cc-unname="1\.1\.3" aria-label="Remove JohnSteel"/);
  // Removing a chip removes its ID with it.
  s.el.onclick({ target: { closest: () => ({ dataset: { ccUnname: '1.0.1' } }) } });
  assert.deepEqual(JSON.parse(s.storage['pow713.canyon.draft.2']).phases[1].assign[0].ids, ['', '', '', '1111111111000713', '']);
  assert.doesNotMatch(s.el.innerHTML, /aria-label="Remove Conq86"/);
});

test('My Player asks where the plans send the linked player', async () => {
  const s = setup({ service: () => ({ ok: true, canyon: true, plan: null }) });
  const r = await s.K.mine(ME);
  assert.equal(r.stale, false);
  assert.equal(JSON.stringify(r.teams.map(t => [t.team, t.spots.map(x => [x.phase, x.placeLabel])])), JSON.stringify([[2, [[1, 'Our Field Hospital']]]]));
  assert.equal((await s.K.mine(null)).teams.length, 0);
  const off = setup({});
  assert.equal((await off.K.mine(ME)).stale, true);
});

'use strict';
/* Screenshot import (planner-import.js). The images here are drawn in code, so no player's screenshots
   live in the repo: a panel in the game's background colour, tiles on it, and level digits drawn from
   the committed digit templates. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const I = require('../planner-import.js');
const Core = require('../planner-core.js');

const root = path.join(__dirname, '..');
const json = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const ref = json('data/planner/reference.json');
const combat = json('data/planner/combat.json');
const extras = json('data/planner/extras.json');
const digits = json('data/planner/import-digits.json');
const T = I.loadTemplates(digits);

const PANEL = [197, 192, 188], TILE = [70, 90, 120];
function canvas(w, h, rgb) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { data.set(rgb, i * 4); data[i * 4 + 3] = 255; }
  return {width: w, height: h, data};
}
function rect(img, x0, y0, x1, y1, rgb) {
  for (let y = Math.max(0, y0); y < Math.min(img.height, y1); y++) for (let x = Math.max(0, x0); x < Math.min(img.width, x1); x++) img.data.set(rgb, (y * img.width + x) * 4);
}
// One template drawn as white pixels, one pixel per cell.
function drawDigit(img, d, x0, y0) {
  const t = T.find(t => t.digit === d);
  for (let Y = 0; Y < I.GH; Y++) for (let X = 0; X < I.GW; X++) if (t.vec[Y * I.GW + X] > 0.5) rect(img, x0 + X, y0 + Y, x0 + X + 1, y0 + Y + 1, [255, 255, 255]);
}
const COLS = [[20, 120], [140, 240], [260, 360]], TH = 160, GAP = 14;
// A list page: header across the top, then tiles in a 3-wide grid. rows[r][c] = level, 'max' or null.
function page(rows, {top = 100, shift = 0, h = 900, row0 = 0} = {}) {
  const img = canvas(380, h, PANEL);
  rect(img, 0, 0, 380, 60, [20, 20, 30]);
  rows.forEach((row, r) => row.forEach((lv, c) => {
    if (lv === null) return;
    const y0 = top + shift + r * (TH + GAP), [x0, x1] = COLS[c];
    if (y0 + TH <= 70 || y0 >= h - 10) return;
    rect(img, x0, Math.max(70, y0), x1, Math.min(h - 10, y0 + TH), TILE);
    // A picture that makes each tile look different, like the building pictures do.
    const tone = (row0 + r) * 53 + c * 29;
    rect(img, x0 + 8, Math.max(70, y0 + 8), x1 - 8, Math.min(h - 10, y0 + 90), [40 + tone % 170, 40 + (tone * 3) % 170, 40 + (tone * 7) % 170]);
    const ly = y0 + Math.round(TH * 0.63);
    if (ly < 70 || ly + 20 > h - 10) return;
    if (lv === 'max') { for (let k = 0; k < 8; k++) rect(img, x0 + 4 + k * 11, ly + 4, x0 + 12 + k * 11, ly + 18, [255, 255, 255]); return; }
    rect(img, x0 + 6, ly, x0 + 11, ly + 18, [255, 255, 255]);    // L
    rect(img, x0 + 14, ly + 5, x0 + 21, ly + 18, [255, 255, 255]); // v
    String(lv).split('').forEach((ch, i) => drawDigit(img, +ch, x0 + 28 + i * 15, ly));
  }));
  return img;
}

test('finds the tile grid, keeps cut-off rows as partial slots and skips the header', () => {
  const img = page([[15, 16, 16], [21, 22, 23], [24, 25, 26], [27, 28, 29], [30, 31, 32], [33, 34, 35]], {shift: -90});
  const g = I.findGrid(img);
  assert.deepStrictEqual(g.cols.map(c => c[0]), [20, 140, 260]);
  assert.strictEqual(g.tileH, TH);
  assert.ok(g.slots.length >= 5);
  assert.strictEqual(g.slots[0].full, false, 'the row cut by the header is partial');
  assert.ok(g.slots.slice(1, -1).every(s => s.full));
});

test('reads Lv.NN from the digit shapes, Max Level by its length, and leaves anything else unread', () => {
  const img = page([[27, 'max', 18], [30, 15, 9], [31, 32, 33], [34, 35, 'max']]);
  const g = I.findGrid(img);
  const read = g.slots.filter(s => s.full).map(s => I.slotTiles(img, g, s).map(t => I.readLevel(img, t, T)));
  assert.deepStrictEqual(read[0].map(r => r.max ? 'max' : r.level), [27, 'max', 18]);
  assert.deepStrictEqual(read[1].map(r => r.level), [30, 15, 9]);
  assert.ok(read.flat().filter(r => !r.max).every(r => r.sure));
  const rows = Array.from({length: 4}, (_, r) => [20 + r, 20 + r, 20 + r]); rows[0][0] = null;
  const blank = page(rows);
  rect(blank, 20, 100, 120, 260, TILE); rect(blank, 28, 108, 112, 190, [90, 60, 40]); // a tile with no level text, like one mid-upgrade
  const gb = I.findGrid(blank), tiles = I.slotTiles(blank, gb, gb.slots.find(s => s.full));
  assert.strictEqual(tiles.length, 3);
  assert.ok(I.readLevel(blank, tiles[0], T).unread);
});

test('the digit templates cover every digit and each sample is labelled by its nearest other sample', () => {
  const seen = new Set(T.map(t => t.digit));
  for (let d = 0; d <= 9; d++) assert.ok(seen.has(d), `digit ${d} has templates`);
  assert.ok(T.every(t => t.vec.length === I.GW * I.GH));
  // Leave one out, skipping near copies of the same sample (the same tile seen in two shots).
  let wrong = 0;
  T.forEach((t, i) => {
    const others = T.filter((o, k) => k !== i && o.vec.some((v, n) => Math.abs(v - t.vec[n]) > 0.12));
    if (I.classifyDigit(t.vec, others).digit !== t.digit) wrong++;
  });
  assert.strictEqual(wrong, 0);
});

test('names: OCR slips still match, formation numerals pick their copy, and unclear reads give nothing', () => {
  const names = I.buildingNames(ref.buildings), m = t => { const r = I.matchName(t, names); return r ? r.id + (r.copy ? ':' + r.copy : '') : null; };
  assert.strictEqual(m('Alhance Center'), 'alliance-center');
  assert.strictEqual(m('city walll§'), 'city-walls');
  assert.strictEqual(m('adquarters'), 'headquarters');
  assert.strictEqual(m('Lab No.2'), 'lab-no-2');
  assert.strictEqual(m('Formation IV'), 'formation:4');
  assert.strictEqual(m('Formation lI'), 'formation:2');
  assert.strictEqual(m('Formation ll|'), 'formation:3');
  assert.strictEqual(m('Formation |'), 'formation:1');
  assert.strictEqual(m('Formation Ill|'), 'formation', 'a numeral that does not read cleanly gets no copy');
  assert.strictEqual(m(''), null);
  assert.strictEqual(m('Steel'), null);
  assert.strictEqual(m('Star Up'), null);
});

test('the tab is told apart by which header is lit', () => {
  const shelter = canvas(400, 600, [30, 30, 40]), military = canvas(400, 600, [30, 30, 40]);
  rect(shelter, 0, 40, 190, 80, [216, 216, 210]); rect(shelter, 210, 40, 400, 80, [150, 145, 130]);
  rect(military, 0, 40, 190, 80, [150, 145, 130]); rect(military, 210, 40, 400, 80, [216, 216, 210]);
  assert.strictEqual(I.whichTab(shelter, 100), 'shelter');
  assert.strictEqual(I.whichTab(military, 100), 'military');
  assert.strictEqual(I.whichTab(canvas(400, 600, [30, 30, 40]), 100), '');
});

// Rows 0..9 of one long list, shown as overlapping scrolled pages.
const LIST = Array.from({length: 10}, (_, r) => [10 + r, 10 + r, 11 + r]);
function shotOf(name, firstRow, shift) {
  const img = page(LIST.slice(firstRow), {shift, row0: firstRow}), grid = I.findGrid(img);
  const slots = grid.slots.map((s, j) => {
    const ts = I.slotTiles(img, grid, s);
    return ts && ts.map(t => ({col: t.col, shot: name, id: 'residence', ...I.readLevel(img, t, T), key: 'residence', row: firstRow + j}));
  });
  return {name, tab: 'shelter', grid, gray: I.grayOf(img), slots};
}

test('scrolled shots line up by their pixels, in any order, and shared rows are kept once', () => {
  const a = shotOf(1, 0, 0), b = shotOf(2, 3, -90), c = shotOf(3, 6, 0);
  const {lists, flags} = I.joinShots([c, a, b]);
  assert.deepStrictEqual(flags, []);
  const levels = lists.shelter.map(t => t.level);
  assert.deepStrictEqual(levels, LIST.slice(0, levels.length / 3).flat());
  assert.ok(levels.length >= 27);
});

test('a shot that shares no row with the others is kept but flagged as a possible gap', () => {
  const a = shotOf(1, 0, 0), far = shotOf(2, 8, 0);
  a.slots = a.slots.slice(0, 2); a.grid = {...a.grid, slots: a.grid.slots.slice(0, 2)};
  const {flags} = I.joinShots([a, far]);
  assert.ok(flags.some(f => f.type === 'gap'));
});

test('two shots that read the same row differently are flagged', () => {
  const a = shotOf(1, 0, 0), b = shotOf(2, 3, -90);
  const row = b.slots.findIndex(s => s && s.length);
  b.slots[row] = b.slots[row].map(t => ({...t, level: t.level + 1}));
  assert.ok(I.joinShots([a, b]).flags.some(f => f.type === 'disagree'));
});

test('copies keep the levels they already hold, formations go by numeral, and doubtful reads are flagged', () => {
  const read = {'b:residence': 25, 'b:residence:2': 24, 'b:residence:3': 0};
  const tiles = [
    {id: 'residence', level: 24, sure: true}, {id: 'residence', level: 25, sure: true}, {id: 'residence', level: 26, sure: true},
    {id: 'formation', copy: 4, level: 21, sure: true}, {id: 'formation', copy: 1, level: 28, sure: true},
    {id: 'watchtower', max: true}, {id: 'radar', level: 18, sure: false}, {id: 'villa', unread: true}, {id: '', level: 9, sure: true}];
  const a = I.assign(tiles, ref.buildings, Core.BUILDING_COPIES, k => read[k] || 0);
  assert.strictEqual(a.values['b:residence'], 25);
  assert.strictEqual(a.values['b:residence:2'], 24);
  assert.strictEqual(a.values['b:residence:3'], 26);
  assert.strictEqual(a.values['b:formation'], 28);
  assert.strictEqual(a.values['b:formation:4'], 21);
  assert.strictEqual(a.values['b:watchtower'], 1);
  assert.strictEqual(a.values['b:radar'], 18);
  assert.ok(!('b:villa' in a.values));
  assert.deepStrictEqual(a.flags.map(f => f.type).sort(), ['level', 'name', 'unsure']);
  const many = Array.from({length: 4}, () => ({id: 'hospital', level: 20, sure: true}));
  const b = I.assign(many, ref.buildings, Core.BUILDING_COPIES);
  assert.ok(b.flags.some(f => f.type === 'copies'));
  assert.ok(!('b:hospital' in b.values), 'more copies than exist changes nothing');
});

test('a level out of the game\'s low-to-high order is flagged', () => {
  const f = I.orderFlags([{level: 20}, {level: 22}, {level: 12}, {level: 23}, {max: true}, {level: 30}]);
  assert.deepStrictEqual(f.map(x => x.tile.level), [12, 30]);
});

const powerAt = (c, s, g, i) => {
  const flat = Object.keys(c.fx || {}).find(id => !(combat.effectNames[id] || [])[1]);
  return Core.pluginPower(extras.vehicle.pluginPower, c.quality, s, g, flat ? c.fx[flat][Math.min(i, c.fx[flat].length - 1)] : 0).power;
};

test('every plugin name matches itself, also with the numerals OCR gives', () => {
  const latin = {'Ⅰ': 'I', 'Ⅱ': 'II', 'Ⅲ': 'III', 'Ⅳ': 'IV'};
  combat.chips.forEach((c, i) => {
    assert.strictEqual(I.matchPlugin(c.name, combat.chips).i, i);
    const ocr = c.name.replace(/\s*([ⅠⅡⅢⅣ])\s*-\s*/, (_, n) => ` ${latin[n]} - `);
    assert.strictEqual(I.matchPlugin(ocr, combat.chips).i, i, ocr);
  });
  assert.strictEqual(I.matchPlugin('Ultra Electro Pulse IV - Wings', combat.chips), null);
});

test('within one plugin every power is a different star and grade, so power gives the level exactly', () => {
  for (const c of combat.chips) {
    const seen = new Map();
    c.lv.forEach((sg, i) => { const p = powerAt(c, sg[0], sg[1], i); assert.ok(!seen.has(p), `${c.name} ${p}`); seen.set(p, i); });
  }
});

test('a Tactical Plugin Stats popup reads to its formation slot and level, and the stat lines must agree', () => {
  const white = ['Tactical Plugin Stats', ') 4', 'Ultra Electro Pulse IV - Wings of Dawn', 'TI', '286,000', 'Text Rating', 'Star Up'];
  const r = I.readPlugin({white, green: ['+748', '+3.8%']}, combat.chips, powerAt);
  assert.deepStrictEqual({chip: r.chip, slot: r.slot, star: r.star, grade: r.grade, power: r.power, checked: r.checked},
    {chip: 31, slot: 2, star: 1, grade: 7, power: 286000, checked: true});
  assert.strictEqual(I.readPlugin({white, green: []}, combat.chips, powerAt).checked, false);
  assert.strictEqual(I.readPlugin({white, green: ['+764', '+4%']}, combat.chips, powerAt).flag, 'stats');
  assert.strictEqual(I.readPlugin({white: white.map(t => t.replace('286,000', '286,100')), green: []}, combat.chips, powerAt).flag, 'power');
  // The Star Up popup has no name line.
  assert.strictEqual(I.readPlugin({white: ['X', '1286000', '294000', '+748', 'Star Up'], green: []}, combat.chips, powerAt).flag, 'name');
  const a = I.assignPlugins(1, [r]);
  assert.deepStrictEqual(a.values, {'cfg:chip:1:2': 32, 'plugin:1:2': 15});
  const two = I.assignPlugins(1, [r, {...r}]);
  assert.deepStrictEqual(two.values, {});
  assert.strictEqual(two.flags[0].type, 'slot');
});

test('the page loads the import before the planner, and the OCR files it needs are in the repo', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(html.indexOf('planner-import.js') > 0 && html.indexOf('planner-import.js') < html.indexOf('planner.js?'));
  for (const f of ['tesseract.min.js', 'worker.min.js', 'tesseract-core-lstm.wasm.js', 'eng.traineddata.gz', 'README.md'])
    assert.ok(fs.existsSync(path.join(root, 'vendor/tesseract', f)), f);
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  assert.ok(/vendor\\\/tesseract/.test(sw), 'the service worker does not store the 7 MB reader');
  const planner = fs.readFileSync(path.join(root, 'planner.js'), 'utf8');
  assert.ok(planner.includes("'vendor/tesseract/'"), 'the reader is loaded from the site itself');
});

test('when two shots disagree, the tiles that differ are not taken on trust', () => {
  const a = shotOf(1, 0, 0), b = shotOf(2, 3, -90);
  const row = b.slots.findIndex(s => s && s.length);
  b.slots[row] = b.slots[row].map((t, i) => i === 1 ? {...t, level: t.level + 1} : t);
  const {lists} = I.joinShots([a, b]);
  const marked = lists.shelter.filter(t => t.conflict);
  assert.strictEqual(marked.length, 1);
  const tiles = marked.map(t => ({...t, id: 'radar'}));
  assert.ok(I.assign(tiles, ref.buildings, Core.BUILDING_COPIES).flags.some(f => f.type === 'unsure'));
});

/* A Star-Up popup as the reader sees it: OCR lines with their boxes, on a 1054 px wide screenshot,
   with the noise real screenshots give (the power icon read as a leading "1", arrows, stray marks). */
const SKILL_TEXT = {
  1: ['Troop takes 3% less damage from normal', 'attacks and counterattacks'],
  2: ["Troop's normal and counterattack damage", 'increases by 3%'],
  3: ["Blood Rose heroes' skill damage increases by 3%"],
  4: ['Troop damage reduction increases by 3%'],
  u1: ['Upon battle start, grants a shield (Shield Factor:', '), lasting 3 seconds; the troop takes 2% less'],
  u2: ["Troop's normal and counterattack damage", 'increases by 6%. After the mod vehicle'],
  u3: ["Reduces all enemy heroes' skill damage by", '%, while boosting your in-troop Wings of'],
  u4: ['Troop damage reduction effect increases by', '%. After the mod vehicle casts a skill, Wings'],
};
function starUpShot(c, i, {next = true, skill = true, icon = true, values = true} = {}) {
  const ultra = c.quality === 5, at = j => Object.keys(c.fx).map(id => [combat.effectNames[id], c.fx[id][Math.min(j, c.fx[id].length - 1)]]);
  const dark = [{t: 'Hercules', b: [419, 183, 639, 233]}, {t: 'Tactical Plugin Star-Up', b: [265, 530, 788, 604]}, {t: 'Star-Up Progress [8', b: [321, 1012, 733, 1054]}];
  const white = [{t: '4', b: [752, 849, 770, 870]}, {t: (icon ? '“1' : '') + powerAt(c, ...c.lv[i], i), b: [173, 903, 355, 937]}];
  const green = [{t: 'ip', b: [488, 749, 566, 813]}];
  if (next) white.push({t: String(powerAt(c, ...c.lv[i + 1], i + 1)), b: [760, 910, 884, 937]});
  at(i).forEach(([[name, pct], v], r) => {
    const y = 1204 + r * 54;
    dark.push({t: name.replace("'", '’'), b: [108, y, 480, y + 30]});
    if (values) white.push({t: `+${v}${pct ? '%' : ''}`, b: [560, y, 680, y + 28]});
    green.push({t: '-s', b: [728, y + 6, 740, y + 20]});
    if (next && values) green.push({t: `+${at(i + 1)[r][1]}${pct ? '%' : ','}`, b: [830, y, 925, y + 28]});
  });
  dark.push({t: 'Text Rating', b: [1, 1317, 120, 1339]}, {t: 'Tactical Plugin Skill', b: [334, 1363, 718, 1401]});
  if (skill) SKILL_TEXT[(ultra ? 'u' : '') + c.slot].forEach((t, n) => dark.push({t, b: [110, 1437 + n * 45, 834, 1473 + n * 45]}));
  dark.push({t: 'Cost', b: [485, 1589, 574, 1620]});
  return {width: 1054, dark, white, green};
}
const starUp = (shot) => I.readStarUp(shot, combat.chips, powerAt, combat.effectNames);

test('every plugin at every star and grade reads back from its Star-Up popup as itself', () => {
  let n = 0;
  combat.chips.forEach((c, ci) => {
    for (let i = 0; i < c.lv.length - 1; i++) for (const icon of [true, false]) {
      const r = starUp(starUpShot(c, i, {icon}));
      assert.deepStrictEqual([r.flag, r.chip, r.level, r.slot], [undefined, ci, i, c.slot - 1], `${c.name} step ${i}`);
      n++;
    }
  });
  assert.ok(n > 3000);
});

test('a Star-Up popup is only taken when everything on it fits one plugin and one step', () => {
  const chip = n => combat.chips.findIndex(c => c.name === n);
  const pulse3 = combat.chips[chip('Electro Pulse Ⅲ - Blood Rose')], i = pulse3.lv.findIndex(sg => sg[0] === 1 && sg[1] === 0);
  assert.strictEqual(powerAt(pulse3, 1, 0, i), 85200);
  // Ⅱ at 2★ 5/8 shows the same 85,200 and stats now; without the next step it can't be told apart.
  assert.strictEqual(starUp(starUpShot(pulse3, i, {next: false})).flag, 'next');
  assert.strictEqual(starUp(starUpShot(pulse3, i)).chip, chip('Electro Pulse Ⅲ - Blood Rose'));
  // Below Ultra, Electro Pulse and Capacitor Armor show the same labels and numbers: the skill decides.
  assert.strictEqual(starUp(starUpShot(pulse3, i, {skill: false})).flag, 'kind');
  const shot = starUpShot(pulse3, i);
  shot.dark = shot.dark.map(l => /skill damage/.test(l.t) ? {...l, t: 'Troop damage reduction increases by 3%'} : l);
  assert.strictEqual(starUp(shot).chip, chip('Capacitor Armor Ⅲ - Blood Rose'));
  // An Ultra plugin is known by its labels, and the skill must not say otherwise.
  const ultra = combat.chips[chip('Ultra Electro Pulse Ⅳ - Wings of Dawn')];
  assert.strictEqual(starUp(starUpShot(ultra, 15, {skill: false})).level, 15);
  const wrong = starUpShot(ultra, 15);
  wrong.dark = wrong.dark.map(l => /enemy heroes/.test(l.t) ? {...l, t: 'Troop damage reduction increases by 3%'} : l);
  assert.strictEqual(starUp(wrong).flag, 'kind');
  // A value that doesn't fit is a reason to stop, not to pick the nearest.
  const off = starUpShot(ultra, 15);
  off.white = off.white.map(l => l.t === '+748' ? {...l, t: '+749'} : l);
  assert.strictEqual(starUp(off).flag, 'stats');
  // Values that didn't read leave power and next power to decide alone.
  assert.strictEqual(starUp(starUpShot(ultra, 15, {values: false})).level, 15);
  // Not a Star-Up popup.
  assert.strictEqual(I.isStarUp([{t: 'Tactical Plugin Stats'}]), false);
  assert.strictEqual(starUp({width: 1054, dark: [], white: [], green: []}).flag, 'starup');
  const a = I.assignPlugins(1, [starUp(starUpShot(ultra, 15))]);
  assert.deepStrictEqual(a.values, {'cfg:chip:1:2': chip('Ultra Electro Pulse Ⅳ - Wings of Dawn') + 1, 'plugin:1:2': 15});
});

test('overlapping shots the pixels can\'t place are joined where their rows read the same, so shared rows count once', () => {
  const a = shotOf(1, 0, 0), b = shotOf(2, 3, -90);
  // A second phone's scaling: the same rows, but pixels that no longer line up.
  b.gray = {...b.gray, g: b.gray.g.map((v, i) => (v * 7 + i * 13) % 256)};
  const {lists, flags} = I.joinShots([a, b]);
  assert.ok(!flags.some(f => f.type === 'gap'), 'joined by what the rows show');
  const levels = lists.shelter.map(t => t.level);
  assert.deepStrictEqual(levels, LIST.slice(0, levels.length / 3).flat());
});

test('a one-of building seen on two overlapping shots is one building; only differing levels go to the player', () => {
  const same = I.assign([{id: 'laboratory', level: 25, sure: true}, {id: 'laboratory', level: 25, sure: true}, {id: 'lab-no-2', level: 18, sure: true}, {id: 'lab-no-2', level: 18, sure: true}], ref.buildings, Core.BUILDING_COPIES);
  assert.strictEqual(same.values['b:laboratory'], 25);
  assert.strictEqual(same.values['b:lab-no-2'], 18);
  assert.deepStrictEqual(same.flags, []);
  const differ = I.assign([{id: 'laboratory', level: 25, sure: true}, {id: 'laboratory', level: 26, sure: true}], ref.buildings, Core.BUILDING_COPIES);
  assert.ok(!('b:laboratory' in differ.values));
  assert.deepStrictEqual(differ.flags, [{type: 'differ', id: 'laboratory', levels: [25, 26]}]);
  // Every building the game has only one of gets the same treatment.
  for (const b of ref.buildings.filter(b => (Core.BUILDING_COPIES[b.id] || 1) === 1 && b.maxLevel >= 2)) {
    const r = I.assign([{id: b.id, level: 2, sure: true}, {id: b.id, level: 2, sure: true}], ref.buildings, Core.BUILDING_COPIES);
    assert.strictEqual(r.values[`b:${b.id}`], 2, b.id);
  }
});

/* Hero power popup: every line is worked back to one setting, or flagged. The lines here come from the
   engine itself for a made-up hero, so the test checks the solver, not a screenshot. */
test('a hero popup is worked back to the exact hero, and a misread hex still lands on it', () => {
  const engine = require('../planner-combat.js').create(combat), a = {building: {}, research: {}, vehicle: {mods: {}, chips: []}, levels: {}, decor: {}, mastery: {}, owned: {}};
  const acc = engine.account(a), linesOf = h => engine.hero(h, a, acc)?.lines || {};
  const gearIds = [1, 2, 3, 4].map(s => Object.fromEntries(combat.equip.filter(e => e.slot === s).map(e => [e.quality, combat.keys.equip[e.id]])));
  const raw = combat.heroes.find(h => h.key === 'nyx');
  const gear = [[65, 18, 1], [60, 15, 1], [60, 12, 1], [60, 12, 1]].map(([level, promote, mythic], i) => ({id: gearIds[i][5], level, promote, mythic}));
  const h = {heroId: 'nyx', level: 160, rank: 26, skills: [30, 30, 30, 1], gear, ex: {star: 25, bt: 0}, intensify: 60, outfits: []};
  const lines = Object.fromEntries(Object.entries(linesOf(h)).map(([k, v]) => [k, Math.round(v)]));
  const total = Object.values(lines).reduce((s, v) => s + v, 0);
  const tile = (g, hex) => ({level: g.level, hex, mythic: g.mythic});
  const exact = {lines, total, gear: gear.map(g => tile(g, {full: Math.floor(g.promote / 6), partial: g.promote % 6 > 0}))};
  const s = I.solveHero(exact, raw, gearIds, combat.heroGates.gearCap, linesOf);
  assert.deepStrictEqual(s.flags, []);
  assert.strictEqual(s.values['h:nyx:level'], 160);
  assert.strictEqual(s.values['h:nyx:rank'], 26);
  assert.deepStrictEqual([1, 2, 3, 4].map(i => s.values['h:nyx:skill' + i]), [30, 30, 30, 1]);
  assert.deepStrictEqual(['weapon', 'helmet', 'armor', 'boots'].map(k => [s.values[`h:nyx:${k}`], s.values[`h:nyx:${k}Promotion`], s.values[`h:nyx:${k}Mythic`]]), [[65, 18, 1], [60, 15, 1], [60, 12, 1], [60, 12, 1]]);
  assert.strictEqual(s.values['h:nyx:exclusive'], 25);
  assert.strictEqual(s.values['h:nyx:honor'], 60);
  // A weapon hex read one short leaves nothing that fits. The solver may only answer with the true gear or flag it.
  for (const t of [0, 1, 2, 3]) {
    const wrong = {...exact, gear: exact.gear.map((g, i) => i === t ? {...g, hex: {full: g.hex.full - 1, partial: false}} : g)};
    const w = I.solveHero(wrong, raw, gearIds, combat.heroGates.gearCap, linesOf);
    const slot = ['weapon', 'helmet', 'armor', 'boots'][t];
    if (w.values[`h:nyx:${slot}Promotion`] != null) {
      assert.strictEqual(w.values[`h:nyx:${slot}Promotion`], gear[t].promote);
      assert.ok(w.flags.some(f => f.type === 'hero-gear-fixed'));
    } else assert.ok(w.flags.some(f => f.type === 'hero-gear'));
  }
  // A line that sums wrong is flagged, never quietly taken.
  const bad = I.solveHero({...exact, total: total + 1}, raw, gearIds, combat.heroGates.gearCap, linesOf);
  assert.ok(bad.flags.some(f => f.type === 'hero-total'));
});

test('a hero with two popups that disagree, or none, is flagged and nothing is taken', () => {
  const g = [{level: 60, hex: null, mythic: null}, null, null, null];
  assert.strictEqual(I.mergeHeroReads([{hero: 'alma', lines: null, gear: g}]).flag, 'hero-popup');
  assert.strictEqual(I.mergeHeroReads([{hero: 'alma', lines: {level: 1}, gear: g}, {hero: 'alma', lines: {level: 2}, gear: g}]).flag, 'hero-differ');
  const m = I.mergeHeroReads([{hero: 'alma', lines: {level: 1}, gear: [{level: 60, hex: {full: 2, partial: false}, mythic: 1}]}, {hero: 'alma', lines: null, gear: [{level: 60, hex: {full: 3, partial: false}, mythic: 1}]}]);
  assert.deepStrictEqual(m.gear[0], {level: 60, hex: null, mythic: 1});
});

/* The hero screen alone: level, gear tiles and power are taken; promotions the tiles can't settle are
   worked out from the game's power, and only when exactly one choice gives it. */
test('a hero screen without its popup still gives the level and gear, and settles a part hex by power', () => {
  const engine = require('../planner-combat.js').create(combat), a = {building: {}, research: {}, vehicle: {mods: {}, chips: []}, levels: {}, decor: {}, mastery: {}, owned: {}};
  const acc = engine.account(a), heroOf = h => engine.hero(h, a, acc) || {power: 0};
  const gearIds = [1, 2, 3, 4].map(s => Object.fromEntries(combat.equip.filter(e => e.slot === s).map(e => [e.quality, combat.keys.equip[e.id]])));
  const raw = combat.heroes.find(h => h.key === 'nyx'), cap = combat.heroGates.gearCap;
  const gear = [[65, 18, 1], [60, 15, 1], [60, 12, 1], [60, 12, 1]].map(([level, promote, mythic], i) => ({id: gearIds[i][5], level, promote, mythic}));
  const h = {heroId: 'nyx', level: 160, rank: 26, skills: [30, 30, 30, 1], gear, ex: {star: 25, bt: 0}, intensify: 60, outfits: []};
  const power = Math.round(heroOf(h).power);
  const tiles = gear.map(g => ({level: g.level, hex: {full: Math.floor(g.promote / 6), partial: g.promote % 6 > 0}, mythic: g.mythic}));
  const m = I.mergeHeroReads([{hero: 'nyx', lines: null, total: null, screen: {power, level: 160}, gear: tiles}]);
  assert.strictEqual(m.flag, undefined);
  assert.strictEqual(m.lines, null);
  // The planner already holds the stars and skills, so only the helmet's part hex is open, and power settles it.
  const base = {...h, level: 150, gear: gear.map(g => ({...g, promote: 0}))};
  const s = I.solveHeroScreen(m, raw, gearIds, cap, heroOf, base);
  assert.deepStrictEqual(s.flags, []);
  assert.strictEqual(s.values['h:nyx:level'], 160);
  assert.deepStrictEqual(['weapon', 'helmet', 'armor', 'boots'].map(k => [s.values[`h:nyx:${k}`], s.values[`h:nyx:${k}Quality`], s.values[`h:nyx:${k}Promotion`], s.values[`h:nyx:${k}Mythic`]]), [[65, 5, 18, 1], [60, 5, 15, 1], [60, 5, 12, 1], [60, 5, 12, 1]]);
  // With other settings that don't fit the game, the part hex is not guessed: what the tiles show is taken, the rest flagged.
  const off = I.solveHeroScreen(m, raw, gearIds, cap, heroOf, null);
  assert.strictEqual(off.values['h:nyx:helmetPromotion'], undefined);
  assert.strictEqual(off.values['h:nyx:weaponPromotion'], 18);
  assert.ok(off.flags.some(f => f.type === 'hero-screen-gear' && f.tiles.join() === '1'));
  // A tile whose read fits no gear at its level is left as it is and flagged.
  const bad = I.solveHeroScreen({...m, gear: tiles.map((t, i) => i === 2 ? {...t, hex: {full: 0, partial: true}} : t)}, raw, gearIds, cap, heroOf, base);
  assert.strictEqual(bad.values['h:nyx:armorPromotion'], undefined);
  assert.ok(bad.flags.some(f => f.type === 'hero-gear-read'));
  // No popup and no power on the screen: nothing to go on.
  assert.strictEqual(I.mergeHeroReads([{hero: 'nyx', lines: null, screen: null, gear: tiles}]).flag, 'hero-popup');
  assert.strictEqual(I.mergeHeroReads([{hero: 'nyx', lines: null, screen: {power}, gear: tiles}, {hero: 'nyx', lines: null, screen: {power: power + 1}, gear: tiles}]).flag, 'hero-differ');
});

test('the hero screen\'s power and stat row are read only where they sit, one number each', () => {
  const white = [{t: '1" 4,414,463 ©', b: [272, 1817, 796, 1903]}, {t: '§¢ 59351', b: [108, 2046, 300, 2080]}, {t: '¥ 53954', b: [437, 2055, 620, 2085]}, {t: '2 623', b: [808, 2056, 900, 2086]}, {t: 'Lv.60', b: [71, 595, 173, 628]}];
  assert.deepStrictEqual(I.heroScreenStats(white, 1054), {power: 4414463, box: [272, 1817, 796, 1903], atk: 59351, def: 53954, troops: 623});
  assert.strictEqual(I.heroScreenStats(white.slice(1), 1054), null);
  assert.strictEqual(I.heroScreenStats([...white, {t: '1,234,567', b: [272, 900, 600, 950]}], 1054), null);
});

/* Phones of other shapes: the hero's name, the gear rows and the power are found by what's on screen,
   not at fixed heights made for one phone. */
test('the hero name line is found by its ink wherever the phone puts it, and its band comes back with it', () => {
  const NAME = [245, 225, 150], BG = [150, 110, 60];
  for (const [w, h, top] of [[1054, 2576, 119], [868, 1886, 130], [1179, 2556, 260], [720, 1600, 70]]) {
    const img = blank(w, h, BG), u = w / 1054, th = Math.round(55 * u);
    // The name, and the smaller badge row under it that must not be taken for it.
    for (let k = 0; k < 4; k++) fill(img, Math.round(w * 0.21) + k * Math.round(40 * u), top, Math.round(26 * u), th, NAME);
    fill(img, Math.round(w * 0.21), top + th + Math.round(20 * u), Math.round(40 * u), Math.round(50 * u), NAME);
    const b = I.heroNameBand(img);
    assert.ok(b && Math.abs(b.top - top) <= 1 && Math.abs(b.bottom - (top + th - 1)) <= 1, `${w}x${h}: ${JSON.stringify(b)}`);
    const n = I.heroNameImage(img);
    assert.strictEqual(n.nameTop, b.top);
    assert.ok(n.height < 120 * u);
  }
  // No name at all: the band is the usual place, and nothing is said about where the name is.
  assert.strictEqual(I.heroNameImage(blank(1054, 2576, BG)).nameTop, null);
});

test('gear rows are told apart by the gap between them, on any phone shape, and a dot misread as 7 still reads', () => {
  const line = (t, x, y) => ({t, b: [x, y, x + 100, y + 30]});
  // An iPhone-shaped shot: the upper row sits lower than on the phone the old fixed heights were made for.
  const tall = [line('Lv.65', 58, 523), line('L¥.60', 744, 523), line('Lv760', 58, 851), line('Lv.60', 744, 851), line('You got a Lv.60 Boomer Spoils!', 263, 600)];
  assert.deepStrictEqual(I.heroGear(tall, 868, 1886, Infinity, {nameY: 150, powerY: 1290}).map(g => g && g.level), [65, 60, 60, 60]);
  assert.deepStrictEqual(I.heroGear(tall, 868, 1886, Infinity).map(g => g && g.level), [65, 60, 60, 60]);
  // One row in sight: upper or lower by whether it sits nearer the name or the power.
  assert.deepStrictEqual(I.heroGear(tall.slice(0, 2), 868, 1886, Infinity, {nameY: 150, powerY: 1290}).map(g => g && g.level), [65, 60, null, null]);
  assert.deepStrictEqual(I.heroGear(tall.slice(2, 4), 868, 1886, Infinity, {nameY: 150, powerY: 1290}).map(g => g && g.level), [null, null, 60, 60]);
  // A real 100 stays 100; three digits over 100 can't be a gear level.
  assert.deepStrictEqual(I.heroGear([line('Lv.100', 58, 523), line('Lv.60', 744, 523)], 868, 1886, Infinity).map(g => g && g.level).slice(0, 2), [100, 60]);
});

test('the power is read on its own, and only a clean number with comma groups is kept', () => {
  assert.strictEqual(I.heroPowerText('4,414,463'), 4414463);
  assert.strictEqual(I.heroPowerText(' 4,230,995\n'), 4230995);
  assert.strictEqual(I.heroPowerText('4.230.995'), 4230995);
  assert.strictEqual(I.heroPowerText('4,414,4632'), null);
  assert.strictEqual(I.heroPowerText('4414463'), null);
  // The shield icon is cut away: the widest group of close blobs is the number.
  const W = [250, 250, 250], img = blank(1054, 400, [120, 80, 40]);
  fill(img, 280, 100, 50, 60, W);
  for (let k = 0; k < 7; k++) fill(img, 380 + k * 45, 105, 30, 50, W);
  fill(img, 760, 105, 30, 30, W);
  const p = I.heroPowerImage(img, [270, 95, 800, 165]);
  assert.ok(p && p.width >= 2 * 300 && p.width <= 2 * 320, String(p && p.width));
});

test('a hero screen whose name won\'t read is kept for the player to name, or joins the shot with the same power', () => {
  const heroes = combat.heroes;
  const white = [{t: 'Lv.60', b: [71, 595, 173, 628]}, {t: 'Lv.60', b: [917, 596, 1019, 628]}, {t: 'Lv.60', b: [71, 1157, 172, 1185]}, {t: 'Lv.60', b: [917, 1151, 1019, 1185]}, {t: '4,230,995', b: [272, 1817, 796, 1903]}];
  const r = I.readHeroShot({width: 1054, height: 2576, name: '', dark: [], white, plus: [], level: 'Lv.60', power: '4,230,995'}, heroes, null);
  assert.strictEqual(r.flag, undefined);
  assert.strictEqual(r.hero, null);
  assert.strictEqual(r.screen.power, 4230995);
  // Nothing that looks like a hero screen: skipped as before.
  assert.strictEqual(I.readHeroShot({width: 1054, height: 2576, name: '', dark: [], white: [], plus: []}, heroes, null).flag, 'hero-name');
  // A power that doesn't read cleanly isn't taken as the game's power.
  assert.strictEqual(I.readHeroShot({width: 1054, height: 2576, name: 'Nyx', dark: [], white, plus: [], power: '14,230,9951'}, heroes, null).screen, null);
  const joined = I.joinUnnamed([{shot: 1, hero: null, power: 4230995}, {shot: 2, hero: 'nyx', power: 4230995}, {shot: 3, hero: null, power: 1}]);
  assert.deepStrictEqual(joined.map(x => x.hero), ['nyx', 'nyx', null]);
  // Two named heroes with the same power: no guess.
  assert.strictEqual(I.joinUnnamed([{shot: 1, hero: null, power: 5}, {shot: 2, hero: 'nyx', power: 5}, {shot: 3, hero: 'alma', power: 5}])[0].hero, null);
});

test('promotion hexes are counted slot by slot, and the "+N" label, frame and art above them are not hexes', () => {
  const BG = [160, 126, 55], Y = [250, 230, 40], O = [244, 125, 0], CREAM = [250, 245, 225], DARK = [70, 60, 40];
  const box = [300, 100, 400, 130], X0 = 250, y0 = 100;
  const hexAt = (img, k, part) => { const x = X0 + 4 + Math.round(k * 30.5), w = part ? 12 : 28; fill(img, x, y0 + 112, w, 16, Y); fill(img, x, y0 + 128, w, 8, O); };
  const tile = (full, part, pale) => {
    const img = blank(1054, 300, BG);
    fill(img, X0, y0 + 140, 150, 10, DARK);
    for (let k = full; k < 5; k++) fill(img, X0 + 6 + Math.round(k * 30.5), y0 + 110, 24, 26, DARK);
    for (let k = 0; k < full; k++) hexAt(img, k, false);
    if (part) hexAt(img, full, true);
    if (pale) fill(img, X0 + 6 + Math.round(full * 30.5), y0 + 112, 8, 8, CREAM);
    // The "+N" label's stems and the gold frame reach down from above; the gear's art leaves a short yellow patch.
    fill(img, X0 + 1, y0 + 60, 2, 90, Y);
    fill(img, X0 + 8, y0 + 60, 4, 48, Y);
    fill(img, X0 + 90, y0 + 99, 20, 9, Y);
    return img;
  };
  assert.deepStrictEqual(I.gearHexes(tile(2, false), box), {full: 2, partial: false});
  assert.deepStrictEqual(I.gearHexes(tile(3, false), box), {full: 3, partial: false});
  assert.deepStrictEqual(I.gearHexes(tile(2, true), box), {full: 2, partial: true});
  assert.deepStrictEqual(I.gearHexes(tile(2, false, true), box), {full: 2, partial: true});
  assert.deepStrictEqual(I.gearHexes(tile(0, false), box), {full: 0, partial: false});
  // A lit slot after a dark one is a misread (something drawn over the strip), so nothing is taken.
  const gap = tile(1, false); hexAt(gap, 3, false);
  assert.strictEqual(I.gearHexes(gap, box), null);
});

/* Research tree screens: labels are placed on the tree's rows by their spacing and by what each shows. */
test('a research tree screenshot is placed on its rows, and one that fits two places is left out', () => {
  const t = ref.research.find(x => x.id === 'military-strategies');
  const ys = [...new Set(t.nodes.map(n => n.position.y))].sort((a, b) => a - b);
  const row = y => t.nodes.filter(n => n.position.y === y).sort((a, b) => a.position.x - b.position.x);
  const shot = (from, to, show) => ys.slice(from, to).flatMap((y, r) => row(y).map(n => ({x: 527 + Math.sign(n.position.x) * 320, y: 400 + r * 450, value: show(n)})));
  const level = {'field-training': 7, 'camo-coating': 7, 'alloy-plate': 0, 'enhanced-armor': 5, 'aerocraft-material': 5};
  const show = n => n.id in level ? {level: level[n.id], of: n.maxLevel} : {max: true};
  const lower = I.placeTreeShot(shot(4, 9, show), t, 1054);
  assert.deepStrictEqual(lower.rows, [4, 5, 6, 7, 8]);
  assert.strictEqual(lower.values['field-training'], 7);
  assert.strictEqual(lower.values['recharge-shield'], 3);
  const upper = I.placeTreeShot(shot(0, 5, show), t, 1054);
  assert.deepStrictEqual(upper.rows, [0, 1, 2, 3, 4]);
  assert.strictEqual(upper.values['demolition-crew'], 1);
  // A row with nothing read leaves a double gap, which still places the rest.
  const gap = shot(4, 9, show).filter(l => l.y !== 400 + 2 * 450);
  assert.deepStrictEqual(I.placeTreeShot(gap, t, 1054).rows, [4, 5, 7, 8]);
  // Two rows of two MAX nodes fit rows 0-1, 1-2 and 5-6 alike.
  assert.strictEqual(I.placeTreeShot(shot(0, 2, () => ({max: true})), t, 1054).flag, 'tree-place');
  // A level on a node that doesn't go to that number doesn't fit anywhere.
  assert.strictEqual(I.placeTreeShot(shot(4, 9, n => n.id === 'recharge-shield' ? {level: 2, of: 10} : show(n)), t, 1054).flag, 'tree-fit');
});

test('a label hidden by something drawn over it leaves just that node unread', () => {
  // Rapid Growth's lower half, with the left 1/10 covered (the game's floating Text Rating button sits there).
  const t = ref.research.find(x => x.id === 'rapid-growth'), at = id => t.nodes.find(n => n.id === id).position;
  const label = (id, value, y) => ({x: 527 + Math.sign(at(id).x) * 210, y, value});
  const shot = [label('parallel-work-i', {level: 2, of: 15}, 450), label('woodcutter', {level: 1, of: 10}, 900),
    label('food-warehouse', {level: 0, of: 10}, 1350), label('centralized-storage', {level: 0, of: 10}, 1350),
    label('skillful-craftsman-2', {level: 0, of: 20}, 1800), label('hospital-expansion', {level: 0, of: 20}, 2250)];
  const r = I.placeTreeShot(shot, t, 1054);
  assert.deepStrictEqual(r.rows, [5, 6, 7, 8, 9]);
  assert.deepStrictEqual(r.values, {'parallel-work-i': 2, woodcutter: 1, 'food-warehouse': 0, 'centralized-storage': 0, 'skillful-craftsman-2': 0, 'hospital-expansion': 0});
  assert.ok(!('farming-technology' in r.values));
  // Two labels on the same side of one row can't be placed.
  assert.strictEqual(I.placeTreeShot([...shot, {...shot[1], x: shot[1].x + 30}], t, 1054).flag, 'tree-rows');
});

test('research labels: an OCR read is taken only when the game digits agree with it', () => {
  assert.deepStrictEqual(I.researchLabel('7/10'), {level: 7, of: 10});
  assert.deepStrictEqual(I.researchLabel('82%'), {pct: 82});
  assert.deepStrictEqual(I.researchLabel('MAX'), {max: true});
  assert.strictEqual(I.researchLabel('11/10'), null);
  const d = s => [...s].map(c => ({digit: c === '/' || c === '%' ? 7 : +c, margin: 2}));
  // The templates see 7/10; OCR reads split between 1/10 and 7/10: the one that fits the digits wins.
  assert.deepStrictEqual(I.confirmLabel(['1/10', '7/10', '71/10'], d('7/10')), {level: 7, of: 10});
  assert.strictEqual(I.confirmLabel(['1/10'], d('7/10')), null);
  assert.deepStrictEqual(I.confirmLabel(['5/10', '8/10'], d('5/10')), {level: 5, of: 10});
  // A digit the templates can't tell apart from the next best isn't trusted.
  assert.strictEqual(I.confirmLabel(['7/10'], d('7/10').map((g, i) => i === 0 ? {...g, margin: 1.05} : g)), null);
});

test('overview tiles are named in the game order, and a tile whose read is unclear stays unnamed', () => {
  const tiles = [['i New Heme §'], ['Shelter Bulding |'], ['| MilitanyAStrategies; I'], ['Repl Growth |'], ['Alfenee Reeegmiien', 'AllliancelRecognition]'], ['Fully Armee Allene'], ['wermg |', 'Training']].map(texts => ({texts}));
  assert.deepStrictEqual(I.assignTrees(tiles, ref.research), ['new-home', 'shelter-building', 'military-strategies', 'rapid-growth', 'alliance-recognition', 'fully-armed-alliance', null]);
});

test('research digits: every sample of the research font is read as itself by the rest of the set', () => {
  const B = I.loadTemplates(require('../data/planner/import-digits.json'));
  const R = I.loadTemplates(require('../data/planner/research-digits.json'));
  R.forEach((t, i) => {
    const c = I.classifyDigit(t.vec, B.concat(R.filter((_, j) => j !== i)));
    assert.strictEqual(c.digit, t.digit);
    assert.ok(c.margin >= 1.2);
  });
  // The research font's 3 is read as 8 by the Building List set alone, which is why the set exists.
  const three = R.find(t => t.digit === 3);
  assert.strictEqual(I.classifyDigit(three.vec, B).digit, 8);
});

/* Squads (Edit Troops). Drawn in code: the tab switch, a badge, a hero portrait made from a pattern. */
const blank = (w, h, rgb) => { const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { d.set(rgb, i * 4); d[i * 4 + 3] = 255; } return {width: w, height: h, data: d}; };
const fill = (img, x0, y0, w, h, rgb) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) img.data.set(rgb, (y * img.width + x) * 4); };

test('the Edit Troops tab switch tells the Heroes tab from the Soldier tab', () => {
  for (const [x, tab] of [[0, 'heroes'], [527, 'soldier']]) {
    const img = blank(1054, 2400, [181, 178, 173]);
    fill(img, x, 2250, 527, 80, [247, 194, 102]);
    const r = I.squadTab(img);
    assert.strictEqual(r.tab, tab);
    assert.strictEqual(r.y, 2250);
  }
  assert.strictEqual(I.squadTab(blank(1054, 2400, [181, 178, 173])).tab, null);
});

test('a badge sits in its column, and the tile next to it with no badge counts as a hero in no squad', () => {
  const img = blank(1054, 600, [197, 192, 186]);
  fill(img, 145, 100, 32, 42, [247, 194, 102]);                     // badge in column 0
  fill(img, 145 + 208 - 133, 100, 190, 120, [90, 60, 120]);           // a tile in column 1 with no badge
  const tiles = I.squadTiles(img, 600);
  assert.deepStrictEqual(tiles.map(t => [t.col, t.badged]), [[0, true], [1, false]]);
});

test('a hero portrait is matched to its icon, and a face that fits no icon clearly is left unread', () => {
  const pattern = seed => { const g = new Float32Array(106 * 106); for (let y = 0; y < 106; y++) for (let x = 0; x < 106; x++) g[y * 106 + x] = 128 + 60 * Math.sin(x / (5 + seed) + seed) * Math.cos(y / (7 + seed * 2) - seed); return {w: 106, h: 106, g}; };
  const icons = {nyx: pattern(1), alma: pattern(2.3), laura: pattern(3.7)};
  const img = blank(1054, 400, [197, 192, 186]), b = {x0: 145, y0: 100}, s = 1.75, ox = 4, oy = 6;
  for (let py = 0; py < 400; py++) for (let px = 0; px < 1054; px++) {
    const ix = (px - (b.x0 - 133) - ox) / s, iy = (py - (b.y0 - 9) - oy) / s;
    if (ix < 0 || iy < 0 || ix > 105 || iy > 105) continue;
    const v = icons.alma.g[Math.round(iy) * 106 + Math.round(ix)];
    img.data.set([v, v, v], (py * 1054 + px) * 4);
  }
  assert.strictEqual(I.matchFace(I.squadFace(img, b), icons).id, 'alma');
  assert.strictEqual(I.matchFace(I.squadFace(img, b), {nyx: icons.nyx, laura: icons.laura}).id, null);
});

test('squad header, badge, popup and Soldier rows read only when exact', () => {
  assert.strictEqual(I.squadPower('160,036,811'), 160036811);
  assert.strictEqual(I.squadPower('160036811'), null);
  assert.deepStrictEqual(I.squadTroops('3,460 / 3,460'), {now: 3460, cap: 3460});
  assert.strictEqual(I.squadDigit('1'), 1);
  assert.strictEqual(I.squadDigit('7'), null);
  assert.strictEqual(I.badgeDigit(['4', '4', '4']), 4);
  assert.strictEqual(I.badgeDigit(['', '4', '4']), 4);
  assert.strictEqual(I.badgeDigit(['', '', '4']), null);
  assert.strictEqual(I.badgeDigit(['4', '1', '4']), null);
  const cap = I.capacityLines(['Troop Capacity', 'Hero Level 1,900', 'Hero Star Level 750', 'Hero Skill 345', 'Techs 100', 'Structure 140', 'Decorative Building 145', 'Hall of Honor 80']);
  assert.strictEqual(cap.sum, 3460);
  assert.strictEqual(cap.parts['hero star level'], 750);
  assert.strictEqual(I.capacityLines(['Hero Level 1,900']), null);
  const arms = Object.entries(combat.squad.arms).map(([id, a]) => ({id, tier: a[0], line: a[1], name: a[5]}));
  assert.deepStrictEqual(I.troopRow('Berserk Shooter 3¥460', arms), {arm: '107008', name: 'Berserk Shooter', line: 1, tier: 9});
  assert.strictEqual(I.troopRow('Clear Save', arms), null);
  assert.strictEqual(I.troopCount('Berserk Shooter 3¥460', '3460'), 3460);
  assert.strictEqual(I.troopCount('Berserk Shooter 3¥460', '38460'), null);
});

test('squad lineups come from badges, and only once all 5 heroes are named', () => {
  const row = (n, ids) => ids.map(h => ({badge: n, hero: h}));
  // Squad 4's fifth hero sits further down the list, after a hero in no squad (as on Shawn's screenshots).
  const grid = [...row(1, ['nyx', 'scarlett', 'alma', 'laura', 'amelia']), ...row(2, ['bella', 'selena', 'oliveira', 'katrina', 'sophia']), ...row(4, ['vivian', 'fiona', 'christina', 'miranda']), {badge: 0, hero: 'maria'}];
  // Squad 1's own screenshot: its ticked heroes don't read; squad 4's screenshot shows them.
  const own = {shot: 1, tab: 'heroes', squad: 1, power: 160036811, tiles: grid.map(t => t.badge === 1 ? {...t, hero: null, ticked: true} : t)};
  const other = {shot: 2, tab: 'heroes', squad: 4, power: 23507963, tiles: grid.map(t => t.badge === 4 ? {...t, hero: null, ticked: true} : t)};
  const soldier = {shot: 3, tab: 'soldier', squad: 1, power: 160036811, troops: {now: 3460, cap: 3460}, rows: [{arm: '107008', line: 1, tier: 9, count: 3460}]};
  const m = I.mergeSquadReads([own, other, soldier]), by = n => m.squads.find(s => s.n === n);
  assert.deepStrictEqual(by(1).lineup, ['nyx', 'scarlett', 'alma', 'laura', 'amelia']);
  assert.strictEqual(by(1).type, 'shooters');
  assert.strictEqual(by(1).tier, 9);
  assert.strictEqual(by(1).counted, true);
  assert.deepStrictEqual(m.flags, []);
  // Four named and nothing unread: never taken as a 4-hero squad; the rest are further down.
  assert.strictEqual(by(4).lineup, null);
  assert.deepStrictEqual(by(4).flags, [{type: 'squad-partial', found: 4}]);
  // A screenshot scrolled further down names the fifth, even with no badge 4 near the others.
  const lower = {shot: 4, tab: 'heroes', squad: 2, tiles: [{badge: 0, hero: 'maria'}, {badge: 3, hero: 'mia'}, {badge: 4, hero: 'violet'}]};
  const full = I.mergeSquadReads([own, other, lower]).squads.find(s => s.n === 4);
  assert.deepStrictEqual(full.lineup, ['vivian', 'fiona', 'christina', 'miranda', 'violet']);
  assert.deepStrictEqual(full.flags, []);
  // More tiles of a squad on one screenshot than were named: a face that didn't read may be the missing one.
  const blurred = grid.map(t => t.hero === 'miranda' ? {...t, hero: null} : t);
  assert.deepStrictEqual(I.mergeSquadReads([{shot: 1, tab: 'heroes', squad: 1, tiles: blurred}]).squads.find(s => s.n === 4).flags, [{type: 'squad-face', found: 3}]);
  // A badge that didn't read leaves short squads in doubt, never a full one.
  const unsure = grid.map((t, i) => i === 13 ? {...t, badge: null} : t), u = I.mergeSquadReads([{shot: 1, tab: 'heroes', squad: 1, tiles: unsure}]);
  assert.strictEqual(u.squads.find(s => s.n === 4).lineup, null);
  assert.strictEqual(u.squads.find(s => s.n === 4).flags[0].type, 'squad-face');
  assert.deepStrictEqual(u.squads.find(s => s.n === 1).lineup, ['nyx', 'scarlett', 'alma', 'laura', 'amelia']);
  // The same hero in two squads on two screenshots: neither lineup is taken.
  const moved = grid.map(t => t.hero === 'amelia' ? {...t, hero: 'bella'} : t.hero === 'bella' ? {...t, hero: 'amelia'} : t);
  const d = I.mergeSquadReads([{shot: 1, tab: 'heroes', tiles: grid}, {shot: 2, tab: 'heroes', tiles: moved}]);
  assert.strictEqual(d.squads.find(s => s.n === 1).lineup, null);
  assert.strictEqual(d.squads.find(s => s.n === 2).lineup, null);
  // Mixed troops: one line sets the type only; two lines set nothing.
  const mix = rows => I.mergeSquadReads([{shot: 1, tab: 'soldier', squad: 2, rows}]).squads[0];
  const a = mix([{arm: 'x', line: 1, tier: 9}, {arm: 'y', line: 1, tier: 8}]);
  assert.deepStrictEqual([a.type, a.tier, a.flags.map(f => f.type)], ['shooters', null, ['squad-mixed']]);
  const b = mix([{arm: 'x', line: 1, tier: 9}, {arm: 'y', line: 2, tier: 9}]);
  assert.deepStrictEqual([b.type, b.tier], [null, null]);
});

/* Vehicle screens. The reads below are OCR text in the shape the game's screens give (stray symbols
   included); the numbers come from the game tables, not from a player. */
const vehicleOpts = (() => {
  const special = ref.vehicle_modifications.nodes.filter(n => n.currency !== 'blueprint');
  const parts = ['tactical-radar', 'solar-cell', 'hubcap', 'nitro-booster', 'hybrid-armor', 'mounted-cannon']
    .map(id => ({id, name: id.replace(/(^|-)(\w)/g, (m, d, c) => (d ? ' ' : '') + c.toUpperCase()), ...extras.vehicle.modules.parts[id]}));
  return {forms: ['Cheetah Armored Vehicle', 'Hercules', 'Destroyer', 'Destroyer-EX'], levels: combat.vehicle.levels, maxLevel: ref.vehicle_levels.maxLevel,
    ranks: extras.vehicle.upgrade.ranks.map(r => r.name), parts, mods: extras.vehicle.modules, pool: extras.vehicle.upgrade.parts.pool, moduleStats: Core.moduleStats,
    nodes: special.map((n, i) => ({...n, ...(combat.vehicle.mods[i] || {}), name: n.name, node: n.node, max: n.maxLevel})).filter(n => n.v),
    phaseRewards: Core.phaseRewards, effectNames: combat.effectNames, all: ref.vehicle_modifications.nodes};
})();

test('vehicle Upgrade screen: level checked by its ATK/DEF pair, rank read in full', () => {
  const o = vehicleOpts, [a, d] = o.levels[120], [a2, d2] = o.levels[121];
  const main = ['Hercules', 'W 4,512,300', `€ ${a} ${a2}`, `NV, © ${d} ${d2}`, '[IVT85pmmmm'];
  assert.strictEqual(I.vehicleShotKind(main), 'upgrade');
  const r = I.readVehicleUpgrade(main, ['N= 7', '27%', 'Master', 'Modifier'], 'Lv.120', o);
  assert.deepStrictEqual([r.level, r.form, r.power, r.rank, r.flags], [120, 'Hercules', 4512300, o.ranks.indexOf('Master Modifier'), []]);
  // "Master Modifier" is the tail of "Grandmaster Modifier": each name reads as itself.
  assert.strictEqual(I.readVehicleUpgrade(main, ['Grandmaster', 'Modifier'], 'Lv.120', o).rank, o.ranks.indexOf('Grandmaster Modifier'));
  // A badge that disagrees with the pair is flagged; with no badge the pair alone names the level when only one fits.
  assert.deepStrictEqual(I.readVehicleUpgrade(main, ['Master Modifier'], '', o).level, 120);
  const bad = I.readVehicleUpgrade(main, ['Master Modifier'], 'Lv.125', o);
  assert.deepStrictEqual([bad.level, bad.flags.map(f => f.type)], [null, ['vehicle-level']]);
});

test('vehicle Modify screen: node found from its phase count, hero stat and phase rewards', () => {
  const o = vehicleOpts, n = o.nodes.find(x => x.node === 20031);
  const main = ['Apocalypse Messenger', 'Transform the Armored Tank [Hercules] into the', 'Missile Vehicle [Destroyer] to unlock skill',
    `All Heroes' DEF ${n.v[6][1]} =» ${n.v[7][1]}`, 'Vv Phase 3:Troop HP 0.4%', 'Vv Phase 5:Troop HP 0.4%', '8 Phase 8:Troop HP 0.4%', '8 Phase 10:Troop HP 4%'];
  assert.strictEqual(I.vehicleShotKind(main), 'modify');
  const r = I.readModify(main, {filled: 7, total: 10}, o);
  assert.deepStrictEqual([r.node, r.done, r.flags], [20031, 7, []]);
  // The bar and the hero line disagreeing finds no node.
  assert.deepStrictEqual(I.readModify(main, {filled: 5, total: 10}, o).flags.map(f => f.type), ['modify-none']);
  // Every node before it is full, the ones after are 0.
  const m = I.mergeVehicleReads([r], {...o, nodes: o.all});
  const before = o.all.filter(x => x.order < n.order), after = o.all.filter(x => x.order > n.order);
  assert.ok(before.every(x => m.values['m:' + x.node] === x.maxLevel) && after.every(x => m.values['m:' + x.node] === 0));
  assert.strictEqual(m.values['m:20031'], 7);
  // A full node may be one tapped back to, so the later nodes are left alone and flagged.
  const full = I.mergeVehicleReads([{...r, done: n.max}], {...o, nodes: o.all});
  assert.ok(after.every(x => !('m:' + x.node in full.values)));
  assert.deepStrictEqual(full.flags.map(f => f.type), ['modify-later']);
});

test('vehicle Modify bar: segments counted from pixels', () => {
  const W = 400, H = 400, data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) data.set([20, 20, 30, 255], i * 4);
  for (let s = 0; s < 10; s++) for (let y = 280; y < 290; y++) for (let x = 20 + s * 36; x < 20 + s * 36 + 33; x++) data.set(s < 7 ? [240, 150, 40, 255] : [130, 130, 130, 255], (y * W + x) * 4);
  assert.deepStrictEqual(I.modBar({width: W, height: H, data}), {filled: 7, total: 10});
});

test('vehicle module popup: named by its slot stat, level and EXP only when the model gives the power shown', () => {
  const o = vehicleOpts, need = o.pool[7], have = Math.floor(need * 0.4), m = Core.moduleStats(o.mods, 'def', 8, Math.floor(have / need * 100));
  const fmt = x => x.toLocaleString('en-US');
  const main = ['; 3 . k ~ nn 9 § Ww i ONS “Stats', `1@ actical Radar, ll ${fmt(m.power)}`, '18h 00%', `Troop DEF in Siege Attacks ${m.slot}%`, `Troop DEF ${m.main}%`, `Troop HP ${m.third}%`, `EXP ${fmt(have)}/${fmt(need)}`];
  assert.strictEqual(I.vehicleShotKind(main), 'module');
  const r = I.readModule(main, o);
  assert.deepStrictEqual([r.id, r.level, r.exp, r.power, r.flags], ['tactical-radar', 8, have, m.power, []]);
  // A power the model can't give is flagged, never fitted.
  const off = main.map(l => l.replace(fmt(m.power), fmt(m.power + 600)));
  assert.deepStrictEqual(I.readModule(off, o).flags.map(f => f.type), ['module-fit']);
  const merged = I.mergeVehicleReads([r], {...o, nodes: o.all});
  const i = o.parts.findIndex(p => p.id === 'tactical-radar');
  assert.deepStrictEqual([merged.values['part:' + i], merged.values['cfg:partexp:' + i]], [8, have]);
});

/* ---- Refugees ---- */
function refugeeList() {
  const W = 1054, H = 2576, data = new Uint8ClampedArray(W * H * 4);
  const fill = (x0, y0, w, h, [r, g, b]) => { for (let y = Math.round(y0); y < y0 + h; y++) for (let x = Math.round(x0); x < x0 + w; x++) { const i = (y * W + x) * 4; data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255; } };
  fill(0, 0, W, H, [219, 216, 209]);
  const cw = Math.round(0.214 * W), GOLD = [250, 200, 30], GREY = [140, 140, 140];
  // stars: 'g' gold, 'o' grey, 'h' grey with a little gold
  const card = (col, y0, strip, badge, stars) => {
    const x0 = Math.round([0.043, 0.275, 0.507, 0.74][col] * W);
    fill(x0, y0, cw, 1.5 * cw, [60, 60, 60]);
    fill(x0, y0 + 1.33 * cw, cw, 0.12 * cw, strip);
    if (badge) fill(x0 + 0.8 * cw, y0 + 0.02 * cw, 0.18 * cw, 0.16 * cw, [40, 40, 120]);
    [...stars].forEach((s, i) => {
      const cx = x0 + (0.168 + 0.177 * i) * cw, r = 0.07 * cw, y = y0 + 0.89 * cw, h = 0.13 * cw;
      fill(cx - r, y, 2 * r, h, s === 'g' ? GOLD : GREY);
      if (s === 'h') fill(cx - r, y, 2 * r, 0.03 * cw, GOLD);
    });
    return {x0, y0};
  };
  card(0, 260, [250, 205, 120], true, 'gggoo');
  card(1, 260, [220, 150, 250], false, 'ooooo');
  card(0, 260 + 1.6 * cw, [250, 205, 120], true, 'gghoo');
  return {width: W, height: H, data};
}

test('refugee list: cards, grade strip, house badge and whole or half stars', () => {
  const img = refugeeList(), cards = I.refugeeCards(img);
  assert.strictEqual(I.isRefugeeList(img), true);
  assert.deepStrictEqual(cards.map(c => c.col), [0, 1, 0]);
  const read = cards.map(c => I.refugeeCard(img, c));
  assert.deepStrictEqual(read.map(r => [r.grade, r.badge, r.stars]), [
    ['S', true, {full: 3, half: false}], ['A', false, {full: 0, half: false}], ['S', true, {full: 2, half: true}]]);
  assert.strictEqual(I.refugeeListWhole(img, cards), true);
});

test('refugee job: full name, or a clean first word that starts one job only', () => {
  const jobs = Object.entries(extras.refugees.roles).map(([id, r]) => ({id, name: r.job}));
  assert.strictEqual(I.refugeeJob('Stamina Trainer', jobs), 'training-ground');
  assert.strictEqual(I.refugeeJob('Stamina WE ext R', jobs), 'training-ground');
  assert.strictEqual(I.refugeeJob('Comm', jobs), null);
});

test('refugee popup: the bonus now -> next names one star and piece step', () => {
  const roles = extras.refugees.roles, tb = roles['military-center'].grades.S[0];
  const r = I.readRefugeePopup({name: 'Ada', job: 'Officer', stat: `${tb[15]} ${tb[16]}`, building: 'Lv.30 Military Center', grade: 'S'}, roles);
  assert.deepStrictEqual([r.building, r.code, r.level, r.flags], ['military-center', 29 + 15, 30, []]);
  // Diplomat's first line has one value; its second line carries the steps.
  const d = roles['alliance-center'].grades.A[1];
  assert.strictEqual(I.readRefugeePopup({name: 'Bo', job: 'Diplomat', stat: `${d[7]} ${d[8]}`, grade: 'A'}, roles).code, 3 + 7);
  assert.deepStrictEqual(I.readRefugeePopup({name: 'Cy', job: 'Officer', stat: '1 2', grade: 'S'}, roles).flags.map(f => f.type), ['ref-step']);
});

test('refugee merge: whole jobs set best first, half stars and short lists are flagged, popups give the step', () => {
  const roles = extras.refugees.roles, S = n => ({full: n, half: false});
  const c = (building, name, grade, stars) => ({building, name, grade, badge: true, stars});
  const reads = [
    {kind: 'list', shot: 0, whole: false, cards: [
      c('villa', 'A1', 'S', S(0)), c('villa', 'A2', 'A', S(1)), c('villa', 'A3', 'S', S(2)), c('villa', 'A4', 'B', null),
      c('military-center', 'Ada', 'S', S(3)), c('military-center', 'Eve', 'S', {full: 2, half: true}),
      c('residence', 'R1', 'S', S(0)), {name: 'Idle', grade: 'S', badge: false, stars: S(0)}]},
    {kind: 'popup', building: 'military-center', name: 'Ada', grade: 'S', code: 44}];
  const o = {copies: {villa: ['b:villa'], 'military-center': ['b:mc'], residence: ['b:res', 'b:res:2']}, slotKey: (k, i) => k + ':' + i};
  const m = I.mergeRefugeeReads(reads, roles, o);
  assert.deepStrictEqual(m.values, {'b:villa:0': 39, 'b:villa:1': 29, 'b:villa:2': 8, 'b:villa:3': 2});
  assert.deepStrictEqual(m.flags.map(f => f.type).sort(), ['ref-half', 'ref-part']);
  // Seen whole on one screenshot, a short list is the whole job.
  const whole = I.mergeRefugeeReads([{...reads[0], whole: true}], roles, o);
  assert.deepStrictEqual(Object.keys(whole.values).filter(k => k.startsWith('b:res')), ['b:res:0', 'b:res:1', 'b:res:2', 'b:res:3', 'b:res:2:0', 'b:res:2:1', 'b:res:2:2', 'b:res:2:3']);
});

test('hero gear tiles: a level label read with a doubled V still counts', () => {
  const W = 1054, H = 2576, at = (t, x, y) => ({t, b: [x, y, x + 100, y + 29]});
  const g = I.heroGear([at('Lv.60', 71, 595), at('LVv.60', 917, 596), at('Lv:60', 71, 1157), at('Lv.60', 917, 1150)], W, H, Infinity);
  assert.deepStrictEqual(g.map(x => x && x.level), [60, 60, 60, 60]);
});

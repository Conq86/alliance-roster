/* Optional screenshot import for the planner.
   Reads the in-game Building List and the Tactical Plugin Stats popup from screenshots the player picks.
   Everything here is pure: images are plain {width, height, data} RGBA objects, nothing leaves the device,
   and every value comes back with a flag when it can't be read exactly, so the player reviews before saving. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.POWPlannerImport = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const GW = 12, GH = 18;           // digit glyph size used by the templates
  const LEVEL_BAND = [0.615, 0.775]; // "Lv.NN" sits in this slice of a tile's height
  const NAME_BAND = [0.78, 0.975];   // building name sits under it

  const gray = (d, i) => (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
  // The Building List panel's background, sampled from the game (about 197,192,188).
  function isPanel(d, i) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    return Math.abs(r - g - 5) < 8 && Math.abs(g - b - 4) < 8 && r > 175 && r < 215;
  }
  function runs(flags, minLen) {
    const out = []; let s = -1;
    for (let i = 0; i <= flags.length; i++) {
      const f = i < flags.length && flags[i];
      if (f && s < 0) s = i;
      if (!f && s >= 0) { if (i - s >= minLen) out.push([s, i]); s = -1; }
    }
    return out;
  }

  /* Finds the tile grid. Columns are the stretches across the list that aren't panel background;
     row slots are found the same way down the page. A slot cut off by the panel's top or bottom
     edge is kept as a partial row: it can't always be read, but it still lines up scrolled shots. */
  function findGrid(img) {
    const {width: w, height: h, data: d} = img;
    const y0 = Math.floor(h * 0.10), y1 = Math.floor(h * 0.93);
    const colPanel = [];
    for (let x = 0; x < w; x++) {
      let n = 0, k = 0;
      for (let y = y0; y < y1; y += 4) { k++; if (isPanel(d, (y * w + x) * 4)) n++; }
      colPanel.push(n / k > 0.6);
    }
    const cols = runs(colPanel.map(f => !f), Math.floor(w * 0.12));
    if (cols.length < 2) return {cols: [], slots: [], tileH: 0};
    const xs = [];
    for (const [a, b] of cols) for (let x = a + 5; x < b - 5; x += 4) xs.push(x);
    const rowPanel = [];
    for (let y = 0; y < h; y++) {
      let n = 0;
      for (const x of xs) if (isPanel(d, (y * w + x) * 4)) n++;
      rowPanel.push(n / xs.length > 0.8);
    }
    const tw = cols[0][1] - cols[0][0];
    // Runs touching the image's top or bottom edge are the header and the footer, not the list.
    const all = runs(rowPanel.map(f => !f), 20).filter(([a, b]) => a > 2 && b < h - 3);
    const full = all.filter(([a, b]) => b - a >= tw * 1.4 && b - a <= tw * 1.8);
    if (!full.length) return {cols, slots: [], tileH: 0};
    const hs = full.map(([a, b]) => b - a).sort((a, b) => a - b), tileH = hs[hs.length >> 1];
    const gap = tw * 0.15, slots = [];
    const first = full[0], last = full[full.length - 1];
    const top = all.filter(([a, b]) => b <= first[0] && first[0] - b < gap && b - a < tileH * 0.95).pop();
    if (top) slots.push({y0: top[1] - tileH, y1: top[1], va: top[0], vb: top[1], full: false});
    for (const [a, b] of full) slots.push({y0: a, y1: a + tileH, va: a, vb: b, full: true});
    const bot = all.find(([a, b]) => a >= last[1] && a - last[1] < gap && b - a < tileH * 0.95);
    if (bot) slots.push({y0: bot[0], y1: bot[0] + tileH, va: bot[0], vb: bot[1], full: false});
    return {cols, slots, tileH};
  }
  /* The tiles of one slot that can be read: the level and name strips must both be on screen. */
  function slotTiles(img, grid, slot) {
    const H = grid.tileH;
    if (!slot.full && !(slot.va <= slot.y0 + H * LEVEL_BAND[0] && slot.vb >= slot.y0 + H * NAME_BAND[1])) return null;
    const {width: w, data: d} = img, out = [];
    grid.cols.forEach(([xa, xb], c) => {
      let n = 0, k = 0;
      for (let y = Math.max(slot.va, slot.y0 + Math.round(H * 0.6)); y < Math.min(slot.vb, slot.y1); y += 6) for (let x = xa; x < xb; x += 6) { k++; if (isPanel(d, (y * w + x) * 4)) n++; }
      if (k && n / k < 0.5) out.push({col: c, x0: xa, x1: xb, y0: slot.y0, y1: slot.y1});
    });
    return out;
  }

  /* A grey copy of a shot, kept for lining shots up after the full pixels are let go. */
  function grayOf(img) {
    const g = new Uint8Array(img.width * img.height);
    for (let i = 0; i < g.length; i++) g[i] = gray(img.data, i * 4);
    return {width: img.width, height: img.height, g};
  }
  // How different two row slots look where both are on screen, allowing a few pixels of slack.
  function slotDiff(A, ga, sa, B, gb, sb) {
    const from = Math.max(sa.va - sa.y0, sb.va - sb.y0) + 4, to = Math.min(sa.vb - sa.y0, sb.vb - sb.y0) - 4;
    if (to - from < 40) return null;
    let best = Infinity;
    for (let shift = -4; shift <= 4; shift++) {
      let s = 0, n = 0;
      for (let dy = Math.max(from, from - shift); dy < Math.min(to, to - shift); dy += 2) {
        const ra = (sa.y0 + dy) * ga.width, rb = (sb.y0 + dy + shift) * gb.width;
        for (const [x0, x1] of A.cols) for (let x = x0 + 4; x < x1 - 4; x += 3) { s += Math.abs(ga.g[ra + x] - gb.g[rb + x]); n++; }
      }
      if (n) best = Math.min(best, s / n);
    }
    return best;
  }
  /* Where shot B starts inside shot A, in A's slots. Every slot the two share must look the same.
     Returns the offset, or null when none fits, or 'ambiguous' when more than one does. */
  const SAME_ROW = 8;
  function alignShots(A, ga, B, gb) {
    const fits = [];
    for (let k = 0; k < A.slots.length; k++) {
      let worst = 0, pairs = 0;
      for (let j = 0; j < B.slots.length && k + j < A.slots.length; j++) {
        const v = slotDiff(A, ga, A.slots[k + j], B, gb, B.slots[j]);
        if (v === null) continue;
        pairs++; worst = Math.max(worst, v);
        if (worst >= SAME_ROW) break;
      }
      if (pairs && worst < SAME_ROW) fits.push(k);
    }
    return fits.length === 1 ? fits[0] : fits.length ? 'ambiguous' : null;
  }

  /* Which tab the shot shows: the selected tab is drawn light, the other one dark. */
  function whichTab(img, gridTop) {
    const {width: w, data: d} = img;
    const top = gridTop || Math.floor(img.height * 0.25);
    let left = 0, right = 0;
    const avg = (y, a, b) => { let s = 0, k = 0; for (let x = Math.floor(w * a); x < w * b; x += 3) { s += gray(d, (y * w + x) * 4); k++; } return s / k; };
    for (let y = 0; y < top; y += 2) {
      const L = avg(y, 0.05, 0.45), R = avg(y, 0.55, 0.95);
      if (Math.max(L, R) > 195 && Math.abs(L - R) > 25) { if (L > R) left++; else right++; }
    }
    if (left > 3 * right && left >= 5) return 'shelter';
    if (right > 3 * left && right >= 5) return 'military';
    return '';
  }

  function band(img, t, frac, inset) {
    const H = t.y1 - t.y0;
    return {x0: t.x0 + inset, x1: t.x1 - inset, y0: t.y0 + Math.round(H * frac[0]), y1: t.y0 + Math.round(H * frac[1])};
  }
  function mask(img, r, test) {
    const w = r.x1 - r.x0, h = r.y1 - r.y0, m = new Uint8Array(w * h), d = img.data, W = img.width;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] = test(gray(d, ((r.y0 + y) * W + r.x0 + x) * 4)) ? 1 : 0;
    return {w, h, m};
  }

  /* Letters and digits as connected blobs, left to right. The dot and specks are dropped by size,
     and blobs that overlap left to right are joined so a broken glyph stays one glyph. */
  function glyphs(mk) {
    const {w, h, m} = mk, seen = new Uint8Array(w * h), comps = [];
    for (let i = 0; i < w * h; i++) {
      if (!m[i] || seen[i]) continue;
      const st = [i], pts = []; seen[i] = 1;
      while (st.length) {
        const p = st.pop(); pts.push(p);
        const px = p % w, py = (p - px) / w;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const x = px + dx, y = py + dy;
          if (x < 0 || y < 0 || x >= w || y >= h) continue;
          const q = y * w + x;
          if (m[q] && !seen[q]) { seen[q] = 1; st.push(q); }
        }
      }
      let x0 = w, x1 = 0, y0 = h, y1 = 0;
      for (const p of pts) { const x = p % w, y = (p - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (pts.length > 8) comps.push({x0, x1, y0, y1, pts});
    }
    if (!comps.length) return [];
    const H = Math.max(...comps.map(c => c.y1 - c.y0));
    const big = comps.filter(c => c.y1 - c.y0 > H * 0.6).sort((a, b) => a.x0 - b.x0), out = [];
    for (const c of big) {
      const p = out[out.length - 1];
      if (p && c.x0 <= p.x1) { p.x0 = Math.min(p.x0, c.x0); p.x1 = Math.max(p.x1, c.x1); p.y0 = Math.min(p.y0, c.y0); p.y1 = Math.max(p.y1, c.y1); p.pts = p.pts.concat(c.pts); }
      else out.push(c);
    }
    return out.map(c => ({x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, vec: vector(c, w)}));
  }
  // A glyph squeezed into a GW x GH box by area averaging, values 0..1.
  function vector(c, w) {
    const gw = c.x1 - c.x0 + 1, gh = c.y1 - c.y0 + 1, g = new Float32Array(gw * gh), v = new Array(GW * GH).fill(0);
    for (const p of c.pts) { const x = p % w, y = (p - x) / w; g[(y - c.y0) * gw + x - c.x0] = 1; }
    for (let Y = 0; Y < GH; Y++) for (let X = 0; X < GW; X++) {
      const xa = X * gw / GW, xb = (X + 1) * gw / GW, ya = Y * gh / GH, yb = (Y + 1) * gh / GH;
      let s = 0, a = 0;
      for (let y = Math.floor(ya); y < Math.ceil(yb); y++) for (let x = Math.floor(xa); x < Math.ceil(xb); x++) {
        const wx = Math.min(x + 1, xb) - Math.max(x, xa), wy = Math.min(y + 1, yb) - Math.max(y, ya);
        if (wx > 0 && wy > 0) { s += g[y * gw + x] * wx * wy; a += wx * wy; }
      }
      v[Y * GW + X] = a ? s / a : 0;
    }
    return v;
  }

  /* Digit templates travel as one string per sample: a label then GW*GH characters 0-9. */
  function loadTemplates(json) {
    return json.samples.map(s => ({digit: +s[0], vec: Array.from(s.slice(1), ch => +ch / 9)}));
  }
  function encodeTemplate(digit, vec) { return digit + vec.map(v => Math.round(v * 9)).join(''); }
  function classifyDigit(vec, templates) {
    const best = {};
    for (const t of templates) {
      let s = 0;
      for (let i = 0; i < vec.length; i++) { const e = vec[i] - t.vec[i]; s += e * e; }
      if (!(t.digit in best) || s < best[t.digit]) best[t.digit] = s;
    }
    const ranked = Object.entries(best).sort((a, b) => a[1] - b[1]);
    if (!ranked.length) return {digit: null, margin: 0};
    const [d1, s1] = ranked[0], s2 = ranked[1] ? ranked[1][1] : Infinity;
    return {digit: +d1, margin: s2 / Math.max(s1, 1e-6), dist: s1};
  }

  /* Reads one tile's level. "Lv.NN" is two letter glyphs then one or two digits; "Max Level" is
     eight letter glyphs. Anything else (a tile mid-upgrade shows a timer) is left for the player. */
  const MIN_MARGIN = 1.6;
  function readLevel(img, tile, templates) {
    const r = band(img, tile, LEVEL_BAND, 0), gl = glyphs(mask(img, r, v => v >= 236));
    if (gl.length >= 6) return {max: true};
    if (gl.length === 3 || gl.length === 4) {
      const ds = gl.slice(2).map(g => classifyDigit(g.vec, templates));
      const level = +ds.map(d => d.digit).join('');
      const margin = Math.min(...ds.map(d => d.margin));
      return {level, margin, sure: margin >= MIN_MARGIN && level > 0};
    }
    return {unread: true};
  }
  function levelGlyphs(img, tile) { return glyphs(mask(img, band(img, tile, LEVEL_BAND, 0), v => v >= 236)); }

  /* A strip of a tile, text made black on white and scaled up 3x with a margin, for the OCR step:
     the name (dark text) or the level (white text). */
  function stripImage(img, r, test) {
    const mk = mask(img, r, test), S = 3, P = 20;
    const w = mk.w * S + 2 * P, h = mk.h * S + 2 * P, data = new Uint8ClampedArray(w * h * 4).fill(255);
    for (let y = 0; y < mk.h * S; y++) for (let x = 0; x < mk.w * S; x++) {
      if (mk.m[Math.floor(y / S) * mk.w + Math.floor(x / S)]) { const i = ((y + P) * w + x + P) * 4; data[i] = data[i + 1] = data[i + 2] = 0; }
    }
    return {width: w, height: h, data};
  }
  const nameImage = (img, tile) => stripImage(img, band(img, tile, NAME_BAND, 4), v => v < 110);
  const levelImage = (img, tile) => stripImage(img, band(img, tile, LEVEL_BAND, 0), v => v >= 236);
  /* The plugin popup's two kinds of text as black on white: white outlined text (name, power) and
     green text (stat values). */
  function popupMasks(img) {
    const n = img.width * img.height, d = img.data, blank = () => new Uint8ClampedArray(n * 4).fill(255);
    const white = blank(), green = blank(), dark = blank();
    for (let i = 0; i < n; i++) {
      const j = i * 4, r = d[j], g = d[j + 1], b = d[j + 2];
      if (gray(d, j) >= 236) white[j] = white[j + 1] = white[j + 2] = 0;
      if (g > 140 && g - r > 40 && g - b > 40) green[j] = green[j + 1] = green[j + 2] = 0;
      // Dark grey print on the light card: the Star-Up popup's labels, title and skill text.
      if ((r + g + b) / 3 < 110 && Math.max(r, g, b) - Math.min(r, g, b) < 40) dark[j] = dark[j + 1] = dark[j + 2] = 0;
    }
    const at = data => ({width: img.width, height: img.height, data});
    return {white: at(white), green: at(green), dark: at(dark)};
  }

  /* Names as the game prints them, mapped to planner keys. Formation tiles on the Military tab carry
     their numeral, so each goes to its own copy. */
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'];
  function buildingNames(buildings) {
    const title = s => s.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    const out = [];
    for (const b of buildings) {
      const shown = {'lab-no-2': 'Lab No.2', 'city-walls': 'City Walls'}[b.id] || title(b.id);
      if (b.id === 'formation') ROMAN.slice(0, 4).forEach((n, i) => out.push({id: b.id, copy: i + 1, name: `Formation ${n}`, max: b.maxLevel}));
      out.push({id: b.id, name: shown, max: b.maxLevel});
    }
    return out;
  }
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  function lev(a, b) {
    const m = a.length, n = b.length, d = Array.from({length: m + 1}, (_, i) => [i]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
  }
  /* Fuzzy match of what the OCR read to a known name. Text is compared with spaces taken out, and
     a read that is only the end of a long name (the game cuts "Headquarters" at the tile edge) still
     counts when it is long enough to be unique. Returns null rather than a guess when two names are close. */
  function matchName(text, names) {
    // OCR reads the formation numerals as any of I, l, | or 1, so they are read here on their own.
    const f = String(text || '').match(/^\s*format[il1|][o0]n\s*([IVl|1!i]+)\s*$/i);
    if (f) {
      const n = ROMAN.indexOf(f[1].replace(/[l|1!i]/g, 'I').toUpperCase()) + 1;
      const hit = names.find(x => x.id === 'formation' && x.copy === n);
      if (hit) return {...hit, score: 1};
    }
    const t = norm(text).replace(/ /g, '');
    if (t.length < 3) return null;
    const scored = names.map(n => {
      const k = norm(n.name).replace(/ /g, '');
      let s = lev(t, k) / Math.max(k.length, t.length);
      if (t.length >= 6 && k.length > t.length) s = Math.min(s, lev(t, k.slice(-t.length)) / t.length + 0.1, lev(t, k.slice(0, t.length)) / t.length + 0.1);
      return {n, s};
    }).sort((a, b) => a.s - b.s);
    const best = scored[0], next = scored.find(x => x.n.id !== best.n.id);
    if (best.s > 0.34) return null;
    if (next && next.s - best.s < 0.12) return null;
    // A formation whose numeral didn't read cleanly above is not given a copy by guesswork.
    const hit = best.n.copy ? names.find(x => x.id === best.n.id && !x.copy) : best.n;
    return {...hit, score: +(1 - best.s).toFixed(2)};
  }

  /* Joins the shots of one tab into one list. Shots are placed by matching pixels, not by what was
     read, so a misread can't move a page. Where two shots show the same row, both reads must agree.
     Each shot is {name, tab, grid, gray, slots: [tiles or null]} with tiles {col, key, id, copy, level, max, sure, unread}. */
  const sameRead = (a, b) => a.key === b.key && a.copy === b.copy && a.level === b.level && !!a.max === !!b.max && !!a.unread === !!b.unread;
  function joinShots(shots) {
    const flags = [], groups = {};
    for (const s of shots) (groups[s.tab || ''] = groups[s.tab || ''] || []).push(s);
    if (groups['']) for (const s of groups['']) flags.push({type: 'tab', shot: s.name});
    const lists = {};
    for (const [tab, list] of Object.entries(groups)) {
      const n = list.length, edges = [];
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const k = alignShots(list[i].grid, list[i].gray, list[j].grid, list[j].gray);
        if (k === 'ambiguous') flags.push({type: 'align', shot: list[j].name});
        else if (k !== null) edges.push([i, j, k]);
      }
      // Place shots on one row axis, starting from shots nothing sits above.
      const at = Array(n).fill(null), comp = Array(n).fill(-1);
      const roots = list.map((_, i) => i).filter(i => !edges.some(e => e[1] === i));
      let c = 0;
      for (const r of roots.concat(list.map((_, i) => i))) {
        if (at[r] !== null) continue;
        at[r] = c * 10000; comp[r] = c;
        const queue = [r];
        while (queue.length) {
          const i = queue.shift();
          for (const [a, b, k] of edges) {
            if (a === i && at[b] === null) { at[b] = at[i] + k; comp[b] = c; queue.push(b); }
            else if (b === i && at[a] === null) { at[a] = at[i] - k; comp[a] = c; queue.push(a); }
            else if (a === i && at[b] !== at[i] + k) flags.push({type: 'align', shot: list[b].name});
          }
        }
        c++;
      }
      // Gather every read of every row; full-row reads first.
      const rows = new Map();
      list.forEach((s, i) => s.slots.forEach((tiles, j) => {
        if (!tiles) return;
        const g = at[i] + j;
        if (!rows.has(g)) rows.set(g, {comp: comp[i], reads: []});
        rows.get(g).reads.push({shot: s.name, full: s.grid.slots[j].full, tiles});
      }));
      const comps = [];
      for (const [g, row] of [...rows.entries()].sort((x, y) => x[0] - y[0])) {
        row.reads.sort((x, y) => (y.full ? 1 : 0) - (x.full ? 1 : 0));
        const use = row.reads[0];
        for (const other of row.reads.slice(1)) {
          const same = other.tiles.length === use.tiles.length && other.tiles.every((t, i) => sameRead(t, use.tiles[i]));
          if (same) continue;
          flags.push({type: 'disagree', shot: other.shot, with: use.shot, row: g});
          // Neither read is taken on trust: the tiles that differ go to the player to check.
          use.tiles = use.tiles.map((t, i) => other.tiles.length === use.tiles.length && sameRead(t, other.tiles[i]) ? t : {...t, conflict: true});
        }
        (comps[row.comp] = comps[row.comp] || []).push(...use.tiles.map(t => ({...t, shot: use.shot, row: g})));
      }
      // The list runs from low levels to high, so pieces that don't join are put in that order and flagged.
      const firstLevel = ts => { for (const t of ts) if (t.level) return t.level; return 99; };
      const pieces = joinByReads(comps.filter(Boolean).sort((x, y) => firstLevel(x) - firstLevel(y)));
      if (pieces.length > 1) flags.push({type: 'gap', tab, pieces: pieces.length});
      lists[tab] = [].concat(...pieces);
    }
    return {lists, flags};
  }

  /* Pieces the pixels couldn't place (a screenshot scaled or cropped differently) are joined where
     the end of one shows exactly the same rows as the start of the next: same buildings, same
     levels, in the same places. At least three tiles must match, so one common row can't join two
     unrelated pages. */
  function joinByReads(pieces) {
    const rowsOf = ts => { const m = new Map(); for (const t of ts) (m.get(t.row) || m.set(t.row, []).get(t.row)).push(t); return [...m.values()]; };
    const sameRow = (a, b) => a.length === b.length && a.every((t, i) => sameRead(t, b[i]) && t.col === b[i].col);
    const out = [];
    for (const p of pieces) {
      const prev = out[out.length - 1];
      if (prev) {
        const A = rowsOf(prev), B = rowsOf(p);
        let k = 0;
        for (let n = Math.min(A.length, B.length); n >= 1; n--) {
          const a = A.slice(-n), b = B.slice(0, n);
          if (a.every((r, i) => sameRow(r, b[i])) && a.reduce((s, r) => s + r.length, 0) >= 3) { k = n; break; }
        }
        if (k) { out[out.length - 1] = prev.concat([].concat(...B.slice(k))); continue; }
      }
      out.push(p);
    }
    return out;
  }

  /* Turns the joined tiles into planner values. Copies of one building carry no number in the game,
     so a copy that already holds one of the levels read keeps it, and the rest fill the remaining
     copies lowest level first. Every copy at a level gives the same power, so this changes nothing
     the planner adds up; it only keeps the review free of swaps that aren't real changes.
     Formation tiles carry their numeral and go to their own copy. */
  const copyKey = (id, c) => c > 1 ? `b:${id}:${c}` : `b:${id}`;
  function assign(tiles, buildings, copies, current) {
    const byId = {}, out = {}, from = {}, flags = [], read = current || (() => 0);
    const info = Object.fromEntries(buildings.map(b => [b.id, b]));
    for (const t of tiles) {
      if (!t.id || !info[t.id]) { flags.push({type: 'name', tile: t}); continue; }
      if (t.unread) { flags.push({type: 'level', tile: t}); continue; }
      const b = info[t.id], level = t.max ? b.maxLevel : t.level;
      if (!t.max && (!(level >= 1) || level > b.maxLevel)) { flags.push({type: 'range', tile: t}); continue; }
      if ((!t.max && !t.sure) || t.conflict) flags.push({type: 'unsure', tile: t});
      (byId[t.id] = byId[t.id] || []).push({level, copy: t.copy, tile: t});
    }
    for (const [id, list] of Object.entries(byId)) {
      const count = copies[id] || 1;
      const numbered = list.filter(x => x.copy && x.copy <= count), plain = list.filter(x => !x.copy || x.copy > count);
      // A one-of building seen more than once is the same building on two overlapping screenshots.
      // It is taken when every sighting shows the same level; otherwise the levels go to the player.
      if (count === 1 && list.length > 1) {
        const levels = [...new Set(list.map(x => x.level))];
        if (levels.length > 1 || list.some(x => x.tile.conflict)) { flags.push({type: 'differ', id, levels: levels.sort((a, b) => a - b)}); continue; }
        list.splice(1);
      }
      if (list.length > count) { flags.push({type: 'copies', id, found: list.length, count}); continue; }
      const free = new Set(Array.from({length: count}, (_, i) => i + 1));
      for (const x of numbered) { out[copyKey(id, x.copy)] = x.level; from[copyKey(id, x.copy)] = x.tile; free.delete(x.copy); }
      const left = plain.slice().sort((a, b) => a.level - b.level);
      for (const c of [...free]) {
        const i = left.findIndex(x => x.level === (+read(copyKey(id, c)) || 0));
        if (i >= 0) { out[copyKey(id, c)] = left[i].level; from[copyKey(id, c)] = left[i].tile; left.splice(i, 1); free.delete(c); }
      }
      for (const c of [...free].sort((a, b) => a - b)) { if (!left.length) break; const x = left.shift(); out[copyKey(id, c)] = x.level; from[copyKey(id, c)] = x.tile; }
    }
    return {values: out, tiles: from, flags};
  }

  /* The game sorts each tab by level, low to high, with Max Level tiles last. A read that breaks
     that order is wrong somewhere, so it is flagged. */
  function orderFlags(tiles) {
    const flags = [];
    let last = 0;
    for (const t of tiles) {
      const lv = t.max ? 99 : t.level;
      if (!lv) continue;
      if (lv < last) flags.push({type: 'order', tile: t});
      last = Math.max(last, lv);
    }
    return flags;
  }

  /* ---------- Tactical plugins ----------
     The Tactical Plugin Stats popup shows the plugin's name with its tier and faction, its power and
     its stat lines. It doesn't show the formation, so the player picks that in the import. The slot
     comes from the plugin itself (EM Shield is always slot 1, and so on). Within one plugin every
     star and grade has a different power, so name plus power give its level exactly; the stat lines,
     when they read, have to agree too. */
  const NUMERALS = {'Ⅰ': 1, 'Ⅱ': 2, 'Ⅲ': 3, 'Ⅳ': 4, 'Ⅴ': 5};
  // "Ultra Electro Pulse Ⅳ - Wings of Dawn" -> {base: "ultra electro pulse", tier: 4, faction: "wings of dawn"}
  function pluginParts(name) {
    const s = String(name || '').replace(/\s*[-–—~]\s*/g, ' - ');
    const m = s.match(/^(.*?)\s*([ⅠⅡⅢⅣⅤ]|[IVl|1]+)\s+-\s+(.+)$/);
    if (!m) return null;
    const tier = NUMERALS[m[2]] || ROMAN.indexOf(m[2].replace(/[l|1]/g, 'I').toUpperCase()) + 1;
    if (!tier) return null;
    return {base: norm(m[1]), tier, faction: norm(m[3])};
  }
  /* Finds the plugin by name, tier and faction. Only an exact hit on all three counts. */
  function matchPlugin(text, chips) {
    const p = pluginParts(text);
    if (!p) return null;
    const hits = chips.map((c, i) => ({c, i, q: pluginParts(c.name)})).filter(x => x.q && x.q.tier === p.tier && x.q.base === p.base && x.q.faction === p.faction);
    return hits.length === 1 ? hits[0] : null;
  }
  /* Every upgrade step that gives this exact power. */
  function pluginLevels(chip, power, powerAt) {
    const out = [];
    chip.lv.forEach((sg, i) => { if (powerAt(chip, sg[0], sg[1], i) === power) out.push(i); });
    return out;
  }
  const num = t => { const m = String(t).replace(/[oO]/g, '0').match(/[0-9][0-9.,]*/); return m ? m[0] : null; };
  /* Reads one popup from its OCR lines: white text (name, power) and green text (stat values).
     Returns the plugin, its slot and level, or a reason it can't be taken. */
  function readPlugin(lines, chips, powerAt) {
    const white = lines.white || [], green = lines.green || [];
    let hit = null;
    for (const t of white) { hit = matchPlugin(t, chips); if (hit) break; }
    if (!hit) return {flag: 'name'};
    const powers = white.map(t => t.trim()).filter(t => /^[^A-Za-z]*\d{1,3}([,.\s]\d{3})+[^A-Za-z]*$/.test(t)).map(t => +num(t).replace(/[,.\s]/g, ''));
    const fits = [...new Set(powers)].map(p => ({p, idx: pluginLevels(hit.c, p, powerAt)})).filter(x => x.idx.length);
    if (!fits.length) return {flag: 'power', chip: hit.i, read: powers};
    if (fits.length > 1 || fits[0].idx.length > 1) return {flag: 'power', chip: hit.i, read: powers};
    const level = fits[0].idx[0], power = fits[0].p;
    // The stat lines, where they read, must be the values the data gives at that level.
    const want = Object.values(hit.c.fx || {}).map(v => +v[Math.min(level, v.length - 1)]).sort((a, b) => a - b);
    const got = green.map(num).filter(Boolean).map(x => +x.replace(/,/g, '')).sort((a, b) => a - b);
    let checked = false;
    if (got.length === want.length) {
      if (got.some((v, i) => Math.abs(v - want[i]) > 1e-6)) return {flag: 'stats', chip: hit.i, level, power, read: got, want};
      checked = true;
    }
    const [star, grade] = hit.c.lv[level];
    return {chip: hit.i, slot: hit.c.slot - 1, level, star, grade, power, checked};
  }
  /* ---------- Tactical Plugin Star-Up popup ----------
     The popup players reach first. It names no plugin, so the plugin is found from what it does show:
     - the stat labels ("Wings of Dawn Heroes' ATK", "Troop ATK"), which give the faction and, for Ultra
       plugins, which of the four it is;
     - the power now and after the next star-up, and every stat value now (white) and next (green);
     - the skill sentence, the only thing that tells an EM Shield from a Fire Amplifier (and an
       Electro Pulse from a Capacitor Armor) below Ultra, since those pairs share labels and numbers.
     It is taken only when exactly one plugin and one star and grade fit all of it. Two upgrade steps of
     different tiers can show the same power and values now (Ⅱ at 2★ 5/8 and Ⅲ at 1★ 0/8 both show
     85,200), but never the same next step too, so the right-hand side settles those.
     Lines come with their boxes: {t: text, b: [x0, y0, x1, y1]}. */
  const SKILLS = [[1, /less damage|grants a shield/], [2, /counterattack damage/], [3, /skill damage increase|enemy heroes skill damage/], [4, /damage reduction/]];
  function skillSlots(text) {
    const t = norm(text);
    return SKILLS.filter(([, re]) => re.test(t)).map(([slot]) => slot);
  }
  function isStarUp(dark) { return (dark || []).some(l => /star\s*-?\s*up\s*progress|tactical plugin star/i.test(l.t)); }
  const midY = l => (l.b[1] + l.b[3]) / 2, midX = l => (l.b[0] + l.b[2]) / 2;
  /* A stat value as printed: "+932", "+15.25%". */
  function statValue(t) {
    const m = String(t).replace(/[oO]/g, '0').replace(/,(?=\d)/g, '.').match(/\+?\s*(\d+(?:\.\d+)?)\s*%?/);
    return m ? +m[1] : null;
  }
  /* A power as printed, digits only. The power icon left of the number sometimes reads as a leading
     "1", so a reading that starts with one also offers the number without it; the values and the next
     step then have to agree, so the wrong one can't fit. */
  function powerReads(t) {
    const runs = String(t).replace(/[oO]/g, '0').match(/\d+/g) || [];
    const main = runs.filter(r => r.length >= 4).pop();
    if (!main || main.length > 8) return [];
    const out = [+main];
    if (main[0] === '1' && main.length >= 5) out.push(+main.slice(1));
    return out;
  }
  function readStarUp(ocr, chips, powerAt, effectNames) {
    const W = ocr.width, dark = ocr.dark || [], white = ocr.white || [], green = ocr.green || [];
    const title = dark.find(l => /tactical plugin star/i.test(l.t)), progress = dark.find(l => /star\s*-?\s*up\s*progress/i.test(l.t));
    const skillHead = dark.find(l => /tactical plugin skill/i.test(l.t));
    if (!progress) return {flag: 'starup'};
    const top = title ? title.b[3] : 0, mid = progress.b[1], bottom = skillHead ? skillHead.b[1] : Infinity;
    // Stat rows: labels between the progress bar and the skill heading, matched to effect names exactly.
    // Several effect ids share a name ("Troop ATK"), so rows are matched to a plugin's effects by name.
    const nameOf = id => norm((effectNames || {})[id]?.[0]);
    const known = new Set(Object.keys(effectNames || {}).map(nameOf));
    const rows = dark.filter(l => midY(l) > progress.b[3] && midY(l) < bottom && known.has(norm(l.t)))
      .map(l => {
        const h = l.b[3] - l.b[1], same = x => Math.abs(midY(x) - midY(l)) < h;
        const now = white.filter(x => same(x) && midX(x) > l.b[2] && midX(x) < W * 0.7).map(x => statValue(x.t)).filter(v => v != null);
        const next = green.filter(x => same(x) && midX(x) > W * 0.65).map(x => statValue(x.t)).filter(v => v != null);
        return {name: norm(l.t), now: now.length === 1 ? now[0] : null, next: next.length === 1 ? next[0] : null};
      });
    if (!rows.length) return {flag: 'label'};
    const names = rows.map(r => r.name).sort().join('|');
    if (new Set(rows.map(r => r.name)).size !== rows.length) return {flag: 'label'};
    // Powers: the number under each plugin icon, now on the left and next on the right.
    const nums = white.filter(l => midY(l) > top && midY(l) < mid && !/[a-z]{2}/i.test(l.t)).map(l => ({l, p: powerReads(l.t)})).filter(x => x.p.length);
    const nowP = nums.filter(x => midX(x.l) < W / 2), nextP = nums.filter(x => midX(x.l) > W / 2);
    if (nowP.length !== 1 || nextP.length > 1) return {flag: 'power', read: nums.map(x => x.l.t)};
    const powNow = nowP[0].p, powNext = nextP.length ? nextP[0].p : null;
    const fxOf = (c, name) => c.fx[Object.keys(c.fx).find(id => nameOf(id) === name)];
    const valueAt = (c, name, i) => { const v = fxOf(c, name); return +v[Math.min(i, v.length - 1)]; };
    const same = (a, b) => Math.abs(a - b) < 1e-6;
    let fits = [];
    chips.forEach((c, ci) => {
      if (Object.keys(c.fx || {}).map(nameOf).sort().join('|') !== names) return;
      c.lv.forEach((sg, i) => {
        if (!powNow.includes(powerAt(c, sg[0], sg[1], i))) return;
        if (rows.some(r => r.now != null && !same(r.now, valueAt(c, r.name, i)))) return;
        const last = i === c.lv.length - 1;
        if (powNext) {
          if (last) return;
          const n = c.lv[i + 1];
          if (!powNext.includes(powerAt(c, n[0], n[1], i + 1))) return;
          if (rows.some(r => r.next != null && !same(r.next, valueAt(c, r.name, i + 1)))) return;
        }
        fits.push({ci, c, i});
      });
    });
    if (!fits.length) return {flag: 'stats', read: {power: powNow, next: powNext, rows}};
    // Which of the four it is: the skill sentence must name exactly one, and agree with the labels.
    const skill = skillHead ? dark.filter(l => midY(l) > skillHead.b[3]).sort((a, b) => midY(a) - midY(b)).map(l => l.t).join(' ') : '';
    const kinds = skillSlots(skill);
    const slots = new Set(fits.map(f => f.c.slot));
    if (kinds.length > 1 || (kinds.length === 1 && !slots.has(kinds[0]))) return {flag: 'kind'};
    if (kinds.length === 1) fits = fits.filter(f => f.c.slot === kinds[0]);
    else if (slots.size > 1) return {flag: 'kind'};
    if (fits.length > 1) return {flag: powNext ? 'unsure' : 'next', chip: fits[0].ci};
    const {ci, c, i} = fits[0], [star, grade] = c.lv[i];
    return {chip: ci, slot: c.slot - 1, level: i, star, grade, power: powerAt(c, star, grade, i), checked: true, starUp: true};
  }

  /* A formation's popups to planner values. Each slot takes one plugin; two popups for the same
     slot can't both be right, so neither is used. */
  function assignPlugins(formation, reads) {
    const values = {}, flags = [], bySlot = {};
    for (const r of reads) if (r && !r.flag) (bySlot[r.slot] = bySlot[r.slot] || []).push(r);
    for (const [slot, list] of Object.entries(bySlot)) {
      if (list.length > 1) { flags.push({type: 'slot', slot: +slot, found: list.length}); continue; }
      values[`cfg:chip:${formation}:${slot}`] = list[0].chip + 1;
      values[`plugin:${formation}:${slot}`] = list[0].level;
    }
    return {values, flags};
  }

  /* ---- Heroes: the hero screen with the power popup open ----
     One screenshot per hero: the name, the four gear levels, the hexes under the top two gear icons and
     the popup's power lines. Every value is then worked back from the game's own power lines, and is
     only kept when exactly one setting gives that line. */
  const HERO_LINES = [['level', /level\s*pow/], ['star', /star\s*pow/], ['skill', /skill\s*pow/], ['equip', /equip\w*\s*pow/],
    ['vehicle', /vehicle/], ['structure', /structur/], ['techs', /^techs?$/], ['hoh', /hall\s*of\s*hon/], ['exclusive', /exclusive/],
    ['outfit', /outfit|appearance|skin/]];
  const plainNumber = t => { const m = String(t).replace(/[oO]/g, '0').match(/\d{1,3}(?:[,.]\d{3})+|\d+/g); return m ? +m[m.length - 1].replace(/[,.]/g, '') : null; };
  /* The popup's grey print: each label with the number at the end of its row. */
  function heroPowerLines(dark) {
    const out = {}, used = new Set();
    let total = null, top = Infinity;
    for (const l of dark) {
      const t = norm(l.t);
      const key = /hero\s*pow/.test(t) ? 'total' : (HERO_LINES.find(([, re]) => re.test(t)) || [])[0];
      if (!key) continue;
      const h = l.b[3] - l.b[1], num = dark.filter(x => x !== l && Math.abs(midY(x) - midY(l)) < h * 0.6 && x.b[0] > l.b[2] && /\d/.test(x.t) && !/[a-z]{2}/i.test(x.t));
      if (num.length !== 1 || used.has(key)) { out[key] = null; continue; }
      used.add(key);
      const v = plainNumber(num[0].t);
      if (key === 'total') total = v; else out[key] = v;
      top = Math.min(top, l.b[1]);
    }
    return {lines: out, total, top};
  }
  /* The four gear tiles: their "Lv.NN" is white print, top-left weapon, top-right helmet,
     bottom-left armor, bottom-right boots. Phones of another shape place the tiles at other heights,
     so the two rows are told apart by the gap between them. With one row in sight, it is the upper row
     when it sits nearer the name than the power (at = {nameY, powerY}); without those, by its height. */
  function heroGear(white, width, height, popupTop, at = {}) {
    const lo = at.nameY != null ? at.nameY + 0.03 * height : height * 0.1, hi = at.powerY != null ? at.powerY : height * 0.65;
    // A gear level is 100 at most, so three digits over 100 are a dot misread as a digit ("Lv760").
    const lvOf = t => { const m = String(t).replace(/[oO]/g, '0').match(/^\s*L\s*[vy¥]{0,2}\s*[.:,i|!']?\s*(\d{2,3})\s*$/i); return m && (+m[1] <= 100 ? +m[1] : m[1].length === 3 ? +m[1].slice(1) : null); };
    const lv = white.map(l => ({l, level: lvOf(l.t)})).filter(x => x.level != null && x.level >= 1 && midY(x.l) > lo && midY(x.l) < hi);
    const ys = lv.map(x => midY(x.l)).sort((a, b) => a - b);
    let split = null;
    if (ys.length && ys[ys.length - 1] - ys[0] > 0.06 * height) {
      let gap = 0; for (let i = 1; i < ys.length; i++) if (ys[i] - ys[i - 1] > gap) { gap = ys[i] - ys[i - 1]; split = (ys[i] + ys[i - 1]) / 2; }
    } else if (ys.length) {
      const y = ys[0], upper = at.nameY != null && at.powerY != null ? y - at.nameY < 0.45 * (at.powerY - at.nameY) : y < height * 0.33;
      split = upper ? y + 1 : y - 1;
    }
    const pick = (left, upper) => {
      const hits = lv.filter(x => (midX(x.l) < width / 2) === left).filter(x => upper ? midY(x.l) < split : midY(x.l) >= split);
      return hits.length === 1 ? {level: hits[0].level, box: hits[0].l.b, covered: popupTop < hits[0].l.b[1] + (hits[0].l.b[3] - hits[0].l.b[1]) * 4.5} : null;
    };
    return [pick(true, true), pick(false, true), pick(true, false), pick(false, false)];
  }
  /* Promotion hexes under a gear tile's "+N": each full hex is 6 promotions, and a part-filled hex
     (part yellow, or a pale first facet) means a few more. Returns null when the strip doesn't look right.
     The strip starts above the hexes, so what reaches down into it from above (the "+N" label, the
     tile's gold frame, the gear's own art) is skipped in each column. A column is lit hex where a lit
     run of at least 12 rows is left; the hexes are then read slot by slot, 30.5 px apart. */
  function gearHexes(img, box) {
    const u = img.width / 1054, x1 = box[2], y0 = box[1];
    const X0 = Math.round(x1 - 150 * u), X1 = Math.round(x1 - 10 * u), Y0 = Math.round(y0 + 95 * u), Y1 = Math.round(y0 + 150 * u);
    if (X0 < 0 || Y1 >= img.height) return null;
    const d = img.data, at = (x, y) => (y * img.width + x) * 4;
    const lit = j => { const r = d[j], g = d[j + 1], b = d[j + 2]; return (r > 170 && g > 130 && b < 110 && r - b > 90) || (r > 220 && b < 60 && r - b > 170); };
    const white = j => d[j] > 200 && d[j + 1] > 200 && d[j + 2] > 200;
    const hex = [], tops = [];
    for (let x = X0; x < X1; x++) {
      let y = Y0; while (y < Y1 && (lit(at(x, y)) || white(at(x, y)))) y++;
      let best = 0, top = -1, run = 0;
      for (; y < Y1; y++) { if (lit(at(x, y))) { run++; if (run > best) { best = run; top = y - run + 1; } } else run = 0; }
      const on = best >= 12 * u; hex.push(on); if (on) tops.push(top);
    }
    // The hex row: from just above the lit hexes' tops, or its usual place when none is lit.
    tops.sort((a, b) => a - b);
    const T = tops.length ? tops[Math.floor(tops.length * 0.1)] - Math.round(3 * u) : Math.round(y0 + 108 * u), B = T + Math.round(30 * u), pale = [];
    for (let x = X0; x < X1; x++) { let n = 0; for (let y = T; y < B; y++) if (white(at(x, y))) n++; pale.push(n >= 3 * u); }
    const pitch = 30.5 * u, s0 = hex.slice(0, Math.round(10 * u)).indexOf(true), o = s0 < 0 ? Math.round(4 * u) : s0, slots = [];
    for (let k = 0; k < 5; k++) {
      const a = Math.round(o + k * pitch), b = Math.min(Math.round(o + (k + 1) * pitch), hex.length);
      let h = 0, w = 0; for (let i = a; i < b; i++) { if (hex[i]) h++; if (pale[i]) w++; }
      slots.push({lit: h / (b - a), pale: w});
    }
    let full = 0; while (full < 5 && slots[full].lit >= 0.7) full++;
    const next = slots[full], partial = !!next && (next.lit >= 0.1 || next.pale >= 3 * u);
    // Past the last hex that shows anything, every slot is dark; anything else is a misread.
    if (slots.slice(full + 1).some(x => x.lit >= 0.1)) return null;
    return {full, partial};
  }
  /* The hero's name, top left in pale yellow, as black on white for the OCR. Phones differ in shape and
     in how far the game sits below the status bar, so the name's line is found by its ink: in the top
     part of the screen, right of the rank letter, the densest band of pale yellow print. Its top and
     bottom come back on the image as nameTop and nameBottom. */
  const nameInk = (d, j) => d[j] > 215 && d[j + 1] > 185 && d[j] - d[j + 2] > 40;
  function heroNameBand(img) {
    const W = img.width, u = W / 1054, d = img.data, x0 = Math.round(W * 0.17), x1 = Math.round(W * 0.62), Y = Math.round(img.height * 0.16);
    const runs = [];
    let run = null;
    for (let y = 0; y < Y; y++) {
      let n = 0; for (let x = x0; x < x1; x++) if (nameInk(d, (y * W + x) * 4)) n++;
      if (n >= 3) { if (run && y - run.b <= 4 * u) { run.b = y; run.ink += n; } else runs.push(run = {t: y, b: y, ink: n}); }
    }
    const fit = runs.filter(r => r.b - r.t + 1 >= 25 * u && r.b - r.t + 1 <= 110 * u).sort((a, b) => b.ink - a.ink);
    return fit.length && fit[0].ink >= 600 * u * u ? {top: fit[0].t, bottom: fit[0].b} : null;
  }
  function heroNameImage(img) {
    const W = img.width, u = W / 1054, band = heroNameBand(img);
    const x0 = Math.round(W * 0.17), x1 = Math.round(W * 0.62);
    const y0 = band ? Math.max(0, band.top - Math.round(10 * u)) : Math.round(img.height * 0.035), y1 = band ? Math.min(img.height, band.bottom + Math.round(10 * u)) : Math.round(img.height * 0.072);
    const w = x1 - x0, h = y1 - y0, out = new Uint8ClampedArray(w * h * 4).fill(255), d = img.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const j = ((y + y0) * W + x + x0) * 4, k = (y * w + x) * 4;
      if (nameInk(d, j)) out[k] = out[k + 1] = out[k + 2] = 0;
    }
    return {width: w, height: h, data: out, nameTop: band ? band.top : null, nameBottom: band ? band.bottom : null};
  }
  /* The Mythic "+N" on a gear tile, yellow print just above the hexes, as black on white at 3x for
     the OCR. Two cut-offs give two reads; a digit only counts when both agree. */
  function gearPlusImage(img, box, strict) {
    const u = img.width / 1054, S = 3, X0 = Math.round(box[2] - 162 * u), Y0 = Math.round(box[1] + 70 * u), w = Math.round(80 * u), h = Math.round(40 * u);
    const W2 = w * S, H2 = h * S, out = new Uint8ClampedArray(W2 * H2 * 4).fill(255), d = img.data;
    if (X0 < 0 || Y0 + h >= img.height) return null;
    for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
      const j = ((Y0 + Math.floor(y / S)) * img.width + X0 + Math.floor(x / S)) * 4, k = (y * W2 + x) * 4;
      const hit = strict ? d[j] > 220 && d[j + 1] > 205 && d[j + 2] < 120 : d[j] > 200 && d[j + 1] > 190 && d[j + 2] < 140;
      if (hit) out[k] = out[k + 1] = out[k + 2] = 0;
    }
    return {width: W2, height: H2, data: out};
  }
  const plusDigit = t => { const m = String(t || '').replace(/\s/g, '').match(/^\+([0-6])$/); return m ? +m[1] : null; };
  /* A screenshot from a phone with few pixels, scaled up (bilinear) so the OCR sees print the size it
     reads well. The game draws by the screen's width, so 1054 px wide is the size the readers know. */
  function scaleImage(img, f) {
    const W = Math.round(img.width * f), H = Math.round(img.height * f), out = new Uint8ClampedArray(W * H * 4), d = img.data, w = img.width, h = img.height;
    for (let y = 0; y < H; y++) {
      const sy = Math.min(h - 1, Math.max(0, (y + 0.5) / f - 0.5)), y0 = Math.floor(sy), y1 = Math.min(h - 1, y0 + 1), fy = sy - y0;
      for (let x = 0; x < W; x++) {
        const sx = Math.min(w - 1, Math.max(0, (x + 0.5) / f - 0.5)), x0 = Math.floor(sx), x1 = Math.min(w - 1, x0 + 1), fx = sx - x0, o = (y * W + x) * 4;
        for (let c = 0; c < 4; c++) {
          const a = d[(y0 * w + x0) * 4 + c], b = d[(y0 * w + x1) * 4 + c], e = d[(y1 * w + x0) * 4 + c], g = d[(y1 * w + x1) * 4 + c];
          out[o + c] = (a * (1 - fx) + b * fx) * (1 - fy) + (e * (1 - fx) + g * fx) * fy;
        }
      }
    }
    return {width: W, height: H, data: out};
  }
  /* What one screenshot shows. ocr: {width, height, name, nameY, dark, white, plus, level}.
     When the name doesn't read but the shot plainly is a hero screen (two or more gear tiles, the power
     popup, or the power under the hero), the read comes back with hero null for the player to name. */
  function readHeroShot(ocr, heroes, img) {
    const pl = heroPowerLines(ocr.dark || []);
    const names = heroes.map(h => ({id: h.key, name: h.name}));
    const hit = matchName(ocr.name, names);
    const popup = Object.values(pl.lines).filter(v => v != null).length >= 2;
    const stats = heroScreenStats(ocr.white || [], ocr.width);
    // The power read on its own (digits only) is trusted over the line read, which can take in the icon.
    if (stats && ocr.power !== undefined) stats.power = heroPowerText(ocr.power);
    const gear = heroGear(ocr.white || [], ocr.width, ocr.height, popup ? pl.top : Infinity, {nameY: ocr.nameY, powerY: stats ? stats.box[1] : null});
    if (!hit && !popup && !stats && gear.filter(Boolean).length < 2) return {flag: 'hero-name', read: ocr.name};
    if (img) gear.forEach(g => { if (g && !g.covered) g.hex = gearHexes(img, g.box); });
    // Without the popup, the hero screen still shows the level, the power and ATK, DEF and troops.
    const screen = popup ? null : stats && stats.power ? stats : null;
    if (screen) screen.level = heroScreenLevel(ocr.level);
    return {hero: hit ? hit.id : null, lines: popup ? pl.lines : null, total: pl.total, power: stats ? stats.power : pl.total, screen, gear: gear.map((g, i) => g && {level: g.level, hex: g.hex || null, mythic: (ocr.plus || [])[i] ?? null, box: g.box, covered: g.covered})};
  }
  /* Shots whose name didn't read join the hero of another shot with the same power, when only one
     hero has it. The rest stay unnamed for the player to pick. */
  function joinUnnamed(reads) {
    for (const r of reads) {
      if (r.hero || r.power == null) continue;
      const same = [...new Set(reads.filter(x => x.hero && x.power === r.power).map(x => x.hero))];
      if (same.length === 1) { r.hero = same[0]; r.joined = true; }
    }
    return reads;
  }
  /* The hero screen's power (the one number with two or more comma groups) and the ATK, DEF and troop
     numbers in the row under the level bar: left, middle and right thirds. */
  function heroScreenStats(white, width) {
    const u = width / 1054, big = white.map(l => ({l, m: String(l.t).match(/\d{1,3}(?:,\d{3}){2,}/)})).filter(x => x.m);
    if (big.length !== 1) return null;
    const p = big[0].l, row = white.filter(l => midY(l) > p.b[3] + 110 * u && midY(l) < p.b[3] + 230 * u && /\d{2,}/.test(l.t));
    const at = (a, b) => {
      const hit = row.filter(l => midX(l) >= a * width && midX(l) < b * width);
      const m = hit.length === 1 && String(hit[0].t).match(/(\d{2,7})\D*$/);
      return m ? +m[1] : null;
    };
    return {power: +big[0].m[0].replace(/,/g, ''), box: p.b, atk: at(0, 1 / 3), def: at(1 / 3, 2 / 3), troops: at(2 / 3, 1)};
  }
  /* The power number alone, cut away from the shield icon on its left and the (i) on its right, as
     black on white for a digits-only OCR: on small screenshots the icon reads as a leading "1". The
     white print is split into blobs by the gaps between them; the number is the widest group of blobs
     that sit close together. */
  function heroPowerImage(img, box) {
    const u = img.width / 1054, d = img.data, y0 = Math.max(0, box[1]), y1 = Math.min(img.height, box[3]);
    const cols = [];
    for (let x = Math.max(0, box[0] - 10); x < Math.min(img.width, box[2] + 10); x++) {
      let n = 0; for (let y = y0; y < y1; y++) if (gray(d, (y * img.width + x) * 4) >= 236) n++;
      cols.push({x, on: n >= 2});
    }
    const groups = [];
    let g = null, gap = 0;
    for (const c of cols) {
      if (c.on) { if (g && gap < 20 * u) g.b = c.x; else groups.push(g = {a: c.x, b: c.x}); gap = 0; } else gap++;
    }
    const best = groups.sort((p, q) => (q.b - q.a) - (p.b - p.a))[0];
    if (!best || best.b - best.a < 80 * u) return null;
    return inkImage(img, best.a - 4 * u, y0 - 4 * u, best.b - best.a + 8 * u, y1 - y0 + 8 * u, (r, g2, b) => (r * 299 + g2 * 587 + b * 114) / 1000 >= 200, 2);
  }
  // A power read is kept only when it is one number with two or more comma groups.
  const heroPowerText = t => { const m = String(t || '').replace(/\s/g, '').replace(/[.]/g, ',').match(/^(\d{1,3}(?:,\d{3}){2,})$/); return m ? +m[1].replace(/,/g, '') : null; };
  // The "Lv.160" on the bar under the power: pale yellow print, as black on white for the OCR.
  function heroLevelImage(img, box) {
    const u = img.width / 1054;
    return inkImage(img, img.width * 0.25, box[3] + 40 * u, img.width * 0.5, 90 * u, (r, g, b) => r > 215 && g > 190 && b > 80 && b < 200, 2);
  }
  const heroScreenLevel = t => { const m = String(t || '').match(/L\s*[vy]\s*[.:,]?\s*([\dOo]{1,3})/i); return m ? +m[1].replace(/[Oo]/g, '0') : null; };
  /* Several screenshots of one hero (the main screen and the popup): the popup gives the lines, and
     each gear tile takes whatever any screenshot showed of it. Two that disagree drop that detail. */
  function mergeHeroReads(reads) {
    const withLines = reads.filter(r => r.lines), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    // With no popup, the hero screen alone: its level, power and gear tiles.
    const screens = reads.filter(r => r.screen && r.screen.power);
    if (!withLines.length && !screens.length) return {flag: 'hero-popup', hero: reads[0].hero};
    if (!withLines.length && screens.some(r => r.screen.power !== screens[0].screen.power)) return {flag: 'hero-differ', hero: reads[0].hero};
    if (withLines.some(r => !same(r.lines, withLines[0].lines))) return {flag: 'hero-differ', hero: reads[0].hero};
    const gear = [0, 1, 2, 3].map(i => {
      const seen = reads.map(r => r.gear?.[i]).filter(Boolean);
      if (!seen.length) return null;
      const pick = k => { const v = seen.map(g => g[k]).filter(v => v != null); return v.length && v.every(x => same(x, v[0])) ? v[0] : null; };
      const lv = pick('level');
      return lv == null ? null : {level: lv, hex: pick('hex'), mythic: pick('mythic')};
    });
    if (!withLines.length) return {hero: reads[0].hero, lines: null, screen: screens[0].screen, gear};
    return {...withLines[0], gear};
  }
  /* Works each value back from its power line. linesOf(h) gives the planner's power lines for a hero
     object. Returns {values, flags, account}. */
  function solveHero(read, raw, gearIds, gearCap, linesOf) {
    const L = read.lines, id = raw.key, flags = [], values = {}, P = `h:${id}:`;
    const sum = Object.values(L).reduce((s, v) => s + (v || 0), 0);
    if (read.total != null && sum !== read.total) flags.push({type: 'hero-total'});
    const at = h => linesOf({heroId: id, level: 1, rank: 1, ...h});
    const only = (list, what) => { if (list.length === 1) return list[0]; flags.push({type: 'hero-' + what, found: list.length}); return null; };
    // Level, then stars: each line is one table lookup.
    let level = null, rank = null;
    if (L.level != null) level = only([...Array(175).keys()].map(i => i + 1).filter(n => at({level: n}).level === L.level), 'level');
    if (level && L.star != null) rank = only([...Array(raw.maxRank).keys()].map(i => i + 1).filter(n => at({level, rank: n}).star === L.star), 'star');
    if (level) values[P + 'level'] = level;
    if (rank) values[P + 'rank'] = rank;
    // Skills add up, so each skill's own steps are worked out and every mix that gives the line is counted.
    if (level && rank && L.skill != null) {
      const base = at({level, rank, skills: [1, 1, 1, 1]}).skill, n = raw.skills.length;
      const steps = [...Array(n).keys()].map(i => { const row = []; for (let k = 1; k <= 60; k++) { const s = [1, 1, 1, 1]; s[i] = k; const v = at({level, rank, skills: s}).skill - base; if (row.length && v === row[row.length - 1].v) break; row.push({k, v}); } return row; });
      const fits = [];
      const walk = (i, left, pick) => { if (i === n) { if (left === 0) fits.push(pick); return; } for (const s of steps[i]) { if (fits.length > 1) return; walk(i + 1, left - s.v, [...pick, s.k]); } };
      walk(0, L.skill - base, []);
      const s = only(fits, 'skill');
      if (s) s.forEach((k, i) => values[P + 'skill' + (i + 1)] = k);
    }
    // Gear: each tile's quality, promotion and Mythic, from the level read on it, its hexes and the line.
    if (L.equip != null) {
      const slots = ['weapon', 'helmet', 'armor', 'boots'];
      // What the tiles show narrows the search; if a hex or a +N was misread and nothing fits, the power alone decides.
      const search = trust => {
        const opts = [0, 1, 2, 3].map(i => {
          const g = read.gear[i], out = [];
          if (!g) return null;
          const hex = trust(i) ? g.hex : null, mythic = trust(i) ? g.mythic : null;
          for (const [q, gid] of Object.entries(gearIds[i])) {
            const qn = +q, base = gearCap.base[qn] || 0;
            const prs = qn === 5 ? (hex ? (hex.partial ? [1, 2, 3, 4, 5].map(k => 6 * hex.full + k) : [6 * hex.full]) : [...Array(31).keys()]) : [0];
            const mys = qn === 5 ? (mythic != null ? [mythic] : [0, 1, 2, 3, 4, 5, 6]) : [0];
            for (const pr of prs) for (const my of mys) {
              if (pr > 30) continue;
              const cap = base + (qn === 5 ? (gearCap.promoteBonus[pr] || 0) + (gearCap.mythicBonus[my] || 0) : 0);
              if (g.level > cap) continue;
              out.push({q: qn, pr, my, p: at({gear: [{id: gid, level: g.level, promote: pr, mythic: my}]}).equip});
            }
          }
          return out;
        });
        if (opts.some(o => !o)) return null;
        const half = new Map();
        for (const a of opts[0]) for (const b of opts[1]) { const v = a.p + b.p; (half.get(v) || half.set(v, []).get(v)).push([a, b]); }
        const fits = [];
        for (const c of opts[2]) for (const d of opts[3]) { const m = half.get(L.equip - c.p - d.p); if (m) for (const [a, b] of m) { fits.push([a, b, c, d]); if (fits.length > 1) break; } if (fits.length > 1) break; }
        return fits;
      };
      let fits = search(() => true);
      // Nothing fits, so a tile was misread. Try each tile as the misread one: one answer across all of them is
      // taken, but flagged, since it rests on the other tiles reading right.
      if (fits && !fits.length) {
        const seen = new Map();
        for (let t = 0; t < 4; t++) for (const f of search(i => i !== t) || []) seen.set(JSON.stringify(f.map(x => [x.q, x.pr, x.my])), f);
        fits = [...seen.values()];
        if (fits.length === 1) flags.push({type: 'hero-gear-fixed'});
      }
      if (!fits) flags.push({type: 'hero-gear-read'});
      else {
        const g = only(fits, 'gear');
        if (g) g.forEach((x, i) => { const s = slots[i]; values[P + s] = read.gear[i].level; values[P + s + 'Quality'] = x.q; if (x.q === 5) { values[P + s + 'Promotion'] = x.pr; values[P + s + 'Mythic'] = x.my; } });
      }
    }
    // Exclusive weapon stars and breakthrough, Hall of Honor, outfits.
    if (L.exclusive != null || raw.ex?.star) {
      const want = L.exclusive || 0, st = raw.ex?.star?.length || 0, bt = raw.ex?.bt?.length || 0, fits = [];
      for (let s = 0; s <= st; s++) for (let b = 0; b <= bt; b++) if (at({level: level || 1, rank: rank || 1, ex: {star: s, bt: b}}).exclusive === want) fits.push([s, b]);
      const x = only(fits, 'exclusive');
      if (x) { values[P + 'exclusive'] = x[0]; if (bt) values[P + 'breakthrough'] = x[1]; }
    }
    {
      const want = L.hoh || 0, fits = [];
      for (let n = 0; n <= 500; n++) { const v = at({intensify: n}).hoh; if (v === want) fits.push(n); if (v > want) break; }
      const x = only(fits.slice(0, 2), 'honor');
      if (x != null) values[P + 'honor'] = x;
    }
    {
      const want = L.outfit || 0, own = (raw.outfits || []).filter(o => !o.default), fits = [];
      for (let m = 0; m < 1 << own.length; m++) { const set = own.filter((_, i) => m >> i & 1).map(o => o.key); if (at({outfits: set}).outfit === want) fits.push(set); }
      const x = only(fits, 'outfit');
      if (x) own.forEach(o => values[P + 'outfit-' + o.key] = x.includes(o.key) ? 1 : 0);
    }
    return {values, flags, account: {structure: L.structure, techs: L.techs, vehicle: L.vehicle}};
  }
  /* The hero screen without its popup. What the screen prints is taken as read: the level, and each gear
     tile's level, its Mythic "+N", and its promotion when the hexes are whole (6 a hex). A tile with a part-
     filled hex could be 1 to 5 promotions more, and a tile with no hexes or +N could be any quality; those are
     settled only when exactly one choice makes the planner's power for this hero equal the game's, with the
     hero's other settings (stars, skills, exclusive weapon...) as the planner has them now. base is that
     hero object, or null; heroOf(h) gives the planner's power for a hero object. Returns {values, flags}. */
  function solveHeroScreen(read, raw, gearIds, gearCap, heroOf, base) {
    const S = read.screen, id = raw.key, flags = [], values = {}, P = `h:${id}:`, slots = ['weapon', 'helmet', 'armor', 'boots'];
    const level = S.level >= 1 && S.level <= 175 ? S.level : null;
    if (level) values[P + 'level'] = level; else flags.push({type: 'hero-level-read'});
    const start = {heroId: id, level: 1, rank: 1, skills: [1, 1, 1, 1], gear: slots.map(() => ({id: '', level: 0, promote: 0, mythic: 0})), ex: {star: 0, bt: 0}, intensify: 0, outfits: [], ...(base || {})};
    if (level) start.level = level;
    // Each tile's choices: [{q, pr, my}] that fit what it shows and its level cap.
    const opts = read.gear.map((g, i) => {
      if (!g) return null;
      const h = g.hex, shown = !!(h && (h.full || h.partial)) || g.mythic != null, out = [];
      for (const q of Object.keys(gearIds[i]).map(Number)) {
        if (shown && q !== 5) continue;
        const prs = q !== 5 ? [0] : h ? (h.partial ? [1, 2, 3, 4, 5].map(k => 6 * h.full + k) : [6 * h.full]) : [...Array(31).keys()];
        const mys = q !== 5 ? [0] : g.mythic != null ? [g.mythic] : [0, 1, 2, 3, 4, 5, 6];
        for (const pr of prs) for (const my of mys) {
          if (pr > 30) continue;
          const cap = (gearCap.base[q] || 0) + (q === 5 ? (gearCap.promoteBonus[pr] || 0) + (gearCap.mythicBonus[my] || 0) : 0);
          if (g.level <= cap) out.push({q, pr, my});
        }
      }
      return out;
    });
    // A tile whose read fits no gear at its level (a misread level or hexes) is left as it is too.
    if (opts.some(o => !o || !o.length)) flags.push({type: 'hero-gear-read'});
    // What every choice on a tile agrees on is what the screen shows.
    opts.forEach((o, i) => {
      if (!o || !o.length) return;
      const s = slots[i], one = k => o.every(x => x[k] === o[0][k]);
      values[P + s] = read.gear[i].level;
      if (one('q')) values[P + s + 'Quality'] = o[0].q;
      if (one('q') && o[0].q === 5) { if (one('pr')) values[P + s + 'Promotion'] = o[0].pr; if (one('my')) values[P + s + 'Mythic'] = o[0].my; }
    });
    const open = opts.map(o => o && o.length > 1);
    if (open.some(Boolean)) {
      // Try every mix of the open tiles against the game's power; more than 20,000 mixes is left open.
      const count = opts.reduce((n, o, i) => n * (open[i] ? o.length : 1), 1), fits = [];
      if (level && count <= 20000) {
        const pick = new Array(4).fill(0);
        const gearOf = () => opts.map((o, i) => { if (!o || !o.length) return start.gear[i]; const x = o[open[i] ? pick[i] : 0]; return {id: gearIds[i][x.q], level: read.gear[i].level, promote: x.pr, mythic: x.my}; });
        const walk = i => {
          if (fits.length > 1) return;
          if (i === 4) { const p = Math.round(heroOf({...start, gear: gearOf()}).power); if (p === S.power) fits.push(pick.map((k, j) => opts[j] && opts[j][open[j] ? k : 0])); return; }
          if (!open[i]) return walk(i + 1);
          for (let k = 0; k < opts[i].length; k++) { pick[i] = k; walk(i + 1); }
        };
        walk(0);
      }
      if (fits.length === 1) fits[0].forEach((x, i) => { if (!x) return; const s = slots[i]; values[P + s + 'Quality'] = x.q; if (x.q === 5) { values[P + s + 'Promotion'] = x.pr; values[P + s + 'Mythic'] = x.my; } });
      else flags.push({type: 'hero-screen-gear', found: fits.length, tiles: open.map((o, i) => o ? i : -1).filter(i => i >= 0)});
    }
    return {values, flags};
  }


  /* ---- Research: the Techs overview and the tree screens. ---- */
  // Labels on these screens are drawn in one flat colour each: green MAX and white "7/10" under tree nodes,
  // yellow MAX and white "82%" on the overview. Each is found as a run of letter-sized blobs of that colour.
  const RESEARCH_INK = {
    white: (r, g, b) => r > 215 && g > 215 && b > 215,
    green: (r, g, b) => g > 170 && g - r > 60 && g - b > 60,
    yellow: (r, g, b) => r > 225 && g > 150 && g < 225 && b < 130
  };
  function colorWords(img, ink) {
    const W = img.width, H = img.height, u = W / 1054, d = img.data, seen = new Uint8Array(W * H), comps = [];
    const on = i => ink(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    const y0 = Math.round(H * 0.09), y1 = Math.round(H * 0.93);
    for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (seen[i] || !on(i)) continue;
      const c = {x0: x, x1: x, y0: y, y1: y}, stack = [i];
      seen[i] = 1;
      while (stack.length) {
        const j = stack.pop(), jx = j % W, jy = (j - jx) / W;
        if (jx < c.x0) c.x0 = jx; if (jx > c.x1) c.x1 = jx; if (jy < c.y0) c.y0 = jy; if (jy > c.y1) c.y1 = jy;
        for (const [k, kx, ky] of [[j - 1, jx - 1, jy], [j + 1, jx + 1, jy], [j - W, jx, jy - 1], [j + W, jx, jy + 1]]) {
          if (kx < 0 || kx >= W || ky < y0 || ky >= y1 || seen[k] || !on(k)) continue;
          seen[k] = 1; stack.push(k);
        }
      }
      comps.push(c);
    }
    const glyphs = comps.filter(c => { const h = c.y1 - c.y0 + 1, w = c.x1 - c.x0 + 1; return h >= 18 * u && h <= 42 * u && w >= 2 * u && w <= 34 * u; }).sort((a, b) => a.x0 - b.x0);
    const words = [];
    for (const g of glyphs) {
      const w = words.find(w => Math.abs((w.y0 + w.y1) / 2 - (g.y0 + g.y1) / 2) < 10 * u && g.x0 - w.x1 < 14 * u && g.x0 >= w.x0);
      if (w) { w.x1 = Math.max(w.x1, g.x1); w.y0 = Math.min(w.y0, g.y0); w.y1 = Math.max(w.y1, g.y1); w.n++; }
      else words.push({x0: g.x0, x1: g.x1, y0: g.y0, y1: g.y1, n: 1});
    }
    return words.filter(w => w.n >= 2 && w.x1 - w.x0 >= 30 * u && w.x1 - w.x0 <= 140 * u);
  }
  // A crop of one word, the ink black on white and scaled up, for the OCR.
  function inkImage(img, x0, y0, w, h, ink, scale = 2) {
    x0 = Math.round(x0); y0 = Math.round(y0); w = Math.round(w); h = Math.round(h);
    const W = w * scale, H = h * scale, out = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const sx = x0 + Math.floor(x / scale), sy = y0 + Math.floor(y / scale), o = (y * W + x) * 4;
      let v = 255;
      if (sx >= 0 && sy >= 0 && sx < img.width && sy < img.height) { const i = (sy * img.width + sx) * 4; if (ink(img.data[i], img.data[i + 1], img.data[i + 2])) v = 0; }
      out[o] = out[o + 1] = out[o + 2] = v; out[o + 3] = 255;
    }
    return {width: W, height: H, data: out};
  }
  function wordImage(img, w, ink) { const u = img.width / 1054; return inkImage(img, w.x0 - 12 * u, w.y0 - 8 * u, w.x1 - w.x0 + 24 * u, w.y1 - w.y0 + 16 * u, ink); }
  const strictInk = {
    white: (r, g, b) => r > 235 && g > 235 && b > 235,
    green: (r, g, b) => g > 190 && g - r > 70 && g - b > 70,
    yellow: (r, g, b) => r > 235 && g > 160 && g < 215 && b < 110
  };
  // What a label says: MAX, a level such as 7/10, or a tree's percent.
  function researchLabel(t) {
    t = String(t || '').replace(/\s/g, '');
    if (/^M[A4]X$/i.test(t)) return {max: true};
    let m = t.match(/^(\d{1,2})\/(\d{1,2})$/);
    if (m && +m[1] <= +m[2]) return {level: +m[1], of: +m[2]};
    m = t.match(/^(\d{1,3})%$/);
    if (m && +m[1] <= 100) return {pct: +m[1]};
    return null;
  }
  /* The game's digits, read against the same templates as building levels, settle what the OCR is unsure
     of between 1 and 7 or 5 and 8. A label is taken only when one OCR read fits those digits. */
  function labelGlyphs(img, w, ink, templates) {
    const u = img.width / 1054, x0 = Math.round(w.x0 - 4 * u), y0 = Math.round(w.y0 - 4 * u), W = Math.round(w.x1 - w.x0 + 8 * u), H = Math.round(w.y1 - w.y0 + 8 * u), m = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const sx = x0 + x, sy = y0 + y;
      if (sx < 0 || sy < 0 || sx >= img.width || sy >= img.height) continue;
      const i = (sy * img.width + sx) * 4;
      m[y * W + x] = ink(img.data[i], img.data[i + 1], img.data[i + 2]) ? 1 : 0;
    }
    return glyphs({w: W, h: H, m}).map(g => classifyDigit(g.vec, templates));
  }
  function confirmLabel(texts, digits) {
    const fits = new Map();
    for (const t of texts) {
      const v = researchLabel(t);
      if (!v || v.max) continue;
      const parts = v.pct != null ? [String(v.pct), null] : [String(v.level), String(v.of)];
      const want = v.pct != null ? parts[0].length + 1 : parts[0].length + 1 + parts[1].length;
      if (digits.length !== want) continue;
      const pos = v.pct != null ? [...parts[0]].map((d, i) => [i, d]) : [...[...parts[0]].map((d, i) => [i, d]), ...[...parts[1]].map((d, i) => [parts[0].length + 1 + i, d])];
      if (pos.every(([i, d]) => digits[i].digit === +d && digits[i].margin >= 1.2)) fits.set(JSON.stringify(v), v);
    }
    return fits.size === 1 ? [...fits.values()][0] : null;
  }
  // Tree screens: the title at the top names the tree.
  function treeTitleImage(img) {
    const W = img.width, u = W / 1054;
    return inkImage(img, 120 * u, 100 * u, 814 * u, 80 * u, (r, g, b) => r > 200 && g > 180 && b > 150, 1);
  }
  /* Places the labels read on one tree screenshot onto the tree's rows. Rows in the data are 120 apart,
     and on screen evenly spaced too, so a gap of two spacings is a row with nothing read on it. A row holds
     at most one node left of centre, one in the centre and one right of it, so each label goes to the node on
     its side. A label can be missing (something drawn over it, or a read that wasn't sure), and that node is
     just left unread. A "7/10" must be on a node that goes to 10. Exactly one place in the tree must fit, or
     nothing is taken from the screenshot. */
  function placeTreeShot(labels, tree, width) {
    const u = width / 1054, rows = [];
    for (const l of [...labels].sort((a, b) => a.y - b.y)) {
      const r = rows.find(r => Math.abs(r.y - l.y) < 25 * u);
      if (r) r.labels.push(l); else rows.push({y: l.y, labels: [l]});
    }
    if (!rows.length) return {flag: 'tree-empty'};
    const gaps = rows.slice(1).map((r, i) => r.y - rows[i].y), step = gaps.length ? Math.min(...gaps) : 0;
    if (step && gaps.some(g => Math.abs(g / step - Math.round(g / step)) > 0.15)) return {flag: 'tree-rows'};
    const side = l => Math.abs(l.x - width / 2) < 60 * u ? 0 : Math.sign(l.x - width / 2);
    for (const r of rows) {
      r.at = step ? Math.round((r.y - rows[0].y) / step) : 0;
      if (new Set(r.labels.map(side)).size !== r.labels.length) return {flag: 'tree-rows'};
    }
    const ys = [...new Set(tree.nodes.map(n => n.position.y))].sort((a, b) => a - b);
    const layout = ys.map(y => tree.nodes.filter(n => n.position.y === y));
    const nodeAt = (L, l) => L.find(n => Math.sign(n.position.x) === side(l));
    const fits = [];
    for (let o = 0; o + rows[rows.length - 1].at < layout.length; o++) {
      const ok = rows.every(r => r.labels.every(l => { const n = nodeAt(layout[o + r.at], l); return n && (l.value.max || l.value.of === n.maxLevel); }));
      if (ok) fits.push(o);
    }
    if (fits.length !== 1) return {flag: fits.length ? 'tree-place' : 'tree-fit', found: fits.length};
    const values = {};
    for (const r of rows) for (const l of r.labels) { const n = nodeAt(layout[fits[0] + r.at], l); values[n.id] = l.value.max ? n.maxLevel : l.value.level; }
    return {values, rows: rows.map(r => fits[0] + r.at)};
  }
  /* Overview: each tree's tile shows its name over MAX or a percent. Names are pale text with a dark
     edge on a pale picture, so several crops of the edge are read and the best match kept. */
  function overviewNameImages(img, box) {
    const u = img.width / 1054, cx = (box.x0 + box.x1) / 2, out = [];
    for (const th of [150, 250]) for (const [dy, h] of [[-80, 76], [-140, 136], [-70, 60]]) out.push(inkImage(img, cx - 172 * u, box.y0 + dy * u, 344 * u, h * u, (r, g, b) => r + g + b < th, 1));
    return out;
  }
  function treeNameCost(text, name) {
    const t = norm(text).replace(/ /g, ''), k = norm(name).replace(/ /g, '');
    if (t.length < 3) return 1;
    let s = lev(t, k) / Math.max(k.length, t.length);
    if (t.length >= 6 && k.length > t.length) s = Math.min(s, lev(t, k.slice(-t.length)) / t.length + 0.1, lev(t, k.slice(0, t.length)) / t.length + 0.1);
    if (t.length > k.length) for (let i = 0; i + k.length <= t.length; i++) s = Math.min(s, lev(t.slice(i, i + k.length), k) / k.length + 0.05);
    return s;
  }
  /* Tiles are in the game's tree order, missing the trees a player hasn't opened. So the trees are given to
     the tiles in that order, best total match first, and a tile is only named when its own read is clear. */
  function assignTrees(tiles, trees) {
    const T = [...trees].sort((a, b) => a.order - b.order), n = tiles.length, m = T.length;
    const cost = tiles.map(t => T.map(tr => Math.min(1, ...t.texts.map(x => treeNameCost(x, tr.name)))));
    const SKIP = 0.6, best = Array.from({length: n + 1}, () => new Array(m + 1).fill(Infinity)), how = best.map(r => r.map(() => null));
    for (let j = 0; j <= m; j++) best[0][j] = 0;
    for (let i = 1; i <= n; i++) for (let j = 0; j <= m; j++) {
      if (best[i - 1][j] + SKIP < best[i][j]) { best[i][j] = best[i - 1][j] + SKIP; how[i][j] = ['skip', j]; }
      if (j > 0) {
        if (best[i][j - 1] < best[i][j]) { best[i][j] = best[i][j - 1]; how[i][j] = ['left', j - 1]; }
        const v = best[i - 1][j - 1] + cost[i - 1][j - 1];
        if (v < best[i][j]) { best[i][j] = v; how[i][j] = ['take', j - 1]; }
      }
    }
    const pick = new Array(n).fill(null);
    for (let i = n, j = m; i > 0;) {
      const h = how[i][j];
      if (h[0] === 'left') { j = h[1]; continue; }
      if (h[0] === 'take') pick[i - 1] = h[1];
      i--; j = h[1];
    }
    // A tile keeps its tree only when the read is clear of every other tree its place allows.
    return pick.map((j, i) => {
      if (j == null || cost[i][j] > 0.34) return null;
      const lo = pick.slice(0, i).filter(x => x != null).pop() ?? -1, hi = pick.slice(i + 1).find(x => x != null) ?? m;
      for (let k = lo + 1; k < hi; k++) if (k !== j && cost[i][k] - cost[i][j] < 0.12) return null;
      return T[j].id;
    });
  }

  /* Edit Troops screen (field squads). The Heroes tab shows a grid of hero tiles: an orange badge holds the number
     of the squad a hero is in, and a green tick marks the heroes of the squad on screen. The header shows that
     squad's number, its power and its troops ("3,460 / 3,460"); tapping the troops opens a popup that splits the
     troop capacity into lines. The Soldier tab lists the squad's troops, one row per kind, with the count.
     Positions are in 1054-wide units, like the other screens. */
  const TAB_INK = (r, g, b) => Math.abs(r - 247) < 14 && Math.abs(g - 194) < 16 && Math.abs(b - 102) < 24;
  // The Heroes / Soldier switch at the bottom: the picked side is one long orange run.
  function squadTab(img) {
    const W = img.width, H = img.height, d = img.data;
    for (let y = Math.floor(H * 0.55); y < H; y++) {
      let run = 0, best = 0, end = 0;
      for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (TAB_INK(d[i], d[i + 1], d[i + 2])) { if (++run > best) { best = run; end = x; } } else run = 0; }
      if (best > 0.35 * W && best < 0.6 * W) return {tab: end - best / 2 < W / 2 ? 'heroes' : 'soldier', y};
    }
    return {tab: null, y: H};
  }
  const BADGE_INK = (r, g, b) => r > 225 && g > 160 && g < 215 && b > 50 && b < 140;
  // Squad badges: solid orange blocks about 30 x 40 at a tile's top right. Columns sit 208 apart from x 145.
  function squadBadges(img, bottom = img.height) {
    const W = img.width, H = Math.min(img.height, Math.round(bottom)), u = W / 1054, d = img.data, bm = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) bm[i] = BADGE_INK(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) ? 1 : 0;
    const S = new Int32Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += bm[y * W + x]; S[(y + 1) * (W + 1) + x + 1] = S[y * (W + 1) + x + 1] + row; } }
    const R = Math.max(2, Math.round(8 * u)), core = new Uint8Array(W * H);
    for (let y = R; y < H - R; y++) for (let x = R; x < W - R; x++) {
      const s = S[(y + R + 1) * (W + 1) + x + R + 1] - S[(y - R) * (W + 1) + x + R + 1] - S[(y + R + 1) * (W + 1) + x - R] + S[(y - R) * (W + 1) + x - R];
      if (s >= 0.85 * (2 * R + 1) ** 2) core[y * W + x] = 1;
    }
    const seen = new Uint8Array(W * H), out = [];
    for (let i = 0; i < W * H; i++) {
      if (!core[i] || seen[i]) continue;
      const st = [i]; seen[i] = 1; let x0 = W, x1 = 0, y0 = H, y1 = 0;
      while (st.length) {
        const p = st.pop(), x = p % W, y = (p - x) / W;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (const q of [p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < W * H && core[q] && !seen[q]) { seen[q] = 1; st.push(q); }
      }
      x0 -= R; x1 += R; y0 -= R; y1 += R;
      const w = (x1 - x0) / u, h = (y1 - y0) / u;
      if (w < 15 || w > 45 || h < 22 || h > 55) continue;
      const col = (x0 / u - 145) / 208, c = Math.round(col) + 0;
      if (c < 0 || c > 4 || Math.abs(col - c) * 208 > 12) continue;
      out.push({x0, y0, col: c});
    }
    // Rows top to bottom; a row is the badges within half a tile of each other.
    out.sort((a, b) => a.y0 - b.y0);
    let row = -1, top = -Infinity;
    for (const b of out) { if (b.y0 - top > 100 * u) { row++; top = b.y0; } b.row = row; }
    return out.sort((a, b) => a.row - b.row || a.col - b.col);
  }
  // Every tile in the badged rows: a column with no badge holds a hero in no squad, unless it shows only the grid's grey.
  const GRID_GREY = (r, g, b) => Math.abs(r - 197) < 14 && Math.abs(g - 192) < 14 && Math.abs(b - 186) < 14;
  function squadTiles(img, bottom = img.height) {
    const u = img.width / 1054, badges = squadBadges(img, bottom), out = [];
    for (const row of [...new Set(badges.map(b => b.row))]) {
      const mine = badges.filter(b => b.row === row), y0 = Math.round(mine.reduce((a, b) => a + b.y0, 0) / mine.length);
      for (let c = 0; c < 5; c++) {
        const b = mine.find(x => x.col === c);
        if (b) { out.push({...b, badged: true}); continue; }
        const x0 = Math.round((145 + 208 * c) * u), tx = x0 - 133 * u, ty = y0 - 9 * u;
        let n = 0, grey = 0;
        for (let y = 20; y < 110; y += 6) for (let x = 20; x < 180; x += 6) {
          const px = Math.round(tx + x * u), py = Math.round(ty + y * u);
          if (py >= bottom || py >= img.height) continue;
          const i = (py * img.width + px) * 4; n++; if (GRID_GREY(img.data[i], img.data[i + 1], img.data[i + 2])) grey++;
        }
        if (n > 20 && grey < 0.3 * n) out.push({x0, y0, col: c, row, badged: false});
      }
    }
    return out;
  }
  // A badge's number counts when at least two of its reads give it and none gives another.
  function badgeDigit(texts) {
    const ds = texts.map(t => String(t || '').replace(/\s/g, '')).filter(Boolean);
    if (ds.length < 2 || ds.some(d => d !== ds[0])) return null;
    return /^[1-4]$/.test(ds[0]) ? +ds[0] : null;
  }
  // A tile's face: grey samples every 3 units, leaving out the green tick drawn over a picked hero.
  function squadFace(img, b) {
    const u = img.width / 1054, x = b.x0 - 133 * u, y = b.y0 - 9 * u, d = img.data, W = img.width, H = img.height, pts = [];
    for (let ty = 25; ty < 110; ty += 3) for (let tx = 45; tx < 150; tx += 3) {
      const px = Math.round(x + tx * u), py = Math.round(y + ty * u);
      if (px < 0 || py < 0 || px >= W || py >= H) return null;
      const i = (py * W + px) * 4, r = d[i], g = d[i + 1], bb = d[i + 2];
      if (g > 140 && g - r > 50 && g - bb > 50) continue;
      pts.push({tx, ty, v: 0.299 * r + 0.587 * g + 0.114 * bb});
    }
    return pts;
  }
  // The bottom edge a tile's face needs, so a tile cut off by the tab bar is not matched.
  const faceBottom = (img, b) => b.y0 + 101 * img.width / 1054;
  // A hero's icon art as grey values, its see-through parts on mid grey.
  function iconGray(icon) {
    const {width: w, height: h, data: d} = icon, g = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) { const a = d[i * 4 + 3] / 255; g[i] = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) * a + 128 * (1 - a); }
    return {w, h, g};
  }
  function iconAt(ic, x, y) {
    if (x < 0 || y < 0 || x > ic.w - 1 || y > ic.h - 1) return null;
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(x0 + 1, ic.w - 1), y1 = Math.min(y0 + 1, ic.h - 1), fx = x - x0, fy = y - y0, g = ic.g, w = ic.w;
    return (g[y0 * w + x0] * (1 - fx) + g[y0 * w + x1] * fx) * (1 - fy) + (g[y1 * w + x0] * (1 - fx) + g[y1 * w + x1] * fx) * fy;
  }
  // How well a face fits one icon (correlation, -1 to 1). The game draws the icon art about 1.7 to 1.9 times
  // its 106-pixel size with its corner near the tile's, so that window is searched, then refined.
  function faceScore(pts, ic) {
    const k = ic.w / 106;
    const at = (s, ox, oy) => {
      let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
      for (const p of pts) { const v = iconAt(ic, (p.tx - ox) / s * k, (p.ty - oy) / s * k); if (v == null) continue; n++; sa += p.v; sb += v; saa += p.v * p.v; sbb += v * v; sab += p.v * v; }
      if (n < pts.length * 0.8) return -1;
      const cov = sab - sa * sb / n, va = saa - sa * sa / n, vb = sbb - sb * sb / n;
      return cov / Math.sqrt(va * vb + 1e-6);
    };
    // The wide search uses every other sample; the fine one all of them.
    const all = pts, half = pts.filter((_, i) => i % 2 === 0);
    let best = {score: -1, s: 1.75, ox: 0, oy: 0};
    pts = half;
    for (let s = 1.6; s <= 1.951; s += 0.05) for (let ox = -8; ox <= 16; ox += 4) for (let oy = -6; oy <= 18; oy += 4) { const v = at(s, ox, oy); if (v > best.score) best = {score: v, s, ox, oy}; }
    pts = all; best.score = at(best.s, best.ox, best.oy);
    const c = best;
    for (let s = c.s - 0.025; s <= c.s + 0.026; s += 0.025) for (let ox = c.ox - 2; ox <= c.ox + 2; ox++) for (let oy = c.oy - 2; oy <= c.oy + 2; oy++) { const v = at(s, ox, oy); if (v > best.score) best = {score: v, s, ox, oy}; }
    return best.score;
  }
  // The hero on a tile is taken only when its icon fits clearly and clearly better than any other hero's.
  const FACE_MIN = 0.72, FACE_GAP = 0.08;
  function matchFace(pts, icons) {
    if (!pts || pts.length < 300) return {id: null};
    const r = Object.entries(icons).map(([id, ic]) => ({id, score: faceScore(pts, ic)})).sort((a, b) => b.score - a.score);
    const [a, b] = r, gap = a.score - (b ? b.score : -1);
    return {id: a.score >= FACE_MIN && gap >= FACE_GAP ? a.id : null, best: a.id, score: +a.score.toFixed(3), gap: +gap.toFixed(3)};
  }
  const isTicked = (img, b) => { const u = img.width / 1054, x0 = b.x0 - 133 * u, y0 = b.y0 - 9 * u, d = img.data; let n = 0;
    for (let ty = 30; ty < 110; ty += 4) for (let tx = 50; tx < 150; tx += 4) { const px = Math.round(x0 + tx * u), py = Math.round(y0 + ty * u), i = (py * img.width + px) * 4; if (d[i + 1] > 140 && d[i + 1] - d[i] > 50 && d[i + 1] - d[i + 2] > 50) n++; }
    return n > 40; };
  const CREAM = (r, g, b) => r > 235 && g > 220 && b > 190, WHITE_200 = (r, g, b) => r > 200 && g > 200 && b > 200, WHITE_215 = (r, g, b) => r > 215 && g > 215 && b > 215;
  // The squad number on a badge, light on orange, cut off two ways.
  const LIGHT = (r, g, b) => r > 230 && g > 215 && b > 170;
  const badgeImages = (img, b) => { const u = img.width / 1054; return [CREAM, LIGHT].map(ink => inkImage(img, b.x0, b.y0 - 6 * u, 62 * u, 56 * u, ink, 3)); };
  // The header: the squad number by the flag, the power, and the troops "now / capacity".
  function squadHeaderImages(img) {
    const u = img.width / 1054;
    return {squad: inkImage(img, 80 * u, 160 * u, 80 * u, 65 * u, WHITE_200), power: inkImage(img, 420 * u, 160 * u, 320 * u, 65 * u, WHITE_215), troops: inkImage(img, 380 * u, 1250 * u, 320 * u, 70 * u, WHITE_200)};
  }
  const squadDigit = t => { const m = String(t || '').replace(/\s/g, '').match(/^([1-4])$/); return m ? +m[1] : null; };
  const squadPower = t => { const m = String(t || '').replace(/\s/g, '').match(/^(\d{1,3}(?:,\d{3})+)$/); return m ? +m[1].replace(/,/g, '') : null; };
  function squadTroops(t) {
    const m = String(t || '').replace(/\s/g, '').match(/^(\d{1,3}(?:,\d{3})*)\/(\d{1,3}(?:,\d{3})*)$/);
    return m ? {now: +m[1].replace(/,/g, ''), cap: +m[2].replace(/,/g, '')} : null;
  }
  // Light cards: the troop capacity popup, and each row of the Soldier tab.
  const CARD_INK = (r, g, b) => r > 205 && r < 238 && g > 200 && b > 190 && b < 228 && r - b < 22 && r >= b;
  function lightCards(img, bottom = img.height) {
    const W = img.width, H = Math.min(img.height, Math.round(bottom)), u = W / 1054, d = img.data, step = Math.max(1, Math.round(4 * u)), gw = Math.ceil(W / step), gh = Math.ceil(H / step), m = new Uint8Array(gw * gh);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const i = ((y * step) * W + x * step) * 4; m[y * gw + x] = CARD_INK(d[i], d[i + 1], d[i + 2]) ? 1 : 0; }
    const seen = new Uint8Array(gw * gh), out = [];
    for (let i = 0; i < gw * gh; i++) {
      if (!m[i] || seen[i]) continue;
      const st = [i]; seen[i] = 1; let x0 = gw, x1 = 0, y0 = gh, y1 = 0, n = 0;
      while (st.length) { const p = st.pop(), x = p % gw, y = (p - x) / gw; n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; for (const q of [p - 1, p + 1, p - gw, p + gw]) if (q >= 0 && q < gw * gh && m[q] && !seen[q]) { seen[q] = 1; st.push(q); } }
      const w = (x1 - x0 + 1) * step, h = (y1 - y0 + 1) * step;
      if (w / u > 300 && h / u > 80 && n * step * step > 0.4 * w * h) out.push({x: x0 * step, y: y0 * step, w, h});
    }
    return out.sort((a, b) => a.y - b.y);
  }
  const cardImage = (img, c) => inkImage(img, c.x, c.y, c.w, c.h, (r, g, b) => r + g + b < 330, 2);
  // The count at the right of a line of a card, read again on its own with digits only.
  // The count is white with a dark edge on the light card; its fill is read. Commas are dropped (any mark less
  // than half a digit's height), since OCR reads them as digits.
  const cardNumberImage = (img, c, line) => { const s = 2, y0 = c.y + line.b[1] / s, y1 = c.y + line.b[3] / s, pad = (y1 - y0) * 0.3; return dropSmall(inkImage(img, c.x + c.w * 0.62, y0 - pad, c.w * 0.38, y1 - y0 + 2 * pad, (r, g, b) => Math.min(r, g, b) > 238 && Math.max(r, g, b) - Math.min(r, g, b) < 12, 2)); };
  function dropSmall(im) {
    const W = im.width, H = im.height, d = im.data, seen = new Uint8Array(W * H), parts = [];
    for (let i = 0; i < W * H; i++) {
      if (seen[i] || d[i * 4]) continue;
      const st = [i], px = []; seen[i] = 1; let y0 = H, y1 = 0;
      while (st.length) { const p = st.pop(), y = Math.floor(p / W); px.push(p); if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (const q of [p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < W * H && !seen[q] && !d[q * 4] && Math.abs((q % W) - (p % W)) <= 1) { seen[q] = 1; st.push(q); } }
      parts.push({px, h: y1 - y0 + 1});
    }
    const top = Math.max(0, ...parts.map(p => p.h));
    for (const p of parts) if (p.h < top * 0.5) for (const q of p.px) d[q * 4] = d[q * 4 + 1] = d[q * 4 + 2] = 255;
    return im;
  }
  // "Hero Level 1,900": a label and a number. The popup's first line is the total.
  function capacityLines(lines) {
    const parts = {}; let total = null, head = false;
    for (const t of lines) {
      const m = String(t).match(/^([A-Za-z][A-Za-z ]*?)\s*[:.]?\s*(\d{1,3}(?:,\d{3})*)\s*$/), label = norm(m ? m[1] : t);
      if (/troop capacity/.test(label)) { head = true; if (m) total = +m[2].replace(/,/g, ''); continue; }
      if (m && label) parts[label] = +m[2].replace(/,/g, '');
    }
    if (!head || !Object.keys(parts).length) return null;
    return {total, parts, sum: Object.values(parts).reduce((a, b) => a + b, 0)};
  }
  // A Soldier tab row: the troop's name, matched to the game's troop list (which gives type and tier), and the count.
  function troopRow(text, arms) {
    const m = String(text || '').match(/^(.*?[A-Za-z])\W*\s+(\d[\d,.\s¥]*)$/) || [null, text, ''];
    const hit = matchName(m[1], arms.map(a => ({id: a.id, name: a.name})));
    if (!hit) return null;
    const a = arms.find(x => x.id === hit.id);
    return {arm: a.id, name: a.name, line: a.line, tier: a.tier};
  }
  // A row's count, read twice: in the line (its comma may read as another mark) and on its own as digits only.
  // It counts only when both give the same digits.
  function troopCount(line, digits) {
    const a = (String(line || '').match(/(\d[\d,.\s¥']*)$/) || ['', ''])[1].replace(/\D/g, ''), b = String(digits || '').replace(/\s/g, '');
    return a && a === b ? +a : null;
  }
  /* Joins the reads of one or more Edit Troops screenshots. Each read is {shot, tab, squad, power, troops,
     tiles: [{badge, hero, ticked}] in reading order, capacity, rows: [{arm, line, tier, count}]}.
     A squad's heroes are the tiles whose badge carries its number, read on any of the screenshots. A squad
     holds 5, and its heroes aren't always listed together, so a lineup is taken only once all 5 are named.
     Type and tier come from the Soldier tab; with rows of different troops, only what they share is set. */
  function mergeSquadReads(reads) {
    const out = {}, flags = [], badgeOf = {};
    let anyUnsure = false;
    const sq = n => out[n] ||= {n, shots: [], power: null, lineup: null, seen: [], shown: 0, rows: null, troops: null, capacity: null, flags: []};
    for (const r of reads) {
      if (r.squad) {
        const s = sq(r.squad); s.shots.push(r.shot);
        if (r.power != null) { if (s.power != null && s.power !== r.power) s.flags.push({type: 'squad-power-differ'}); s.power = r.power; }
        if (r.troops) s.troops = r.troops;
        if (r.capacity) s.capacity = r.capacity;
        if (r.tab === 'soldier' && r.rows) {
          if (s.rows !== null && s.rows.map(x => x.arm).join() !== r.rows.map(x => x.arm).join()) s.rowsDiffer = true;
          s.rows = r.rows;
        }
      }
      if (r.tab !== 'heroes') continue;
      // A ticked tile is in the squad on screen, so its badge must carry that number.
      if (r.squad && r.tiles.some(t => t.ticked && t.badge != null && t.badge !== r.squad)) flags.push({type: 'squad-tick', shot: r.shot});
      // The badge is what places a hero, not where its tile sits: the game doesn't always list a squad's heroes
      // together (Shawn's Squad 4 has 4 heroes in row 4 and its 5th further down, after a hero in no squad).
      // So a squad's lineup is only known once all 5 of its heroes have been seen, on any mix of screenshots.
      const count = {};
      for (const t of r.tiles) {
        if (t.badge == null) { anyUnsure = true; continue; }
        count[t.badge] = (count[t.badge] || 0) + 1;
        if (!(t.badge >= 1 && t.badge <= 4)) continue;
        const s = sq(t.badge);
        s.shown = Math.max(s.shown || 0, count[t.badge]);
        if (!t.hero) continue;
        if (t.hero in badgeOf && badgeOf[t.hero] !== t.badge) flags.push({type: 'squad-hero-differ', hero: t.hero});
        badgeOf[t.hero] = t.badge;
        if (!s.seen.includes(t.hero)) s.seen.push(t.hero);
      }
    }
    for (const s of Object.values(out)) if (s.seen.length === 5) s.lineup = s.seen.slice();
      else if (s.seen.length > 5) s.flags.push({type: 'squad-lineup-differ'});
    const moved = new Set(flags.filter(f => f.type === 'squad-hero-differ').map(f => f.hero));
    for (const s of Object.values(out)) {
      if (s.lineup && s.lineup.some(h => moved.has(h))) s.flags.push({type: 'squad-lineup-differ'});
      if (s.rowsDiffer) { s.flags.push({type: 'squad-rows-differ'}); s.rows = null; }
      if (s.lineup && s.flags.some(f => f.type === 'squad-lineup-differ')) s.lineup = null;
      // Fewer than 5 seen: a hero whose face or badge didn't read may be one of them; otherwise the rest are further down the list.
      // A ticked tile that didn't read is usually a hero already seen elsewhere, so it only counts when one screenshot shows more of the squad than were named.
      if (!s.lineup && s.seen.length <= 5 && s.shown) s.flags.push({type: s.shown > s.seen.length || anyUnsure ? 'squad-face' : 'squad-partial', found: s.seen.length});
      if (s.rows) {
        const lines = new Set(s.rows.map(x => x.line)), tiers = new Set(s.rows.map(x => x.tier));
        s.type = lines.size === 1 ? ['shooters', 'assaulters', 'riders'][[...lines][0] - 1] : null;
        s.tier = lines.size === 1 && tiers.size === 1 ? [...tiers][0] : null;
        if (s.rows.length > 1) s.flags.push({type: 'squad-mixed'});
        const counted = s.rows.every(x => x.count != null) ? s.rows.reduce((a, x) => a + x.count, 0) : null;
        s.counted = counted != null && s.troops ? counted === s.troops.now : null;
      }
      if (s.capacity && s.troops) s.capacityOk = s.capacity.sum === s.troops.cap;
    }
    return {squads: Object.values(out).sort((a, b) => a.n - b.n), flags: [...new Map(flags.map(f => [JSON.stringify(f), f])).values()]};
  }

  // A grey copy of part of a screenshot, light text made dark (the vehicle screens are light on dark).
  function invertImage(img, x0, y0, w, h, scale = 2) {
    x0 = Math.round(x0); y0 = Math.round(y0); w = Math.round(w); h = Math.round(h);
    const W = w * scale, H = h * scale, out = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const sx = x0 + Math.floor(x / scale), sy = y0 + Math.floor(y / scale), o = (y * W + x) * 4;
      let v = 255;
      if (sx >= 0 && sy >= 0 && sx < img.width && sy < img.height) { const i = (sy * img.width + sx) * 4; v = 255 - (img.data[i] + img.data[i + 1] + img.data[i + 2]) / 3; }
      out[o] = out[o + 1] = out[o + 2] = v; out[o + 3] = 255;
    }
    return {width: W, height: H, data: out};
  }
  // The parts of a vehicle screen that are read: the panel in the lower middle (every screen), the modifier
  // rank under the badge top left, and the level badge (Upgrade screen).
  function vehicleImages(img) {
    const W = img.width, H = img.height;
    return {main: invertImage(img, 0, H * 0.56, W, H * 0.30), rank: invertImage(img, 0, H * 0.17, W * 0.3, H * 0.11),
      level: inkImage(img, W * 0.02, H * 0.785, W * 0.22, H * 0.04, (r, g, b) => Math.min(r, g, b) > 200, 2)};
  }

  /* ---- Refugees: the Refugee List and a refugee's own popup ----
     Cards sit in four columns on the list's light grey panel. A card's grade shows in the colour of the strip
     under its name, a blue house badge top right means the refugee works in a building, and its stars sit in
     a row above the name: gold, grey, or a half-gold star while pieces are part way to the next one. */
  const REF_GRADE = {S: (r, g, b) => r > 235 && g > 185 && g < 228 && b < 175, A: (r, g, b) => b > 238 && r > 200 && g < 200,
    B: (r, g, b) => b > 238 && g > 205 && r < 210, C: (r, g, b) => g > 228 && r < 205 && b < 215};
  function refugeeCards(img) {
    const W = img.width, H = img.height, px = (x, y) => { const i = (y * W + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
    const panel = ([r, g, b]) => Math.abs(r - 219) < 9 && Math.abs(g - 216) < 9 && Math.abs(b - 209) < 11;
    const cw = Math.round(0.214 * W), out = [];
    for (const [col, f] of [0.043, 0.275, 0.507, 0.74].entries()) {
      const x = Math.round((f + 0.02) * W);
      let top = -1, run = 0;
      for (let y = Math.round(0.07 * H); y < H * 0.85; y++) {
        const bg = panel(px(x, y));
        if (top < 0) { if (!bg) { top = y; run = 0; } continue; }
        if (!bg) { run = 0; continue; }
        if (++run > 6) {
          const bot = y - run;
          // A card cut off by the top or bottom of the list is left for the screenshot that shows it whole.
          if (bot - top > 1.4 * cw && bot - top < 1.6 * cw) out.push({col, x0: Math.round(f * W), y0: top, y1: bot, w: cw});
          top = -1;
        }
      }
    }
    return out.sort((a, b) => a.y0 - b.y0 > 20 ? 1 : b.y0 - a.y0 > 20 ? -1 : a.col - b.col);
  }
  function refugeeCard(img, c) {
    const W = img.width, px = (x, y) => { const i = (Math.round(y) * W + Math.round(x)) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
    const box = (x0, y0, x1, y1, test) => { let n = 0; for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) if (test(...px(x, y))) n++; return n; };
    // The strip is read at both ends, since a "Text Rating" stamp can cover one of them.
    let grade = null;
    for (const [a, b] of [[0.02, 0.12], [0.86, 0.96]]) {
      const votes = Object.entries(REF_GRADE).map(([g, t]) => [g, box(c.x0 + a * c.w, c.y0 + 1.33 * c.w, c.x0 + b * c.w, c.y0 + 1.45 * c.w, t)]).sort((x, y) => y[1] - x[1]);
      if (votes[0][1] > 20 && votes[0][1] > 3 * votes[1][1]) { if (grade && grade !== votes[0][0]) { grade = null; break; } grade = votes[0][0]; }
    }
    // The badge's ring is a dark navy that no card frame uses (a blue card's frame is lighter).
    // On the samples a badge gives 89 to 106 such points and a card without one 27 at most.
    const badge = box(c.x0 + 0.78 * c.w, c.y0, c.x0 + c.w, c.y0 + 0.2 * c.w, (r, g, b) => r < 80 && b > 90 && b < 140 && b - r > 40) > 60;
    // Star gold is brighter than the orange card behind it; grey stars are near neutral.
    const gold = (r, g, b) => r > 225 && g > 140 && (b < 46 || (g > 195 && b < 110)), grey = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b) < 25 && r > 105 && r < 175;
    let marks = '';
    for (let i = 0; i < 5; i++) {
      // A star part way filled is grey with a little gold (on Eric's card, only its top point), so any gold in a
      // grey star counts as part way.
      const cx = c.x0 + (0.168 + 0.177 * i) * c.w, r = 0.08 * c.w, y0 = c.y0 + 0.88 * c.w, y1 = c.y0 + 1.03 * c.w;
      const a = box(cx - r, y0, cx + r, y1, gold), b = box(cx - r, y0, cx + r, y1, grey), f = a / Math.max(1, a + b);
      marks += a + b < 12 ? '?' : f > 0.6 ? 'g' : a <= 1 ? 'o' : a >= 3 && f < 0.5 ? 'h' : '?';
    }
    // Gold fills from the left: whole stars, then at most one half star, then grey.
    const m = marks.match(/^(g*)(h?)(o*)$/);
    const stars = m ? {full: m[1].length, half: !!m[2]} : null;
    return {grade, badge, stars, marks};
  }
  // True when the list's first row sits at the top of the panel and empty panel follows its last row, so
  // nothing is scrolled out of sight.
  function refugeeListWhole(img, cards) {
    if (!cards.length) return false;
    const top = Math.min(...cards.map(c => c.y0)), bottom = Math.max(...cards.map(c => c.y1)), W = img.width;
    if (top > 0.115 * img.height) return false;
    // A card cut off by the bottom of the list means more below.
    for (const f of [0.063, 0.295, 0.527, 0.76]) for (let y = Math.round(bottom + 0.03 * W); y < 0.79 * img.height; y += 3) {
      const i = (y * W + Math.round(f * W)) * 4;
      if (Math.abs(img.data[i] - 219) > 10 || Math.abs(img.data[i + 1] - 216) > 10 || Math.abs(img.data[i + 2] - 209) > 12) return false;
    }
    return true;
  }
  // The Refugee List's light grey panel shows at its left edge; a popup darkens it.
  function isRefugeeList(img) {
    const i = (Math.round(img.height * 0.5) * img.width + Math.round(img.width * 0.015)) * 4;
    return Math.abs(img.data[i] - 219) < 10 && Math.abs(img.data[i + 1] - 216) < 10 && Math.abs(img.data[i + 2] - 209) < 12;
  }
  // The name (white, outlined) and job (dark, on the grade strip) of a card.
  function refugeeCardImages(img, c) {
    return {name: inkImage(img, c.x0 + 0.02 * c.w, c.y0 + 1.09 * c.w, 0.96 * c.w, 0.18 * c.w, (r, g, b) => Math.min(r, g, b) > 215, 3),
      job: inkImage(img, c.x0 + 0.02 * c.w, c.y0 + 1.31 * c.w, 0.96 * c.w, 0.15 * c.w, (r, g, b) => r + g + b < 420, 3)};
  }
  // A card's job. The "Text Rating" stamp can cover the end of one, so a first word that reads cleanly and
  // starts exactly one job's name is enough. jobs: [{id, name}].
  function refugeeJob(text, jobs) {
    const hit = matchName(String(text || '').trim(), jobs);
    if (hit) return hit.id;
    const first = norm(text).split(' ')[0];
    if (first.length < 5) return null;
    const starts = jobs.filter(j => norm(j.name).split(' ')[0] === first);
    return starts.length === 1 ? starts[0].id : null;
  }
  /* A refugee's popup (tap a card): name, job, the building and its level, and the bonus now -> next, which
     belongs to one star and piece step only. The header's colour is the grade. */
  function refugeePopupImages(img) {
    const u = img.width / 1054, at = (x, y, w, h, ink) => inkImage(img, x * u, y * u, w * u, h * u, ink, 2);
    return {name: at(70, 1120, 260, 70, (r, g, b) => r > 215 && g > 140 && b < 150), job: at(70, 1185, 200, 40, (r, g, b) => Math.min(r, g, b) > 200),
      stat: at(680, 1262, 320, 52, (r, g, b) => Math.min(r, g, b) > 238), label: invertImage(img, 90 * u, 1258 * u, 500 * u, 56 * u),
      building: at(760, 1005, 240, 100, (r, g, b) => Math.min(r, g, b) > 200)};
  }
  function refugeePopupGrade(img) {
    const u = img.width / 1054, i = (Math.round(1200 * u) * img.width + Math.round(75 * u)) * 4, [r, g, b] = [img.data[i], img.data[i + 1], img.data[i + 2]];
    return r > 150 && r > g + 60 && g > b + 30 ? 'S' : b > g + 40 && r > g + 20 ? 'A' : b > r + 40 && b > g ? 'B' : g > r + 30 && g > b ? 'C' : null;
  }
  const refNum = t => { const m = String(t || '').replace(/,/g, '').match(/[\d.]+/); return m ? +m[0] : null; };
  /* roles: extras.refugees.roles keyed by building id. Returns the job's building and the exact step. */
  function readRefugeePopup(t, roles) {
    const flags = [], out = {kind: 'popup', name: null, job: null, building: null, grade: t.grade || null, code: null, flags};
    out.name = (String(t.name || '').match(/[A-Za-z][A-Za-z'-]+/) || [])[0] || null;
    const jobs = Object.entries(roles).map(([id, r]) => ({id, name: r.job}));
    const id = refugeeJob(t.job, jobs);
    if (!id) { flags.push({type: 'ref-job'}); return out; }
    const job = {id}; out.building = id; out.job = roles[id].job;
    const lv = String(t.building || '').match(/Lv\.?\s*(\d{1,2})/i); if (lv) out.level = +lv[1];
    const nums = String(t.stat || '').replace(/,/g, '').match(/\d+(?:\.\d+)?/g) || [], now = nums.length ? +nums[0] : null, next = nums.length > 1 ? +nums[1] : null;
    const role = roles[job.id], start = {C: 1, B: 2, A: 3, S: 29}, fits = [];
    for (const [g, tables] of Object.entries(role.grades)) {
      if (out.grade && g !== out.grade) continue;
      // Each bonus line has its own table; a line with one value doesn't move with stars, so says nothing.
      for (const tb of tables) if (tb && tb.length > 1)
        for (let s = 0; s < tb.length; s++) if (tb[s] === now && (next == null ? s === tb.length - 1 : tb[s + 1] === next) && !fits.includes(start[g] + s)) fits.push(start[g] + s);
    }
    if (fits.length === 1) out.code = fits[0]; else flags.push({type: fits.length ? 'ref-step-many' : 'ref-step'});
    return out;
  }
  const refCode = (grade, stars) => ({C: 1, B: 2}[grade] || (grade === 'A' ? 3 : 29) + stars.full * 5);
  /* Joins list cards and popups. Only refugees with a house badge work in a building. The list shows whole stars
     and half stars, not pieces: a half star needs the refugee's popup for its exact step. A job is set only when
     every one of its refugees is exact and the list is known to be whole: every slot in its buildings full, or
     a list that starts and ends on one screenshot. o.copies[building] lists the planner keys of the copies built,
     in order, and o.slotKey(copyKey, slot) names a slot. */
  function mergeRefugeeReads(reads, roles, o) {
    const flags = [], byJob = {}, jobOf = {};
    for (const [id, r] of Object.entries(roles)) jobOf[norm(r.job).replace(/ /g, '')] = id;
    const pops = reads.filter(r => r.kind === 'popup' && r.code != null);
    for (const r of reads.filter(x => x.kind === 'list')) {
      const here = {};
      for (const c of r.cards) {
        if (c.badge && !c.building) flags.push({type: 'ref-unread', shot: r.shot, name: c.name});
        if (!c.badge || !c.building) continue;
        const key = [c.building, c.name, c.grade].join('|');
        (here[key] ||= []).push(c);
      }
      for (const [key, list] of Object.entries(here)) {
        const b = list[0].building, j = byJob[b] ||= {seen: {}, ended: false, shots: []};
        if (!j.shots.includes(r.shot)) j.shots.push(r.shot);
        const prev = j.seen[key];
        if (!prev || list.length > prev.length) j.seen[key] = list;
      }
      // A list that starts and ends on one screenshot shows every refugee of the jobs on it.
      if (r.whole) for (const b of Object.keys(here).map(k => k.split('|')[0])) byJob[b].ended = true;
    }
    const values = {}, jobs = [];
    for (const [b, j] of Object.entries(byJob)) {
      const people = Object.values(j.seen).flat(), codes = [], unsure = [];
      for (const c of people) {
        const pop = pops.find(p => p.building === b && p.name && c.name && norm(p.name) === norm(c.name) && (!p.grade || p.grade === c.grade));
        if (pop && (c.grade === 'S' || c.grade === 'A') && c.stars && Math.floor((pop.code - (c.grade === 'S' ? 29 : 3)) / 5) !== c.stars.full) { flags.push({type: 'ref-popup-differ', name: c.name}); unsure.push(c.name); continue; }
        if (pop) codes.push(pop.code);
        else if (c.grade === 'C' || c.grade === 'B') codes.push(refCode(c.grade));
        else if (!c.stars) unsure.push(c.name);
        else if (c.stars.half) { flags.push({type: 'ref-half', name: c.name, building: b}); unsure.push(c.name); }
        else codes.push(refCode(c.grade, c.stars));
      }
      const keys = o.copies[b] || [], slots = 4 * keys.length, job = {building: b, job: roles[b].job, count: people.length, slots, codes, unsure, shots: j.shots};
      jobs.push(job);
      if (people.length > slots) { flags.push({type: 'ref-too-many', building: b, count: people.length, slots}); continue; }
      if (unsure.length) continue;
      job.whole = people.length === slots || j.ended;
      // The game doesn't say which copy of a building a refugee works in, so the best go to the first copies.
      codes.sort((a, b2) => b2 - a);
      if (!job.whole) { flags.push({type: 'ref-part', building: b, count: people.length, slots}); continue; }
      for (let i = 0; i < slots; i++) values[o.slotKey(keys[Math.floor(i / 4)], i % 4)] = codes[i] || 0;
      job.set = true;
    }
    return {values, flags, jobs};
  }

  /* ---- Vehicle: the Upgrade screen, the Modify screen and the Exterior Module popups ----
     Each reader takes the text lines OCR found on its screen (planner.js does the OCR) and returns only what
     it can pin down; everything else is a flag. */
  const digitsOf = t => String(t || '').replace(/[^\d]/g, '');
  const bigNumber = t => { const m = String(t || '').match(/\d{1,3}(?:[,.]\d{3})+/g); return m ? +digitsOf(m[m.length - 1]) : null; };
  function vehicleShotKind(texts) {
    const t = texts.join('\n');
    if (/EXP\s*[\d,.]+\s*\/\s*[\d,.]+/i.test(t)) return 'module';
    if (/Phase\s*\d+\s*:/i.test(t)) return 'modify';
    if (/\d{3,6}\D{1,6}\d{3,6}/.test(t) && bigNumber(t)) return 'upgrade';
    return null;
  }
  /* Upgrade screen: the form's name, vehicle power, the ATK and DEF now and next (they belong to one level
     only, so they check the level badge), and the modifier rank under the badge top left. */
  function readVehicleUpgrade(main, rank, levelText, o) {
    const flags = [], out = {kind: 'upgrade', level: null, power: null, form: null, rank: null, flags};
    for (const l of main) { const f = matchName(l, o.forms.map(n => ({id: n, name: n}))); if (f) { out.form = f.id; break; } }
    out.power = bigNumber(main.find(l => /\d{1,3}(?:[,.]\d{3}){2,}/.test(l)));
    // A grouped number like 11,731,047 is the power, never a now -> next pair.
    const pairs = main.map(l => String(l).replace(/\d{1,3}(?:[,.]\d{3})+/g, ' ').match(/(\d{3,6})\D{1,6}(\d{3,6})/)).filter(Boolean).map(m => [+m[1], +m[2]]);
    const lv = (String(levelText || '').match(/Lv\.?\s*(\d{1,3})/i) || [])[1];
    const fits = n => pairs.length >= 2 && o.levels[n] && o.levels[n + 1] && o.levels[n][0] === pairs[0][0] && o.levels[n][1] === pairs[1][0] && o.levels[n + 1][0] === pairs[0][1] && o.levels[n + 1][1] === pairs[1][1];
    if (lv && +lv <= o.maxLevel) {
      out.level = +lv;
      if (pairs.length >= 2 && !fits(+lv)) { flags.push({type: 'vehicle-level'}); out.level = null; }
    } else if (pairs.length >= 2) {
      const all = Object.keys(o.levels).map(Number).filter(fits);
      if (all.length === 1) out.level = all[0]; else flags.push({type: 'vehicle-level'});
    } else flags.push({type: 'vehicle-level'});
    // The rank sits under a percentage and the badge, which OCR also returns; only the word lines are its name.
    // "Master Modifier" is the tail of "Grandmaster Modifier", so a name read in full wins outright.
    const rt = rank.filter(l => /^[A-Za-z][A-Za-z ]+$/.test(String(l).trim())).join(' '), rk = norm(rt).replace(/ /g, '');
    const exact = o.ranks.findIndex(n => norm(n).replace(/ /g, '') === rk);
    const r = exact >= 0 ? {id: String(exact)} : matchName(rt, o.ranks.map((n, i) => ({id: String(i), name: n})));
    if (r) out.rank = +r.id; else flags.push({type: 'vehicle-rank'});
    return out;
  }
  /* The Modify screen's progress bar: one segment per phase, orange when done and grey when not. */
  function modBar(img) {
    const W = img.width, H = img.height, px = (x, y) => { const i = (y * W + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
    const kind = ([r, g, b]) => r > 200 && g > 100 && g < 190 && b < 90 ? 'o' : Math.max(r, g, b) - Math.min(r, g, b) < 25 && r > 90 ? 'g' : '.';
    for (let y = Math.round(H * 0.6); y < Math.round(H * 0.85); y += 2) {
      const runs = [];
      let x = 0;
      while (x < W) {
        const k = kind(px(x, y)); let e = x;
        while (e < W && kind(px(e, y)) === k) e++;
        if (k !== '.' && e - x >= W * 0.04) runs.push({k, x0: x, x1: e});
        x = e;
      }
      if (runs.length < 3) continue;
      const w = runs.map(r => r.x1 - r.x0).sort((a, b) => a - b), mid = w[w.length >> 1];
      if (runs.some(r => Math.abs(r.x1 - r.x0 - mid) > mid * 0.15) || runs.some((r, i) => i && r.x0 - runs[i - 1].x1 > W * 0.012)) continue;
      const k = runs.map(r => r.k).join('');
      if (!/^o*g*$/.test(k) || (runs[runs.length - 1].x1 - runs[0].x0) < W * 0.6) continue;
      return {filled: k.split('o').length - 1, total: runs.length};
    }
    return null;
  }
  /* Modify screen. The node is found from what the screen shows: its phase count (bar segments), the hero
     ATK or DEF now and next (which also gives the phases done), and the troop bonuses listed by phase.
     When several nodes fit, the title, the form named in [brackets] or the vehicle form from the Upgrade
     screen decides; otherwise it's flagged. Nodes unlock one after another, so every earlier node is done. */
  function readModify(lines, bar, o) {
    const flags = [], out = {kind: 'modify', node: null, done: null, flags};
    const text = lines.join('\n'), title = lines.find(l => /[A-Za-z]{3}/.test(l)) || '';
    const hero = text.match(/\b(ATK|DEF)\b\D{0,6}?(\d+)\D{1,6}(\d+)/i);
    const phases = [...text.matchAll(/Phase\s*(\d+)\s*:\s*([A-Za-z' ]+?)\s*(\d+(?:\.\d+)?)\s*%/gi)].map(m => ({phase: +m[1], name: m[2].trim().toLowerCase(), gain: +m[3]}));
    const brackets = [...text.matchAll(/\[([^\]]+)\]/g)].map(m => m[1].trim());
    const effId = name => Object.keys(o.effectNames).find(id => o.effectNames[id][0].toLowerCase() === name);
    let fits = o.nodes.map(n => {
      if (bar && n.max !== bar.total) return null;
      let done = bar ? bar.filled : null;
      if (hero) {
        const i = hero[1].toUpperCase() === 'ATK' ? 0 : 1, a = +hero[2], b = +hero[3];
        const ds = []; for (let d = 0; d < n.max; d++) if ((d ? n.v[d - 1][i] : 0) === a && n.v[d][i] === b) ds.push(d);
        if (done == null) { if (ds.length !== 1) return null; done = ds[0]; } else if (!ds.includes(done)) return null;
      }
      if (done == null) return null;
      const rewards = o.phaseRewards(n.st, done);
      for (const p of phases) if (!rewards.some(r => r.phase === p.phase && Math.abs(r.gain - p.gain) < 1e-6 && r.id === effId(p.name))) return null;
      return {n, done};
    }).filter(Boolean);
    if (!hero && !phases.length) fits = [];
    const pick = test => { const f = fits.filter(test); if (f.length === 1) fits = f; };
    if (fits.length > 1) pick(f => matchName(title, [{id: 'x', name: f.n.name}]));
    if (fits.length > 1 && brackets.length) pick(f => f.n.name === brackets[brackets.length - 1]);
    if (fits.length > 1 && o.after != null) pick(f => f.n.order > o.after.from && f.n.order <= o.after.to);
    if (fits.length === 1) { out.node = fits[0].n.node; out.done = fits[0].done; }
    else flags.push({type: fits.length ? 'modify-many' : 'modify-none'});
    return out;
  }
  /* Exterior Module popup: the module's name and power, its three stats, Lv and the EXP bar. The slot stat
     (ATK or DEF, in the field or in siege attacks or defense) names the module on its own as well. The level
     and EXP are taken only when the model gives exactly the power and stats shown. */
  const slotPlace = t => /field/i.test(t) ? 'field' : /siege\s*att/i.test(t) ? 'attack' : /siege\s*def/i.test(t) ? 'defense' : null;
  function readModule(lines, o) {
    const flags = [], out = {kind: 'module', id: null, level: null, exp: null, power: null, flags};
    const titleLine = lines.find(l => /\d{1,3}(?:[,.]\d{3})+\s*$/.test(l) && /[A-Za-z]{3}/.test(l) && !/EXP/i.test(l));
    out.power = titleLine ? bigNumber(titleLine) : null;
    const byName = titleLine ? matchName(titleLine.replace(/[\d,.]+\s*$/, '').replace(/^[^A-Za-z]*\W\s*/, ''), o.parts) : null;
    const stats = lines.map(l => String(l).match(/^(.*?(?:Troop|ATK|DEF|HP|DMG).*?)\s(\d+(?:\.\d+)?)\s*%\s*$/i)).filter(Boolean).map(m => ({label: m[1], value: +m[2]}));
    const slot = stats.find(st => slotPlace(st.label));
    const bySlot = slot ? o.parts.find(p => p.kind === (/ATK/i.test(slot.label) ? 'atk' : 'def') && slotPlace(p.slot) === slotPlace(slot.label)) : null;
    if (byName && bySlot && byName.id !== bySlot.id) flags.push({type: 'module-name'});
    else out.id = (bySlot || byName || {}).id || null;
    if (!out.id) { flags.push({type: 'module-name'}); return out; }
    const kind = o.parts.find(p => p.id === out.id).kind;
    const e = lines.join(' ').match(/EXP\s*([\d,.]+)\s*\/\s*([\d,.]+)/i), have = e ? +digitsOf(e[1]) : null, need = e ? +digitsOf(e[2]) : null;
    const vals = stats.map(st => st.value), fits = [];
    for (let lv = 1; lv <= o.mods.levels.length; lv++) {
      if (need != null && o.pool[lv - 1] !== need) continue;
      const pct = need ? Math.floor(have / need * 100) : 0, m = o.moduleStats(o.mods, kind, lv, pct);
      if (out.power != null && m.power !== out.power) continue;
      if (vals.length === 3 && (vals[0] !== m.slot || vals[1] !== m.main || vals[2] !== m.third)) continue;
      if (out.power == null && vals.length < 3) continue;
      fits.push(lv);
    }
    if (fits.length === 1) { out.level = fits[0]; out.exp = need ? have : 0; }
    else flags.push({type: fits.length ? 'module-many' : 'module-fit'});
    return out;
  }
  /* Joins the vehicle reads into planner values. o.nodes is every Modify node in game order. */
  function mergeVehicleReads(reads, o) {
    const values = {}, flags = [], settings = {}, seen = {};
    const put = (k, v, type) => { if (k in seen && seen[k] !== v) { flags.push({type, key: k}); delete values[k]; seen[k] = NaN; return; } if (Number.isNaN(seen[k])) return; seen[k] = v; values[k] = v; };
    const ups = reads.filter(r => r.kind === 'upgrade'), mods = reads.filter(r => r.kind === 'modify' && r.node != null);
    for (const r of ups) { if (r.level != null) put('v:level', r.level, 'vehicle-differ'); if (r.rank != null) { if ('vehicleRank' in settings && settings.vehicleRank !== r.rank) flags.push({type: 'vehicle-differ', key: 'rank'}); settings.vehicleRank = r.rank; } }
    if (mods.length) {
      const cur = mods.reduce((a, r) => { const n = o.nodes.find(x => x.node === r.node); return !a || n.order > a.n.order || (n.order === a.n.order && r.done > a.done) ? {n, done: r.done} : a; }, null);
      if (mods.some(r => r.node === cur.n.node && r.done !== cur.done)) flags.push({type: 'modify-differ'});
      // The game opens Modify on the node being worked on. A full node may be an earlier one the player
      // tapped back to, so the nodes after it are left as they are and flagged, not set to 0.
      const full = cur.done >= cur.n.maxLevel && o.nodes.some(n => n.order > cur.n.order);
      if (full) flags.push({type: 'modify-later', node: cur.n.node});
      for (const n of o.nodes) if (!full || n.order <= cur.n.order) values['m:' + n.node] = n.order < cur.n.order ? n.maxLevel : n.order === cur.n.order ? cur.done : 0;
      const form = ups.find(r => r.form)?.form;
      if (form) {
        let made = '';
        for (const n of o.nodes) if (o.forms.includes(n.name) && values['m:' + n.node] >= n.maxLevel) made = n.name;
        if (made !== form) flags.push({type: 'vehicle-form', form, made});
      }
    }
    for (const r of reads.filter(x => x.kind === 'module' && x.level != null)) {
      const i = o.parts.findIndex(p => p.id === r.id);
      put('part:' + i, r.level, 'module-differ'); put('cfg:partexp:' + i, r.exp, 'module-differ');
    }
    const power = ups.map(r => r.power).filter(x => x != null);
    return {values, settings, flags, power: power.length ? Math.max(...power) : null, modules: reads.filter(x => x.kind === 'module' && x.id).map(r => ({id: r.id, power: r.power, level: r.level}))};
  }

  return {refugeeJob, refugeeListWhole, isRefugeeList, refugeeCards, refugeeCard, refugeeCardImages, refugeePopupImages, refugeePopupGrade, readRefugeePopup, mergeRefugeeReads, invertImage, vehicleImages, vehicleShotKind, readVehicleUpgrade, modBar, readModify, readModule, mergeVehicleReads, squadTab, squadBadges, squadTiles, badgeDigit, squadFace, faceBottom, iconGray, faceScore, matchFace, isTicked, badgeImages, squadHeaderImages, squadDigit, squadPower, squadTroops, lightCards, cardImage, cardNumberImage, capacityLines, troopRow, troopCount, mergeSquadReads,
    inkImage, labelGlyphs, confirmLabel, colorWords, RESEARCH_INK, strictInk, wordImage, researchLabel, treeTitleImage, placeTreeShot, overviewNameImages, treeNameCost, assignTrees, gearPlusImage, plusDigit, mergeHeroReads, heroNameImage, heroNameBand, joinUnnamed, scaleImage, heroPowerImage, heroPowerText, heroPowerLines, heroScreenStats, heroLevelImage, solveHeroScreen, heroGear, gearHexes, readHeroShot, solveHero, whichTab, readLevel, levelGlyphs, nameImage, levelImage, popupMasks, glyphs, vector, classifyDigit, loadTemplates, encodeTemplate,
    buildingNames, matchName, findGrid, slotTiles, grayOf, slotDiff, alignShots, joinShots, assign, orderFlags, pluginParts, matchPlugin, pluginLevels, readPlugin, assignPlugins, isStarUp, skillSlots, powerReads, statValue, readStarUp, GW, GH};
});

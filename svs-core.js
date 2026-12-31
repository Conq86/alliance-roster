(function (root) {
  'use strict';
  // SvS (state vs state) war plans around the enemy capital: the shape of a plan and every check on it,
  // as pure functions so the page, the editor and the tests share them. The map is a square grid of game
  // tiles, numbered as the game numbers them (x, y). data/svs/map.json gives the planning area and the
  // fixed landmarks (the capital and its turrets). A plan is what POW's leaders post before the war:
  //
  //   { schema: 1, title, updatedAt, updatedBy,
  //     alliances: [ { tag: 'P0W', color: '#ffc83d' } ],            the sides on the map
  //     hqs:       [ { x, y, name, uid, tag } ],                    planned HQ spots (top-left tile)
  //     flags:     [ { x, y, label, color } ],                       markers, visual only
  //     strikes:   [ { x, y, r } ],                                  missile impact and radius in tiles
  //     zones:     [ { tag, tiles: '501:480-489,495;502:480-489' } ],painted territory, row by row
  //     turrets:   { 'turret-1': { tag, note } },                    who holds or attacks each turret
  //     notes:     [ 'Teleport at 19:55 server time' ] }
  //
  // Anything a person typed is cut to size and kept as plain text; the page escapes it when drawing.
  var UID = /^\d{6,24}$/, COLOR = /^#[0-9a-f]{6}$/i, TAG = /^[^\u0000-\u001f<>"]{1,8}$/;
  var LIMITS = { alliances: 12, hqs: 220, flags: 40, strikes: 20, zoneTiles: 6000, notes: 12,
    title: 80, name: 24, label: 40, note: 300, turretNote: 120, radius: 15, planChars: 45000 };
  var PALETTE = ['#ffc83d', '#2f8bff', '#22c55e', '#ff5c5c', '#9b5cff', '#ff8a3d', '#2fd4d4', '#ff6fb5', '#b7c3d0', '#7bd35a', '#c08bff', '#e0b15a'];

  function str(v, max) { return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : ''; }
  function int(v) { return typeof v === 'number' && isFinite(v) ? Math.round(v) : NaN; }

  // ---------- the map ----------
  // Checks data/svs/map.json. A broken file stops the page with a message saying what is wrong.
  function checkMap(raw) {
    if (!raw || typeof raw !== 'object') throw Error('The SvS map file is empty or not JSON.');
    var b = raw.bounds || {};
    ['x0', 'y0', 'x1', 'y1'].forEach(function (k) { if (!Number.isInteger(b[k])) throw Error('bounds.' + k + ' must be a whole tile number.'); });
    if (b.x1 <= b.x0 || b.y1 <= b.y0 || b.x1 - b.x0 > 200 || b.y1 - b.y0 > 200) throw Error('bounds must be a box up to 200 tiles a side.');
    var size = raw.hqSize;
    if (!Number.isInteger(size) || size < 1 || size > 5) throw Error('hqSize must be 1 to 5 tiles.');
    var seen = {}, landmarks = (Array.isArray(raw.landmarks) ? raw.landmarks : []).map(function (l, i) {
      if (!l || typeof l.id !== 'string' || !/^[a-z0-9-]{1,30}$/.test(l.id)) throw Error('landmarks[' + i + '] needs an id like turret-1.');
      if (seen[l.id]) throw Error('landmarks lists ' + l.id + ' twice.');
      seen[l.id] = true;
      if (!Number.isInteger(l.x) || !Number.isInteger(l.y) || !Number.isInteger(l.size) || l.size < 1) throw Error('landmarks[' + i + '] needs whole x, y and size.');
      return { id: l.id, label: str(l.label, 40) || l.id, kind: l.kind === 'capital' ? 'capital' : l.kind === 'turret' ? 'turret' : 'other', x: l.x, y: l.y, size: l.size };
    });
    return { bounds: { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 }, hqSize: size, landmarks: landmarks,
      confirmed: raw.confirmed === true, source: str(raw.source, 300) };
  }
  function inside(map, x, y) { var b = map.bounds; return x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1; }
  // A landmark covers a size × size square centred on its tile.
  function landmarkAt(map, x, y) {
    for (var i = 0; i < map.landmarks.length; i++) {
      var l = map.landmarks[i], h = Math.floor(l.size / 2);
      if (x >= l.x - h && x < l.x - h + l.size && y >= l.y - h && y < l.y - h + l.size) return l;
    }
    return null;
  }
  // The tiles an HQ at (x, y) covers: hqSize × hqSize from its top-left tile.
  function footprint(map, x, y) {
    var out = [];
    for (var dy = 0; dy < map.hqSize; dy++) for (var dx = 0; dx < map.hqSize; dx++) out.push([x + dx, y + dy]);
    return out;
  }
  // Whether an HQ fits at (x, y): every tile inside the area, on no landmark and under no other HQ.
  // `skip` is the index of an HQ being moved, so it doesn't block itself. Gives '' or the reason.
  function hqProblem(plan, map, x, y, skip) {
    var tiles = footprint(map, x, y);
    for (var i = 0; i < tiles.length; i++) {
      var t = tiles[i];
      if (!inside(map, t[0], t[1])) return 'That spot runs off the planning area.';
      var l = landmarkAt(map, t[0], t[1]);
      if (l) return 'That spot is on ' + l.label + '.';
    }
    for (var j = 0; j < plan.hqs.length; j++) {
      if (j === skip) continue;
      var o = plan.hqs[j];
      if (Math.abs(o.x - x) < map.hqSize && Math.abs(o.y - y) < map.hqSize) return 'That spot overlaps ' + (o.name || 'another HQ') + '.';
    }
    return '';
  }
  // A missile hits every tile within r tiles of its impact, counted the way the map grid counts
  // (a square ring of tiles around the impact).
  function inStrike(s, x, y) { return Math.max(Math.abs(x - s.x), Math.abs(y - s.y)) <= s.r; }
  function hqHit(plan, map, hq) {
    var tiles = footprint(map, hq.x, hq.y);
    return plan.strikes.some(function (s) { return tiles.some(function (t) { return inStrike(s, t[0], t[1]); }); });
  }

  // ---------- painted zones ----------
  // A zone's tiles as text, one row at a time: "501:480-489,495;502:480-489". Short enough to save
  // thousands of painted tiles in one Sheet cell.
  function encodeTiles(set) {
    var rows = {};
    set.forEach(function (key) { var p = key.split(','), x = Number(p[0]), y = Number(p[1]); (rows[y] = rows[y] || []).push(x); });
    return Object.keys(rows).map(Number).sort(function (a, b) { return a - b; }).map(function (y) {
      var xs = rows[y].sort(function (a, b) { return a - b; }), runs = [], start = xs[0], prev = xs[0];
      for (var i = 1; i <= xs.length; i++) {
        if (i < xs.length && xs[i] === prev) continue;
        if (i < xs.length && xs[i] === prev + 1) { prev = xs[i]; continue; }
        runs.push(start === prev ? String(start) : start + '-' + prev);
        if (i < xs.length) { start = prev = xs[i]; }
      }
      return y + ':' + runs.join(',');
    }).join(';');
  }
  // Back to a Set of "x,y" keys, keeping only tiles inside the map. Bad pieces are skipped.
  function decodeTiles(text, map, max) {
    var set = new Set();
    if (typeof text !== 'string') return set;
    text.split(';').some(function (row) {
      var m = /^(\d{1,4}):([\d,\-]+)$/.exec(row.trim());
      if (!m) return false;
      var y = Number(m[1]);
      return m[2].split(',').some(function (run) {
        var r = /^(\d{1,4})(?:-(\d{1,4}))?$/.exec(run);
        if (!r) return false;
        var a = Number(r[1]), b = r[2] ? Number(r[2]) : a;
        for (var x = Math.min(a, b); x <= Math.max(a, b); x++) {
          if (!map || inside(map, x, y)) set.add(x + ',' + y);
          if (set.size >= (max || LIMITS.zoneTiles)) return true;
        }
        return false;
      });
    });
    return set;
  }
  // Paints (or with tag null, erases) a square brush of tiles. A tile belongs to one alliance at a time.
  // zones is { tag: Set }; returns how many tiles changed.
  function paint(zones, map, x, y, brush, tag) {
    var changed = 0, h = Math.floor((brush || 1) / 2), total = 0;
    Object.keys(zones).forEach(function (k) { total += zones[k].size; });
    for (var dy = -h; dy < (brush || 1) - h; dy++) for (var dx = -h; dx < (brush || 1) - h; dx++) {
      var tx = x + dx, ty = y + dy, key = tx + ',' + ty;
      if (!inside(map, tx, ty)) continue;
      Object.keys(zones).forEach(function (k) { if (k !== tag && zones[k].delete(key)) { changed++; total--; } });
      if (tag) {
        var set = zones[tag] || (zones[tag] = new Set());
        if (!set.has(key) && total < LIMITS.zoneTiles) { set.add(key); changed++; total++; }
      }
    }
    return changed;
  }
  function zoneSets(plan, map) {
    var out = {};
    plan.zones.forEach(function (z) { out[z.tag] = decodeTiles(z.tiles, map); });
    return out;
  }
  function setZones(plan, sets) {
    plan.zones = Object.keys(sets).filter(function (k) { return sets[k].size; }).map(function (k) { return { tag: k, tiles: encodeTiles(sets[k]) }; });
    return plan;
  }

  // ---------- the plan ----------
  // Cleans a plan from anywhere (the server, a file, the editor). Entries that make no sense are dropped
  // and counted in `dropped`, so one bad entry never breaks the whole plan.
  function clean(raw, map) {
    var dropped = 0;
    raw = raw && typeof raw === 'object' ? raw : {};
    var tags = {}, alliances = (Array.isArray(raw.alliances) ? raw.alliances : []).slice(0, LIMITS.alliances).filter(function (a, i) {
      var tag = a && str(a.tag, 8);
      if (!tag || !TAG.test(tag) || tags[tag]) { dropped++; return false; }
      tags[tag] = true;
      return true;
    }).map(function (a, i) { return { tag: str(a.tag, 8), color: COLOR.test(a.color || '') ? a.color.toLowerCase() : PALETTE[i % PALETTE.length] }; });
    var tagOk = function (t) { return typeof t === 'string' && !!tags[t]; };
    var plan = { schema: 1, title: str(raw.title, LIMITS.title), updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt.slice(0, 40) : '',
      updatedBy: str(raw.updatedBy, LIMITS.name), alliances: alliances, hqs: [], flags: [], strikes: [], zones: [], turrets: {}, notes: [] };
    (Array.isArray(raw.hqs) ? raw.hqs : []).slice(0, LIMITS.hqs).forEach(function (h) {
      var x = int(h && h.x), y = int(h && h.y);
      if (!isFinite(x) || !isFinite(y) || hqProblem(plan, map, x, y, -1)) { dropped++; return; }
      plan.hqs.push({ x: x, y: y, name: str(h.name, LIMITS.name), uid: UID.test(String(h.uid || '')) ? String(h.uid) : '', tag: tagOk(h.tag) ? h.tag : '' });
    });
    (Array.isArray(raw.flags) ? raw.flags : []).slice(0, LIMITS.flags).forEach(function (f) {
      var x = int(f && f.x), y = int(f && f.y);
      if (!isFinite(x) || !isFinite(y) || !inside(map, x, y)) { dropped++; return; }
      plan.flags.push({ x: x, y: y, label: str(f.label, LIMITS.label), color: COLOR.test(f.color || '') ? f.color.toLowerCase() : PALETTE[0] });
    });
    (Array.isArray(raw.strikes) ? raw.strikes : []).slice(0, LIMITS.strikes).forEach(function (s) {
      var x = int(s && s.x), y = int(s && s.y), r = int(s && s.r);
      if (!isFinite(x) || !isFinite(y) || !inside(map, x, y) || !(r >= 1 && r <= LIMITS.radius)) { dropped++; return; }
      plan.strikes.push({ x: x, y: y, r: r });
    });
    var budget = LIMITS.zoneTiles;
    (Array.isArray(raw.zones) ? raw.zones : []).forEach(function (z) {
      if (!z || !tagOk(z.tag) || plan.zones.some(function (o) { return o.tag === z.tag; })) { dropped++; return; }
      var set = decodeTiles(z.tiles, map, budget);
      budget -= set.size;
      if (set.size) plan.zones.push({ tag: z.tag, tiles: encodeTiles(set) });
    });
    var turrets = raw.turrets && typeof raw.turrets === 'object' ? raw.turrets : {};
    map.landmarks.forEach(function (l) {
      var t = turrets[l.id];
      if (!t || typeof t !== 'object') return;
      var tag = tagOk(t.tag) ? t.tag : '', note = str(t.note, LIMITS.turretNote);
      if (tag || note) plan.turrets[l.id] = { tag: tag, note: note };
    });
    plan.notes = (Array.isArray(raw.notes) ? raw.notes : []).map(function (n) { return str(n, LIMITS.note); }).filter(Boolean).slice(0, LIMITS.notes);
    return { plan: plan, dropped: dropped };
  }
  // The plan as saved text. Throws with a plain reason when it is too big for one Sheet cell.
  function serialize(plan) {
    var text = JSON.stringify(plan);
    if (text.length > LIMITS.planChars) throw Error('This plan is too big to save. Paint less ground or remove some HQs.');
    return text;
  }
  // Players named in a plan, by player ID first and then by name: where a linked member is to put their HQ.
  function findMine(plan, who) {
    if (!who) return [];
    var uid = typeof who === 'object' ? who.uid : '', names = (typeof who === 'object' ? (who.names || [who.name]) : [who]).filter(Boolean).map(function (n) { return String(n).toLowerCase(); });
    return plan.hqs.filter(function (h) { return (uid && h.uid === uid) || (!h.uid && h.name && names.indexOf(h.name.toLowerCase()) >= 0); });
  }
  // Counts for the summary line and the image legend.
  function summary(plan) {
    var by = {};
    plan.alliances.forEach(function (a) { by[a.tag] = 0; });
    plan.hqs.forEach(function (h) { if (h.tag in by) by[h.tag]++; });
    return { hqs: plan.hqs.length, unassigned: plan.hqs.filter(function (h) { return !h.tag; }).length, byAlliance: by,
      strikes: plan.strikes.length, flags: plan.flags.length, painted: plan.zones.reduce(function (n, z) { return n + decodeTiles(z.tiles).size; }, 0) };
  }

  var api = { LIMITS: LIMITS, PALETTE: PALETTE, checkMap: checkMap, inside: inside, landmarkAt: landmarkAt, footprint: footprint,
    hqProblem: hqProblem, inStrike: inStrike, hqHit: hqHit, encodeTiles: encodeTiles, decodeTiles: decodeTiles, paint: paint,
    zoneSets: zoneSets, setZones: setZones, clean: clean, serialize: serialize, findMine: findMine, summary: summary };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.POWSvsCore = api;
})(typeof window !== 'undefined' ? window : this);

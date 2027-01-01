(function (root) {
  'use strict';
  // State 713 map: the tiles from the collector's map scan (data/intel/map713.json, worldscan.py), placed
  // on the game's hex grid (pointy-top, odd rows half a tile right; checked against tapped tiles on Dec 31
  // 2026), coloured by alliance, with the shields still up and their time left. Pure functions.
  var ROW = Math.sqrt(3) / 2;                      // row height for hexes one unit wide
  var OURS = { P0W: '#ffc83d', P0WX: '#2f8bff' };
  var PALETTE = ['#e4572e', '#17bebb', '#76b041', '#c86fc9', '#ff8c42', '#8d99ae', '#f25f5c', '#70c1b3', '#b388eb', '#ffd166'];

  function centre(x, y) { return { cx: x + .5 + (y & 1 ? .5 : 0), cy: (y + .5) * ROW }; }

  // Only real cities: a player's other buildings are map records of the same kind (6), but only an HQ
  // (building 400000) carries the player's name. The collector keeps HQs only from the Jan 2027 sweep on
  // (doc.onlyBuildings); an older map still holds the other buildings, all of them nameless, so those are
  // left out here too.
  function tiles(doc) {
    var t = (doc && doc.tiles) || {};
    return Object.keys(t).map(function (id) { var v = t[id]; return Object.assign({ id: Number(id) }, v); })
      .filter(function (v) { return Number.isInteger(v.x) && Number.isInteger(v.y) && !(v.kind === CITY && !v.name); });
  }

  // Colours: our two alliances keep theirs; the others by how many tiles they hold, most first.
  function colours(list) {
    var count = {};
    list.forEach(function (t) { if (t.tag && !OURS[t.tag]) count[t.tag] = (count[t.tag] || 0) + 1; });
    var out = Object.assign({}, OURS);
    Object.keys(count).sort(function (a, b) { return count[b] - count[a] || (a < b ? -1 : 1); })
      .forEach(function (tag, i) { out[tag] = i < PALETTE.length ? PALETTE[i] : '#9aa0a6'; });
    return out;
  }

  function bounds(list, pad) {
    if (!list.length) return { x0: 0, y0: 0, x1: 999, y1: 999 };
    pad = pad || 0;
    var b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    list.forEach(function (t) { b.x0 = Math.min(b.x0, t.x); b.y0 = Math.min(b.y0, t.y); b.x1 = Math.max(b.x1, t.x); b.y1 = Math.max(b.y1, t.y); });
    return { x0: Math.max(0, b.x0 - pad), y0: Math.max(0, b.y0 - pad), x1: Math.min(999, b.x1 + pad), y1: Math.min(999, b.y1 + pad) };
  }

  function leftText(ms) {
    if (!(ms > 0)) return 'down';
    var m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60), mm = m % 60;
    return d ? d + ' d ' + h + ' h' : h ? h + ' h ' + mm + ' min' : mm + ' min';
  }

  // Shields still up at `now`, soonest to drop first, each with ms left.
  function shields(list, now) {
    return list.filter(function (t) { return t.shieldEnd && Date.parse(t.shieldEnd) > now; })
      .map(function (t) { return Object.assign({ left: Date.parse(t.shieldEnd) - now }, t); })
      .sort(function (a, b) { return a.left - b.left; });
  }

  // The tile whose hex centre is nearest a map point (in the same units as centre()).
  function nearest(list, px, py, maxDist) {
    var best = null, bd = maxDist === undefined ? 1 : maxDist;
    list.forEach(function (t) { var c = centre(t.x, t.y), d = Math.hypot(c.cx - px, c.cy - py); if (d <= bd) { bd = d; best = t; } });
    return best;
  }

  var TURRET = 11;   // map record kind of a turret (kind 6 is a city), from the Dec 31 2026 recording
  var CITY = 6;

  // How a tile reads in the list: owner, alliance, coordinates.
  function label(t) {
    if (t.kind === TURRET) return 'Turret · ' + t.x + ',' + t.y;
    return (t.name || 'Unknown') + (t.tag ? ' [' + t.tag + ']' : '') + (t.level ? ' · HQ ' + t.level : '') + ' · ' + t.x + ',' + t.y;
  }

  // Turrets whose protection is still on, soonest to end first.
  function protections(list, now) {
    return list.filter(function (t) { return t.kind === TURRET && t.protectEnd && Date.parse(t.protectEnd) > now; })
      .map(function (t) { return Object.assign({ left: Date.parse(t.protectEnd) - now }, t); })
      .sort(function (a, b) { return a.left - b.left; });
  }

  var api = { ROW: ROW, OURS: OURS, centre: centre, tiles: tiles, colours: colours, bounds: bounds, leftText: leftText, shields: shields, protections: protections, nearest: nearest, label: label, TURRET: TURRET, CITY: CITY };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.POWStateMapCore = api;
})(typeof window !== 'undefined' ? window : this);

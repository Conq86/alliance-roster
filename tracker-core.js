(function (root) {
  'use strict';
  // Player tracker rules, pure so tests can check them. Data: data/intel/players713.json (every player the
  // daily read has seen on 713, by player ID: names over time, alliance tags over time, last HQ spot, from
  // collector/pow_collector/players.py), data/intel/watch713.json (the watched players' profiles) and the
  // watchlist board (war-room board kind "watch", slot "main": { players: [{ uid, note, by, at }] }).
  var MAX = 10, UID = /^\d{6,24}$/;

  // Letters that carry no accent mark to strip, so NFKD leaves them whole: Ø is read as O (MØRAX), and the like.
  var PLAIN = { 'ø': 'o', 'đ': 'd', 'ð': 'd', 'ł': 'l', 'ħ': 'h', 'ı': 'i', 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'þ': 'th' };
  function norm(s) {
    return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[øđðłħıßæœþ]/g, function (c) { return PLAIN[c]; }).replace(/\s+/g, ' ').trim();
  }

  // The index as a list: [{ uid, name, tag, hq, power, spot, prevSpot, onMap, names, tags, seen }].
  function list(doc) {
    var p = (doc && doc.players) || {};
    return Object.keys(p).map(function (uid) {
      var v = p[uid] || {};
      return { uid: uid, name: v.name || '', tag: v.tag || '', hq: v.hq, power: v.power, spot: v.spot || null, prevSpot: v.prevSpot || null,
        onMap: v.onMap, names: Array.isArray(v.names) ? v.names : [], tags: Array.isArray(v.tags) ? v.tags : [], seen: v.seen || '' };
    });
  }

  // Search by player ID, current name or any old name. Exact ID first, then name matches, current names
  // before old ones, then the strongest. Each hit says which old name matched.
  function search(players, q, limit) {
    q = String(q || '').trim();
    if (!q) return [];
    if (UID.test(q)) return players.filter(function (p) { return p.uid === q; });
    var n = norm(q);
    if (n.length < 2) return [];
    var hits = [];
    players.forEach(function (p) {
      var now = norm(p.name).indexOf(n) >= 0;
      var old = now ? null : p.names.map(function (x) { return x.name; }).filter(function (x) { return norm(x).indexOf(n) >= 0; })[0];
      if (now || old) hits.push({ p: p, old: old || null, exact: norm(p.name) === n || norm(old) === n });
    });
    hits.sort(function (a, b) { return (b.exact - a.exact) || ((a.old ? 1 : 0) - (b.old ? 1 : 0)) || ((b.p.power || 0) - (a.p.power || 0)); });
    return hits.slice(0, limit || 30).map(function (h) { return Object.assign({ matchedOld: h.old }, h.p); });
  }

  // The watchlist board cleaned the way the web app stores it: at most MAX, IDs only digits, each once.
  function cleanWatch(data) {
    var out = [], seen = {};
    ((data && data.players) || []).forEach(function (p) {
      var uid = p && String(p.uid || '');
      if (!UID.test(uid) || seen[uid] || out.length >= MAX) return;
      seen[uid] = true;
      out.push({ uid: uid, note: String(p.note || '').slice(0, 120), by: String(p.by || '').slice(0, 24), at: String(p.at || '').slice(0, 30),
        name: String(p.name || '').slice(0, 40), tag: String(p.tag || '').slice(0, 12) });
    });
    return { players: out };
  }

  function add(board, entry) {
    var b = cleanWatch(board), uid = String(entry.uid || '').trim();
    if (!UID.test(uid)) return { error: 'Enter the player ID: the number the game copies from their profile.' };
    if (b.players.some(function (p) { return p.uid === uid; })) return { error: 'That player is already on the watchlist.' };
    if (b.players.length >= MAX) return { error: 'The watchlist holds ' + MAX + ' players. Take one off first.' };
    b.players.push({ uid: uid, note: String(entry.note || '').trim().slice(0, 120), by: String(entry.by || '').slice(0, 24), at: entry.at || '',
      name: String(entry.name || '').slice(0, 40), tag: String(entry.tag || '').slice(0, 12) });
    return { board: b };
  }
  function remove(board, uid) {
    var b = cleanWatch(board);
    return { players: b.players.filter(function (p) { return p.uid !== uid; }) };
  }

  // What changed about a watched player since a leader added them: another name or alliance than when
  // added (the board keeps both), a move, or no HQ on the newest map (moved and not found yet, or visiting
  // another state).
  function flags(entry, p) {
    var out = [];
    if (!p) return ['not seen by the daily read yet'];
    if (entry.name && p.name && norm(entry.name) !== norm(p.name)) out.push('new name');
    if (entry.tag !== undefined && entry.tag !== '' && p.tag !== undefined && norm(entry.tag) !== norm(p.tag)) out.push('changed alliance');
    if (p.prevSpot && p.spot && (!entry.at || p.spot.at >= entry.at)) out.push('moved');
    if (p.spot && p.onMap === false) out.push('not on the map now');
    return out;
  }

  // The watchlist joined with the index and the watched players' profiles, in the board's order.
  function watched(board, players, watchDoc) {
    var byId = {};
    players.forEach(function (p) { byId[p.uid] = p; });
    var prof = (watchDoc && watchDoc.players) || {};
    return cleanWatch(board).players.map(function (e) {
      var p = byId[e.uid] || null, pr = prof[e.uid] || null;
      var name = (p && p.name) || (pr && pr.name) || '';
      return { entry: e, player: p, profile: pr, name: name, flags: flags(e, p) };
    });
  }

  // The game's own way to write a spot, and the text a member pastes to find it: "X:355 Y:793".
  function spotText(s) { return s ? 'X:' + s.x + ' Y:' + s.y : ''; }

  var api = { MAX: MAX, norm: norm, list: list, search: search, cleanWatch: cleanWatch, add: add, remove: remove, flags: flags, watched: watched, spotText: spotText };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.POWTrackerCore = api;
})(typeof window !== 'undefined' ? window : this);

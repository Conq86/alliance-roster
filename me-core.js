(function (root) {
  'use strict';
  // "This is me": the one player a device is linked to, shared by every page (My Player, the HQ page,
  // the planner, Canyon Clash and the member list). It is a choice of whose view to show, not a login:
  // no password, nothing sent anywhere, and anyone can open any member's details on the Members page.
  //
  //   localStorage['pow713.me.v1'] = { v: 1, uid: '1871970987000713', alliance: 'p0w', name: 'Conq86', linkedAt: ISO }
  //
  // The UID is the 16-digit player ID the game copies when you tap your avatar; the daily read keys every
  // member by it, so a renamed player stays linked. The name is only what it was when linked (a label for
  // when the player is not in the latest read). Pure functions take the storage, so tests can check them.
  var KEY = 'pow713.me.v1', PLANNER_KEY = 'pow713.planner.v1';
  var UID = /^\d{6,24}$/, ALLIANCE = /^[a-z0-9][a-z0-9_-]{0,30}$/;

  // A player ID out of whatever was pasted: "ID: 1871970987000713", "1871 9709 8700 0713".
  // A name with a few digits in it ("Wolf2024") is not an ID: it has to be one run of 10 to 24 digits.
  function parseUid(text) {
    var runs = String(text == null ? '' : text).replace(/(\d)[\s-]+(?=\d)/g, '$1').match(/\d+/g) || [];
    return runs.length === 1 && runs[0].length >= 10 && runs[0].length <= 24 ? runs[0] : null;
  }
  function valid(rec) {
    return !!rec && typeof rec === 'object' && typeof rec.uid === 'string' && UID.test(rec.uid) &&
      typeof rec.alliance === 'string' && ALLIANCE.test(rec.alliance) && typeof rec.name === 'string' && rec.name.length <= 60;
  }
  function tidy(rec, now) {
    return { v: 1, uid: rec.uid, alliance: rec.alliance, name: rec.name.trim().slice(0, 60),
      linkedAt: typeof rec.linkedAt === 'string' && !isNaN(Date.parse(rec.linkedAt)) ? rec.linkedAt : (now || new Date()).toISOString() };
  }
  function getItem(storage, key) { try { return storage ? storage.getItem(key) : null; } catch (e) { return null; } }

  function read(storage) {
    var text = getItem(storage, KEY);
    if (!text) return null;
    try { var rec = JSON.parse(text); return valid(rec) ? tidy(rec) : null; } catch (e) { return null; }
  }
  function write(storage, rec, now) {
    if (!valid(rec)) return null;
    var out = tidy(rec, now);
    try { storage.setItem(KEY, JSON.stringify(out)); return out; } catch (e) { return null; }
  }
  // Unlinking forgets the player everywhere on this device, the planner's copy of the link included,
  // or the next page to load would carry the old link straight back over.
  function clear(storage) {
    try { storage.removeItem(KEY); } catch (e) { /* nothing saved, nothing to clear */ }
    var saved = getItem(storage, PLANNER_KEY), plan;
    try { plan = saved ? JSON.parse(saved) : null; } catch (e) { plan = null; }
    if (plan && typeof plan === 'object' && plan.player) {
      delete plan.player;
      try { storage.setItem(PLANNER_KEY, JSON.stringify(plan)); } catch (e) { /* the planner drops it when it next saves */ }
    }
  }

  // Players linked before this existed did it in the planner ("Start from your game profile"), which kept
  // the link inside the planner's own save. That link is carried over once, so nobody links twice.
  function migrate(storage, now) {
    var have = read(storage);
    if (have) return have;
    var saved = getItem(storage, PLANNER_KEY), pl = null;
    try { pl = saved ? JSON.parse(saved).player : null; } catch (e) { pl = null; }
    return valid(pl) ? write(storage, { uid: pl.uid, alliance: pl.alliance, name: pl.name }, now) : null;
  }

  // Everyone the daily reads list, from every alliance: [{ uid, name, key, label, rank, power, kills, hq, row }].
  // ctxs: [{ key, label, members: roster rows }]
  function people(ctxs) {
    var out = [];
    (ctxs || []).forEach(function (c) {
      (c.members || []).forEach(function (m) {
        if (m && typeof m.uid === 'string' && typeof m.name === 'string')
          out.push({ uid: m.uid, name: m.name, key: c.key, label: c.label, rank: m.allianceRank, power: m.power, kills: m.kills, hq: m.hq, row: m });
      });
    });
    return out;
  }
  // Finding yourself: a pasted player ID finds that player exactly; otherwise 2 or more letters of a
  // name, whole-name matches first, then the strongest. Six at most.
  function search(list, query, max) {
    var q = String(query || '').trim(), uid = parseUid(q);
    if (uid) return list.filter(function (p) { return p.uid === uid; });
    if (q.length < 2) return [];
    var k = q.toLowerCase();
    return list.filter(function (p) { return p.name.toLowerCase().indexOf(k) >= 0; })
      .sort(function (a, b) { return (b.name.toLowerCase() === k) - (a.name.toLowerCase() === k) || (b.power || 0) - (a.power || 0); })
      .slice(0, max || 6);
  }
  // The linked player in the latest reads, or null when they are in none of them (left, or not read yet).
  function locate(rec, list) {
    if (!rec) return null;
    for (var i = 0; i < (list || []).length; i++) if (list[i].uid === rec.uid) return list[i];
    return null;
  }

  // Where the player stands in their alliance and how they moved. members: the alliance's roster rows;
  // days: growth.json days. The change is over about a week when the days reach that far, else since the
  // first saved day, the same window as the Growth tab. Nothing is worked out from a single read.
  function standing(uid, members, days) {
    var ranked = (members || []).filter(function (m) { return Number.isFinite(m.power); }).slice().sort(function (a, b) { return b.power - a.power; });
    var at = ranked.findIndex(function (m) { return m.uid === uid; });
    var out = { place: at >= 0 ? at + 1 : null, of: ranked.length, change: null, killsChange: null, since: null, series: [] };
    days = (days || []).filter(function (d) { return d && d.collectedAt && Array.isArray(d.members); });
    days.forEach(function (d) {
      var m = d.members.find(function (x) { return x.uid === uid; });
      if (m && Number.isFinite(m.power)) out.series.push({ at: d.collectedAt, power: m.power, kills: m.kills });
    });
    if (out.series.length < 2) return out;
    var last = out.series[out.series.length - 1], weekAgo = Date.parse(last.at) - 7 * 864e5;
    var base = out.series.slice(0, -1).reverse().find(function (p) { return Date.parse(p.at) <= weekAgo + 6 * 36e5; }) || out.series[0];
    out.change = last.power - base.power;
    out.since = base.at;
    if (Number.isFinite(last.kills) && Number.isFinite(base.kills)) out.killsChange = last.kills - base.kills;
    return out;
  }

  // Where your power comes from next to members at your HQ level, from the profile reads (each member's
  // profile is read every few days, so the comparison uses whatever is newest). Needs 3 others at the
  // same HQ; with fewer it widens to one HQ level either side and says so. null when it can't be fair.
  var PARTS = ['building', 'research', 'army', 'hero', 'vehicle'];
  function split(row) {
    var b = row && row.profile && row.profile.powerBreakdown;
    if (!b || !PARTS.every(function (k) { return Number.isFinite(b[k]); })) return null;
    return b;
  }
  function peers(uid, members) {
    var me = (members || []).find(function (m) { return m.uid === uid; }), mine = split(me);
    if (!mine || !Number.isInteger(me.hq)) return null;
    var pick = function (spread) {
      return members.filter(function (m) { return m.uid !== uid && Number.isInteger(m.hq) && Math.abs(m.hq - me.hq) <= spread && split(m); });
    };
    var spread = 0, group = pick(0);
    if (group.length < 3) { spread = 1; group = pick(1); }
    if (group.length < 3) return null;
    var avg = {};
    PARTS.forEach(function (k) { avg[k] = Math.round(group.reduce(function (s, m) { return s + split(m)[k]; }, 0) / group.length); });
    var rows = PARTS.map(function (k) { return { part: k, mine: mine[k], avg: avg[k], gap: mine[k] - avg[k], ratio: avg[k] ? mine[k] / avg[k] : null }; });
    var behind = rows.filter(function (r) { return r.ratio !== null && r.ratio < 0.9; }).sort(function (a, b) { return a.ratio - b.ratio; });
    return { hq: me.hq, spread: spread, count: group.length, at: me.profile.collectedAt, rows: rows, behind: behind.map(function (r) { return r.part; }) };
  }

  // The names a player has gone by in the saved reads, newest first (membership.json renames), so a plan
  // written with an older name still finds them.
  function names(uid, current, log) {
    var out = [];
    var add = function (n) { if (typeof n === 'string' && n.trim() && out.indexOf(n.trim()) < 0) out.push(n.trim()); };
    add(current);
    ((log && log.events) || []).slice().sort(function (a, b) { return Date.parse(b.at) - Date.parse(a.at); }).forEach(function (e) {
      if (e && e.type === 'renamed' && e.uid === uid) { add(e.to); add(e.from); }
    });
    return out;
  }

  var api = { KEY: KEY, PARTS: PARTS, parseUid: parseUid, valid: valid, read: read, write: write, clear: clear, migrate: migrate,
    people: people, search: search, locate: locate, standing: standing, peers: peers, names: names };

  // In the browser: the same, on this device's storage, and a 'pow:me' event whenever the link changes so
  // every page that shows it redraws.
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  var store = null;
  try { store = root.localStorage; } catch (e) { store = null; }
  var tell = function (rec) { try { root.dispatchEvent(new CustomEvent('pow:me', { detail: rec })); } catch (e) { /* old browser */ } };
  root.POWMe = Object.assign({}, api, {
    get: function () { return migrate(store); },
    set: function (rec) { var out = write(store, rec); if (out) tell(out); return out; },
    unlink: function () { clear(store); tell(null); }
  });
})(typeof window !== 'undefined' ? window : globalThis);

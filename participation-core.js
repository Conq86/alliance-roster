(function (root) {
  'use strict';
  // Participation: who showed up for an event (SvS, a capital fight, Canyon Clash, a rally), counted over
  // passes, so a member seen at the start, middle and end scores 100% and a member seen once scores 33%.
  // Pure functions, shared by the page and the tests. A record is:
  //
  //   { schema: 1, id: 'svs-2027-01-03', title, kind: 'svs', date: '2027-01-03', threshold: 60,
  //     members: { '<uid>': { name, tag } },               who was counted (a snapshot, so later roster
  //                                                        changes never rewrite an old event)
  //     passes: [ { label: 'Start', at, source: 'screenshot', uids: ['<uid>', …] } ],
  //     notes: '' }
  //
  // Names come from screenshots (read in the browser), pasted text or ticks; only player IDs are saved.
  var UID = /^\d{6,24}$/, ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
  var KINDS = ['svs', 'capital', 'canyon', 'duel', 'rally', 'other'];
  var LIMITS = { passes: 6, members: 260, title: 80, label: 30, notes: 500 };
  var norm = (root.AllianceDirectory && root.AllianceDirectory.normalizeName) || function (n) { return String(n || '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase(); };

  function str(v, max) { return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : ''; }

  // Edit distance, stopping early once it passes `limit`.
  function distance(a, b, limit) {
    if (Math.abs(a.length - b.length) > limit) return limit + 1;
    var prev = [], cur, i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i]; var best = i;
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < best) best = cur[j];
      }
      if (best > limit) return limit + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  // Whether `name` stands in `line` on its own, not inside a longer word ("med" is not in "medic").
  var WORD;
  try { WORD = new RegExp('[\\p{L}\\p{N}]', 'u'); } catch (e) { WORD = /[A-Za-z0-9\u00c0-\uffff]/; }
  function hasWord(line, name) {
    for (var i = line.indexOf(name); i >= 0; i = line.indexOf(name, i + 1)) {
      var before = i ? line.charAt(i - 1) : '', after = line.charAt(i + name.length);
      if ((!before || !WORD.test(before)) && (!after || !WORD.test(after))) return true;
    }
    return false;
  }
  // What a screenshot line usually carries around a name: a place number in front, points or power
  // after it, a tag in brackets. "12 [P0W]Conq86 1,234,567" -> "conq86".
  function core(line) {
    return norm(String(line || '').replace(/\[[^\]]{1,8}\]/g, ' ').replace(/^[\s#.\d]+(?=\D)/, ' ').replace(/[\s:,.\d]+$/, ' '));
  }
  // Matches lines of text (from a screenshot or pasted) to roster members. people: [{ uid, name }].
  // A line is a member when it holds their whole name (the longest such name wins, and it must be the
  // only one that long), else when it is one letter off their name (two for names of 10 or more), and
  // only one member is that close. Anything else is listed as unmatched for a leader to tick by hand.
  function matchLines(lines, people) {
    var list = people.filter(function (p) { return p && UID.test(String(p.uid)) && p.name; }).map(function (p) { return { uid: String(p.uid), name: p.name, n: norm(p.name) }; }).filter(function (p) { return p.n.length >= 2; });
    var found = {}, out = [], unmatched = [];
    (lines || []).forEach(function (raw) {
      var line = norm(raw), c = core(raw);
      if (!c || c.length < 2) return;
      var whole = list.filter(function (p) { return p.n.length >= 3 && hasWord(line, p.n); });
      var pick = null, how = '';
      if (whole.length) {
        whole.sort(function (a, b) { return b.n.length - a.n.length; });
        if (whole.length === 1 || whole[0].n.length > whole[1].n.length) { pick = whole[0]; how = 'name'; }
      }
      if (!pick) {
        var lim = c.length >= 10 ? 2 : c.length >= 4 ? 1 : 0, close = [];
        if (lim) list.forEach(function (p) { var d = distance(c, p.n, lim); if (d <= lim) close.push({ p: p, d: d }); });
        close.sort(function (a, b) { return a.d - b.d; });
        if (close.length && (close.length === 1 || close[0].d < close[1].d)) { pick = close[0].p; how = 'close'; }
      }
      if (!pick) { unmatched.push(str(raw, 60)); return; }
      if (found[pick.uid]) return;
      found[pick.uid] = true;
      out.push({ uid: pick.uid, name: pick.name, line: str(raw, 60), how: how });
    });
    return { matched: out, unmatched: unmatched };
  }
  // A pasted block of text: one name a line, or names split by commas.
  function splitText(text) { return String(text || '').split(/[\r\n,;]+/).map(function (s) { return s.trim(); }).filter(Boolean); }

  // Cleans a record from anywhere. Unknown IDs in passes are dropped.
  function clean(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var members = {}, n = 0;
    Object.keys(raw.members && typeof raw.members === 'object' ? raw.members : {}).forEach(function (uid) {
      var m = raw.members[uid];
      if (!UID.test(uid) || !m || n >= LIMITS.members) return;
      members[uid] = { name: str(m.name, 24) || uid, tag: str(m.tag, 8) }; n++;
    });
    var date = /^\d{4}-\d\d-\d\d$/.test(raw.date || '') ? raw.date : '';
    var threshold = Number(raw.threshold);
    return {
      schema: 1, id: ID.test(raw.id || '') ? raw.id : '', title: str(raw.title, LIMITS.title), kind: KINDS.indexOf(raw.kind) >= 0 ? raw.kind : 'other',
      date: date, threshold: isFinite(threshold) && threshold >= 0 && threshold <= 100 ? Math.round(threshold) : 60, members: members,
      passes: (Array.isArray(raw.passes) ? raw.passes : []).slice(0, LIMITS.passes).map(function (p, i) {
        var seen = {};
        return { label: str(p && p.label, LIMITS.label) || 'Pass ' + (i + 1), at: typeof (p && p.at) === 'string' ? p.at.slice(0, 40) : '',
          source: ['screenshot', 'text', 'ticks', 'map'].indexOf(p && p.source) >= 0 ? p.source : 'ticks',
          uids: (Array.isArray(p && p.uids) ? p.uids : []).map(String).filter(function (u) { if (!members[u] || seen[u]) return false; seen[u] = true; return true; }) };
      }),
      notes: str(raw.notes, LIMITS.notes), updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt.slice(0, 40) : '', updatedBy: str(raw.updatedBy, 24)
    };
  }
  // An event id from its kind and date: "svs-2027-01-03", with -2, -3 for a second event that day.
  function makeId(kind, date, taken) {
    var base = (KINDS.indexOf(kind) >= 0 ? kind : 'other') + '-' + (date || 'undated'), id = base, i = 2;
    while (taken && taken.indexOf(id) >= 0) id = base + '-' + i++;
    return id;
  }

  // Each member's share of passes seen, the alliance averages and who is under the threshold.
  function results(rec) {
    var n = rec.passes.length, seen = {};
    rec.passes.forEach(function (p) { p.uids.forEach(function (u) { seen[u] = (seen[u] || 0) + 1; }); });
    var rows = Object.keys(rec.members).map(function (uid) {
      var m = rec.members[uid], c = seen[uid] || 0;
      return { uid: uid, name: m.name, tag: m.tag, seen: c, of: n, pct: n ? Math.round(100 * c / n) : 0 };
    }).sort(function (a, b) { return b.pct - a.pct || a.name.localeCompare(b.name); });
    var by = {};
    rows.forEach(function (r) { var t = by[r.tag || '—'] || (by[r.tag || '—'] = { tag: r.tag || '—', members: 0, sum: 0, under: 0 }); t.members++; t.sum += r.pct; if (r.pct < rec.threshold) t.under++; });
    var alliances = Object.keys(by).map(function (k) { var t = by[k]; return { tag: t.tag, members: t.members, pct: t.members ? Math.round(t.sum / t.members) : 0, under: t.under }; });
    var all = rows.length ? Math.round(rows.reduce(function (s, r) { return s + r.pct; }, 0) / rows.length) : 0;
    return { passes: n, rows: rows, alliances: alliances, pct: all, under: rows.filter(function (r) { return r.pct < rec.threshold; }) };
  }
  // A short summary to paste into the leaders' chat.
  function chatText(rec) {
    var r = results(rec);
    var lines = [(rec.title || 'Participation') + (rec.date ? ' (' + rec.date + ')' : '') + ': ' + r.pct + '% over ' + r.passes + ' check' + (r.passes === 1 ? '' : 's')];
    r.alliances.forEach(function (a) { lines.push(a.tag + ': ' + a.pct + '%, ' + a.under + ' of ' + a.members + ' under ' + rec.threshold + '%'); });
    if (r.under.length) lines.push('Under ' + rec.threshold + '%: ' + r.under.slice(0, 40).map(function (x) { return x.name + ' ' + x.pct + '%'; }).join(', ') + (r.under.length > 40 ? ' and ' + (r.under.length - 40) + ' more' : ''));
    return lines.join('\n');
  }
  // The list of events, newest first, kept in its own small board so the page can list them quickly.
  function indexEntry(rec) { var r = results(rec); return { id: rec.id, title: rec.title, kind: rec.kind, date: rec.date, pct: r.pct, members: r.rows.length, passes: r.passes }; }
  function cleanIndex(raw) {
    var seen = {};
    return { schema: 1, events: (raw && Array.isArray(raw.events) ? raw.events : []).filter(function (e) { if (!e || !ID.test(e.id || '') || seen[e.id]) return false; seen[e.id] = true; return true; })
      .map(function (e) { return { id: e.id, title: str(e.title, LIMITS.title), kind: KINDS.indexOf(e.kind) >= 0 ? e.kind : 'other', date: /^\d{4}-\d\d-\d\d$/.test(e.date || '') ? e.date : '',
        pct: Math.max(0, Math.min(100, Math.round(Number(e.pct) || 0))), members: Math.max(0, Math.round(Number(e.members) || 0)), passes: Math.max(0, Math.round(Number(e.passes) || 0)) }; })
      .sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); }).slice(0, 200) };
  }

  var api = { KINDS: KINDS, LIMITS: LIMITS, distance: distance, core: core, matchLines: matchLines, splitText: splitText, clean: clean,
    makeId: makeId, results: results, chatText: chatText, indexEntry: indexEntry, cleanIndex: cleanIndex };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.POWParticipationCore = api;
})(typeof window !== 'undefined' ? window : this);

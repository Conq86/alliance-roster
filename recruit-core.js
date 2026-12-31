(function (root) {
  'use strict';
  // Recruiting: what each alliance asks of a new member (from the daily read of the alliance's own
  // settings), checking an application against it, and the leaders' list as a spreadsheet. Pure functions.
  var UID = /^\d{6,24}$/;
  function num(v) { var t = String(v == null ? '' : v).replace(/[^\d.]/g, ''); if (!t) return null; var n = Number(t); return isFinite(n) ? n : null; }

  // From data/roster/info.json (or a sister alliance's): { tag, name, members, maxMembers, open, power, hq }.
  function needs(info) {
    var i = info && info.info;
    if (!i) return null;
    return { tag: i.tag || '', name: i.name || '', members: i.members, maxMembers: i.maxMembers,
      full: isFinite(i.members) && isFinite(i.maxMembers) && i.members >= i.maxMembers,
      power: isFinite(i.powerRequirement) ? i.powerRequirement + 1 : null, hq: isFinite(i.hqRequirement) ? i.hqRequirement : null,
      alliancePower: i.power, readAt: info.collectedAt };
  }
  // Power typed as "412M", "1.2B", "412,000,000" or 412000000.
  function parsePower(text) {
    var m = /^\s*([\d.,]+)\s*([kmb])?\s*$/i.exec(String(text == null ? '' : text));
    if (!m) return null;
    var n = Number(m[1].replace(/,/g, ''));
    if (!isFinite(n)) return null;
    return Math.round(n * ({ k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1));
  }
  // Checks the form before it is sent. Gives { ok, problems: [..], data }.
  function checkForm(f) {
    var problems = [], uid = String(f.uid || '').replace(/\D/g, ''), name = String(f.gameName || '').trim();
    if (!UID.test(uid)) problems.push('Paste your player ID: in the game, open your profile and copy your ID.');
    if (!name) problems.push('Enter your game name.');
    var power = parsePower(f.power);
    if (f.power && power === null) problems.push('Write your power as a number, like 412M or 412000000.');
    var migration = parsePower(f.migration);
    if (f.migration && migration === null) problems.push('Write your migration score as a number.');
    var state = num(f.state);
    if (f.state && (state === null || state < 1 || state > 5000)) problems.push('Write your state as its number, like 713.');
    return { ok: !problems.length, problems: problems, data: { uid: uid, gameName: name.slice(0, 24), power: power, migration: migration, state: state,
      alliance: String(f.alliance || '').slice(0, 8), code: String(f.code || '').trim().slice(0, 24), contact: String(f.contact || '').trim().slice(0, 60), note: String(f.note || '').trim().slice(0, 400) } };
  }
  // How an application stands against an alliance's needs, from what the applicant typed. Each check is
  // 'yes', 'no' or 'unknown', so the page never claims a check it couldn't make.
  function meets(app, need, read) {
    var power = read && isFinite(read.power) ? read.power : num(app.power), hq = read && isFinite(read.hq) ? read.hq : null;
    return { power: !need || need.power === null ? 'unknown' : power === null ? 'unknown' : power >= need.power ? 'yes' : 'no',
      hq: !need || need.hq === null || hq === null ? 'unknown' : hq >= need.hq ? 'yes' : 'no',
      from: read ? 'game' : 'typed' };
  }
  // Applications joined with what the daily read already knows: an applicant already in POW or POWX is found
  // by player ID. people: [{ uid, name, label, power, hq }].
  function annotate(list, people) {
    var by = {};
    (people || []).forEach(function (p) { by[p.uid] = p; });
    return (list || []).map(function (a) {
      var p = by[String(a.uid)], read = null;
      // The game profile the daily read found for this player ID (recruit.py), saved beside the application.
      if (a.profile) { try { var g = typeof a.profile === 'string' ? JSON.parse(a.profile) : a.profile; if (g && String(g.uid) === String(a.uid)) read = g; } catch (e) {} }
      return Object.assign({}, a, { known: p ? { label: p.label, name: p.name, power: p.power, hq: p.hq } : null, read: read });
    });
  }
  function csv(list, cell) {
    var head = ['Applied (UTC)', 'Game name', 'Player ID', 'State', 'Power', 'Migration score', 'Alliance', 'Invited', 'Contact', 'Note', 'Status', 'Status by'];
    var rows = (list || []).map(function (a) { return [a.appliedAt, a.gameName, a.uid, a.state, a.power, a.migration, a.alliance, a.invited || '', a.contact, a.note, a.status, a.statusBy]; });
    return '\ufeff' + [head].concat(rows).map(function (r) { return r.map(cell).join(','); }).join('\r\n') + '\r\n';
  }
  // A new invite code: 8 letters and numbers with no look-alikes (no 0/O, 1/I/L).
  function newCode(rand) {
    var chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', out = 'POW-';
    for (var i = 0; i < 6; i++) out += chars.charAt(Math.floor((rand || Math.random)() * chars.length));
    return out;
  }
  var api = { needs: needs, parsePower: parsePower, checkForm: checkForm, meets: meets, annotate: annotate, csv: csv, newCode: newCode };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.POWRecruitCore = api;
})(typeof window !== 'undefined' ? window : this);

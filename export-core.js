(function (root) {
  'use strict';
  // The member list as a spreadsheet file (CSV) for leaders: one row per member, straight from the daily
  // read (data/roster/latest.json or data/alliances/<key>/latest.json). Nothing is guessed: a value the read
  // did not return is left empty. Opens in Excel, Google Sheets and Numbers.
  var COLUMNS = [
    ['Name', function (m) { return m.name; }],
    ['Player ID', function (m) { return m.uid; }],
    ['Rank', function (m) { return isFinite(m.allianceRank) ? 'R' + m.allianceRank : ''; }],
    ['Power', function (m) { return m.power; }],
    ['Kills', function (m) { return m.kills; }],
    ['HQ', function (m) { return m.hq; }],
    ['Peak power', function (m) { return p(m).maxPower; }],
    ['Migration power', function (m) { return x(m).migratePower; }],
    ['Building power', function (m) { return b(m).building; }],
    ['Research power', function (m) { return b(m).research; }],
    ['Troop power', function (m) { return b(m).army; }],
    ['Hero power', function (m) { return b(m).hero; }],
    ['Vehicle power', function (m) { return b(m).vehicle; }],
    ['Likes', function (m) { return x(m).likecount; }],
    ['Flag', function (m) { return p(m).nation; }],
    ['Home state', function (m) { return m.homeServer; }],
    ['Joined alliance (UTC)', function (m) { return m.joinedAt; }],
    ['Profile read (UTC)', function (m) { return p(m).collectedAt; }]
  ];
  function p(m) { return m.profile || {}; }
  function x(m) { return p(m).extra || {}; }
  function b(m) { return p(m).powerBreakdown || {}; }

  // One cell. Text that a spreadsheet would run as a formula (starting = + - @ or a tab) gets a ' in
  // front, so a player name can never become a formula on a leader's computer.
  function cell(v) {
    if (v === null || v === undefined || (typeof v === 'number' && !isFinite(v))) return '';
    var s = typeof v === 'number' ? String(v) : String(v).replace(/[\r\n]+/g, ' ');
    if (typeof v !== 'number' && /^[=+\-@\t]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) || s !== s.trim() ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  // The whole file. `roster` is latest.json. Rows keep the order given (power first is the page's own order).
  function rosterCsv(roster) {
    var members = roster && Array.isArray(roster.members) ? roster.members.slice() : [];
    members.sort(function (a, c) { return (c.power || 0) - (a.power || 0); });
    var lines = [COLUMNS.map(function (c) { return cell(c[0]); }).join(',')];
    members.forEach(function (m) { if (m && m.uid) lines.push(COLUMNS.map(function (c) { return cell(c[1](m)); }).join(',')); });
    // A byte-order mark lets Excel read names in other alphabets correctly.
    return '\ufeff' + lines.join('\r\n') + '\r\n';
  }
  // "P0W-members-2026-12-31.csv": the alliance tag and the day of the read.
  function fileName(tag, roster) {
    var safe = String(tag || 'alliance').replace(/[^A-Za-z0-9_-]/g, '') || 'alliance';
    var day = roster && typeof roster.collectedAt === 'string' ? roster.collectedAt.slice(0, 10) : '';
    return safe + '-members' + (/^\d{4}-\d\d-\d\d$/.test(day) ? '-' + day : '') + '.csv';
  }

  var api = { rosterCsv: rosterCsv, fileName: fileName, cell: cell, COLUMNS: COLUMNS.map(function (c) { return c[0]; }) };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.POWExport = api;
})(typeof window !== 'undefined' ? window : this);

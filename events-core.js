(function (root) {
  'use strict';
  // Server time and the alliance calendar, as pure functions so tests can check them.
  //
  // Last Z runs every server on one clock, "Apocalypse Time". data/events/schedule.json gives its offset
  // from UTC (server 713: UTC-2, so the game day turns over at 02:00 UTC). Every date here is a plain
  // millisecond timestamp; the page turns them into the viewer's own local time for display.
  var HOUR = 3600000, DAY = 24 * HOUR;
  var WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  // The parts of the server clock at a moment: weekday 0 (Sunday) to 6, hour, minute, second, and the
  // timestamp of that server day's midnight.
  function serverParts(now, offsetHours) {
    var shifted = new Date(now + offsetHours * HOUR);
    var dayStartShifted = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
    return {
      weekday: shifted.getUTCDay(), hour: shifted.getUTCHours(), minute: shifted.getUTCMinutes(), second: shifted.getUTCSeconds(),
      year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, date: shifted.getUTCDate(),
      dayStart: dayStartShifted - offsetHours * HOUR
    };
  }

  // The next daily reset (server midnight) after now.
  function nextReset(now, offsetHours) { return serverParts(now, offsetHours).dayStart + DAY; }

  // Server midnight at the start of this server week (Monday).
  function weekStart(now, offsetHours) {
    var p = serverParts(now, offsetHours);
    return p.dayStart - ((p.weekday + 6) % 7) * DAY;
  }

  // The duel day for a weekday, or null on the rest day.
  function duelDay(schedule, weekday) {
    var days = (schedule.duel && schedule.duel.days) || [];
    for (var i = 0; i < days.length; i++) if (days[i].weekday === weekday) return days[i];
    return null;
  }

  // Monday to Sunday of the current server week, each with its start and end and its duel theme.
  function week(schedule, now) {
    var off = schedule.serverTime.utcOffsetHours, start = weekStart(now, off), out = [];
    for (var i = 0; i < 7; i++) {
      var weekday = (i + 1) % 7, s = start + i * DAY;
      out.push({ weekday: weekday, name: WEEKDAYS[weekday], start: s, end: s + DAY,
        duel: duelDay(schedule, weekday), today: now >= s && now < s + DAY, past: now >= s + DAY });
    }
    return out;
  }

  // The Full Preparedness round on now: its number (1 to rounds per day), start and end.
  function prepRound(schedule, now) {
    var fp = schedule.fullPreparedness, off = schedule.serverTime.utcOffsetHours;
    if (!fp || !(fp.blockHours > 0)) return null;
    var p = serverParts(now, off), first = p.dayStart + (fp.firstBlockServerHour || 0) * HOUR;
    var len = fp.blockHours * HOUR, since = now - first;
    var n = Math.floor(since / len), start = first + n * len;
    var perDay = Math.round(24 / fp.blockHours);
    return { number: ((n % perDay) + perDay) % perDay + 1, of: perDay, start: start, end: start + len };
  }

  // The alliance's own events: those running now and those still to come, soonest first. A weekly event
  // ("repeat": "weekly") is moved to its next week once it has ended.
  function upcoming(schedule, now, limit) {
    var list = [];
    (schedule.events || []).forEach(function (e) {
      var start = e.startMs, end = e.endMs;
      if (e.repeat === 'weekly' && end <= now) {
        var weeks = Math.ceil((now - end) / (7 * DAY));
        start += weeks * 7 * DAY; end += weeks * 7 * DAY;
        if (end <= now) { start += 7 * DAY; end += 7 * DAY; }
      }
      if (end > now) list.push({ title: e.title, note: e.note || '', start: start, end: end, live: start <= now, repeat: e.repeat || '' });
    });
    list.sort(function (a, b) { return a.start - b.start; });
    return typeof limit === 'number' ? list.slice(0, limit) : list;
  }

  // Checks schedule.json, which R4s edit by hand. Anything that would show the wrong time stops the page
  // with a message saying which line is wrong, instead of quietly showing a wrong clock. A bad alliance
  // event is left out and named in the warnings, so one typo does not hide the whole calendar.
  var TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/;
  function check(raw) {
    var warnings = [];
    if (!raw || typeof raw !== 'object') throw Error('The schedule file is empty or not JSON.');
    var st = raw.serverTime || {}, off = st.utcOffsetHours;
    if (typeof off !== 'number' || off < -12 || off > 14 || off * 4 !== Math.round(off * 4)) throw Error('serverTime.utcOffsetHours must be a number of hours from UTC, like -2.');
    var days = (raw.duel && raw.duel.days) || [];
    if (!Array.isArray(days)) throw Error('duel.days must be a list.');
    var seen = {};
    days.forEach(function (d, i) {
      if (!d || !Number.isInteger(d.weekday) || d.weekday < 0 || d.weekday > 6) throw Error('duel.days[' + i + '].weekday must be 0 (Sunday) to 6 (Saturday).');
      if (seen[d.weekday]) throw Error('duel.days lists ' + WEEKDAYS[d.weekday] + ' twice.');
      if (!d.theme || typeof d.theme !== 'string') throw Error('duel.days[' + i + '] needs a theme.');
      seen[d.weekday] = true;
    });
    var fp = raw.fullPreparedness;
    if (fp && (typeof fp.blockHours !== 'number' || fp.blockHours <= 0 || 24 % fp.blockHours !== 0)) throw Error('fullPreparedness.blockHours must divide the day evenly, like 4.');
    var events = [];
    (Array.isArray(raw.events) ? raw.events : []).forEach(function (e, i) {
      var label = 'events[' + i + ']' + (e && e.title ? ' (' + e.title + ')' : '');
      if (!e || typeof e.title !== 'string' || !e.title.trim()) { warnings.push(label + ' has no title, so it is left out.'); return; }
      if (!TIME.test(e.start || '') || !TIME.test(e.end || '')) { warnings.push(label + ' needs start and end like 2026-12-19T20:00-06:00, so it is left out.'); return; }
      var s = Date.parse(e.start), en = Date.parse(e.end);
      if (!(en > s)) { warnings.push(label + ' ends before it starts, so it is left out.'); return; }
      if (e.repeat && e.repeat !== 'weekly') { warnings.push(label + ' repeat can only be "weekly", so it is left out.'); return; }
      events.push({ title: e.title.trim(), note: typeof e.note === 'string' ? e.note : '', startMs: s, endMs: en, repeat: e.repeat || '' });
    });
    var out = JSON.parse(JSON.stringify(raw));
    out.events = events;
    return { schedule: out, warnings: warnings };
  }

  // "3h 04m" or "12m 09s": how long until a moment, for countdowns.
  function countdown(ms) {
    if (ms < 0) ms = 0;
    var s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
    var two = function (n) { return (n < 10 ? '0' : '') + n; };
    if (d) return d + 'd ' + h + 'h';
    if (h) return h + 'h ' + two(m) + 'm';
    return m + 'm ' + two(sec) + 's';
  }

  // A short plain-text list to paste into the game's alliance chat: the server clock, the reset, today's
  // duel and the next alliance events, all in Apocalypse Time (the game's own clock, the same for every
  // member wherever they live). Plain text only, one fact a line, so it reads well in the chat box.
  function serverHm(ms, off) { var p = serverParts(ms, off), two = function (n) { return (n < 10 ? '0' : '') + n; }; return two(p.hour) + ':' + two(p.minute); }
  function chatText(schedule, now, opts) {
    opts = opts || {};
    var off = schedule.serverTime.utcOffsetHours, p = serverParts(now, off), d = duelDay(schedule, p.weekday);
    var lines = [(opts.title || 'POW ' + schedule.server) + ' | ' + WEEKDAYS[p.weekday] + ' ' + serverHm(now, off) + ' server time'];
    lines.push('Reset in ' + countdown(nextReset(now, off) - now));
    lines.push(d ? 'Duel today: ' + d.theme : 'Rest day, no duel');
    var r = prepRound(schedule, now);
    if (r) lines.push('Full Preparedness round ' + r.number + '/' + r.of + ' ends in ' + countdown(r.end - now));
    var list = upcoming(schedule, now, typeof opts.events === 'number' ? opts.events : 5);
    list.forEach(function (e) {
      var sp = serverParts(e.start, off);
      lines.push(e.live ? '- ' + e.title + ': ON NOW, ends in ' + countdown(e.end - now)
        : '- ' + e.title + ': ' + WEEKDAYS[sp.weekday].slice(0, 3) + ' ' + serverHm(e.start, off) + ' (in ' + countdown(e.start - now) + ')');
    });
    return lines.join('\n');
  }

  var api = { chatText: chatText, serverParts: serverParts, nextReset: nextReset, weekStart: weekStart, duelDay: duelDay, week: week,
    prepRound: prepRound, upcoming: upcoming, check: check, countdown: countdown, WEEKDAYS: WEEKDAYS, HOUR: HOUR, DAY: DAY };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.POWEventsCore = api;
})(typeof window !== 'undefined' ? window : globalThis);

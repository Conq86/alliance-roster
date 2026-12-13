(function (root) {
  'use strict';
  // Gift codes and the weekly Lucky Rose, as pure functions so tests can check them.
  //
  // tools/discord_feed.js gathers them:
  //   - gift codes: the official Last Z #all-gift-codes channel, followed (Discord's Follow button) into
  //     a channel in the site owner's server, so each new official post is copied there by Discord itself;
  //   - the Lucky Rose, from two sources: a public weekly rose log page (parseWeekLog), used with its
  //     owners' permission, and POW's #lucky-roses posts followed or forwarded into that channel, like
  //       [Rose Buff for Game Time (GT) 7 Dec- 13 Dec]
  //       Lucky Number ~ 4 Yellow Roses
  //       Allied Help Duration ~ +120 seconds
  //       Duration ~ 24 hours
  // The same file draws nothing; gifts.js shows the results on the site.
  var DAY = 86400000, HOUR = 3600000;
  var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  var LIMITS = { codes: 40, codeDays: 45, weeks: 60 };
  // Words that sit next to "code" in a post but are never a code themselves.
  var NOT_CODES = ['CODE', 'CODES', 'GIFT', 'GIFTS', 'LIMITED', 'REDEEM', 'HERE', 'PING', 'NEW', 'TODAY', 'NOW', 'FREE', 'ENTER',
    'CLAIM', 'BELOW', 'THE', 'AND', 'FOR', 'YOUR', 'THIS', 'WEEK', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY',
    'SATURDAY', 'SUNDAY', 'HTTPS', 'HTTP', 'LASTZ', 'LAST', 'EXCLUSIVE', 'SPECIAL', 'BONUS', 'EVENT', 'REWARD', 'REWARDS', 'EXPIRED', 'VALID'];

  // The text of a Discord message: its own words, then any embed's title, description and fields.
  // A message's words: its text and embeds, plus those of any post it forwards. Discord's Forward
  // button (long-press a post → Forward) sends a copy whose words sit in message_snapshots, so a
  // forwarded Lucky Rose post reads the same as one posted straight into the channel.
  function messageText(m) {
    var parts = [];
    function add(x) {
      if (!x) return;
      if (typeof x.content === 'string') parts.push(x.content);
      (Array.isArray(x.embeds) ? x.embeds : []).forEach(function (e) {
        if (!e) return;
        ['title', 'description'].forEach(function (k) { if (typeof e[k] === 'string') parts.push(e[k]); });
        (Array.isArray(e.fields) ? e.fields : []).forEach(function (f) { if (f) parts.push((f.name || '') + ': ' + (f.value || '')); });
      });
    }
    add(m);
    (Array.isArray(m.message_snapshots) ? m.message_snapshots : []).forEach(function (s) { add(s && s.message); });
    return parts.join('\n');
  }
  // True when a message has something to read. Discord sends bots empty messages unless the bot's
  // "Message Content Intent" is switched on, so a page of nothing but empty messages means exactly that.
  function hasText(m) { return /\S/.test(messageText(m)); }

  function looksLikeCode(t) {
    if (!/^[A-Za-z0-9]{4,24}$/.test(t)) return false;
    if (NOT_CODES.indexOf(t.toUpperCase()) >= 0 && !/\d/.test(t)) return false;
    return /\d/.test(t) || t === t.toUpperCase(); // codes are capitals, or carry a digit
  }
  // Gift codes in a message. A code sits on a line that says "code", either in bold or `code` marks, or
  // as the first word after "code" and a separator (Gift Code 👉 ABC123, Code: ABC123). When the line ends
  // at "code" (Gift Code 👇), the code is the whole next line.
  function parseCodes(m) {
    var lines = messageText(m).split(/\r?\n/), found = [];
    var add = function (t) { t = t.trim(); if (looksLikeCode(t) && found.indexOf(t) < 0) found.push(t); };
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].replace(/https?:\/\/\S+/gi, ' ').replace(/<[@#:&!a-z0-9_]+>/gi, ' ');
      if (!/\bcodes?\b/i.test(line)) continue;
      var before = found.length, re = /\*\*\s*([^*\n]+?)\s*\*\*|`([^`\n]+)`/g, x;
      while ((x = re.exec(line))) { var t = x[1] || x[2]; if (!/\bcodes?\b/i.test(t)) add(t); }
      if (found.length > before) continue;
      // Otherwise the first word after the last "code" (skipping a code's number, as in "Code 2: ABC").
      var words = line.split(/\bcodes?\b/i).pop().match(/[A-Za-z0-9]+/g) || [];
      if (words.length > 1 && /^\d$/.test(words[0])) words.shift();
      if (words.length) { add(words[0]); continue; }
      // "Gift Code 👇" with the code on the next line.
      for (var j = i + 1; j < lines.length; j++) {
        var next = lines[j].replace(/[*_`~>]/g, '').trim();
        if (!next) continue;
        if (/^[A-Za-z0-9]{4,24}$/.test(next)) add(next);
        break;
      }
    }
    return found;
  }

  function monthOf(word) { return MONTHS[String(word || '').slice(0, 4).toLowerCase()] || MONTHS[String(word || '').slice(0, 3).toLowerCase()] || 0; }
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  // The year for a day and month, taken from when the post went up: a week posted in late December can
  // end in January.
  function yearFor(month, date, postedMs) {
    var y = new Date(postedMs).getUTCFullYear();
    var guess = Date.UTC(y, month - 1, date);
    if (guess - postedMs > 180 * DAY) return y - 1;
    if (postedMs - guess > 180 * DAY) return y + 1;
    return y;
  }
  function isoDay(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }
  // Plain words from a post line: letters, digits, spaces and the signs a buff needs, nothing else.
  var clean = function (s, max) { return String(s).replace(/[^A-Za-z0-9 %+.,:'()\/-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max); };

  // The Lucky Rose week in a message, or null. Needs the week's dates and the lucky number; the buff and
  // how long it lasts are read when the post gives them.
  function parseRose(m) {
    var text = messageText(m), posted = Date.parse(m.timestamp);
    if (!isFinite(posted)) return null;
    var head = text.match(/rose[^\n\]]*?(\d{1,2})\s*([A-Za-z]{3,9})\.?\s*(?:-|–|—|~|to)\s*(\d{1,2})\s*([A-Za-z]{3,9})/i);
    var flipped = head ? null : text.match(/rose[^\n\]]*?([A-Za-z]{3,9})\.?\s*(\d{1,2})\s*(?:-|–|—|~|to)\s*(?:([A-Za-z]{3,9})\.?\s*)?(\d{1,2})\b/i);
    var d1, m1, d2, m2;
    if (head) { d1 = +head[1]; m1 = monthOf(head[2]); d2 = +head[3]; m2 = monthOf(head[4]); }
    else if (flipped) { m1 = monthOf(flipped[1]); d1 = +flipped[2]; m2 = flipped[3] ? monthOf(flipped[3]) : m1; d2 = +flipped[4]; }
    else return null;
    if (!m1 || !m2 || d1 < 1 || d1 > 31 || d2 < 1 || d2 > 31) return null;
    var lucky = text.match(/lucky\s*number\s*[~:=\-–—]*\s*(\d{1,3})\s*([A-Za-z]+)?\s*roses?/i);
    if (!lucky) return null;
    var y1 = yearFor(m1, d1, posted), y2 = yearFor(m2, d2, posted);
    if (Date.UTC(y2, m2 - 1, d2) < Date.UTC(y1, m1 - 1, d1)) y2 = y1 + 1;
    var from = isoDay(y1, m1, d1), to = isoDay(y2, m2, d2);
    var span = (Date.parse(to) - Date.parse(from)) / DAY;
    if (span < 0 || span > 13) return null;
    var week = { from: from, to: to, number: +lucky[1], rose: lucky[2] ? clean(lucky[2], 20) : '', buffs: [], duration: '', postedAt: new Date(posted).toISOString(), id: String(m.id || '') };
    text.split(/\r?\n/).forEach(function (line) {
      var plain = line.replace(/<a?:\w+:\d+>/g, ' ').replace(/[*_`]/g, '');
      var kv = plain.match(/^[^A-Za-z]*([A-Za-z][A-Za-z ()'\/-]{1,40}?)\s*[~:=]\s*(.+?)\s*$/);
      if (!kv || /lucky\s*number/i.test(kv[1]) || /rose\s*buff/i.test(plain)) return;
      if (/^duration$/i.test(kv[1].trim())) { week.duration = clean(kv[2], 30); return; }
      if (/\d/.test(kv[2]) && week.buffs.length < 4) week.buffs.push({ name: clean(kv[1], 40), value: clean(kv[2], 30) });
    });
    return week;
  }

  // Adds newly read codes to the list already saved: each code once (its first post wins), newest
  // first, and nothing older than LIMITS.codeDays before `now`.
  function mergeCodes(saved, messages, now) {
    var byCode = {};
    (saved || []).forEach(function (c) { if (c && looksLikeCode(c.code) && isFinite(Date.parse(c.postedAt))) byCode[c.code.toUpperCase()] = c; });
    (messages || []).forEach(function (m) {
      var at = Date.parse(m.timestamp);
      if (!isFinite(at)) return;
      parseCodes(m).forEach(function (code) {
        var k = code.toUpperCase(), had = byCode[k];
        if (!had || Date.parse(had.postedAt) > at) byCode[k] = { code: code, postedAt: new Date(at).toISOString(), id: String(m.id || '') };
      });
    });
    return Object.keys(byCode).map(function (k) { return byCode[k]; })
      .filter(function (c) { return now - Date.parse(c.postedAt) <= LIMITS.codeDays * DAY; })
      .sort(function (a, b) { return Date.parse(b.postedAt) - Date.parse(a.postedAt) || (a.code < b.code ? -1 : 1); })
      .slice(0, LIMITS.codes);
  }
  // Adds newly read weeks to the saved ones. One week per start date; a later post for the same week
  // (a correction) replaces the earlier one. Newest week first.
  // One entry per week, by its first day; where two sources give the same week, the newer word wins
  // (a correction, or the other source posting later).
  function mergeWeeks(saved, incoming) {
    var byFrom = {};
    var ok = function (w) { return w && /^\d{4}-\d\d-\d\d$/.test(w.from) && /^\d{4}-\d\d-\d\d$/.test(w.to) && typeof w.number === 'number' && isFinite(Date.parse(w.postedAt)); };
    var keep = function (w) { var had = byFrom[w.from]; if (!had || Date.parse(w.postedAt) >= Date.parse(had.postedAt)) byFrom[w.from] = w; };
    (saved || []).forEach(function (w) { if (ok(w)) keep(w); });
    (incoming || []).forEach(function (w) { if (ok(w)) keep(w); });
    return Object.keys(byFrom).sort().reverse().slice(0, LIMITS.weeks).map(function (k) { return byFrom[k]; });
  }
  function mergeRoses(saved, messages) {
    return mergeWeeks(saved, (messages || []).map(function (m) { var w = parseRose(m); if (w) w.via = 'discord'; return w; }));
  }

  // ---- The public weekly rose log page ----
  // A page with a table whose rows read: week start | lucky number | reward | when it was logged, e.g.
  //   7 Dec 2026 | 4 | Allied Help Duration — +120 seconds for 24 hours (Yellow Roses) | 9 Dec 2026, 19:53 UTC
  var ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', hellip: '…', times: '×' };
  function decodeEntities(t) {
    return String(t).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, function (all, e) {
      if (e[0] === '#') { var n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
      return Object.prototype.hasOwnProperty.call(ENTITIES, e.toLowerCase()) ? ENTITIES[e.toLowerCase()] : all;
    });
  }
  function cellText(html) {
    return decodeEntities(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
  }
  // "7 Dec 2026" → 2026-12-07; "9 Dec 2026, 19:53 UTC" → ms
  function dayMonthYear(t) {
    var m = String(t).match(/^\s*(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})\b/);
    if (!m) return null;
    var mo = monthOf(m[2]), d = +m[1], y = +m[3];
    if (!mo || d < 1 || d > 31) return null;
    var at = Date.UTC(y, mo - 1, d);
    return new Date(at).getUTCDate() === d ? { day: isoDay(y, mo, d), at: at } : null;
  }
  function loggedAt(t) {
    var day = dayMonthYear(t);
    if (!day) return NaN;
    var hm = String(t).match(/(\d{1,2}):(\d{2})/);
    return day.at + (hm ? (+hm[1] * 60 + +hm[2]) * 60000 : 0);
  }
  function durationText(t) {
    var m = String(t).match(/^(\d+(?:\.\d+)?)\s*(h|hrs?|hours?|m|mins?|minutes?|d|days?)$/i);
    if (!m) return clean(t, 30);
    var unit = /^h/i.test(m[2]) ? 'hour' : /^d/i.test(m[2]) ? 'day' : 'minute';
    return m[1] + ' ' + unit + (+m[1] === 1 ? '' : 's');
  }
  var VALUE = /([+\-]?\d[\d.,]*\s*(?:%|s\b|secs?\b|seconds?\b|mins?\b|minutes?\b)?)/i;
  // "Allied Help Duration — +120 seconds for 24 hours (Yellow Roses)" → buff, duration and rose colour.
  function parseReward(t) {
    var text = String(t).replace(/\s+/g, ' ').trim().slice(0, 200), rose = '', duration = '';   // keep dashes until split
    var colour = text.match(/\(\s*([A-Za-z]+)\s+roses?\s*\)\s*$/i);
    if (colour) { rose = colour[1][0].toUpperCase() + colour[1].slice(1).toLowerCase(); text = text.slice(0, colour.index).trim(); }
    var dur = text.match(/\s+for\s+(\d+(?:\.\d+)?\s*[A-Za-z]+)\s*$/i);
    if (dur) { duration = durationText(dur[1]); text = text.slice(0, dur.index).trim(); }
    var name = text, value = '';
    var dash = text.match(/^(.+?)\s+[—–-]\s+(.+)$/);
    if (dash) {
      name = dash[1]; var rest = dash[2];
      if (/^[+\-]?\d/.test(rest)) value = rest;
      else {                                   // "Fragrance Lingers — Allied Help Duration +120s": the stat names the buff
        var tail = rest.match(new RegExp('^(.*?)\\s*' + VALUE.source + '$', 'i'));
        if (tail && tail[1]) { name = tail[1]; value = tail[2]; } else value = rest;
      }
    } else {
      var lead = text.match(new RegExp('^' + VALUE.source + '\\s+(.+)$', 'i'));   // "+120s Alliance Help boost"
      if (lead) { value = lead[1]; name = lead[2]; }
    }
    name = clean(name, 40); value = clean(value, 30);
    if (!name || !/[A-Za-z]/.test(name)) return null;
    return { buffs: [{ name: name, value: value }], duration: duration, rose: rose };
  }
  // Every valid week in the page's log, newest first. Rows that don't read cleanly are skipped and
  // counted, so a change to the page shows up as "nothing read" rather than wrong numbers.
  function parseWeekLog(html, now) {
    var rows = String(html || '').match(/<tr\b[\s\S]*?<\/tr>/gi) || [], weeks = [], skipped = 0;
    rows.forEach(function (row) {
      var cells = (row.match(/<t[dh]\b[^>]*>[\s\S]*?<\/t[dh]>/gi) || []).map(cellText);
      if (cells.length < 3 || /^week/i.test(cells[0])) return;          // header row
      var start = dayMonthYear(cells[0]), num = cells[1].match(/^\s*(\d{1,2})\s*$/), reward = parseReward(cells[2]);
      var logged = cells[3] ? loggedAt(cells[3]) : NaN;
      if (!start || !num || !reward || +num[1] < 1 || +num[1] > 20) { skipped++; return; }
      // Weeks start on Monday, and can't start more than a day from now (the page's clock may run ahead of the server's).
      if (new Date(start.at).getUTCDay() !== 1 || start.at > now + DAY) { skipped++; return; }
      weeks.push({ from: start.day, to: isoDay.apply(null, ymd(start.at + 6 * DAY)), number: +num[1], rose: reward.rose || 'Yellow',
        buffs: reward.buffs, duration: reward.duration, postedAt: new Date(isFinite(logged) ? logged : start.at + 2 * HOUR).toISOString(), id: '', via: 'web' });
    });
    weeks.sort(function (a, b) { return a.from < b.from ? 1 : -1; });
    return { weeks: weeks, rows: rows.length, skipped: skipped };
  }
  function ymd(at) { var d = new Date(at); return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()]; }

  // The server's date (YYYY-MM-DD) at a moment, for a server clock offsetHours from UTC.
  function serverDay(now, offsetHours) { var d = new Date(now + offsetHours * HOUR); return isoDay(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); }
  // This week's Lucky Rose, or the newest one before it, with whether it is this week's.
  function currentRose(weeks, now, offsetHours) {
    var today = serverDay(now, offsetHours), list = weeks || [];
    for (var i = 0; i < list.length; i++) if (list[i].from <= today && today <= list[i].to) return { week: list[i], current: true };
    var past = list.filter(function (w) { return w.to < today; })[0];
    return past ? { week: past, current: false } : null;
  }
  // Codes split into new ones (posted in the last `freshDays`) and older ones that may have expired.
  function splitCodes(codes, now, freshDays) {
    var fresh = [], older = [];
    (codes || []).forEach(function (c) { (now - Date.parse(c.postedAt) <= (freshDays || 7) * DAY ? fresh : older).push(c); });
    return { fresh: fresh, older: older };
  }

  var api = { messageText: messageText, hasText: hasText, looksLikeCode: looksLikeCode, parseCodes: parseCodes, parseRose: parseRose,
    mergeCodes: mergeCodes, mergeRoses: mergeRoses, mergeWeeks: mergeWeeks, parseWeekLog: parseWeekLog, parseReward: parseReward, decodeEntities: decodeEntities, serverDay: serverDay, currentRose: currentRose, splitCodes: splitCodes, LIMITS: LIMITS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.POWGiftsCore = api;
})(typeof window !== 'undefined' ? window : globalThis);

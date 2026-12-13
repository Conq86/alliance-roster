(function (root) {
  'use strict';
  // Gift codes and the weekly Lucky Rose, as pure functions so tests can check them.
  //
  // Both are read from Discord by tools/discord_feed.js:
  //   - gift codes: the official Last Z #all-gift-codes channel, followed (Discord's Follow button) into
  //     a channel in the site owner's server, so each new official post is copied there by Discord itself;
  //   - the Lucky Rose: the weekly post in POW's #lucky-roses channel, followed the same way, like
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
  function mergeRoses(saved, messages) {
    var byFrom = {};
    var keep = function (w) { var had = byFrom[w.from]; if (!had || Date.parse(w.postedAt) >= Date.parse(had.postedAt)) byFrom[w.from] = w; };
    (saved || []).forEach(function (w) { if (w && /^\d{4}-\d\d-\d\d$/.test(w.from) && /^\d{4}-\d\d-\d\d$/.test(w.to) && typeof w.number === 'number') keep(w); });
    (messages || []).forEach(function (m) { var w = parseRose(m); if (w) keep(w); });
    return Object.keys(byFrom).sort().reverse().slice(0, LIMITS.weeks).map(function (k) { return byFrom[k]; });
  }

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
    mergeCodes: mergeCodes, mergeRoses: mergeRoses, serverDay: serverDay, currentRose: currentRose, splitCodes: splitCodes, LIMITS: LIMITS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.POWGiftsCore = api;
})(typeof window !== 'undefined' ? window : globalThis);

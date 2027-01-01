(function (root) {
  'use strict';
  // How old a reading is, said the same way everywhere on the site ("read 6 h ago"). Every number that
  // comes from the daily game read carries one of these, so nobody mistakes a day-old list for live data.
  // Pure functions; the page passes Date.now().
  var MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;

  // "just now", "12 min ago", "6 h ago", "3 days ago". A bad or future time gives ''.
  function ago(iso, now) {
    var t = typeof iso === 'number' ? iso : Date.parse(iso);
    if (!isFinite(t) || !isFinite(now)) return '';
    var d = now - t;
    if (d < -5 * MIN) return '';
    if (d < 2 * MIN) return 'just now';
    if (d < HOUR) return Math.floor(d / MIN) + ' min ago';
    if (d < 2 * DAY) return Math.floor(d / HOUR) + ' h ago';
    return Math.floor(d / DAY) + ' days ago';
  }
  // 'fresh' (under 30 h, one daily read), 'old' (under 3 days) or 'stale'. Matches the roster health check
  // (a good read within 30 h) and the directory's 3-day line.
  function level(iso, now) {
    var t = Date.parse(iso);
    if (!isFinite(t)) return 'stale';
    var d = now - t;
    return d < 30 * HOUR ? 'fresh' : d < 3 * DAY ? 'old' : 'stale';
  }

  var api = { ago: ago, level: level };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.POWFresh = api;
})(typeof window !== 'undefined' ? window : this);

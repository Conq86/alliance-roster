(function (root) {
  'use strict';
  // Alliance Duel score planner. Points per action come from data/duel/points.json, read from the game's own
  // data tables (each action names its source row); this file holds none of its own. Pure functions:
  // check the file, score a day from what you plan to spend, and say on which day each item scores most.
  //
  // points.json: { source, days: { "<weekday 0-6>": [ { id, label, unit, points } ] } }
  // `id` names the item the same way on every day (e.g. "speedup-construction-min"), so an item that
  // scores on two days can be compared.
  function clean(raw) {
    var out = { source: raw && raw.source || null, days: {} };
    var days = (raw && raw.days) || {};
    Object.keys(days).forEach(function (k) {
      var wd = Number(k);
      if (!Number.isInteger(wd) || wd < 0 || wd > 6 || !Array.isArray(days[k])) return;
      var seen = {};
      out.days[wd] = days[k].filter(function (a) {
        var ok = a && typeof a.id === 'string' && a.id && typeof a.label === 'string' && typeof a.points === 'number' && isFinite(a.points) && a.points >= 0 && !seen[a.id];
        if (ok) seen[a.id] = true;
        return ok;
      }).map(function (a) { return { id: a.id, label: a.label, unit: a.unit || '', points: a.points, row: a.row || null }; });
    });
    return out;
  }

  function hasData(data) { return Object.keys(data.days).some(function (k) { return data.days[k].length; }); }

  // qty: { id: amount }. Gives { total, lines: [{ id, label, qty, points }] } for that day.
  function score(data, weekday, qty) {
    var lines = (data.days[weekday] || []).map(function (a) {
      var n = Number(qty && qty[a.id]) || 0;
      return { id: a.id, label: a.label, unit: a.unit, qty: n, points: n > 0 ? n * a.points : 0 };
    });
    return { total: lines.reduce(function (s, l) { return s + l.points; }, 0), lines: lines };
  }

  // For every item: the days it scores on, best first. A tie keeps the earlier day of the week.
  function bestDays(data) {
    var by = {};
    Object.keys(data.days).forEach(function (k) {
      data.days[k].forEach(function (a) {
        (by[a.id] = by[a.id] || { id: a.id, label: a.label, unit: a.unit, days: [] }).days.push({ weekday: Number(k), points: a.points });
      });
    });
    return Object.keys(by).map(function (id) {
      var it = by[id];
      it.days.sort(function (a, b) { return b.points - a.points || a.weekday - b.weekday; });
      return it;
    }).sort(function (a, b) { return a.label < b.label ? -1 : a.label > b.label ? 1 : 0; });
  }

  // Everything you have, spent on its best day: { weekday: total }. stock: { id: amount }.
  function plan(data, stock) {
    var out = {};
    bestDays(data).forEach(function (it) {
      var n = Number(stock && stock[it.id]) || 0;
      if (n <= 0 || !it.days.length) return;
      var d = it.days[0];
      out[d.weekday] = (out[d.weekday] || 0) + n * d.points;
    });
    return out;
  }

  var api = { clean: clean, hasData: hasData, score: score, bestDays: bestDays, plan: plan };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.POWDuelCore = api;
})(typeof window !== 'undefined' ? window : this);

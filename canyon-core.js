(function (root) {
  'use strict';
  // Canyon Clash plans: the shape of a plan and the checks on it, as pure functions so the page, the
  // editor and the tests share them. A plan is what one team's leader posts for the week:
  //
  //   { schema: 1, team: 2, title, updatedAt, updatedBy,
  //     phases: [ { label: 'At the start', title: 'Opening and First Captain',
  //                 orders: [ { squad: 'A', places: ['enemy-hospital'], text: 'Take the Enemy Hospital' } ],
  //                 timers: [ { at: '05:00', title: 'First Captain', note: '…', squads: ['B', 'D'] } ],
  //                 assign: [ { place: 'our-hospital', names: ['KelGris', 'Conq86'], note: '' } ],
  //                 note: '' } ],
  //     notes: ['Keep 4–5 marches reinforcing each building.'] }
  //
  // Places are the ids in data/canyon/map.json. Anything a person typed is cut to size and kept as
  // plain text; the page escapes it when drawing.
  var SQUADS = ['A', 'B', 'C', 'D'];
  var TEAMS = [1, 2];
  var LIMITS = { phases: 8, orders: 8, timers: 8, assign: 16, names: 20, notes: 12, places: 4,
    label: 40, title: 80, text: 120, note: 300, name: 24, timer: 12, planChars: 40000 };

  function str(v, max) { return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : ''; }
  function list(v, max) { return Array.isArray(v) ? v.slice(0, max) : []; }

  // Cleans a plan from anywhere (the server, the site file, the editor). Entries that make no sense
  // are dropped and counted in `dropped`, so a typo never breaks the whole plan.
  function clean(raw, placeIds) {
    var known = {}, dropped = 0;
    (placeIds || []).forEach(function (id) { known[id] = true; });
    var placeOk = function (id) { return typeof id === 'string' && (!placeIds || known[id]); };
    raw = raw && typeof raw === 'object' ? raw : {};
    var team = TEAMS.indexOf(raw.team) >= 0 ? raw.team : null;
    var phases = list(raw.phases, LIMITS.phases).map(function (p) {
      p = p && typeof p === 'object' ? p : {};
      var orders = list(p.orders, LIMITS.orders).filter(function (o) {
        var ok = o && SQUADS.indexOf(o.squad) >= 0;
        if (!ok) dropped++;
        return ok;
      }).map(function (o) {
        var places = list(o.places, LIMITS.places).filter(function (id) { var ok = placeOk(id); if (!ok) dropped++; return ok; });
        return { squad: o.squad, places: places, text: str(o.text, LIMITS.text) };
      }).filter(function (o) { return o.places.length || o.text; });   // an empty order line says nothing
      var timers = list(p.timers, LIMITS.timers).filter(function (t) {
        var ok = t && (str(t.at, LIMITS.timer) || str(t.title, LIMITS.title));
        if (!ok) dropped++;
        return ok;
      }).map(function (t) {
        return { at: str(t.at, LIMITS.timer), title: str(t.title, LIMITS.title), note: str(t.note, LIMITS.note),
          squads: list(t.squads, 4).filter(function (s) { return SQUADS.indexOf(s) >= 0; }) };
      });
      var assign = list(p.assign, LIMITS.assign).filter(function (a) {
        var ok = a && placeOk(a.place);
        if (!ok) dropped++;
        return ok;
      }).map(function (a) {
        return { place: a.place, names: list(a.names, LIMITS.names).map(function (n) { return str(n, LIMITS.name); }).filter(Boolean),
          note: str(a.note, LIMITS.text) };
      });
      return { label: str(p.label, LIMITS.label), title: str(p.title, LIMITS.title), orders: orders, timers: timers, assign: assign,
        note: str(p.note, LIMITS.note) };
    });
    var notes = list(raw.notes, LIMITS.notes).map(function (n) { return str(n, LIMITS.note); }).filter(Boolean);
    var when = typeof raw.updatedAt === 'string' && !isNaN(Date.parse(raw.updatedAt)) ? new Date(Date.parse(raw.updatedAt)).toISOString() : null;
    return { plan: { schema: 1, team: team, title: str(raw.title, LIMITS.title) || 'Canyon Clash plan', updatedAt: when,
      updatedBy: str(raw.updatedBy, LIMITS.name), phases: phases, notes: notes }, dropped: dropped };
  }

  // A plan with nothing in it is "not posted yet".
  function isEmpty(plan) { return !plan || !plan.phases.some(function (p) { return p.orders.length || p.timers.length || p.assign.length || p.note; }); }

  // An empty phase for the editor.
  function blankPhase(n) {
    return { label: '', title: 'Phase ' + n, orders: SQUADS.map(function (s) { return { squad: s, places: [], text: '' }; }), timers: [], assign: [], note: '' };
  }

  // Where a name appears in a plan: [{ phase index, phase title, place id, note }]. Matches whole names,
  // ignoring case, spaces and dots, so "fawaz o" finds "Fawaz O".
  function key(s) { return String(s || '').toLowerCase().replace(/[\s._-]+/g, ''); }
  function findName(plan, name) {
    var k = key(name), out = [];
    if (!k || !plan) return out;
    plan.phases.forEach(function (p, i) {
      p.assign.forEach(function (a) {
        if (a.names.some(function (n) { return key(n) === k; })) out.push({ phase: i, title: p.title, place: a.place, note: a.note });
      });
    });
    return out;
  }

  // The pins to draw for a phase: one per place that has a squad or a group of names on it, with the
  // squads (in A to D order) and the names sent there. `you` marks a place where `name` is assigned.
  function pins(phase, name) {
    var by = {}, order = [], k = key(name);
    var get = function (place) { if (!by[place]) { by[place] = { place: place, squads: [], names: [], you: false }; order.push(place); } return by[place]; };
    phase.orders.forEach(function (o) { o.places.forEach(function (pl) { var p = get(pl); if (p.squads.indexOf(o.squad) < 0) p.squads.push(o.squad); }); });
    phase.assign.forEach(function (a) {
      var p = get(a.place);
      a.names.forEach(function (n) { p.names.push(n); if (k && key(n) === k) p.you = true; });
    });
    return order.map(function (pl) { by[pl].squads.sort(); return by[pl]; });
  }

  // The text sent to the server: the cleaned plan as JSON, refused when too big.
  function serialize(plan) {
    var text = JSON.stringify(plan);
    if (text.length > LIMITS.planChars) throw Error('This plan is too long to save. Remove some notes or phases.');
    return text;
  }

  var api = { SQUADS: SQUADS, TEAMS: TEAMS, LIMITS: LIMITS, clean: clean, isEmpty: isEmpty, blankPhase: blankPhase,
    findName: findName, pins: pins, key: key, serialize: serialize };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.POWCanyonCore = api;
})(typeof window !== 'undefined' ? window : globalThis);

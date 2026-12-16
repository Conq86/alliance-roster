/* POW planner core: pure calculation helpers shared by planner.js and the tests.
   No DOM access here, so every rule can be checked with `node tests/planner-core.test.js`. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.POWPlannerCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAY = 86400, YEAR = 365 * DAY;
  const clampPct = p => Math.max(0, Math.min(100, Number(p) || 0));
  const num = n => Math.floor(n).toLocaleString('en');

  /* Readable durations. Long totals read as years and days instead of "58,465d 12h 13m 42s". */
  function formatDuration(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    if (!s) return '0m';
    if (s < 60) return `${s}s`;
    const y = Math.floor(s / YEAR), d = Math.floor(s % YEAR / DAY), h = Math.floor(s % DAY / 3600), m = Math.floor(s % 3600 / 60);
    if (y) return `${num(y)}y ${d}d`;
    if (d) return `${d}d ${h}h`;
    if (h) return `${h}h ${m}m`;
    return `${m}m${s % 60 ? ' ' + (s % 60) + 's' : ''}`;
  }

  /* One upgrade's timer after speed bonuses. Free timers finish an upgrade outright when it fits. */
  function adjustTime(baseSeconds, speedPct, freeMinutes) {
    const adjusted = Math.floor(baseSeconds / (1 + (Number(speedPct) || 0) / 100));
    return adjusted <= (Number(freeMinutes) || 0) * 60 ? 0 : adjusted;
  }

  /* Cost reductions apply to each level as it is bought, rounded up like the game shows them. */
  function reduce(amount, pct) {
    const cut = clampPct(pct);
    return cut ? Math.ceil(amount * (1 - cut / 100)) : amount;
  }

  /* Research tree unlock gates, read from the reference strings ("Lab Level 18", "15% Military Strategies", "HQ Level 24"). */
  function parseGate(text, trees) {
    const t = String(text || '').trim();
    let m = t.match(/^(?:lab|laboratory)\s*(?:level|lv\.?)?\s*(\d+)$/i);
    if (m) return {type: 'building', building: 'laboratory', level: Number(m[1]), label: `Laboratory ${m[1]}`};
    m = t.match(/^(?:hq|headquarters)\s*(?:level|lv\.?)?\s*(\d+)$/i);
    if (m) return {type: 'building', building: 'headquarters', level: Number(m[1]), label: `HQ ${m[1]}`};
    m = t.match(/^(\d+)%\s+(.+)$/);
    if (m) {
      const name = m[2].trim().toLowerCase(), tree = (trees || []).find(x => x.name.toLowerCase() === name || x.id === name.replace(/\s+/g, '-'));
      if (tree) return {type: 'tree', tree: tree.id, percent: Number(m[1]), label: `${m[1]}% ${tree.name}`};
    }
    return {type: 'text', label: t};
  }

  /* Check gates against progress. `state` gives building levels and how far each tree is (0-100). */
  function gateStatus(gates, state) {
    return gates.map(g => {
      if (g.type === 'building') { const have = state.building(g.building) || 0; return {...g, have, met: have >= g.level}; }
      if (g.type === 'tree') { const have = state.treePercent(g.tree) || 0; return {...g, have, met: have >= g.percent}; }
      return {...g, met: null};
    });
  }

  /* Percent of a tree's levels done, floored so 99.6% never reads as a met 100% gate. */
  function treePercent(done, max) { return max ? Math.floor(done / max * 1000) / 10 : 0; }

  /* Mia's Expert Modifier: extra vehicle upgrade EXP % by skill level (1-30). */
  function miaBonus(expert, skillLevel) {
    const lv = Math.max(0, Math.min((expert?.byLevel || []).length, Math.floor(Number(skillLevel) || 0)));
    return lv ? expert.byLevel[lv - 1] : 0;
  }

  /* Vehicle level upgrades. Every upgrade costs the current level's blueprints (minus the
     modifier rank's blueprint reduction, rounded down) and adds 100 EXP times the EXP bonuses.
     Leftover EXP carries into the next level. Super Upgrade adds its bonus to the first N upgrades.
     Checked against the reference planner's Super Upgrade table (see tests). */
  function vehicleUpgrade(upgrade, opts) {
    const rank = upgrade.ranks[Math.max(0, Math.min(upgrade.ranks.length - 1, opts.rank || 0))] || {};
    const superBonus = upgrade.ranks.find(r => r.super)?.super?.expBonus || 0;
    const max = upgrade.levels.length;
    const to = Math.min(max, opts.to ?? max), limit = opts.maxUpgrades ?? Infinity;
    let level = Math.max(0, opts.from || 0), exp = Math.max(0, opts.exp || 0), blueprints = 0, upgrades = 0, superLeft = Math.max(0, opts.superUpgrades || 0);
    while (level < to && upgrades < limit) {
      const cost = Math.floor(upgrade.levels[level][1] * (1 - clampPct(rank.blueprint) / 100));
      const bonus = (rank.expBonus || 0) + (opts.mia || 0) + (superLeft > 0 ? superBonus : 0);
      blueprints += cost; upgrades++; if (superLeft > 0) superLeft--;
      exp += upgrade.addExp * (1 + bonus / 100);
      while (level < max && exp >= upgrade.levels[level][0] - 1e-9) { exp -= upgrade.levels[level][0]; level++; }
    }
    return {level, blueprints, upgrades, exp: Math.round(exp)};
  }

  /* Calendar estimate for parallel queues. Each job is one item's chain of levels (done in order);
     different items share the queues. Longest chains go first (LPT), which is close to how
     players fill queues. Returns the time until the last queue is free. */
  function queueFinish(jobs, queues) {
    const q = Array(Math.max(1, Math.floor(queues) || 1)).fill(0);
    for (const job of [...jobs].filter(j => j > 0).sort((a, b) => b - a)) {
      let i = 0; for (let k = 1; k < q.length; k++) if (q[k] < q[i]) i = k;
      q[i] += job;
    }
    return Math.max(...q);
  }

  /* Hero stars. Rank 1 is a fresh hero. Each gold star has 5 pieces (ranks 2-26).
     Rank 27 is the awakening, then 5 red stars of 5 pieces (ranks 28-52). */
  function heroStars(rank) {
    var r = Math.max(1, Math.floor(rank) || 1), gold = Math.min(25, r - 1), red = Math.max(0, r - 27);
    return {
      stars: Math.floor(gold / 5), pieces: gold % 5, goldPieces: gold,
      awakened: r >= 27, redStars: Math.floor(red / 5), redPieces: red % 5, redTotal: red
    };
  }

  /* Equipment promotion: 30 steps shown as 5 stars of 6 pieces. 18 steps = 3 full stars. */
  function gearStars(promote) {
    var p = Math.max(0, Math.min(30, Math.floor(promote) || 0));
    return {stars: Math.floor(p / 6), pieces: p % 6, steps: p};
  }

  function gearCap(cap, quality, promote, mythic) {
    var base = (cap && cap.base && cap.base[quality]) || 0;
    if (quality !== 5) return base;
    return base + ((cap.promoteBonus || [])[promote || 0] || 0) + ((cap.mythicBonus || [])[mythic || 0] || 0);
  }

  /* Highest enhancement an item can ever reach (full promotion and mythic). Entries are stored up to this,
     so the order in which someone types enhancement and promotion never loses a number. */
  function gearMax(cap, quality) {
    return gearCap(cap, quality, (cap && cap.promoteMax) || 0, (cap && cap.mythicMax) || 0);
  }
  /* The fewest promotion pieces (and mythic, if promotion alone can't do it) that let `level` count.
     Returns null when the level already counts. */
  function gearUnlock(cap, quality, level, promote, mythic) {
    if (level <= gearCap(cap, quality, promote, mythic) || quality !== 5) return null;
    var max = (cap && cap.promoteMax) || 0;
    for (var p = promote || 0; p <= max; p++) if (gearCap(cap, quality, p, mythic) >= level) return {promote: p, mythic: mythic || 0};
    var my = (cap && cap.mythicMax) || 0;
    for (var q = promote || 0; q <= max; q++) if (gearCap(cap, quality, q, my) >= level) return {promote: q, mythic: my};
    return null;
  }

  /* One equipped item, using the same tables as the combat engine.
     Stat rows are [Hero ATK, Hero DEF, ATK %, DEF %, Troop capacity, Troop capacity %]. */
  function gearState(item, cap, g) {
    var level = Math.max(0, Math.floor(g.level) || 0), promote = Math.max(0, Math.min(Math.floor(g.promote) || 0, (item.pr || []).length));
    var mythic = Math.max(0, Math.min(Math.floor(g.mythic) || 0, (item.my || []).length));
    var maxEnhance = gearCap(cap, item.quality, promote, mythic), en = Math.min(level, maxEnhance, item.lv.length - 1);
    var mult = 1 + ((mythic ? item.my[mythic - 1] : 0) || 0) / 100;
    var enhance = (item.lvs[en] || [0, 0, 0, 0, 0, 0]).map(function (n) { return n * mult; });
    var promo = promote ? (item.prs[promote - 1] || [0, 0, 0, 0, 0, 0]).slice() : [0, 0, 0, 0, 0, 0];
    var effects = Object.keys(item.prx || {}).map(function (id) { return {id: id, value: promote ? item.prx[id][promote - 1] || 0 : 0}; });
    /* The game rounds each item's power down before adding the items together. */
    var power = Math.floor((item.lv[en] || 0) * mult + (promote ? item.pr[promote - 1] || 0 : 0) + (mythic ? (item.myp || [])[mythic - 1] || 0 : 0));
    return {level: en, maxEnhance: maxEnhance, promote: promote, mythic: mythic, power: power, enhance: enhance, promo: promo,
      stats: enhance.map(function (n, i) { return n + promo[i]; }), effects: effects, clamped: level > en};
  }

  /* Vehicle Upgrade screen: what one press of Upgrade costs and how many presses the next level takes.
     Checked against the game: level 184 at Master Modifier costs 4,470 blueprints a press (shown as 4.4K). */
  function vehicleNext(upgrade, opts) {
    var level = Math.max(0, Math.floor(opts.level) || 0), max = upgrade.levels.length;
    if (level >= max) return {max: true, level: level};
    var rank = upgrade.ranks[Math.max(0, Math.min(upgrade.ranks.length - 1, opts.rank || 0))] || {};
    var perUpgrade = Math.floor(upgrade.levels[level][1] * (1 - clampPct(rank.blueprint) / 100));
    var expPer = upgrade.addExp * (1 + ((rank.expBonus || 0) + (opts.mia || 0)) / 100);
    var run = vehicleUpgrade(upgrade, {from: level, to: level + 1, rank: opts.rank, mia: opts.mia});
    return {max: false, level: level, perUpgrade: perUpgrade, expPer: Math.round(expPer * 10) / 10, levelExp: upgrade.levels[level][0], upgrades: run.upgrades, blueprints: run.blueprints};
  }

  /* Modification chain in game order. Everything before the first unfinished node is done, that node is
     the current one, and the rest stay locked until it is finished. */
  function modChain(nodes, levelOf, vehicleLevel) {
    var cur = -1;
    for (var i = 0; i < nodes.length; i++) if ((levelOf(nodes[i]) || 0) < nodes[i].maxLevel) { cur = i; break; }
    return {current: cur, states: nodes.map(function (n, i) {
      return cur < 0 || i < cur ? 'done' : i === cur ? 'current' : 'locked';
    }), blocked: cur >= 0 && (nodes[cur].needCarLevel || 0) > (vehicleLevel || 0)};
  }

  /* Phase rewards of a modification. Effect tables hold the running total after each phase, so a reward
     is any phase where the total goes up. Destroyer: Troop HP +0.4% at phases 3, 5 and 8, +4% at 10. */
  function phaseRewards(st, done) {
    var out = [];
    Object.keys(st || {}).forEach(function (id) {
      var v = st[id] || [];
      for (var p = 1; p <= v.length; p++) {
        var gain = Math.round(((v[p - 1] || 0) - (p > 1 ? v[p - 2] || 0 : 0)) * 1e4) / 1e4;
        if (gain > 0) out.push({phase: p, id: id, gain: gain, done: p <= (done || 0)});
      }
    });
    return out.sort(function (a, b) { return a.phase - b.phase; });
  }

  /* Exterior modules. parts.pool[L-1] is the EXP from level L to L+1, parts.worth[L-1] the EXP a level-L
     module holds, and a Lv.1 module is worth parts.worth[0]. The EXP bar opens at Lv.8 and its stats grow at
     25, 50, 75 and 100%. Checked against the game: Lv.8 needs 21,870 EXP for Lv.9. */
  function partWorth(parts, level) { return level > 0 ? parts.worth[Math.min(level, parts.worth.length) - 1] : 0; }
  function partState(parts, level, exp) {
    var max = parts.pool.length + 1, lv = Math.max(0, Math.min(max, Math.floor(level) || 0));
    var need = lv >= max ? 0 : lv === 0 ? parts.worth[0] : parts.pool[lv - 1];
    var open = lv >= 8 && lv < max, have = open ? Math.max(0, Math.min(need - 1, Math.floor(exp) || 0)) : 0;
    var pct = lv >= max ? 100 : need ? Math.floor(have / need * 100) : 0;
    return {level: lv, max: max, need: need, exp: have, pct: pct, milestones: open ? Math.floor(pct / 25) : 0, barOpen: open};
  }
  function partCost(parts, from, to, exp) {
    var max = parts.pool.length + 1, a = Math.max(0, Math.min(max, from || 0)), b = Math.max(0, Math.min(max, to || 0));
    if (b <= a) return {exp: 0, parts: 0};
    var need = partWorth(parts, b) - partWorth(parts, a) - partState(parts, a, exp).exp;
    return {exp: Math.max(0, need), parts: Math.ceil(Math.max(0, need) / parts.worth[0])};
  }

  /* Exterior module stats and power. mods.levels[L-1] is [power, slot %, main %, HP %, DMG %] at the start
     of level L. Inside the EXP bar (Lv.8 to 14) the slot and main stats grow in a straight line with the bar
     percent the game shows, and the third stat (HP or DMG) steps up by a fifth of the way to the next level
     at each 25% mark; the last fifth comes with the level. Power is 3,000 per slot %, 6,000 per main % and
     30,000 per HP % (DEF modules) or 12,000 per DMG % (ATK modules), which gives every power value in the
     table. Checked against the game on Dec 16, 2026, all six of Shawn's Lv.8 modules to the exact power:
     Tactical Radar 68% 318,600 (HP 1.9%), Hubcap 39% 277,800 (1.7%), Hybrid Armor 44% 283,800 (1.7%),
     Solar Cell 51% 298,200 (DMG 4.75%), Nitro Booster 61% 310,200 (4.75%), Mounted Cannon 12% 239,400
     (3.75%). The third-stat steps are only checked at Lv.8 up to the 50% mark, so thirdExact is false past
     those. */
  function moduleStats(mods, kind, level, pct) {
    var max = mods.levels.length, lv = Math.max(0, Math.min(max, Math.floor(level) || 0));
    if (!lv) return {level: 0, slot: 0, main: 0, third: 0, power: 0, thirdExact: true};
    var row = mods.levels[lv - 1], nxt = lv < max ? mods.levels[lv] : null, col = kind === 'atk' ? 4 : 3;
    var f = nxt && lv >= 8 ? Math.max(0, Math.min(99, Math.floor(pct) || 0)) / 100 : 0, marks = Math.floor(f * 100 / 25);
    var r1 = function (x) { return Math.round(x * 10) / 10; }, r2 = function (x) { return Math.round(x * 100) / 100; };
    var slot = r1(row[1] + f * (nxt ? nxt[1] - row[1] : 0)), main = r1(row[2] + f * (nxt ? nxt[2] - row[2] : 0));
    var third = r2(row[col] + (nxt ? marks * (nxt[col] - row[col]) / 5 : 0));
    var per = mods.powerPer, power = f ? Math.round(slot * per.slot + main * per.main + third * (kind === 'atk' ? per.atk : per.def)) : row[0];
    return {level: lv, slot: slot, main: main, third: third, power: power, thirdExact: !marks || !nxt || nxt[col] === row[col] || (lv === 8 && marks <= 2)};
  }

  /* Tactical Plugin power. table[quality] lists power at 0, 1, 2 ... stars; a plugin between stars
     (grade > 0) is worth statFactor x its hero ATK or DEF for qualities I to III, which matches all 18 star
     values. Ultra (IV) power climbs in 8 equal steps from one star to the next (Star-Up Progress X/8):
     Shawn's four Wings of Dawn plugins on 2026-12-15 showed 1 star 7/8 = 286,000, 2 stars 0/8 = 294,000,
     2 stars 4/8 = 342,000, 2 stars 7/8 = 378,000 and 3 stars = 390,000, all on that line. Every star band
     in the table splits into whole 1,000s this way. */
  function pluginPower(pp, quality, star, grade, stat) {
    var rows = pp.byQuality[String(quality)];
    if (!rows) return {power: 0, exact: false};
    var s = Math.max(0, Math.min(rows.length - 1, star || 0));
    if (!grade || s >= rows.length - 1) return {power: rows[s], exact: true};
    if (quality < 5) return {power: Math.round(pp.statFactor * (stat || 0)), exact: true};
    return {power: Math.round(rows[s] + (rows[s + 1] - rows[s]) * Math.min(grade, 8) / 8), exact: true};
  }

  /* Exclusive weapon. ex.star[n-1] is item power after n Star Up steps, ex.starSt[n-1] the hero stats
     ([ATK, DEF, ...]) and ex.starX[effect][n-1] its troop bonus. Five steps fill one pentagon star.
     Matches the game's Ms. Wrecker screen at 2 stars and 1 piece: 146,164 power, ATK/DEF +2,150, HP +3%. */
  function exclusiveState(ex, steps) {
    var max = (ex.star || []).length, n = Math.max(0, Math.min(max, Math.floor(steps) || 0));
    var at = function (k) {
      var st = k ? ex.starSt[k - 1] || [0, 0] : [0, 0];
      return {power: k ? ex.star[k - 1] || 0 : 0, atk: st[0] || 0, def: st[1] || 0,
        extra: Object.keys(ex.starX || {}).map(function (id) { return {id: id, value: k ? ex.starX[id][k - 1] || 0 : 0}; })};
    };
    var now = at(n);
    return {steps: n, max: max, stars: Math.floor(n / 5), pieces: n % 5, power: now.power, atk: now.atk, def: now.def, extra: now.extra, next: n < max ? at(n + 1) : null};
  }
  /* Shards for Star Up steps from..to. rows[i] is the cost of step i to i+1 as [[item, amount]]. */
  function exclusiveShards(rows, from, to) {
    var total = 0;
    for (var i = Math.max(0, from || 0); i < Math.min((rows || []).length, to || 0); i++) (rows[i] || []).forEach(function (p) { total += p[1]; });
    return total;
  }

  /* Tactical Plugin Resonance for one squad. It is on when all four slots hold an orange (Ultra, quality 5)
     plugin, of any faction; its level is the lowest star among them. Every squad's resonance adds to every hero.
     type is the shared faction (for colour only) or 0 for a mix. list items are {type, rank, quality} or null. */
  var RESONANCE_QUALITY = 5;
  function formationSet(list) {
    var items = list || [];
    if (items.length !== 4 || items.some(function (x) { return !x || !x.type || (x.quality || 0) < RESONANCE_QUALITY; })) return {type: 0, level: 0, active: false};
    var type = items.every(function (x) { return x.type === items[0].type; }) ? items[0].type : 0;
    return {type: type, level: Math.min.apply(null, items.map(function (x) { return x.rank || 0; })), active: true};
  }

  // Old saves: keep every entry the planner still knows, pull out-of-range levels back into range and
  // leave out only what it can't use, so one stale entry never throws away a whole save.
  function cleanLevels(obj, maxOf) {
    var out = {}, dropped = 0, clamped = 0;
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {out: out, dropped: obj === undefined ? 0 : 1, clamped: 0};
    Object.keys(obj).forEach(function (key) {
      var max = maxOf(key), v = obj[key];
      if (typeof max !== 'number' || typeof v !== 'number' || !isFinite(v)) { dropped++; return; }
      var w = Math.min(max, Math.max(0, Math.round(v)));
      if (w !== v) clamped++;
      out[key] = w;
    });
    return {out: out, dropped: dropped, clamped: clamped};
  }
  // Alliance Tech levels for "Use POW's levels": the collector's file (data/alliance-tech-p0w.json)
  // when it is there, passed its checks, is for the expected alliance and has every planner tech;
  // otherwise the hard-coded levels in extras.json (alliance.pow). Never a mix of the two.
  function allianceLevels(alliance, file, tag) {
    var a = alliance || {};
    var fallback = {levels: Object.assign({}, a.pow || {}), asOf: a.asOf || null, source: 'saved'};
    if (!file || typeof file !== 'object' || !file.validation || file.validation.ok !== true) return fallback;
    if (!file.alliance || file.alliance.tag !== tag || !Array.isArray(file.nodes)) return fallback;
    var byGame = {};
    file.nodes.forEach(function (n) { if (n && typeof n.id === 'number') byGame[n.id] = n; });
    var ids = a.gameIds || {}, slugs = Object.keys(ids), levels = {};
    if (!slugs.length) return fallback;
    for (var i = 0; i < slugs.length; i++) {
      var n = byGame[ids[slugs[i]]];
      if (!n || !Number.isInteger(n.level) || n.level < 0 || !Number.isInteger(n.maxLevel) || n.level > n.maxLevel) return fallback;
      levels[slugs[i]] = n.level;
    }
    var day = typeof file.collectedAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(file.collectedAt) ? file.collectedAt.slice(0, 10) : null;
    return {levels: levels, asOf: day, source: 'game'};
  }
  // What the home page says about a member's saved planner: the plan they have open, how many upgrades it
  // raises above their progress, and the one to name first. Only goals the home page can name without the
  // planner's data files: HQ first, then the other buildings and the vehicle, lowest step first, so the
  // home page never shows a code in place of a name. Settings (cfg:) are choices, not upgrades.
  // saved: the planner's save (pow713.planner.v1) as parsed JSON, or null.
  function planSummary(saved) {
    if (!saved || typeof saved !== 'object' || !Array.isArray(saved.plans) || !saved.plans.length) return null;
    var plan = saved.plans.filter(function (p) { return p && p.id === saved.selected; })[0] || saved.plans[0];
    if (!plan || typeof plan !== 'object') return null;
    var cur = saved.current && typeof saved.current === 'object' ? saved.current : {};
    var targets = plan.targets && typeof plan.targets === 'object' ? plan.targets : {};
    var level = function (v) { return Number.isInteger(v) && v >= 0 ? v : 0; };
    var raised = [];
    Object.keys(targets).forEach(function (key) {
      if (key.indexOf('cfg:') === 0) return;
      var from = level(cur[key]), to = level(targets[key]);
      if (to > from) raised.push({key: key, from: from, to: to});
    });
    var word = function (s) { return s.replace(/-/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); }); };
    var name = function (key) {
      if (key === 'b:headquarters') return 'HQ';
      if (key === 'v:level') return 'Vehicle';
      var m = key.match(/^b:([a-z0-9-]+)(?::(\d+))?$/);
      return m ? word(m[1]) + (m[2] ? ' ' + m[2] : '') : null;
    };
    var named = raised.filter(function (r) { return name(r.key); })
      .sort(function (a, b) { return (b.key === 'b:headquarters') - (a.key === 'b:headquarters') || (a.to - a.from) - (b.to - b.from) || (a.key < b.key ? -1 : 1); });
    var first = named[0] || null;
    return {plan: typeof plan.name === 'string' ? plan.name.slice(0, 80) : 'My plan', upgrades: raised.length,
      next: first ? {name: name(first.key), from: first.from, to: first.to} : null, hq: level(cur['b:headquarters']) || null};
  }
  /* Building copies the game gives every account. The planner keys the first copy b:<id> and the rest b:<id>:<n>. */
  const BUILDING_COPIES = {formation: 4, hospital: 2, residence: 6, farmhouse: 4, lumberyard: 4, 'steel-plant': 5, warehouse: 3, 'wind-turbine': 4, 'smelting-plant': 4, 'training-ground': 4, watchtower: 3};

  /* Research and building power the way the game's profile splits it. Both tables hold the power a level
     gives in total (not per step), so a level is read straight off its row. Season buildings count as
     buildings in the game, keyed a:season:<id> here. */
  function sectionPower(ref, combat, read) {
    var research = 0, building = 0, season = 0;
    (ref.research || []).forEach(function (t) {
      t.nodes.forEach(function (n) {
        var lv = read('r:' + t.id + ':' + n.id), stat = lv && (n.stats || []).find(function (s) { return s.key === 'power'; });
        if (stat) research += stat.values[Math.min(lv, stat.values.length) - 1] || 0;
      });
    });
    (ref.buildings || []).forEach(function (b) {
      for (var i = 1; i <= (BUILDING_COPIES[b.id] || 1); i++) {
        var lv = read(i === 1 ? 'b:' + b.id : 'b:' + b.id + ':' + i), row = lv && b.costs.find(function (c) { return c.level === lv; });
        if (row && typeof row.power === 'number') building += row.power;
      }
    });
    Object.keys(combat.buildingPower || {}).forEach(function (id) {
      if (id.indexOf('season-') !== 0) return;
      var lv = read('a:season:' + id), rows = combat.buildingPower[id];
      if (lv) season += rows[Math.min(lv, rows.length) - 1] || 0;
    });
    return {research: research, building: building + season, seasonBuilding: season};
  }

  /* Planner totals next to the player's own profile read, one row per part of the game's power split.
     Power from buildings, research, heroes and the vehicle never goes down, so a planner total below the
     read is missing entries however old the read is. Above the read means upgrades since it was taken,
     or an entry set too high. Army is shown from the game only: the planner does not track troops.
     facts says what is entered, so a short row can name the likely gap. */
  var POWER_PARTS = [
    {part: 'building', label: 'Buildings', section: 'buildings'},
    {part: 'research', label: 'Research', section: 'research'},
    {part: 'hero', label: 'Heroes', section: 'heroes'},
    {part: 'vehicle', label: 'Vehicle', section: 'vehicle'}
  ];
  function listWords(xs) { return xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]; }
  function powerHints(part, f) {
    var out = [];
    if (part === 'building') {
      if (f.season > 0 && !f.seasonBuildings) out.push('No season buildings entered yet. The game counts them in building power.');
      var zero = f.zeroBuildings || [];
      if (zero.length) out.push((zero.length > 6 ? zero.length + ' buildings are' : listWords(zero) + (zero.length === 1 ? ' is' : ' are')) + ' at level 0 here.');
    } else if (part === 'research') {
      if (f.emptyTrees) out.push(f.emptyTrees + ' research tree' + (f.emptyTrees === 1 ? ' has' : 's have') + ' nothing entered.');
    } else if (part === 'hero') {
      out.push('You have entered ' + f.heroes + ' hero' + (f.heroes === 1 ? '' : 'es') + '. The game counts every hero you own, in a squad or not.');
    } else if (part === 'vehicle') {
      var slots = f.pluginSlots || [], none = [], some = [];
      slots.forEach(function (n, q) { if (!n) none.push(q + 1); else if (n < 4) some.push('Squad ' + (q + 1) + ' has ' + n + ' of 4'); });
      if (none.length || some.length) out.push('Tactical Plugins are not all entered: ' + listWords(some.concat(none.length ? [(none.length === 1 ? 'Squad ' : 'Squads ') + listWords(none.map(String)) + (none.length === 1 ? ' has' : ' have') + ' none'] : [])) + '. The game counts the plugins in all four formations.');
      if (f.modulesAtZero) out.push(f.modulesAtZero + ' exterior module' + (f.modulesAtZero === 1 ? ' is' : 's are') + ' at level 0.');
    }
    return out;
  }
  function powerCheck(planner, profile, facts, now) {
    var split = profile && profile.powerBreakdown;
    if (!split || !POWER_PARTS.every(function (p) { return Number.isFinite(split[p.part]); })) return null;
    var at = Date.parse(profile.collectedAt), days = Number.isFinite(at) ? Math.max(0, Math.floor(((now || Date.now()) - at) / 864e5)) : null;
    var rows = POWER_PARTS.map(function (p) {
      var mine = Math.round(planner[p.part] || 0), game = split[p.part], gap = mine - game;
      var status = !mine && game ? 'empty' : Math.abs(gap) <= game * 0.01 ? 'match' : gap < 0 ? 'short' : 'above';
      return {part: p.part, label: p.label, section: p.section, planner: mine, game: game, gap: gap, status: status,
        hints: status === 'short' || status === 'empty' ? powerHints(p.part, facts || {}) : []};
    });
    return {at: profile.collectedAt || null, days: days, old: days !== null && days > 7, rows: rows,
      army: Number.isFinite(split.army) ? split.army : null, short: rows.filter(function (r) { return r.status === 'short' || r.status === 'empty'; }).length};
  }
  return {planSummary, allianceLevels, formatDuration, adjustTime, reduce, parseGate, gateStatus, treePercent, miaBonus, vehicleUpgrade, queueFinish, heroStars, gearStars, gearCap, gearMax, gearUnlock, gearState, vehicleNext, modChain, phaseRewards, partWorth, partState, partCost, formationSet, moduleStats, pluginPower, exclusiveState, exclusiveShards, cleanLevels, BUILDING_COPIES, sectionPower, powerCheck};
});

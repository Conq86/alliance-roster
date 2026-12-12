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
    var power = (item.lv[en] || 0) * mult + (promote ? item.pr[promote - 1] || 0 : 0) + (mythic ? (item.myp || [])[mythic - 1] || 0 : 0);
    return {level: en, maxEnhance: maxEnhance, promote: promote, mythic: mythic, power: power, enhance: enhance, promo: promo,
      stats: enhance.map(function (n, i) { return n + promo[i]; }), effects: effects, clamped: level > en};
  }

  return {formatDuration, adjustTime, reduce, parseGate, gateStatus, treePercent, miaBonus, vehicleUpgrade, queueFinish, heroStars, gearStars, gearCap, gearState};
});

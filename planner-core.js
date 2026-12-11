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

  return {formatDuration, adjustTime, reduce, parseGate, gateStatus, treePercent, miaBonus, vehicleUpgrade, queueFinish};
});

# Planner reference observations — 2026-12-11

REA 7.1.0 analyzed the public JavaScript catalogue, hero gates, hero thumbnails and simulator cost modules. Evidence: ev_74c70e2d985ebea4299613aa4258d71e350b340c33c42f01e5b38bc09ec3dd8f. This was static source analysis, not execution of the simulator. Live browser observation supplied the layouts and interaction checks below.

- Research: illustrated tree catalogue → connected nodes → per-level cost detail. Shared Progress/Plan selection, table toggle, zoom and clear/complete controls.
- Buildings: compact grouped artwork, a single level stepper under the selected mode, details and duplicate copies.
- Heroes: portrait roster by rarity/faction/season; activation opens level, stars, skills and equipment detail.
- Squads: four formations with five hero slots, shared roster levels, Field/Arena/Other context.
- Reference Sophia: level 1 has base troop capacity 3; level 2 has 5 and requires 50 EXP; levels 1→10 require 3,000 EXP. No exact combat formula was inferred from those examples.

The reference simulator delegates calculations to a WASM worker and a server handshake. Its rules were not recovered or copied. This build uses independently implemented interfaces and the verified numeric fields from Last Z Tools, excluding ambiguous attack/defence, inconsistent rank-cost tables and incomplete skill-cost tables. The planner explicitly identifies unavailable combat power and upgrade costs.

Artwork was bundled from images observed in ordinary page use. `art.json` records source URLs, local paths and hashes. Site logos and application code were excluded.


## 2026-12-11 — recovered runtime tables and independent calculations

REA Chrome scenarios captured the public research and simulator runtime through the site's ordinary public loading flow. The recovered numeric tables are stored in `reference.json`, `combat.json` and `extras.json`; no captured JavaScript application, WASM binary or handshake material is shipped.

- All 21 research trees / 430 nodes: costs, durations, exact prerequisite levels, layout coordinates and icons. Existing 379 node keys are preserved for saved progress.
- 44 permanent building types and 45 seasonal building definitions, including resource buildings and duplicate seasonal structures.
- 36 heroes: level/rank stats, named skills and rank caps, outfits, equipment, exclusive weapons, breakthrough and Honor fragment costs.
- Independent `planner-combat.js`: hero and squad power, faction combinations, bonds, research, buildings, vehicle modifications, account bonuses, seasonal effects, Tactical Plugins and Moonlit equipped cards.
- Vehicle modification wrench total corrected to 71,310. Vehicle level budgets use the verified base upgrade cost table; license, vehicle-rank rewards and Mia discounts are not applied to that budget.
- Research badge/time remaining at catalogue and tree level, inventory shortfall, selected-plan totals, speed/free-timer settings and cost reductions. Time is summed work, not a parallel-queue completion date. Combined timer bonuses are entered explicitly to avoid counting them twice.
- Season 713 numbering skips Wastes Watcher. Season selection preserves saved buildings. Mastery supports specialization, point budgets and tier requirements; only persistent field-combat Soldier Enhancement is included automatically in squad power. Conditional activated abilities require the appropriate in-game situation.

Validation: 62 observed simulator fixtures matched integer hero stats, hero power and squad power, including every hero, outfits, gear, exclusive weapons, same/mixed faction squads, seasonal/account research, vehicle upgrades, plugins and cards. 24 functional checks passed for data completeness, costs, migrations, plan isolation, backups, timers and equipment changes. Browser checks at 1440px and 390px found no page overflow or broken research images; outfit/plugin changes updated power, timer settings updated totals, and season/mastery controls operated without console errors.

REA evidence: simulator inspection `ev_d0e92ece536d3e276a8a16f9c23e4392e0877a0a422271b4a18de49757315164`; research-art capture `ev_951de16426ff256300d19d24769b7d692bb1acea012fa205fe1da887d0d79a10`.

## 2026-12-12 — calculation fixes

- Timers now read as years/days/hours; speed, free timers and cost reductions apply to each level, not once on the total.
- Vehicle level budgets use the modifier rank's blueprint reduction and EXP bonus, Mia's Expert Modifier and Super Upgrade, with EXP carrying over between levels. This matches the reference Super Upgrade table exactly.
- Research tree unlock gates come from the data (lab, HQ and tree-percent) and are checked against progress and plans.
- Plan totals give research and construction work separately, with a calendar estimate for the number of queues.
- Pure calculations live in `planner-core.js`, tested by `tests/planner-core.test.js`.

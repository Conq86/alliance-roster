# Planner data sources

The planner code and design are POW's own. The numbers and artwork come from these places:

| File | What | Source |
|---|---|---|
| `reference.json` | Research trees, buildings, vehicle levels and modifications | Last Z Tools (Wild Hoggs / in-game sources) |
| `combat.json`, `extras.json` | Hero, combat, season, mastery, plugin and vehicle-rank numbers | Public runtime data of the StressWar planner (lastz.stresswar.com), see `observations.md` |
| `heroes.json` | Hero list for the roster | Same as above |
| `art.json`, `art/` | Game artwork | Images shown by the StressWar planner, with source URLs and hashes in `art.json` |

No StressWar code, layout text or WASM is shipped.

## Calculations checked against the reference planner (2026-12-12)

`node tests/planner-core.test.js` checks these against figures shown on the reference planner:

- Research catalogue total: 21 trees, 430 nodes, 21,861,224 badges. Hero Training: 213d 2h base time.
- Vehicle Super Upgrade table (Expert Modifier, 100 upgrades): Lv 95 to 108 for 101,702 blueprints; 120 to 132 for 170,168; 150 to 157 for 267,247; 200 to 207 for 496,500.
- Vehicle modification wrenches: 71,310.

Not yet modelled: the modifier rank's wrench reduction on modifications, Mia's rank-step bonus, Advanced Mod License critical hits (random), and season-day opening dates for some research trees.

## Hero equipment checked against the game (2026-12-12)

Checked against the in-game Promote screen of a D5 Submachine Gun at enhancement 65, mythic +1 and 18 promotion steps (3 of 5 stars):

- Item power 582,491 and max enhancement 65.
- Promotion stats: Hero ATK +4,810, next step +4,984. Troop DMG 11.0%, next step 11.3%.
- Next promotion step costs 1,000 Power Cores and 2,500,000 Zent.

Equipment promotion is 5 stars of 6 pieces (30 steps). Hero stars are 5 stars of 5 pieces (rank 1 to 26), then awakening adds 5 red stars of 5 pieces. The star and hex shapes on the page are drawn by this site, not taken from the game.

Hero power counts only what is entered in this planner (research, buildings, vehicle, Hall of Honor). Anything not entered makes the in-game number higher.

## Vehicle screens checked against the game (2026-12-12)

Checked against in-game screenshots of the vehicle screens (Master Modifier rank):

- Upgrade at Lv.184: ATK and DEF 7,080, next level 7,200. One upgrade press costs about 4.4K blueprints (the planner works out 4,470) and adds 270 EXP, so level 185 takes 19 presses.
- Modify, Destroyer node: needs vehicle Lv.145, 10 phases at 149 wrenches each, All Heroes' DEF 90 to 105 at phase 6 to 7, Troop HP rewards at phases 3, 5 and 8 (+0.4%) and 10 (+4%). The game still shows 149 wrenches at Master Modifier, so the rank's wrench reduction is not taken off the phase price.
- Exterior Module EXP: the Lv.8 bar shows 14,475 / 21,870, which matches our module EXP table. One Lv.1 module is worth 5 EXP. Max level 15.
- Exterior Module slot names (Tactical Radar, Solar Cell, Hubcap, Nitro Booster, Hybrid Armor, Mounted Cannon) are the names shown in the reference planner.

Not available in our data, and labelled on the page: Exterior Module stats and power, and the Master Modifier rank progress percentage. Vehicle power on the page counts level and modifications only, so the game number is higher once modules and plugins are added. The tank, slot and plugin drawings are made by this site, not taken from the game.

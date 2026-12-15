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

Not available in our data, and labelled on the page: the Master Modifier rank progress percentage. The tank, slot and plugin drawings are made by this site, not taken from the game.

## Exterior modules and Tactical Plugins (2026-12-12)

Source: Wild Hoggs, "Mod Vehicle: All values at a glance" (wild-hoggs.com/tools/tank/costs/). Its vehicle level power column matches our `vehicle_levels` power exactly, and its plugin hero ATK/DEF and Plugin Resonance values match `combat.json`, so we trust its other tables. Stored in `extras.json` as `vehicle.modules` and `vehicle.pluginPower`.

- Exterior module power and bonuses at the start of each level (same for all six modules): Lv.1 9,000 power, slot +1%, main +1% ... Lv.15 1,950,000, slot +200%, main +125%, HP +20% or DMG +50%. The third stat starts at Lv.6.
- Module power is 3,000 per slot %, 6,000 per main %, and 30,000 per HP % (DEF modules) or 12,000 per DMG % (ATK modules). This gives every power value in the table.
- Checked against the game: Tactical Radar Lv.8 with the bar at 66% (14,475 / 21,870 EXP) shows Troop DEF in Siege Attacks 33.2%, Troop DEF 26.6%, Troop HP 1.9% and 316,200 power. The first two grow in a straight line with the bar percent (20 + 0.66 x 20, 20 + 0.66 x 10). The power formula with those three shown values gives 316,200 exactly.
- Not confirmed: how the third stat (HP or DMG) grows inside the bar (1.9% at 66% fits neither a straight line nor even steps at 25/50/75%). The page keeps the level-start value and says the power may read low by up to the next level's step.
- Which modules are ATK or DEF, and the slot stat names other than Tactical Radar's, follow the public module guides; only Tactical Radar's wording was seen on a game screen.
- Tactical Plugin power by quality and star, same for every slot and faction: I 54,000; II 60,000 to 108,000 (0 to 5 stars); III 66,000 to 217,200; Ultra IV 174,000 to 1,654,000 (0 to 10 stars). For I to III the power is exactly 300 x the plugin's hero ATK or DEF at every star, so steps between stars use that. Ultra IV power between stars climbs in 8 equal steps from one star to the next (the game's Star-Up Progress X/8). Checked on Shawn's four Wings of Dawn Ultra plugins on 2026-12-15: 1 star 7/8 = 286,000 (two plugins), 2 stars 0/8 = 294,000, 2 stars 4/8 = 342,000, 2 stars 5/8 = 354,000, 2 stars 7/8 = 378,000, 3 stars = 390,000, 1,292,000 in total. Their hero ATK/DEF and troop percentages matched `combat.json` at the same steps. The 0-star and 3-star-and-up bands follow the same pattern (each splits into whole 1,000s) but have not been seen in the game yet.
- Vehicle power on the page adds level, modifications, all six modules and the plugins in all four formations. Counting all four formations is our reading of the game (the game's total is the same on every formation tab); not yet compared with a full game total.
- Plugin Resonance (2026-12-15): each squad whose four Tactical Plugins are all orange (Ultra IV) quality, of any faction, gives every hero ATK and DEF from the Wild Hoggs table at its lowest star (0 stars +20 up to 10 stars +400). Every squad's resonance adds together, and the total is part of the vehicle ATK/DEF in each hero's Mod Vehicle Bonus. Checked on KelGris's Amelia: her four squads are at 1, 2, 1 and 1 stars (Squad 2 mixes Blood Rose and Wings of Dawn), 40+60+40+40 = +180 each, and the planner then shows the game's Mod Vehicle Bonus 377,000 and hero power 3,657,726 exactly. The old reading (only the best squad, one faction only) gave 370,000. The orange-only rule is Wild Hoggs's; all her plugins were Ultra, so a non-orange squad has not been seen in the game.

## Exclusive weapon Star Up (2026-12-12)

Checked against the game's Ms. Wrecker (Harleyna) screen at 2 stars and 1 piece (11 Star Up steps): item power 146,164, Hero ATK and DEF +2,150 rising to +2,508 on the next piece, Troop HP +3.0%, and both Star Up buttons cost 20 (Ms. Wrecker shards or Universal Exclusive Equipment Fragments). Star Up is 5 pentagon stars of 5 pieces. Shards per piece: 20 for the first, then 5, 5, 5, 5, then 10 x5, 20 x5, 30 x5, 50 x5 (590 in total). The pentagon drawing is made by this site.

## Alliance Tech (2026-12-12)

The 12 Combat tab troop ATK and DEF techs come from the REA catalogue in combat.json (effects 35001-35003 ATK, 35005-35007 DEF, 1% per level). The planner adds them to squad power for the chosen troop type only; hero power does not use them, and Alma's game total of 4,158,329 matches without them. Each row runs Rider, Shooter, Assaulter left to right, matching the troop portraits on the game's camp research icons.

Which tech sits in which row comes from the game client's own alliance tech table (alScienceTab, read 2026-12-12): row 1 (game row 6) Mobility Enhancement, Weapon Upgrading, Melee Combat; row 2 (game row 7) Stronger Armor, Tactical Cover, Shield Upgrade; row 3 (game row 9) Mobility Enhancement, Precise Guide, Melee Combat; row 4 (game row 10) Enhanced Armor, Aerocraft Material, Alloy Plate. Earlier, rows 2 and 4 had their names swapped; the two DEF rows have the same effects and maximum, so no number changed. `alliance.gameIds` in extras.json gives each tech's game node ID.

"Use POW's levels" reads `data/alliance-tech-p0w.json` when the roster collector has saved one (checked, for P0W, with every tech). Otherwise it uses the levels read from the game's Alliance Techs screen on 2026-12-12 (`alliance.pow` in extras.json): row 1 4/5 each, row 2 4/10 each, row 3 3/10 each, row 4 2/10, 3/10, 3/10. The game only shows alliance tech to the alliance's own members (its request, science.data.refresh, has no alliance argument), so the collector saves that file only while its observer account is a P0W member. On 2026-12-12 it is not, so the fallback is what the planner uses. Speed, tent, Develop and Dominator techs are not counted: the catalogue has no effect numbers for them.
### Hero panel attributes and squad combat

The installed PC build 1.250.735 uses Hall of Honor effect IDs 30442 and 30443 for flat ATK and DEF across the roster. All 30 selected Hall levels in the reference backup matched the client table hero_camp_intensify. The hero panel counts the full roster once. Only the selected hero's Honor power enters the power line. Faction combat percentages stay in squad calculations.

[StressWar](https://lastz.stresswar.com/sim?tab=heroes) labels Honor ATK and DEF as roster-wide and Honor troop capacity by faction. Its published interface delegates calculations to a WebAssembly worker. Static analysis confirmed the labels and call path, not the exact arithmetic. [Last Z Tools](https://lastztools.xd3v3lop3rx.dev/refugees) exposes refugee roles and equipment tables. The [player directory](https://lastz.xd3v3lop3rx.dev/#players) displays recorded hero power. Neither provided an independent hero panel formula. REA evidence ev_e32ac019b9a4997b17f8ca69aeb13becccb6c535d98aec558b450d573bb2ee17. [Faction building guide](https://lastzguide.com/faction-buildings/) independently describes roster-wide Honor bonuses.

The level 160 Amelia reference had +1,424 ATK and +2,394 DEF across the roster. Before Honor, with the vehicle already included, the panel starts at 49,061.974 and 44,823.586. The remaining +180 each matches the four plugin sets exactly. The car_microchip_grading table uses 30442 and 30443 for those sets. A separate panel contribution in addition to vehicle stats is inferred from this one example and needs a second game comparison. It rounds to 50,666 ATK and 47,398 DEF. Vehicle power still counts resonance once. Individual power and squad inputs are unchanged.

The bauble table contains troop combat, speed and units-led effects. Guard of Order decorations use 30441 for troop capacity, without adding individual hero power. The example backup has no decorations. Its 632 troops are still short of the screenshot's 661.

## Building refugees

[Last Z Tools](https://lastztools.xd3v3lop3rx.dev/refugees) identifies 16 jobs, their buildings and bonus types. Static REA analysis of RefugeesPage-CstyDQdw.js yielded evidence ev_c12daa91a966510445616b596585f8b43752404d8cc852ac9b3a3150eccc994d. Its examples omit partial promotions. The Nurse uses the planner's Hospital copies.

[LastZ Refugee Tool](https://lastz.invnrd.com/refugee.html) supplies the grade and piece tables used in extras.json, building counts, effect identifiers and fragment costs. Where the two sources disagree, this planner uses the complete piece table. For example, an orange Officer starts at 250 unit cap and reaches 1,250 at five stars. These are calculator values, pending in-game verification.

Each building copy has four job-specific slots. A and S have five pieces per star. Each promotion consumes green and matching-grade fragments. Changing grade assumes a fresh replacement. Production totals are local to the selected building. Existing combined timer settings include refugees by default. The optional setting adds planned Villa and Bookstore bonuses to entered speeds and free time. Officer unit cap (40049) is distinct from units led per hero (30441). None of the listed refugee effects directly modifies Hero ATK or DEF.

### PC data comparison · build 1.250.735

Read the installed PC client tables (configuration version 70) without executing game scripts. hero_station lists 16 careers with four slots each. aps_new_heroes includes 620 refugee entries, including Merchant at Trade Center, with no green Diplomat. All 863 grade and promotion rows from skill matched the corresponding effects tracked in extras.json. The separate star_des field is smaller for several jobs. For example, skill 28402100 at five stars has a +450s duration effect and a +225s description. Use the full skill values once. English localization 140301, 140302 and 163066 identify the base unit cap. Recruitment group 9011 and English string 898533 cover weights and duplicate conversions. These are shipped values. Server behavior and the complete fragment cost schedule still need independent confirmation.

# Job 3 — first-party tracker fields (2026-12-12)

Branch: `feat/tracker-fields`, based on main `f185768` (PR #31). No third-party tracker was fetched or copied. The feature list in Shawn's request was the only tracker reference.

## Before / after

| Before | This change |
|---|---|
| State player-power board only | Add kills, HQ, total hero power, strongest-hero boards; each returns 150 entries in one read |
| Nation, VIP-hidden flag and pass expiry buried in raw profile extras | Named normalized fields plus member-card display; old snapshots work immediately through a dated fallback |
| Territory returned undecoded protobuf | Small standard-library decoder from the game's own descriptors; one read shared by both alliances |
| Saving a partial set of boards removed failed boards | Merge successes with last-good boards, retaining each board's original receivedAt |
| A malformed profile could replace a good one | A profile reply with an error code stops profile reads for the run (it may be a refusal); a reply without valid power is skipped, that member keeps the previous profile, and the other members are still read |
| Strongest hero showed only a game hero ID | The site shows the hero's name from `data/hero-names.json`, which a test keeps equal to the planner's hero table |
| Two baseline Unicode tests failed on Windows | Replace locale-sensitive Lua `%c` with explicit ASCII controls; both now pass |

The daily run is still Python, using the existing game connection, with no model, package installation, credential change or schedule change. No planner math or saved tech fallback changed.

## Field inventory

Statuses refer to what this spare account can actually supply, not what another service might have. “Collected now” includes an existing dated first-party capture reused without re-requesting it. Profiles exist for all 98 POW and 100 POWX members, but retain their individual older collection times and rotate normally.

`R` below means `data/roster/latest.json` and `data/alliances/p0wx/latest.json`, with their existing daily histories. `B` means `data/rankings/latest.json` and `data/rankings/history/YYYY-MM-DD.json`.

| Field | Status | Request, evidence, saved location and daily cost |
|---|---|---|
| Player power | Collected now | `al.rank [allianceId]`, `get.new.user.info [uid]`; R `power`, profile power/breakdown. Existing roster/profile budget, zero added requests. |
| HQ level | Collected now | Profile `baseLevel`, R `hq`; do not confuse with profile `level`. Zero added. |
| VIP level / hidden flag | Built in this PR | Same profile reply: `vipLevel`, `notShowVip` -> `profile.vip`, `profile.vipHidden`. UI says Hidden in game when flagged, rather than exposing the level there. Zero added. |
| Nation | Built in this PR | Same profile `countryflag` -> `profile.nation`. This is the selected flag, not proof of residence. Zero added. |
| Kills | Collected now | R `kills` from `armyKill`; also added state board below. Zero added profile requests. |
| Player level | Not reachable from the spare account | The profile's `level` field is 1 for all 198 POW and POWX members read on Dec 12, so it is not the player level and is not shown. No verified player-level board either (see below). |
| Last seen / online | Not reachable from the spare account | Current `al.rank` presence is unreliable (all online/zero offline); profile provides no verified last-login timestamp. Not shown on the site (no Unknown placeholder). `collectedAt` is not last seen. |
| State power rank | Collected now | `server.rank [0,713]`, preview type 4; B `server713-power`. Existing 1/run, top 150. |
| State kill rank | Built in this PR | `kill.rank [0,713]`, preview type 3; B `server713-kills`. +1/run, 150 rows. |
| State HQ rank | Built in this PR | `rank.get.by.range [5,0,713]`; B `server713-hq`. +1/run, 150 rows. Client enum is `CommanderBase`, not player level. |
| State player-level rank separate from HQ | Possible but not built | No verified separate player-level board among the 17 preview entries. Type 5 is HQ. No guessed board IDs were probed; request cost for a distinct board remains unknown. |
| State vehicle power rank | Not reachable from the spare account | `tank.power.rank []` returned `rankArr` for server 864. Constructor accepts no server argument. No 713 result published. Local vehicle selector `CarRankType.Summary=1` is not a `RankType` board ID. |
| State vehicle chip rank | Not reachable from the spare account | `tank.chip.power.rank []`, local selector Chip=4. Inspected constructor has no server argument; same local garage manager as the 864 power board. Not sent merely to reread 864. 1/read if usable in that server. |
| State vehicle component rank | Not reachable from the spare account | `tank.compon.power.rank []`, local selector Component=3. Same scope limitation; not sent. 1/read if usable. |
| State vehicle level-power rank | Not reachable from the spare account | `tank.level.power.rank []`, local selector Refit=2. Same scope limitation; not sent. 1/read if usable. |
| Per-player total vehicle power | Collected now | Existing profile `tankPower` -> `powerBreakdown.vehicle`; not a vehicle level or state vehicle ranking. Zero added. |
| ApocaAid monthly-pass expiry | Built in this PR | Existing profile `monthCardEndTime` -> `apocaAidExpiresAt` and `apocaAidEndTimeRaw`; R. Seconds are normalized to UTC; -1/0 means not active at read, missing means unknown. Zero added. |
| Total hero power | Built in this PR | `rank.get.by.range [45,0,713]` (`HeroPower`); B `server713-hero-power`. +1/run, 150 rows. Aggregate, NOT squad power. Also already in profile breakdown. |
| Strongest hero seen (ID and power) | Built in this PR | `rank.get.by.range [49,0,713]` (`StrongestHero`); B `server713-strongest-hero`. +1/run, 150 rows including `heroId`. No level, slot or hero star rank in that reply. Board rank is a leaderboard place. |
| Hero line-ups: ID, slot, power, level, hero rank | Possible but not built | Live `train.list [false,false,false]` contains `marchInfo.heroInfo` keyed by slot, with `id`, `power`, `level`, `rankLv`; current pool is only 864, zero POW/POWX members. One non-refresh read costs 1; repeated random discovery has no verified bound or coverage for 713. No daily polling added. |
| Squad/team power | Possible but not built | Truck `marchInfo` includes `power`, `squadNo`, `squadNoClient`; semantics of that power are not validated as the game's squad total (sample 480 vs a hero power 60,775). No fabricated team totals. |
| All heroes seen / complete hero roster | Possible but not built | Strongest-hero observation is saved; complete roster not provided by profiles. Truck/map sightings would be partial, time-stamped observations, not every hero owned. Current sightings do not cover POW/POWX. |
| Visible world-map marches and formations near members | Possible but not built | Client cache inspected: six visible marches, all server 864. `world.get.march.infos [x,y]` uses current world, no server parameter. `get.single.march.info [serverId,worldId,marchUuid]` needs a real observed march ID. No observed 713 IDs; no blind ID/coordinate scan, server/account change or new marches. Cost at least 1 per viewport/detail; useful 713 coverage unknown. |
| Trucks today / truck formations / history | Possible but not built | `train.list` returned 12 live truck entries, `trainServers="864"`, no POW/POWX. `train.info.now [marchUid,serverId]` and `train.status [serverId,trainUuid]` need observed IDs; no invented IDs. `train.data []`, `get.golloes.caravan.record []`, `alliance.train.info []` are own-account/alliance scoped, not a history query for another alliance/member. No daily history totals inferred from one list. |
| Fury Lord results | Possible but not built | Candidate `alliance.boss.damage.rank [activityId]` has no target-alliance argument; `user.get.act.boss.rank [uuid]` needs an observed activity/boss ID. No verified POW/POWX Fury Lord response or event-ID mapping; not sent. Nominal 1/query, useful target cost unknown. |
| Alliance scout-style overview | Collected now | `get.al.info [allianceId]`: `data/roster/info.json`, `data/alliances/p0wx/info.json`, existing 1/alliance/run. Power, member count, leader, gift level, entry requirements. This opens info, NOT a scout action. |
| Alliance R4/R5 and state rankings | Collected now | `al.rank`, `alliance.rank.limit [713]`, `kill.al.rank [0,713]`; R and B. Already built by PR #31. No added requests. |
| Alliance territory/world cities | Built in this PR | `world.get.alliance.city.info [713]`; `data/territory/server713.json` plus history. +1/run shared. Descriptor-backed decoder, 88 cities; six POW and seven POWX in the captured reply. UI joins by exact alliance ID, not tag. No client-map interaction needed. |
| Alliance events / VS / seasonal outcomes | Not reachable from the spare account | Known `al.battle.*`, `al.donate.rank.*`, `get.alliance.season.*`, `get.alliance.duel.*` are account-alliance scoped; no verified POW/POWX result from the RWS1 observer. Do not relabel RWS1 data. Unverified additional event feeds are not enabled. |

The vehicle restrictions above are for the current spare account/session on 864 and the inspected constructors, not a claim that no other legitimate client view could ever expose these fields.

### Ranking coverage

All four new boards returned 150 rows, not just preview leaders. Requests expose no page/cursor argument, so this is the full bounded response, not a complete state population. Missing members are “not listed in captured top-150,” never rank zero.

| New board | POW members captured | POWX members captured |
|---|---:|---:|
| Kills | 44 | 31 |
| HQ | 60 | 24 |
| Total hero power | 53 | 30 |
| Strongest hero | 47 | 25 |

The preview's 17 types were `1,2,3,4,5,41,45,49,101,108,109,110,112,114,115,121,123`. It does not establish four vehicle boards or a distinct player-level board. Known mappings in this task: 1 alliance kills, 2 alliance power, 3 player kills, 4 player power, 5 HQ, 45 hero power, 49 strongest hero. Empty/unrelated preview entries were not probed indiscriminately.

## Request ledger

Exactly **6 explicit game requests for Job 3**, including the interrupted attempt's five. The recovery issued only the final truck-list request. No request was repeated to regenerate data. Client-cache inspection, protobuf descriptor reads, normalization, tests and browser preview cost zero game-server requests. The running client may make its normal autonomous requests; those are not counted as collector-issued requests.

| UTC | Request | Count | Result |
|---|---|---:|---|
| 08:12:29 | `kill.rank [0,713]` | 1 | 150 rows |
| 08:12:41 | `rank.get.by.range [5,0,713]` | 1 | 150 HQ rows |
| 08:12:53 | `rank.get.by.range [45,0,713]` | 1 | 150 hero-power rows |
| 08:13:03 | `rank.get.by.range [49,0,713]` | 1 | 150 strongest-hero rows |
| 08:13:08 | `tank.power.rank []` | 1 | Server 864, not saved as 713 |
| 08:20:28 | `train.list [false,false,false]` | 1 | 12 trucks, server pool 864; no refresh/dispatch |

Territory seed is the already completed Job 1 read at 07:39:26 UTC, decoded offline here without refreshing its collection time. Existing profile and power-board timestamps were likewise not advanced. Earlier Job 1/2 requests are outside the six-request Job 3 total and remain in `C:/POW713/explore/requests.log`.

### Daily cost after merge

- **+5 requests:** four boards, one territory read, shared by POW/POWX. Zero extra profile requests.
- Normal successful run: 2 rosters + 1 server-alliance list + up to 20 profile requests + 2 alliance-info reads + 6 network leaderboard reads + 1 territory read = **up to 32** when each profile succeeds first try. Alliance-power board is free from the list; alliance tech sends zero for this observer.
- Existing retry behavior is unchanged: 20 is a cap on selected profiles, not a guarantee of at most 20 network attempts; profiles already allow two attempts. Existing roster retries also remain. New reads have no retries and stop their sequence on failure.
- Pacing stays random 4–12 seconds; profile settings remain 20 / 120 hours / 5 misses. `--no-alliance-reads` also skips territory. No schedule change; production still pulls main at its existing time.

## Verification and limitations

- Baseline: 116 Python passed, 2 failed (Unicode, Lua 5.3 and 5.4), 2 skipped; all six original JavaScript test files passed.
- After: **138 Python passed, 2 skipped**, exit 0. The skips require Linux, a C compiler and liblua5.4; no package was installed to run them.
- All **seven JavaScript test files passed**, exit 0. This includes the original 75 checks and the new tracker-field assertions. `planner-alliance.test.js` and `planner-core.test.js` preserve squad calculations and Alma **4,158,329**.
- Real saved responses validated through the new decoder/normalizers, then saved to the PR data files. Tests exercise daily integration, pacing, two-alliance territory sharing, wrong-server rejection, invalid/truncated protobuf, profile failure preservation and partial-board preservation.
- Local PersonalAI browser confirms member details render profile fields, per-board timestamps and territory. The preview renders only the existing Liquid gallery feed locally; no production deployment occurred.
- No full live daily collection was repeated for testing; captured responses and the fake-game integration tests verify the implementation without spending another roster/profile run. No future scheduled execution is claimed as verified.
- PR awaits Shawn's review/merge. The current spare account cannot provide useful 713 truck/map sightings or local vehicle rankings; event reads remain unverified or own-alliance scoped. No main-account use, joins, attacks, donations, mail, chat, purchases or game-account changes occurred.

## Local evidence (not published raw)

`C:/POW713/explore/requests.log`, `probe-reads.json`, `probe-reads2.json`, `rankargs.json`, `job3-trains.json`; the current chat's tool receipts capture the read-only client enum, protobuf descriptors, constructor signatures and cache inspection. `tracker_fields.py` records the exact protobuf fields used. Earlier README wording saying there is no formation request is superseded here: formations are observable in truck/map data, but not a complete profile roster and not available for these target members in the current observation pool.

## Site placeholders

The site shows only data the collector actually reads. There is no "not connected yet" or "Unknown" line for VS scores, events, donations, alliance tech, vehicle boards, truck line-ups, online status or last seen, and a state board that was never read is left out of a member's State rankings. If one of these becomes readable later, add it to the site when its data exists.

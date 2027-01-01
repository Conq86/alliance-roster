# P0W 713 roster collector

Reads the member lists of P0W and its sister alliance P0WX from the official Last Z PC client and publishes them to the site's Members tab.

**Job 3:** [verified tracker fields, request ledger and limits](docs/tracker-fields.md).
The daily collector now also reads four more bounded state boards and shared territory (+5 requests),
and exposes already-returned profile fields on member cards. Existing snapshots use their saved
profile extras; named fields arrive as profiles rotate, without resetting their dates or refresh budget.

Private fields are never published: the paid pass end date (`monthCardEndTime`, shown in game only to the player) is dropped from member and profile extras, and a member who hides VIP in game has `vip: null` with `vipHidden: true`. Profiles carried forward from older snapshots are scrubbed the same way.

- Alliances: listed under `alliances` in `config.json` (see Alliances below).
  - P0W (iCe), server 713, ID `6e999ab705b6409b81d480b0b27c7718`. Output: `data/roster/` (`latest.json`, `status.json`, `history/YYYY-MM-DD.json`).
  - P0WX, server 713. Its ID is found by tag on the server's alliance list (see Alliances). Output: `data/alliances/p0wx/`, same files.
- `data/alliances.json` tells the site which alliances exist and where their files are. It is written from `config.json`.
- Runs once a day on the PC, from Windows Task Scheduler. One run reads every alliance.

## How it works

1. The game client (`Survival.exe`) runs its game logic in Lua (xLua). The collector attaches to it with [Frida](https://frida.re) and runs on the game's own Lua thread (`collector/agent/agent.js`).
2. It loads a few helper functions (`collector/agent/pow.lua`) and asks the game to send the same requests its own screens send:
   - each alliance's member list by alliance ID (`al.rank`),
   - each member's profile (`get.new.user.info`; moved-in players answer as `migrate.user.info`),
   - the server's alliance list (once per server per run), to read each alliance's member count and to find an alliance whose ID isn't known yet,
   - leaderboards listed in `config.json` (server 713 player power, top 150; server 713 alliance kills),
   - each alliance's info screen (`get.al.info`), and alliance tech only for an alliance the account is in (see Alliance reads).
3. It copies the replies as they arrive in the game's reply handler (`GameMain.Protocal`). It changes nothing in the game and sends nothing the game couldn't send itself.
4. It checks the result, saves it, adds any new exact-name artwork links to `data/artwork/links.json`, and with `--publish` commits only those data files and pushes them to `main`. A problem with artwork links is logged and never blocks the roster.

### Rules it keeps

- **Observer account only.** Run it on a spare Last Z account, never on a main account.
- **Spread out, not in bursts.** Each daily run sends one member-list request per alliance, one server alliance list request, at most 20 profile requests in total, shared by all alliances, one alliance info request per alliance, the configured leaderboards (two today) and alliance tech only for an alliance the account is in (none today), with a random 4 to 12 second gap before each one after the first (`pacing` in `config.json`). Profiles rotate: members with no profile yet first (taking turns between alliances), then the oldest. With P0W and P0WX sharing the 20, each member's profile is refreshed less often than the 5 days P0W alone had; raising `max_per_run` is the owner's call. The others keep their last profile, with its own date. The daily start time also moves by up to 3 hours.
- **No getting around limits.** It stops asking for profiles after 5 members in a row get no reply, and it never touches logins, captchas or the game's anti-cheat. If the game refuses the member list, the run fails and says so.
- **No AI model in the daily run.** It is a plain Python program run by Windows Task Scheduler. Nothing is sent to a local or paid model.
- **No guessing.** A reply only counts if it arrived after its own request, carries that alliance's ID, and passes every check below.
- **One alliance's problem stays its own.** If P0WX's list can't be read, P0W is still saved and published, and P0WX gets a failed `status.json`.
- **"Read from the game" is not "last login".** `collectedAt` is when the member list reply arrived.
- **Activity is unknown.** Every member has `"activity": "unknown"`. The member list's `online`/`offLineTime` fields are kept only as raw evidence in `presenceRaw`: on 2026-12-11 all 98 rows read `online: true, offLineTime: 0`, so they do not show real activity for this feed. Why the game sends them that way is not confirmed. Snapshots with this change are `"schema": 2`; older `online`/`lastOfflineAt` values are ignored by the site.

### Checks before anything is saved as good

| Check | Fails when |
|---|---|
| `alliance_id` | the reply is for another alliance |
| `members_present` | the list is empty |
| `player_ids` / `names` | an ID isn't a number or a name is missing |
| `unique_ids` | the same player ID appears twice with different data |
| `size_limit` | more than 150 members |
| `member_count` | the game reported a member count and the list doesn't match it |
| `no_sudden_drop` | the count couldn't be checked and the list shrank by more than 20% (min 5) since the last good run; `--accept-drop` allows it once |
| `collection_time` | the data is over 2 hours old or from the future |

`completeness` in `latest.json` is `verified` when the count matched the game's own count, and `count-unverified` when the game gave no count to compare.

A failed run never replaces `latest.json`. It writes `status.json` only, and the site shows the last good list with a note.

## Alliances

Each entry under `alliances` in `config.json`:

| Field | Meaning |
|---|---|
| `key` | short name used in file names, `--alliance` and site links (`p0w`, `p0wx`) |
| `label` | name shown on the site (`POW`, `POWX`) |
| `id` | the game's 32-character alliance ID, or `null` to find it by tag |
| `tag` | the in-game tag, exactly (`P0WX` is a zero) |
| `server` | server number |
| `dir` | folder under `data/` (`roster` for P0W, kept where it always was) |
| `artwork` | `true` for the one alliance the artwork library (`ROSTER.md`, `characters/`, `badges/`) was drawn for. Artwork joins by exact name only there; other alliances get art only through saved player-ID links in `data/artwork/links.json`. |

The first entry is the main alliance. A legacy `alliance` block in `config.local.json` still overrides the first entry.

**Finding an ID by tag.** When `id` is `null`, the run reads the server's alliance list and takes the one alliance whose tag matches exactly. After a good run, the ID is reused from that alliance's last good `latest.json`, so a later tag change doesn't lose it. The run refuses to guess: if the tag isn't on the list (the list holds the server's top alliances only) or matches more than one alliance, that alliance fails with a message, and its 32-character ID has to be set in `config.json`.

After changing `alliances`, run `python -m pow_collector site-index` and commit `data/alliances.json` (`collect` also rewrites it when it is out of date).

## Commands

Run from the repo root with `PYTHONPATH=collector` (the Windows scripts set this).

| Command | What it does |
|---|---|
| `python -m pow_collector check` | Attaches and confirms the game is ready. Sends nothing to the game server. |
| `python -m pow_collector discover --roster --minutes 5` | Records the game's own requests and replies while you click around (leaderboards, profiles). Writes `collector/runs/<time>/summary.json` with leaderboard suggestions. |
| `python -m pow_collector collect` | Collects and checks every alliance. Saves each to its own folder and keeps the raw replies in `collector/runs/<time>/`. |
| `python -m pow_collector collect --alliance p0wx` | Only the alliances named (repeat the flag for more). |
| `python -m pow_collector collect --publish` | Same, then commits and pushes the data files to `main`. |
| `python -m pow_collector validate FILE [--alliance KEY]` | Runs the checks on a saved snapshot. |
| `python -m pow_collector due` | For the hourly task: exit `0` if a part of today's crawl is due now (see "The day's crawl, spread out"), `10` if none is, or today's game attempts are used up. Sends nothing. |
| `python -m pow_collector collect --part map` | Run one part of the day only: `rosters`, `boards` (leaderboards and cities), `watch` (the watchlist's profiles) or `map` (one slice of the map sweep). `--scheduled` runs whichever slot is due now; the hourly task uses that. |
| `python -m pow_collector health` | Exit `1` if the published roster is out of date. The cloud health check runs it. Sends nothing. |
| `python -m pow_collector site-index` | Writes `data/alliances.json` from `config.json`. |
| `python -m pow_collector rebuild` | Rebuilds each alliance's `growth.json` and `membership.json` from its saved days. Sends nothing to the game; `collect` does the same after every good read. |
| `python -m pow_collector link-art [--dry-run]` | Adds artwork links for exact, unique name matches between `ROSTER.md` and `data/roster/latest.json`. Files only; never touches the game. |
| `python -m pow_collector link-art --manual SLUG PLAYER_ID` | Adds one hand-checked link (see the main README, Player directory). |
| `python -m pow_collector link-art --alias SLUG SAME_AS` | Groups one person's files saved under two names (e.g. `honeybee` with `xhoneybeex`); files keep their paths. |

`-v` (debug logging) and `--config FILE` work before or after the command, for example `python -m pow_collector collect -v`.

Extra `collect` flags: `--launch` (start the game first, needs `game.launch`), `--no-profiles`, `--all-profiles` (ask for every member's profile once, still spaced out; for the first fill, about 15 minutes for 98 members), `--no-rankings`, `--accept-drop`.

Exit codes: `0` good, `1` setup or config error, `2` game not ready or wrong account logged in (nothing was sent to the game), `3` collection failed, `4` rejected by the checks, `5` another run is going, `6` the alliance's web app couldn't give what the part needs, e.g. the watchlist (nothing was sent to the game, so it doesn't use up a game attempt). With several alliances, the worst result counts.

Every failure, at any stage (git pull, game closed and couldn't be started, attach, wrong account, a crash), is written to each alliance's `status.json` and pushed. The same failure repeated within 6 hours is not rewritten, so hourly retries don't fill the history.

The daily script (`windows/run-daily.ps1`) first pulls `main` when the checkout is on `main`, so a change merged on GitHub (like a new alliance) is used by the same morning's run. A failed pull is logged and the run goes on with the code it has.

## PC setup (once)

1. Install Python 3.11+ from python.org and the official Last Z PC client.
2. Clone this repo, for example to `C:\POW713\alliance-roster`, with a Git login that can push to it.
3. Make the virtual environment:
   ```
   py -3 -m venv C:\POW713\venv
   C:\POW713\venv\Scripts\python.exe -m pip install -r C:\POW713\alliance-roster\collector\requirements.txt
   ```
4. Create `collector\config.local.json` (not committed) with the path of the **Last Z.exe launcher stub** (the file the desktop shortcut opens), so the daily run can start the game, and the spare account's player ID (shown under `account` by `check`):
   ```json
   { "game": { "launch": "C:\\Users\\<you>\\AppData\\Local\\Last Z\\Last Z.exe", "observer_uid": "1234567890000864" } }
   ```
   Don't point `game.launch` at `Game\Survival.exe`. Started directly, the game quits itself about 10 seconds in, at its update check (`[CDN] init`, then `app quit real begin` in `Player.log`); that is why the 2026-12-14 run failed. The stub runs that check and then starts `Survival.exe`, with no click. A start only counts once `Survival.exe` has stayed up for `game.launch_settle_s` (30) seconds; if it quits sooner the run fails with exit code `2`, records why, and the next hourly try starts it again.

## A game left open that logged out or was kicked

"Ready" (network module, message names and reply handler loaded) doesn't mean a player is in the game: those load before login. On 2026-12-18 the PC's client, open since Dec 14, was disconnected back to its login screen and never logged in again by itself, and every hourly run failed for two days. So each run now also waits for a logged-in player (`game.login_wait_s`, 120 seconds, for a game it didn't start; `game.ready_timeout_s` for one it did), reading the player ID from the client with no request. If the open game still has no player, a run with `--launch` (the scheduled one) closes it and starts it again through `game.launch` once; a fresh start logs in by itself. It never restarts a game with a player logged in, and never restarts twice in one run. Set `game.restart_if_logged_out` to `false` to stop that. Either way nothing is sent until a player is logged in, and a failure is recorded with the reason (exit code `2`). `check` reports a logged-out client as NOT READY.

The other way a game left open loses its session: the server kicks it (2026-12-28), and the client keeps showing its player but answers nothing. A run counts that as a dead connection only on proof: not one request got a reply, and the game's own reply handler heard nothing at all from the server during the run (a slow or refusing server still sends something). A run with `--launch` then restarts the game once, the same way as above, and reads again. Without `--launch`, or if the restarted game is still silent, the run fails with the reason "the game's server connection is down" (exit code `3`). A restart can't fix a login the game wants redone by hand: on 2026-12-30 the spare account's login had to be reset in Last Z before any request got an answer again, so the failure says to do that.

## Which account is read

The collector only reads with the spare observer account. Before sending anything, each run reads the logged-in account from the client (no request). With `game.observer_uid` set, the player ID must match it. Without it, an account that is a member of P0W or P0WX is refused, because the only such account on the PC is a real member's. Either way the run stops with exit code `2`, sends nothing and records why. If the spare account ever joins P0W, `observer_uid` must be set.

## First run

1. Log in to Last Z on the spare account and wait for the city view.
2. `check` should report the network, message list and reply handler as found.
3. `discover --roster --minutes 5`, then open the alliance member list and the leaderboards in the game. This confirms the real reply names and fields.
4. `collect --all-profiles --no-rankings` without `--publish`. Read `data/roster/latest.json` and the run folder, and compare a few members with the game.
5. If that looks right, `collect --publish`.
6. Schedule the daily run. On Shawn's PC the schedule is PersonalAI's `pow713-roster` job (task `\PersonalAI\pow713-roster`, defined in PersonalAI's `schedules\jobs.json`), which runs `windows\run-daily.ps1`; change the schedule there. Only on a PC without PersonalAI, register the task with:
   ```
   powershell -ExecutionPolicy Bypass -File C:\POW713\alliance-roster\collector\windows\install-task.ps1 -Time 06:00
   ```
   The installer refuses to run when `\PersonalAI\pow713-roster` exists, so the PC never gets two crawl tasks. Either way the schedule is the same: the first try is at 06:00 plus up to 40 minutes. The task then fires every hour for 16 hours and 10 minutes after sign-in, and wakes the PC from sleep where wake timers are allowed; each try asks `due` first, so once the day's read works the rest exit at once. Runs that reached the game and failed are capped at 3 a day (`game.max_game_attempts_per_day`). The task runs only while the Windows user is signed in (a locked screen is fine), because the game needs a desktop.

## The day's crawl, spread out (January 1 2027)

Shawn: "we need to space all the crawls out not put them all in the am we need to spread it all over the day". The hourly task still fires from 06:00 for 16 hours, but each try now runs one part, the first slot in `schedule.slots` whose time (PC clock) has come and that isn't done today:

| Slot | From | Part | Game reads |
|---|---|---|---|
| 1 | 06:00 | rosters: both member lists, member count, up to 20 member profiles, alliance info and tech | about 26 |
| 2 | 08:00 | map: sweep slice 1 of 4, plus the capital zone once a day | 30 + 9 |
| 3 | 10:00 | boards: the 6 state leaderboards, the alliance list and the alliance cities | 8 |
| 4 | 12:00 | map: sweep slice 2 of 4 | 30 |
| 5 | 14:00 | watch: each watched player's profile (none, and no game at all, when the list is empty) | up to 10 |
| 6 | 16:00 | map: sweep slice 3 of 4 | 30 |
| 7 | 19:00 | map: sweep slice 4 of 4 | 30 |

Member profiles stay with the member lists because they are saved inside the same snapshot. A slot is done when it works, or after `schedule.tries_per_slot` (2) tries that reached the game; tries where the game couldn't even start don't count. A late PC catches up in order, one slot per hourly try. Slot results are in `collector/runs/slots-<day>.json` on the PC. Each part other than rosters publishes its result to `data/crawl-status.json` (the same failure only every 6 hours), and the health check reports a part with no good run in 30 hours. Runs that reached the game and failed are capped at `game.max_game_attempts_per_day` (5). Without `schedule.slots`, the old single daily run comes back.

### The map sweep

`world.get.new [x, y, 0, 2, 713, 0, "", 1, 600]`: zoom level 2 with the portrait flag returns every player HQ in a box about 71 by 141 tiles, with the player ID, name, alliance and HQ level. A 70 by 140 grid covers the state in 120 reads (15 columns by 8 rows), 30 per slot. Only building 400000 (field 3.3) is an HQ; a player's other buildings are kind 6 too and are left out, so a player has one spot. The capital zone is also read at zoom 0 once every 20 hours (the close view; both zooms show the turrets and their protection times). A cell read again drops the old cities inside the game's own view box (`reach_x`, `reach_y`: 35 x 70 at zoom 2) that didn't come back, and a player ID seen at two spots keeps only the newer one. Measured Jan 1 2027 (C:/POW713/explore/player-location-2027-01-01.md): zoom 1 and 2 returned the same 107 HQs around 360,70, and every one of the 42 HQs the zoom 0 crawl had in that area. No request gives a spot from a player ID, so the sweep is how the watchlist finds people.

### Player tracker and watchlist

`data/intel/players713.json` (players.py) is every player seen on 713 by player ID: names and alliance tags over time, HQ level, power, last spot and the spot before it. Built from the saved map, rosters, name-change logs, leaderboards and watchlist profiles, with no request of its own. The watchlist is the war-room board `watch`/`main` in the submissions Apps Script (public to read, saved with the leaders' key `WARROOM_KEY`, at most 10 players). The watch part reads it by web, then reads those players' profiles into `data/intel/watch713.json`.

## Health check

`.github/workflows/roster-health.yml` runs twice a day on GitHub and fails when the last good read is over 30 hours old or there was no try in 26 hours (`health` in `config.json`). A failed scheduled run makes GitHub email the account that set it up. This covers what the PC can't report itself: PC off, signed out, task gone, git broken.

If the game refuses the member list for an account outside P0W, the run fails with exit code `3` and says so in `status.json`. The usual fix is to raise the spare account's HQ (many game screens unlock at HQ 13), then try again.

## Files

- `agent/agent.js`: Frida agent (finds the Lua functions in `xlua.dll`, runs jobs on the game's Lua thread, copies watched replies).
- `agent/pow.lua`: helper functions loaded into the game (JSON encoder, requests, reply watch, outbound log).
- `pow_collector/`: the Python side (link, collection, normalising, checks, storage, publishing, CLI).
- `config.json`: alliances, game, request and path settings. Put local overrides in `config.local.json`.
- `windows/`: the daily run and the task installer.
- `tests/`: unit tests plus an end-to-end test that attaches real Frida to a small Lua 5.4 game stand-in (`tests/e2e/`).

Run the tests on Linux or macOS with Lua 5.4 dev files and a C compiler:

```
pip install -r collector/requirements.txt -r collector/requirements-dev.txt
cd collector && python -m pytest -q
```

The site's player directory (live roster + artwork join) has its own dependency-free check: `node tests/directory.test.js` from the repo root.

## Alliance reads (December 12)

Each daily run also sends:

| Read | Request | Requests per run | Saved to |
|---|---|---|---|
| Alliance info: power, members, leader (R5), gift level and EXP, power and HQ entry requirements | `get.al.info [allianceId]` (works for any alliance) | 1 per alliance (2) | `data/<dir>/info.json` (`data/roster/info.json`, `data/alliances/p0wx/info.json`) |
| Server 713 alliance kill ranking (top 66 on 2026-12-12) | `kill.al.rank [0, 713]` | 1 | board `server713-alliance-kills` in `data/rankings/` |
| Server 713 alliance power ranking | the server alliance list the run already reads (`alliance.rank.limit`) | 0 | board `server713-alliance-power` in `data/rankings/` |
| Alliance tech (every node: ID, name, tab, level, max level, effect, value) | `science.data.refresh` (no arguments) | 0 today; at most 1 per alliance per UTC day | `data/alliance-tech-<key>.json` |

- The in-game intro and announcement text are not saved (diplomacy notes live there).
- **Alliance tech is members-only.** The game's request has no alliance argument and its reply no alliance ID: it always answers for the logged-in account's own alliance. So before and after asking, the run reads the account's alliance from the client (no request). Tech is sent and saved only when the account is a member of that alliance both times, and checked against the client's tech table (every node present, known, within its max level). On 2026-12-12 the observer account is in another alliance on server 864, so nothing is sent and no tech file exists for P0W or P0WX. The planner then uses its saved levels (see `data/planner/SOURCES.md`).
- A failed check never replaces a good file; the raw reply stays in `collector/runs/<time>/`. A missing reply is a warning, not a failed run.
- `--no-alliance-reads` skips alliance info and tech for one run.

### What the observer account can and can't read (checked 2026-12-12)

| Item | Request | Reply | Cost | Daily? |
|---|---|---|---|---|
| Alliance power, member count, state rank | `alliance.rank.limit [713]` (already read) | every listed alliance's power, rank, members | 0 extra | yes, already |
| R4/R5 | `al.rank [id]` (already read) | each member's rank 1 to 5, officer list | 0 extra | yes, already |
| Leader, gift level, entry requirements | `get.al.info [id]` | as above | 1 per alliance | yes, added |
| Territory (cities held) | `world.get.alliance.city.info [713]` | city list as protobuf bytes (base64), about 21 KB | 1 | safe, not built: needs a decoder for the game's message format |
| Every board's leader | `rank.get.preview [0, 713]` | the top entry of 17 boards | 1 | safe, not built (top 1 only) |
| Member power breakdown (hero, vehicle, research, army, building), kills, HQ, VIP, battles won/lost | `get.new.user.info [uid]` (already read) | as listed | already within the 20 profiles per run | yes, already |
| Member hero line-ups and squad power | `train.list`, `world.get.march.infos`, `get.single.march.info` | Job 3 correction: observed truck/map formations exist, but the current spare account's pool/view is server 864, not POW/POWX; see the field inventory | 1 per list/detail | not enabled; no verified 713 coverage or squad-total semantics |
| Vehicle level | none found | only vehicle power, in the profile | - | power only |
| Member arena power | `al.arena.power [id]` | empty for an alliance the account isn't in | 1 | no use |
| Alliance glory / member scores | `al.fight.act.member.score [id]` | `success` only, no data, for another alliance | 1 | no use |
| VS / Alliance Duel scores and results, donations (day/week/all), season rank and score, duel group | `al.battle.*`, `al.donate.rank.*`, `get.alliance.season.*`, `get.alliance.duel.*` | all take no alliance argument: they answer for the account's own alliance | - | can't read for P0W or P0WX |
| Hall of Honor | none found | no such request in the client's message list | - | can't read |
| Last online | `al.rank` `online`/`offLineTime` | not real activity for this feed (see above) | - | can't read |

## Additional statistics (December 11)

- Daily runs now refresh server 713 player power once, using the observed `server.rank` request with `[0, 713]`. A 4–12 second gap precedes the request. No retry is added; a failed leaderboard stops further boards and preserves the previous published board.
- Rows must have server 713, distinct numeric player IDs, numeric power and rank, and at most 150 entries. Published rows allow only UID, display name, rank, power, alliance tag and server. This is not a full-server player list.
- `data/roster/membership.json` (and `data/alliances/<dir>/membership.json`) lists who joined, left or changed name between each pair of successful days, rebuilt from the same history files: each change has the read that first saw it (`at`) and the one before (`after`), and a joined member also has the game's own join time. No additional game requests.
- `data/roster/growth.json` is rebuilt from up to 366 successful daily history files. It uses stable IDs and records power, kills and HQ. Same-day reads replace that day's sample; growth needs at least two days. This costs no additional game requests.
- Member details show dated profile power breakdown and recorded peak power. Profile refresh remains capped at 20 per daily run, after 120 hours, stopping at five misses.
- VS daily/weekly scores are not enabled. Alliance Tracker's known duel request has alliance-session scope; no POW-targeted read has been verified from the observer account on server 864. Never publish that account's own alliance scores as POW scores.
- Reference feature inventory: https://lastz.xd3v3lop3rx.dev/#dashboard — rankings, vehicle stats, power analysis, offices/events, trucks and Fury Lord. These are candidates, not proof our collector retrieves them. No background truck/map scanning enabled.

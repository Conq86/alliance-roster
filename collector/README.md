# P0W 713 roster collector

Reads P0W's member list from the official Last Z PC client and publishes it to the site's Live Roster tab.

- Alliance: P0W (iCe), server 713, ID `6e999ab705b6409b81d480b0b27c7718`.
- Output: `data/roster/latest.json`, `data/roster/status.json`, `data/roster/history/YYYY-MM-DD.json`.
- Runs once a day on the PC, from Windows Task Scheduler.

## How it works

1. The game client (`Survival.exe`) runs its game logic in Lua (xLua). The collector attaches to it with [Frida](https://frida.re) and runs on the game's own Lua thread (`collector/agent/agent.js`).
2. It loads a few helper functions (`collector/agent/pow.lua`) and asks the game to send the same requests its own screens send:
   - the alliance member list by alliance ID (`al.rank`),
   - each member's profile (`get.new.user.info`; moved-in players answer as `migrate.user.info`),
   - the server's alliance list, to read P0W's member count,
   - leaderboards listed in `config.json` (currently server 713 player power, top 150).
3. It copies the replies as they arrive in the game's reply handler (`GameMain.Protocal`). It changes nothing in the game and sends nothing the game couldn't send itself.
4. It checks the result, saves it, adds any new exact-name artwork links to `data/artwork/links.json`, and with `--publish` commits only those data files and pushes them to `main`. A problem with artwork links is logged and never blocks the roster.

### Rules it keeps

- **Observer account only.** Run it on a spare Last Z account, never on a main account.
- **Spread out, not in bursts.** Each daily run sends one member-list request, one member-count request and at most 20 profile requests, with a random 4 to 12 second gap before each one after the first (`pacing` in `config.json`). Profiles rotate: new joiners first, then the oldest, so each member's profile is refreshed about every 5 days. The others keep their last profile, with its own date. The daily start time also moves by up to 3 hours.
- **No getting around limits.** It stops asking for profiles after 5 members in a row get no reply, and it never touches logins, captchas or the game's anti-cheat. If the game refuses the member list, the run fails and says so.
- **No AI model in the daily run.** It is a plain Python program run by Windows Task Scheduler. Nothing is sent to a local or paid model.
- **No guessing.** A reply only counts if it arrived after its own request, carries P0W's alliance ID, and passes every check below.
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

## Commands

Run from the repo root with `PYTHONPATH=collector` (the Windows scripts set this).

| Command | What it does |
|---|---|
| `python -m pow_collector check` | Attaches and confirms the game is ready. Sends nothing to the game server. |
| `python -m pow_collector discover --roster --minutes 5` | Records the game's own requests and replies while you click around (leaderboards, profiles). Writes `collector/runs/<time>/summary.json` with leaderboard suggestions. |
| `python -m pow_collector collect` | Collects and checks. Saves to `data/roster/` and keeps the raw replies in `collector/runs/<time>/`. |
| `python -m pow_collector collect --publish` | Same, then commits and pushes `data/roster/` to `main`. |
| `python -m pow_collector validate FILE` | Runs the checks on a saved snapshot. |
| `python -m pow_collector link-art [--dry-run]` | Adds artwork links for exact, unique name matches between `ROSTER.md` and `data/roster/latest.json`. Files only; never touches the game. |
| `python -m pow_collector link-art --manual SLUG PLAYER_ID` | Adds one hand-checked link (see the main README, Player directory). |
| `python -m pow_collector link-art --alias SLUG SAME_AS` | Groups one person's files saved under two names (e.g. `honeybee` with `xhoneybeex`); files keep their paths. |

`-v` (debug logging) and `--config FILE` work before or after the command, for example `python -m pow_collector collect -v`.

Extra `collect` flags: `--launch` (start the game first, needs `game.launch`), `--no-profiles`, `--all-profiles` (ask for every member's profile once, still spaced out; for the first fill, about 15 minutes for 98 members), `--no-rankings`, `--accept-drop`.

Exit codes: `0` good, `1` setup or config error, `2` game not ready, `3` collection failed, `4` rejected by the checks.

## PC setup (once)

1. Install Python 3.11+ from python.org and the official Last Z PC client.
2. Clone this repo, for example to `C:\POW713\alliance-roster`, with a Git login that can push to it.
3. Make the virtual environment:
   ```
   py -3 -m venv C:\POW713\venv
   C:\POW713\venv\Scripts\python.exe -m pip install -r C:\POW713\alliance-roster\collector\requirements.txt
   ```
4. Create `collector\config.local.json` (not committed) with the game's path, so the daily run can start it:
   ```json
   { "game": { "launch": "C:\\Path\\To\\Last Z\\Survival.exe" } }
   ```

## First run

1. Log in to Last Z on the spare account and wait for the city view.
2. `check` should report the network, message list and reply handler as found.
3. `discover --roster --minutes 5`, then open the alliance member list and the leaderboards in the game. This confirms the real reply names and fields.
4. `collect --all-profiles --no-rankings` without `--publish`. Read `data/roster/latest.json` and the run folder, and compare a few members with the game.
5. If that looks right, `collect --publish`.
6. Register the daily task:
   ```
   powershell -ExecutionPolicy Bypass -File C:\POW713\alliance-roster\collector\windows\install-task.ps1 -Time 06:00 -SpreadHours 3
   ```
   The task runs only while the Windows user is signed in, because the game needs a desktop.

If the game refuses the member list for an account outside P0W, the run fails with exit code `3` and says so in `status.json`. The usual fix is to raise the spare account's HQ (many game screens unlock at HQ 13), then try again.

## Files

- `agent/agent.js`: Frida agent (finds the Lua functions in `xlua.dll`, runs jobs on the game's Lua thread, copies watched replies).
- `agent/pow.lua`: helper functions loaded into the game (JSON encoder, requests, reply watch, outbound log).
- `pow_collector/`: the Python side (link, collection, normalising, checks, storage, publishing, CLI).
- `config.json`: alliance, game, request and path settings. Put local overrides in `config.local.json`.
- `windows/`: the daily run and the task installer.
- `tests/`: unit tests plus an end-to-end test that attaches real Frida to a small Lua 5.4 game stand-in (`tests/e2e/`).

Run the tests on Linux or macOS with Lua 5.4 dev files and a C compiler:

```
pip install -r collector/requirements.txt -r collector/requirements-dev.txt
cd collector && python -m pytest -q
```

The site's player directory (live roster + artwork join) has its own dependency-free check: `node tests/directory.test.js` from the repo root.

## Additional statistics (December 11)

- Daily runs now refresh server 713 player power once, using the observed `server.rank` request with `[0, 713]`. A 4–12 second gap precedes the request. No retry is added; a failed leaderboard stops further boards and preserves the previous published board.
- Rows must have server 713, distinct numeric player IDs, numeric power and rank, and at most 150 entries. Published rows allow only UID, display name, rank, power, alliance tag and server. This is not a full-server player list.
- `data/roster/growth.json` is rebuilt from up to 366 successful daily history files. It uses stable IDs and records power, kills and HQ. Same-day reads replace that day's sample; growth needs at least two days. This costs no additional game requests.
- Member details show dated profile power breakdown and recorded peak power. Profile refresh remains capped at 20 per daily run, after 120 hours, stopping at five misses.
- VS daily/weekly scores are not enabled. Alliance Tracker's known duel request has alliance-session scope; no POW-targeted read has been verified from the observer account on server 864. Never publish that account's own alliance scores as POW scores.
- Reference feature inventory: https://lastz.xd3v3lop3rx.dev/#dashboard — rankings, vehicle stats, power analysis, offices/events, trucks and Fury Lord. These are candidates, not proof our collector retrieves them. No background truck/map scanning enabled.

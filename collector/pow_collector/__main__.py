"""Command line: python -m pow_collector {check,collect,discover,validate,due,health,link-art}.

  check     attach to the running game and load the helpers. Sends nothing to the game server.
  collect   read every configured alliance's roster (plus member count, profiles and configured
            rankings), check each one, save it under data/, and with --publish commit and push it.
            --alliance KEY (repeatable) limits the run to some alliances.
  discover  record which requests the game's own screens send and every reply they get, for a
            set number of minutes, into collector/runs/. Used to confirm field and request names.
  validate  run the checks on a saved snapshot file.
  due       for the hourly scheduled task: exit 0 if a part of today's crawl is due now, 10 if not.
            With schedule.slots in config.json the day is spread out (parts.py): each hourly try
            runs one part (collect --scheduled); without it, one full run a day as before.
  health    exit 1 if the published roster is out of date (run by the cloud health check).
  site-index  write data/alliances.json (the website's list of alliances) from the config.
  link-art  save new artwork links (exact unique names only), one hand-checked link with
            --manual SLUG PLAYER_ID, or group two file names of one person with --alias SLUG SAME_AS.
            Reads files only; never talks to the game.
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import sys
import time
from pathlib import Path
from typing import List, Optional

from .intel import build_intel, due as intel_due
from . import worldscan
from . import recruit
from . import parts
from . import players
from . import watch
from . import __version__
from . import artlinks
from . import game
from .alliance_reads import build_info, build_tech, tech_catalog
from .collect import CollectError, Options, heard_nothing, run_collection, wait_until_ready
from .config import REPO_ROOT, ConfigError, alliance_dir, alliances, load_config, main_alliance, repo_path
from .link import GameLink, LinkError
from .luaval import lua_literal
from .normalize import build_snapshot
from .publish import PublishError, publish, sync
from .store import Store, read_json, site_index, write_json
from .timeutil import iso, parse_iso, utc_now
from .validate import validate

log = logging.getLogger("pow")


def setup_logging(cfg: dict, verbose: bool) -> None:
    logs = repo_path(cfg, "logs_dir")
    logs.mkdir(parents=True, exist_ok=True)
    handlers: List[logging.Handler] = [
        logging.StreamHandler(sys.stdout),
        logging.FileHandler(logs / f"{utc_now():%Y-%m-%d}.log", encoding="utf-8"),
    ]
    logging.basicConfig(level=logging.DEBUG if verbose else logging.INFO,
                        format="%(asctime)s %(levelname)s %(name)s: %(message)s", handlers=handlers)


def new_run_dir(cfg: dict) -> Path:
    run_dir = repo_path(cfg, "runs_dir") / utc_now().strftime("%Y%m%dT%H%M%SZ")
    run_dir.mkdir(parents=True, exist_ok=True)
    return run_dir


class AnotherRun(RuntimeError):
    """Another collector run holds the lock. Not a failure: the scheduled task simply tries again later."""


class RunLock:
    """Stops two runs from driving the game at once."""

    def __init__(self, path: Path):
        self.path = path

    def __enter__(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        try:
            fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError:
            age = time.time() - self.path.stat().st_mtime
            if age < 3 * 3600:
                raise AnotherRun(f"another run is going (lock file {self.path}, {age / 60:.0f} minutes old)")
            self.path.unlink()
            fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        os.write(fd, str(os.getpid()).encode())
        os.close(fd)
        return self

    def __exit__(self, *exc):
        try:
            self.path.unlink()
        except FileNotFoundError:
            pass


def connect(cfg: dict, timeout: float) -> GameLink:
    """Attach and load pow.lua, retrying while the game is still starting up."""
    deadline = time.monotonic() + timeout
    while True:
        link = GameLink(cfg["game"])
        try:
            link.attach()
            link.bootstrap()
            return link
        except Exception as exc:  # frida raises its own types; any failure here means "not yet"
            link.close()
            if time.monotonic() >= deadline:
                raise LinkError(f"could not attach to {cfg['game']['process']}: {exc}") from exc
            log.info("game not ready to attach yet (%s); retrying", exc)
            time.sleep(10)


def cmd_check(cfg: dict, args) -> int:
    link = connect(cfg, timeout=60)
    try:
        status = link.status()
        account = {}
        for name, read in (("uid", lambda: link.own_account().get("uid")), ("allianceId", link.own_alliance_id)):
            try:
                account[name] = read()
            except Exception as exc:  # report what the client gives; check sends nothing either way
                account[name] = f"unreadable: {exc}"
        print(json.dumps({"status": status, "account": account, "agent": link.agent_stats(),
                          "defines": link.eval('__pow.defines({"AlRank", "AllianceRankLimit"})')}, indent=1))
        loaded = status.get("network") and status.get("msgDefines") and status.get("handler")
        logged_in = bool(game.logged_in_uid(link))
        if loaded and logged_in:
            print("READY: the collector can run.")
        elif loaded:
            print("NOT READY: the game is loaded but no player is logged in (login screen or disconnected). "
                  "A scheduled run with --launch restarts it; by hand, close Last Z and open it again.")
        else:
            print("NOT READY: log in and wait for the city view, then retry.")
        return 0 if loaded and logged_in else 2
    finally:
        link.close()


def _board(reply) -> dict:
    return {"cmd": reply.cmd, "receivedAt": iso(reply.received_at), "data": reply.data}


def map_path(cfg: dict) -> Path:
    return repo_path(cfg, "data_dir") / "intel" / f"map{int(worldscan.settings(cfg)['server'])}.json"


def intel_path(cfg: dict) -> Path:
    return repo_path(cfg, "data_dir") / "intel" / f"server{int((cfg.get('intel') or {}).get('server', 713))}.json"


def tech_path(cfg: dict, alliance: dict) -> Path:
    """data/alliance-tech-<key>.json (data/alliance-tech-p0w.json for P0W)."""
    return repo_path(cfg, "data_dir") / f"alliance-tech-{alliance['key']}.json"


def save_alliance_reads(cfg: dict, collection, a: dict, store: Store, run_dir: Path) -> List[Path]:
    """Save one alliance's info and tech, if read and checked. A failed check never replaces the last
    good file; it is logged and the raw reply stays in the run folder."""
    ac = collection.alliances[a["key"]]
    changed: List[Path] = []
    if ac.info is not None:
        doc = build_info(ac.info.data, ac.alliance, ac.info.received_at)
        write_json(run_dir / f"{a['key']}-info.json", {"reply": ac.info.data, "built": doc})
        if doc["validation"]["ok"]:
            path = store.roster_dir / "info.json"
            write_json(path, doc)
            changed.append(path)
        else:
            log.error("%s alliance info rejected: %s", a["tag"],
                      "; ".join(c["detail"] for c in doc["validation"]["checks"] if c["blocking"] and not c["ok"]))
    if ac.tech is not None:
        doc = build_tech(ac.tech.data, tech_catalog(collection.tech_table or []), ac.alliance, ac.tech.received_at,
                         ac.tech_membership)
        write_json(run_dir / f"{a['key']}-alliance-tech.json", {"reply": ac.tech.data, "built": doc})
        if doc["validation"]["ok"]:
            path = tech_path(cfg, a)
            write_json(path, doc)
            changed.append(path)
            log.info("%s: saved %d alliance tech nodes", a["tag"], len(doc["nodes"]))
        else:
            log.error("%s alliance tech rejected: %s", a["tag"],
                      "; ".join(c["detail"] for c in doc["validation"]["checks"] if c["blocking"] and not c["ok"]))
    elif ac.tech_note:
        log.info("%s alliance tech not read: %s", a["tag"], ac.tech_note)
    return changed


def store_for(cfg: dict, alliance: dict) -> Store:
    return Store(repo_path(cfg, "data_dir"), alliance["dir"])


def write_site_index(cfg: dict) -> List[Path]:
    path = repo_path(cfg, "data_dir") / "alliances.json"
    doc = site_index(cfg)
    if read_json(path) == doc:
        return []
    write_json(path, doc)
    return [path]


# Exit codes (also in collector/README.md). 2 means nothing was sent to the game server.
EXIT_OK, EXIT_SETUP, EXIT_NOT_READY, EXIT_FAILED, EXIT_REJECTED, EXIT_BUSY = 0, 1, 2, 3, 4, 5
# 6: the alliance's web app (Apps Script) couldn't give what a part needs, e.g. the watchlist. Nothing was
# sent to the game, so it never uses up the day's game attempts, but it is one of the slot's tries.
EXIT_WEB = 6


def attempts_path(cfg: dict, day: str) -> Path:
    return repo_path(cfg, "runs_dir") / f"attempts-{day}.json"


def local_day(when=None) -> str:
    """The PC's own calendar day (the scheduled task's days are local days)."""
    return (when or utc_now()).astimezone().strftime("%Y-%m-%d")


def record_attempt(cfg: dict, code: int) -> None:
    """Count today's runs that sent requests to the game (failed or rejected), so the hourly retries
    stop after game.max_game_attempts_per_day instead of asking the game all day."""
    if code not in (EXIT_FAILED, EXIT_REJECTED):
        return
    path = attempts_path(cfg, local_day())
    doc = read_json(path) or {"attempts": []}
    doc["attempts"].append({"at": iso(utc_now()), "code": code})
    write_json(path, doc)


def rosters_done_today(cfg: dict) -> bool:
    """Every alliance's member list was read today (by the scheduled run or by hand)."""
    today = local_day()
    for a in cfg["alliances"]:
        st = status_of(cfg, a)
        try:
            if not (st.get("result") == "ok" and local_day(parse_iso(st["lastAttemptAt"])) == today):
                return False
        except (KeyError, TypeError, ValueError):
            return False
    return True


def cmd_collect(cfg: dict, args) -> int:
    try:
        lock = RunLock(repo_path(cfg, "runs_dir") / "collector.lock").__enter__()
    except AnotherRun as exc:
        log.warning("%s; this run stops here and the next scheduled try picks it up", exc)
        return EXIT_BUSY
    slot = None
    try:
        if getattr(args, "scheduled", False) and parts.slots(cfg):
            slot = parts.due_slot(cfg, rosters_done=rosters_done_today(cfg))
            if slot is None:
                log.info("scheduled: no part of today's crawl is due now")
                return EXIT_OK
            args.part = slot[1]["part"]
            log.info("scheduled: slot %d of today, the %s part (from %s)", slot[0] + 1, slot[1]["part"], slot[1]["at"])
        code = _collect(cfg, args)
    finally:
        lock.__exit__(None, None, None)
    record_attempt(cfg, code)
    if slot is not None:
        parts.record(cfg, slot[0], slot[1], ok=code == EXIT_OK, reached_game=code in (EXIT_OK, EXIT_FAILED, EXIT_REJECTED, EXIT_WEB),
                     reason=None if code == EXIT_OK else f"exit {code}")
    return code


def _collect(cfg: dict, args) -> int:
    repo = REPO_ROOT
    pub = cfg["publish"]
    targets = alliances(cfg, args.alliance)
    stores = {a["key"]: store_for(cfg, a) for a in cfg["alliances"]}
    run_dir = new_run_dir(cfg)
    part = getattr(args, "part", None)          # None: everything in one run (by hand, or no schedule.slots)
    with_rosters = part in (None, "rosters")

    def fail(reason: str, code: int) -> int:
        """Every failure, whatever stage it happens in, is written to each alliance's status.json (or,
        for a part of the day without member lists, to data/crawl-status.json) and published, so the
        site and the health check see it. Publishing is best effort: if git itself is what failed, the
        cloud health check still notices the missing run."""
        log.error("collection failed%s: %s", f" ({part} part)" if part else "", reason)
        if with_rosters:
            changed = [p for a in targets for p in stores[a["key"]].save_failed(reason)]
        else:
            changed = parts.save_status(cfg, part, ok=False, reason=reason)
        if args.publish and changed:
            try:
                publish(repo, changed, f"Roster: collection failed ({utc_now():%Y-%m-%d})",
                        pub["remote"], pub["branch"], pub["attempts"])
            except PublishError as exc:
                log.error("could not publish the failure either: %s", exc)
        return code

    if args.publish:
        try:
            sync(repo, pub["remote"], pub["branch"])
        except PublishError as exc:
            return fail(f"could not update the PC's copy of the site before collecting: {exc}", EXIT_SETUP)
    # The watchlist and the applicants come from the Apps Script (a web read, no game request), so a
    # watch part with nobody to read finishes here without opening the game.
    watched: List[str] = []
    applicants: List[str] = []
    watch_list_read = False
    if part in (None, "watch") and watch.enabled(cfg) and not args.no_alliance_reads and not args.alliance:
        got = watch.fetch_list(cfg)
        if got is None and part == "watch":
            return fail("the watchlist could not be read from the alliance's web app (is the 'watch' board in the deployed Apps Script?)", EXIT_WEB)
        watch_list_read = got is not None
        watched = [p["uid"] for p in got or []]
    if part in (None, "watch") and recruit.enabled(cfg) and not args.no_alliance_reads:
        applicants = recruit.pending(cfg)
    if part == "watch" and not watched and not applicants:
        changed = watch.save(cfg, watch.build(read_json(watch.path(cfg)), [], [], cfg))
        changed += update_players(cfg, [])
        changed += parts.save_status(cfg, "watch", ok=True)
        log.info("watch part: nobody on the watchlist and no applicants; nothing to ask the game")
        if args.publish and changed:
            publish(repo, changed, f"Watchlist: empty ({utc_now():%Y-%m-%d})", pub["remote"], pub["branch"], pub["attempts"])
        return EXIT_OK
    try:
        launched = game.ensure_running(cfg["game"], allow_launch=args.launch)
    except game.GameNotReady as exc:
        return fail(str(exc), EXIT_NOT_READY)
    link: Optional[GameLink] = None
    try:
        ready_timeout = float(cfg["game"]["ready_timeout_s"])
        login_wait = float(cfg["game"].get("login_wait_s", 120))
        link = connect(cfg, timeout=ready_timeout if launched else 60)
        wait_until_ready(link, ready_timeout if launched else 60)
        # A game left open can lose its server session two ways and never recover by itself:
        # sent back to its login screen (2026-12-18), or kicked while the client still shows its
        # player (2026-12-28). Either way a scheduled run (--launch) restarts it once through
        # game.launch, and a fresh start logs in on its own. Never more than one restart a run.
        can_restart = (not launched and args.launch and cfg["game"].get("restart_if_logged_out", True))

        def restart(why: str):
            nonlocal link, launched
            log.warning("%s Restarting the game.", why)
            if link is not None:
                link.close()
                link = None
            game.close(cfg["game"])
            launched = game.ensure_running(cfg["game"], allow_launch=True)
            link = connect(cfg, timeout=ready_timeout)
            wait_until_ready(link, ready_timeout)
            game.wait_until_logged_in(link, ready_timeout)

        try:
            game.wait_until_logged_in(link, ready_timeout if launched else login_wait)
        except game.NotLoggedIn as exc:
            if not can_restart:
                raise
            can_restart = False
            restart(str(exc))
        game.check_account(link, cfg["game"], [a.get("id") for a in cfg["alliances"]])
        # Every alliance's last good list, not just this run's: an alliance found by its tag
        # keeps its ID, and a player who moved between alliances keeps their profile.
        previous = {key: st.previous() for key, st in stores.items()}

        def collect_once():
            in_part = lambda *names: part is None or part in names
            opts = Options(profiles=not args.no_profiles, rankings=not args.no_rankings and in_part("boards"),
                           extended_wait_s=ready_timeout if launched else 0,
                           all_profiles=args.all_profiles, previous=previous, only=[a["key"] for a in targets],
                           alliance_info=not args.no_alliance_reads, alliance_tech=not args.no_alliance_reads,
                           tech_previous={a["key"]: read_json(tech_path(cfg, a)) for a in cfg["alliances"]},
                           intel=with_rosters and not args.no_alliance_reads and intel_due(cfg, read_json(intel_path(cfg))),
                           worldscan=(read_json(map_path(cfg)) or {}) if in_part("map") and not args.no_alliance_reads and not args.alliance and worldscan.due(cfg) else None,  # full runs only: a rerun of one alliance reads no map
                           applicants=applicants, rosters=with_rosters, territory=in_part("boards"), watch=watched)
            before = link.server_messages()
            got = run_collection(link, cfg, opts)
            after = link.server_messages()
            # Dead only if nothing came back AND the game's reply handler heard nothing at all from
            # the server meanwhile: a slow or refusing server still sends something. An unknown
            # count never counts as dead, so the game is only restarted on proof.
            silent = before is not None and after is not None and after == before
            return got, heard_nothing(got, with_rosters) and silent

        collection, dead = collect_once()
        if dead:
            reason = ("the game's server connection is down: no request got a reply and the client "
                      "heard nothing from the server")
            if can_restart:
                can_restart = False
                restart(reason + ".")
                game.check_account(link, cfg["game"], [a.get("id") for a in cfg["alliances"]])
                collection, dead = collect_once()
            if dead:
                # A restart can't fix a login that the game wants redone by hand (Dec 30: the spare
                # account's login needed resetting before any request got an answer again).
                reason += ("; if a restart didn't bring it back, open Last Z on the PC and redo the "
                           "spare account's login")
                for ac in collection.alliances.values():
                    ac.error = f"{reason}; {ac.error}"
                if not with_rosters:
                    return fail(reason, EXIT_FAILED)
    except (game.WrongAccount, game.GameNotReady) as exc:
        return fail(str(exc), EXIT_NOT_READY)
    except LinkError as exc:
        # Attaching failed (no game, game closing, still loading): nothing reached the server.
        sent = link is not None and link.ready
        return fail(str(exc), EXIT_FAILED if sent else EXIT_NOT_READY)
    except CollectError as exc:
        return fail(str(exc), EXIT_FAILED)
    except Exception as exc:  # anything unexpected still has to show up on the site and in the health check
        log.exception("unexpected error during collection")
        return fail(f"unexpected error: {type(exc).__name__}: {exc}", EXIT_FAILED)
    finally:
        if link is not None:
            link.close()
        if launched and cfg["game"]["close_if_launched"]:
            game.close(cfg["game"])

    changed: List[Path] = []
    codes: List[int] = []
    summary: List[str] = []
    for a in (targets if with_rosters else []):
        key, store = a["key"], stores[a["key"]]
        ac = collection.alliances[key]
        if ac.error:
            log.error("%s: collection failed: %s. Its published roster was not changed.", a["tag"], ac.error)
            changed += store.save_failed(ac.error)
            codes.append(3)
            summary.append(f"{a['tag']} failed")
            continue
        write_json(run_dir / f"{key}-roster-reply.json", ac.roster.data)
        snapshot = build_snapshot(collection, cfg, __version__, previous[key], key)
        snapshot["validation"] = validate(snapshot, previous[key], cfg, accept_drop=args.accept_drop)
        write_json(run_dir / f"{key}-snapshot.json", snapshot)
        for check in snapshot["validation"]["checks"]:
            log.info("%s check %-16s %s  %s", a["tag"], check["name"], "ok  " if check["ok"] else "FAIL", check["detail"])
        if not snapshot["validation"]["ok"]:
            failed = [c["detail"] for c in snapshot["validation"]["checks"] if c["blocking"] and not c["ok"]]
            reason = "checks failed: " + "; ".join(failed)
            log.error("%s: %s. Its published roster was not changed. Rejected snapshot: %s",
                      a["tag"], reason, run_dir / f"{key}-snapshot.json")
            changed += store.save_failed(reason)
            codes.append(4)
            summary.append(f"{a['tag']} rejected by checks")
            continue
        changed += store.save_good(snapshot)
        changed += save_alliance_reads(cfg, collection, a, store, run_dir)
        if a.get("artwork"):
            changed += update_art_links(cfg, snapshot)
        v = snapshot["validation"]
        log.info("%s: saved %d members (%s), collected %s", a["tag"], v["uniqueMembers"], v["completeness"],
                 snapshot["collectedAt"])
        if snapshot["alliance"]["idSource"] == "server list":
            log.info("%s: alliance ID %s was found by its tag; later runs reuse it from %s. To pin it, set it as "
                     "this alliance's id in collector/config.json.", a["tag"], snapshot["alliance"]["id"], store.latest)
        summary.append(f"{v['uniqueMembers']} {a['tag']} members ({v['completeness']})")
        codes.append(0)

    boards = {k: _board(r) for k, r in collection.rankings.items()}
    if collection.rankings or collection.ranking_errors:
        write_json(run_dir / "rankings.json", {"boards": boards, "errors": collection.ranking_errors})
    changed += Store(repo_path(cfg, "data_dir")).save_rankings(boards, collection.ranking_errors)
    changed += Store(repo_path(cfg, "data_dir")).save_territories(collection.territories)
    if collection.applicant_profiles:
        saved = recruit.send(cfg, collection.applicant_profiles)
        log.info("recruiting: %d applicant profile(s) read, %s saved to the private Sheet", len(collection.applicant_profiles), saved)
    intel_doc = build_intel(collection, cfg)
    changed += Store(repo_path(cfg, "data_dir")).save_intel(intel_doc)
    if intel_doc or collection.intel_errors:
        write_json(run_dir / 'intel.json', {'document': intel_doc, 'errors': collection.intel_errors})
    if collection.worldscan is not None:
        scan = collection.worldscan
        write_json(run_dir / 'worldscan.json', {k: scan.get(k) for k in ('read', 'cursor', 'errors', 'extent', 'extents', 'focusAt')})
        if scan["read"]:
            changed += Store(repo_path(cfg, "data_dir")).save_map(worldscan.merge(read_json(map_path(cfg)), scan, cfg))
        for warning in worldscan.short_reach(scan):
            log.warning("%s", warning)
    if collection.territories or collection.territory_errors:
        write_json(run_dir / 'territory.json', {'documents': collection.territories,
                                              'errors': collection.territory_errors})
    if watched or collection.watch_profiles:
        write_json(run_dir / 'watch.json', {'asked': watched, 'profiles': collection.watch_profiles})
    if watch_list_read:
        changed += watch.save(cfg, watch.build(read_json(watch.path(cfg)), watched, collection.watch_profiles, cfg))
    changed += update_players(cfg, watched)
    changed += write_site_index(cfg)
    if not with_rosters:
        reason = part_problem(part, collection, watched)
        changed += parts.save_status(cfg, part, ok=reason is None, reason=reason)
        codes.append(EXIT_OK if reason is None else EXIT_FAILED)
        summary.append(f"{part} {'ok' if reason is None else 'failed'}")
        if reason:
            log.error("%s part failed: %s", part, reason)
    if args.publish:
        title = "Roster" if with_rosters else {"boards": "Boards", "map": "Map sweep", "watch": "Watchlist"}[part]
        publish(repo, changed, f"{title}: {', '.join(summary)}, {iso(collection.started_at)}",
                pub["remote"], pub["branch"], pub["attempts"])
    return max(codes) if codes else 0


def part_problem(part: str, collection, watched: List[str]) -> Optional[str]:
    """Why a part of the day (parts.py) failed, or None when it worked. A part that read some of
    what it asked for still worked: what it missed keeps its last good copy."""
    if part == "boards":
        if collection.ranking_errors and not collection.rankings:
            return "no leaderboard could be read: " + "; ".join(f"{k}: {v}" for k, v in collection.ranking_errors.items())
        return None
    if part == "map":
        scan = collection.worldscan or {}
        if not scan.get("read"):
            return "no map cell could be read" + (": " + "; ".join(list(scan.get("errors", {}).values())[:3]) if scan.get("errors") else "")
        return None
    if part == "watch":
        if collection.watch_requested and not collection.watch_profiles:
            return f"none of the {collection.watch_requested} watched players' profiles could be read"
        return None
    return None


def update_players(cfg: dict, watched: List[str]) -> List[Path]:
    """Rebuild the Player tracker's index (players.py) from the files on disk. Never stops a run."""
    try:
        server = int(worldscan.settings(cfg)["server"])
        data = repo_path(cfg, "data_dir")
        map_doc = read_json(map_path(cfg))
        rosters = [read_json(alliance_dir(cfg, a) / "latest.json") for a in cfg["alliances"]]
        logs = [read_json(alliance_dir(cfg, a) / "membership.json") for a in cfg["alliances"]]
        watch_doc = read_json(watch.path(cfg))
        keep = list(watched) or list((watch_doc or {}).get("watched") or [])
        seen = players.sightings(server, map_doc, rosters, logs, read_json(data / "rankings" / "latest.json"), watch_doc)
        return players.save(cfg, players.build(read_json(players.path(cfg, server)), seen, server, map_doc, keep), server)
    except Exception as exc:  # the index is rebuilt from files every run; a problem here waits for the next
        log.warning("player index not updated: %s: %s", type(exc).__name__, exc)
        return []


def status_of(cfg: dict, alliance: dict) -> dict:
    return read_json(alliance_dir(cfg, alliance) / "status.json") or {}


def cmd_due(cfg: dict, args) -> int:
    """Used by the hourly scheduled task: 0 = a run is due now, 10 = nothing to do today (every
    alliance already read today, or today's game attempts are used up). Sends nothing."""
    today = local_day()
    attempts = len((read_json(attempts_path(cfg, today)) or {}).get("attempts", []))
    cap = int(cfg["game"].get("max_game_attempts_per_day", 3))
    if attempts >= cap:
        print(f"NOT DUE: {attempts} runs today already reached the game and failed (limit {cap}); "
              "the failure is on the site and the health check, and tomorrow's run tries again")
        return 10
    if parts.slots(cfg):
        slot = parts.due_slot(cfg, rosters_done=rosters_done_today(cfg))
        if slot is None:
            print(f"NOT DUE: no part of today's crawl is due now ({today})")
            return 10
        print(f"DUE: slot {slot[0] + 1} of today, the {slot[1]['part']} part (from {slot[1]['at']})")
        return 0
    pending = []
    for a in cfg["alliances"]:
        st = status_of(cfg, a)
        try:
            done = st.get("result") == "ok" and local_day(parse_iso(st["lastAttemptAt"])) == today
        except (KeyError, TypeError, ValueError):
            done = False
        if not done:
            pending.append(a["tag"])
    if not pending:
        print(f"NOT DUE: every alliance was read today ({today})")
        return 10
    print(f"DUE: not read yet today ({today}): {', '.join(pending)}")
    return 0


def cmd_health(cfg: dict, args) -> int:
    """For the cloud health check (GitHub Actions): fails when the published data is out of date,
    whatever the reason (PC off, task missing, game closed, crash, push failing). Sends nothing."""
    hcfg = cfg.get("health") or {}
    max_good = float(hcfg.get("max_good_age_hours", 30))
    max_try = float(hcfg.get("max_attempt_age_hours", 26))
    now = utc_now()
    lines, problems = [], 0

    def age_h(text):
        try:
            return (now - parse_iso(text)).total_seconds() / 3600
        except (TypeError, ValueError):
            return None

    for a in cfg["alliances"]:
        st = status_of(cfg, a)
        good, tried = age_h(st.get("lastGoodCollectedAt")), age_h(st.get("lastAttemptAt"))
        bad = []
        if good is None or good > max_good:
            bad.append(f"last good read {st.get('lastGoodCollectedAt') or 'never'}"
                       + (f" ({good:.0f} h ago, limit {max_good:.0f} h)" if good is not None else ""))
        if tried is None or tried > max_try:
            bad.append(f"no attempt since {st.get('lastAttemptAt') or 'ever'} (limit {max_try:.0f} h): "
                       "the PC's daily task is not running")
        if st.get("result") == "failed":
            bad.append(f"last attempt {st.get('lastAttemptAt')} failed: {st.get('reason')}")
        if bad and (good is None or good > max_good or tried is None or tried > max_try):
            problems += 1
            lines.append(f"- {a['tag']}: STALE. " + "; ".join(bad))
        else:
            lines.append(f"- {a['tag']}: ok, last good read {st.get('lastGoodCollectedAt')}"
                         + (f"; last attempt failed: {st.get('reason')}" if st.get("result") == "failed" else ""))
    part_lines, part_problems = parts.health_lines(cfg, now)
    lines += part_lines
    problems += part_problems
    head = ("Roster data is out of date" if problems else "Roster data is current") + f" ({iso(now)})"
    text = head + "\n\n" + "\n".join(lines)
    print(text)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as fh:
            fh.write("## " + text + "\n")
    return 1 if problems else 0


def cmd_site_index(cfg: dict, args) -> int:
    changed = write_site_index(cfg)
    print(f"wrote {changed[0]}" if changed else "data/alliances.json is already up to date")
    return 0


def cmd_rebuild(cfg: dict, args) -> int:
    """Rebuild each alliance's growth.json and membership.json from its saved daily snapshots.
    Sends nothing to the game. Run once after updating, so older days show up straight away."""
    for a in cfg["alliances"]:
        store = store_for(cfg, a)
        if not (store.roster_dir / "history").is_dir():
            print(f"{a['tag']}: no saved days yet")
            continue
        for path in store.write_derived():
            print(f"{a['tag']}: wrote {path}")
    return 0


def artwork_alliance(cfg: dict) -> Optional[dict]:
    return next((a for a in cfg["alliances"] if a.get("artwork")), None)


def links_path(cfg: dict) -> Path:
    return repo_path(cfg, "data_dir") / "artwork" / "links.json"


def update_art_links(cfg: dict, snapshot: dict) -> List[Path]:
    """Save any new exact-name artwork links. A problem here is logged and never stops the
    roster from being saved or published."""
    try:
        path = links_path(cfg)
        doc, added, problems = artlinks.update_links(
            read_json(path), snapshot, artlinks.read_roster_rows(REPO_ROOT / "ROSTER.md"),
            artlinks.asset_slugs(REPO_ROOT), snapshot.get("collectedAt") or iso(utc_now()))
        for problem in problems:
            log.warning("artwork links: %s", problem)
        if not added:
            return []
        write_json(path, doc)
        log.info("artwork links: added %s", ", ".join(f"{a['slug']}={a['uid']}" for a in added))
        return [path]
    except Exception as exc:  # artwork links are a convenience; the roster comes first
        log.warning("artwork links not updated: %s", exc)
        return []


def cmd_link_art(cfg: dict, args) -> int:
    path = links_path(cfg)
    rows = artlinks.read_roster_rows(REPO_ROOT / "ROSTER.md")
    assets = artlinks.asset_slugs(REPO_ROOT)
    now = iso(utc_now())
    try:
        if args.alias:
            slug, same_as = args.alias
            doc = artlinks.add_alias(read_json(path), slug, same_as, assets, now)
            added = [{"slug": slug, "uid": f"same person as {same_as}"}]
            problems = []
        elif args.manual:
            slug, uid = args.manual
            known = {}
            for a in cfg["alliances"]:
                known.update(artlinks.known_players(alliance_dir(cfg, a)))
            doc = artlinks.add_manual(read_json(path), slug, uid, assets, known, rows, now)
            added = [{"slug": slug, "uid": uid}]
            problems: List[str] = []
        else:
            art = artwork_alliance(cfg)
            snapshot = read_json(alliance_dir(cfg, art) / "latest.json") if art else None
            if not snapshot:
                print("no artwork alliance roster (latest.json) yet; nothing to link")
                return 1
            doc, added, problems = artlinks.update_links(read_json(path), snapshot, rows, assets, now)
    except ValueError as exc:
        print(f"not changed: {exc}")
        return 1
    for problem in problems:
        print(f"warning: {problem}")
    for row in added:
        print(f"link {row['slug']} -> {row['uid']}")
    if not added:
        print("no new links")
        return 0
    if args.dry_run:
        print("dry run: file not written")
        return 0
    write_json(path, doc)
    print(f"saved {path}")
    return 0


def cmd_discover(cfg: dict, args) -> int:
    run_dir = new_run_dir(cfg)
    link = connect(cfg, timeout=60)
    seen_out: dict = {}
    seen_in: dict = {}
    try:
        wait_until_ready(link, 120)
        link.set_watch([], watch_all=True)
        if args.bytes:
            # Map replies carry packed byte records; keep them whole (base64) so they can be decoded.
            link.eval(f"__pow.setBytes({lua_literal(list(args.bytes))})")
        link.eval("__pow.logOutbound(true)")
        if args.roster:
            link.request({**cfg["roster"]["request"], "args": [main_alliance(cfg)["id"]]})
        print(f"Recording for {args.minutes} minutes. Open the screens you want to learn about "
              "(alliance members, rankings, a player's profile).")
        deadline = time.monotonic() + args.minutes * 60
        with open(run_dir / "outbound.jsonl", "w", encoding="utf-8") as out_fh, \
                open(run_dir / "inbound.jsonl", "w", encoding="utf-8") as in_fh:
            while time.monotonic() < deadline:
                time.sleep(2)
                for item in link.eval("__pow.drainOutbound()") or []:
                    out_fh.write(json.dumps(item, ensure_ascii=False) + "\n")
                    key = item.get("cmd")
                    if key not in seen_out:
                        print(f"  sent  {key}  args={json.dumps(item.get('args'), ensure_ascii=False)[:120]}")
                    seen_out.setdefault(key, item)
                for reply in link.take_replies():
                    in_fh.write(json.dumps({"cmd": reply.cmd, "at": iso(reply.received_at), "data": reply.data,
                                            "error": reply.error}, ensure_ascii=False) + "\n")
                    if reply.cmd not in seen_in:
                        print(f"  reply {reply.cmd}  ({reply.raw_size} bytes)")
                    seen_in[reply.cmd] = seen_in.get(reply.cmd, 0) + 1
                out_fh.flush(); in_fh.flush()
    finally:
        link.close()
    suggestions = [
        {"key": str(cmd).replace(".", "-").lower(), "cmd": cmd, "args": item.get("args") or []}
        for cmd, item in seen_out.items() if cmd and "rank" in str(cmd).lower()
    ]
    write_json(run_dir / "summary.json", {"sent": {k: v.get("args") for k, v in seen_out.items()},
                                          "replies": seen_in, "ranking_suggestions": suggestions})
    print(f"Saved to {run_dir}. Requests seen: {len(seen_out)}, reply types seen: {len(seen_in)}.")
    if suggestions:
        print("Leaderboard requests to review for the \"rankings\" list in config.json:")
        print(json.dumps(suggestions, indent=1, ensure_ascii=False))
    return 0


MAP_BYTES = ("world.get.new", "world.get.detail.new", "push.world.march.world.get.new", "push.world.march.new",
             "world.get.alliance.city.detail")


def cmd_decode_points(cfg: dict, args) -> int:
    """Decode the packed map records in a discover run's inbound.jsonl into points.json (one entry per
    tile: X, Y and the decoded fields). Reads a file only; touches neither the game nor the server."""
    from . import protowire as pw
    src = Path(args.file)
    points, bad, damaged = {}, 0, 0
    for line in src.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        item = json.loads(line)
        if item.get("cmd") not in ("world.get.new", "push.world.march.world.get.new"):
            continue
        data = item.get("data") or {}
        ids, recs = data.get("pointsIds") or [], data.get("points") or []
        for pid, rec in zip(ids, recs):
            if isinstance(rec, str) and "?" in rec:
                damaged += 1
            try:
                tree = pw.decode(pw.raw(rec))
            except pw.WireError:
                bad += 1
                continue
            x, y = pw.point_xy(pid)
            points[str(pid)] = {"x": x, "y": y, "at": item.get("at"), "fields": pw.plain(tree)}
    out = Path(args.out) if args.out else src.with_name("points.json")
    write_json(out, {"source": src.name, "points": points})
    print(f"{len(points)} tiles decoded, {bad} records did not parse, saved to {out}.")
    if damaged:
        print(f"{damaged} records were recorded without --map-bytes (high bytes lost); record again with it.")
    return 0 if points else 2


DEFAULT_MATCH = r"world|map|tile|block|march|shield|protect|city|point|svs|king|throne|capital|turret|war|teleport|burn"


def matching_defines(defines: dict, pattern: str) -> dict:
    """The client's request names whose name or command matches pattern (case-insensitive), sorted."""
    import re
    rx = re.compile(pattern, re.I)
    return {k: defines[k] for k in sorted(defines) if rx.search(k) or rx.search(str(defines[k]))}


def cmd_protocols(cfg: dict, args) -> int:
    """List the client's request names (MsgDefines). Reads the client only; sends nothing to the server."""
    run_dir = new_run_dir(cfg)
    link = connect(cfg, timeout=60)
    try:
        wait_until_ready(link, 120)
        defines = link.eval("__pow.allDefines()") or {}
    finally:
        link.close()
    write_json(run_dir / "defines.json", defines)
    hits = matching_defines(defines, args.match)
    print(json.dumps(hits, indent=1, ensure_ascii=False))
    print(f"{len(hits)} of {len(defines)} request names match. All saved to {run_dir / 'defines.json'}.")
    return 0 if defines else 2


def cmd_validate(cfg: dict, args) -> int:
    snapshot = read_json(Path(args.file))
    if snapshot is None:
        print(f"{args.file} not found")
        return 1
    previous = read_json(Path(args.previous)) if args.previous else None
    if args.alliance:
        snapshot = dict(snapshot, alliance=dict(snapshot.get("alliance") or {}, key=alliances(cfg, [args.alliance])[0]["key"]))
    result = validate(snapshot, previous, cfg, accept_drop=args.accept_drop, now=utc_now() if not args.ignore_age else None)
    if args.ignore_age:
        result["checks"] = [c for c in result["checks"] if c["name"] != "collection_time"]
        result["ok"] = all(c["ok"] for c in result["checks"] if c["blocking"])
    print(json.dumps(result, indent=1))
    return 0 if result["ok"] else 4


def build_parser() -> argparse.ArgumentParser:
    # The shared options work before or after the command ("-v collect" and "collect -v").
    # On the subcommands they default to SUPPRESS, so an option given before the command
    # is not overwritten by the subcommand's default.
    def shared(defaults: bool) -> argparse.ArgumentParser:
        p = argparse.ArgumentParser(add_help=False)
        p.add_argument("--config", type=Path, default=None if defaults else argparse.SUPPRESS,
                       help="config file (default collector/config.json)")
        p.add_argument("-v", "--verbose", action="store_true", default=False if defaults else argparse.SUPPRESS,
                       help="debug logging")
        return p

    parser = argparse.ArgumentParser(prog="pow_collector", description=__doc__, parents=[shared(True)],
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    common = [shared(False)]
    sub.add_parser("check", parents=common, help="attach and confirm the game is ready; sends nothing to the server")
    p = sub.add_parser("collect", parents=common, help="collect, check and save the roster")
    p.add_argument("--publish", action="store_true", help="pull first, then commit and push data/ to GitHub")
    p.add_argument("--launch", action="store_true", help="start the game if it is not running (needs game.launch)")
    p.add_argument("--no-profiles", action="store_true", help="skip member profiles")
    p.add_argument("--all-profiles", action="store_true",
                   help="ask for every member's profile this run (still spaced out); for the first fill")
    p.add_argument("--no-rankings", action="store_true", help="skip leaderboards")
    p.add_argument("--no-alliance-reads", action="store_true",
                   help="skip alliance info (get.al.info) and alliance tech (science.data.refresh)")
    p.add_argument("--accept-drop", action="store_true", help="accept a large member drop this once")
    p.add_argument("--alliance", action="append", metavar="KEY",
                   help="collect only this alliance (a key from config.json, e.g. p0wx); repeat for more")
    p.add_argument("--part", choices=parts.PARTS, default=None,
                   help="run one part of the day only: rosters, boards (leaderboards and cities), watch, or map (one sweep slice)")
    p.add_argument("--scheduled", action="store_true",
                   help="for the hourly task: run the part whose slot is due now (schedule.slots), or nothing")
    p = sub.add_parser("discover", parents=common, help="record the game's own requests and replies")
    p.add_argument("--minutes", type=float, default=5)
    p.add_argument("--roster", action="store_true", help="also send one roster request at the start")
    p.add_argument("--bytes", action="append", metavar="REPLY", default=None,
                   help="keep this reply's byte strings whole as base64 (repeat; --map-bytes sets the map ones)")
    p.add_argument("--map-bytes", action="store_const", dest="bytes", const=list(MAP_BYTES),
                   help="keep the map replies' packed records whole: " + ", ".join(MAP_BYTES))
    p = sub.add_parser("protocols", parents=common, help="list the client's request names; sends nothing to the server")
    p.add_argument("--match", default=DEFAULT_MATCH, help="regular expression for the names to print (all are saved)")
    p = sub.add_parser("decode-points", parents=common, help="decode a discover run's map records; reads a file only")
    p.add_argument("file", help="inbound.jsonl from a discover run made with --map-bytes")
    p.add_argument("--out")
    p = sub.add_parser("validate", parents=common, help="check a saved snapshot")
    p.add_argument("file")
    p.add_argument("--previous")
    p.add_argument("--accept-drop", action="store_true")
    p.add_argument("--ignore-age", action="store_true", help="skip the collection-time freshness check")
    p.add_argument("--alliance", metavar="KEY", help="the alliance the file is for, if the file does not say")
    sub.add_parser("due", parents=common,
                   help="for the hourly task: exit 0 if a run is due today, 10 if not; sends nothing")
    sub.add_parser("health", parents=common,
                   help="exit 1 if the published roster is out of date (cloud health check); sends nothing")
    sub.add_parser("site-index", parents=common, help="write data/alliances.json from the config")
    sub.add_parser("rebuild", parents=common,
                   help="rebuild growth.json and membership.json from saved days; sends nothing to the game")
    p = sub.add_parser("link-art", parents=common, help="save artwork-to-player links (data/artwork/links.json)")
    p.add_argument("--manual", nargs=2, metavar=("SLUG", "PLAYER_ID"),
                   help="add one hand-checked link, e.g. --manual jessyivs 1234567890000713")
    p.add_argument("--alias", nargs=2, metavar=("SLUG", "SAME_AS"),
                   help="one person's files saved under two names: show and count SLUG's files as SAME_AS")
    p.add_argument("--dry-run", action="store_true", help="show what would be linked without saving")
    return parser


def main(argv: Optional[List[str]] = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    try:
        cfg = load_config(args.config)
    except (ConfigError, OSError, ValueError) as exc:
        print(f"config problem: {exc}")
        return 1
    setup_logging(cfg, args.verbose)
    handlers = {"check": cmd_check, "collect": cmd_collect, "discover": cmd_discover, "protocols": cmd_protocols, "decode-points": cmd_decode_points, "validate": cmd_validate,
                "link-art": cmd_link_art, "site-index": cmd_site_index,
                "rebuild": cmd_rebuild, "due": cmd_due, "health": cmd_health}
    try:
        return handlers[args.command](cfg, args)
    except (LinkError, PublishError, RuntimeError, ConfigError) as exc:
        log.error("%s", exc)
        return 1


if __name__ == "__main__":
    sys.exit(main())

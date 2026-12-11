"""Command line: python -m pow_collector {check,collect,discover,validate,link-art}.

  check     attach to the running game and load the helpers. Sends nothing to the game server.
  collect   read P0W's roster (plus member count, profiles and configured rankings), check it,
            save it under data/, and with --publish commit and push it.
  discover  record which requests the game's own screens send and every reply they get, for a
            set number of minutes, into collector/runs/. Used to confirm field and request names.
  validate  run the checks on a saved snapshot file.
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

from . import __version__
from . import artlinks
from .collect import CollectError, Options, run_collection, wait_until_ready
from .config import REPO_ROOT, ConfigError, load_config, repo_path
from .link import GameLink, LinkError
from .normalize import build_snapshot
from .publish import PublishError, publish, sync
from .store import Store, read_json, write_json
from .timeutil import iso, utc_now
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
                raise RuntimeError(f"another run is going (lock file {self.path}, {age / 60:.0f} minutes old)")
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
        print(json.dumps({"status": status, "agent": link.agent_stats(),
                          "defines": link.eval('__pow.defines({"AlRank", "AllianceRankLimit"})')}, indent=1))
        ready = status.get("network") and status.get("msgDefines") and status.get("handler")
        print("READY: the collector can run." if ready else "NOT READY: log in and wait for the city view, then retry.")
        return 0 if ready else 2
    finally:
        link.close()


def _board(reply) -> dict:
    return {"cmd": reply.cmd, "receivedAt": iso(reply.received_at), "data": reply.data}


def cmd_collect(cfg: dict, args) -> int:
    from . import game

    repo = REPO_ROOT
    store = Store(repo_path(cfg, "data_dir"))
    pub = cfg["publish"]
    run_dir = new_run_dir(cfg)
    with RunLock(repo_path(cfg, "runs_dir") / "collector.lock"):
        if args.publish:
            sync(repo, pub["remote"], pub["branch"])
        launched = game.ensure_running(cfg["game"], allow_launch=args.launch)
        link: Optional[GameLink] = None
        snapshot = None
        try:
            ready_timeout = float(cfg["game"]["ready_timeout_s"])
            link = connect(cfg, timeout=ready_timeout if launched else 60)
            wait_until_ready(link, ready_timeout if launched else 60)
            previous = store.previous()
            opts = Options(profiles=not args.no_profiles, rankings=not args.no_rankings,
                           extended_wait_s=ready_timeout if launched else 0,
                           all_profiles=args.all_profiles, previous=previous)
            collection = run_collection(link, cfg, opts)
            write_json(run_dir / "roster-reply.json", collection.roster.data)
            snapshot = build_snapshot(collection, cfg, __version__, previous)
            snapshot["validation"] = validate(snapshot, previous, cfg, accept_drop=args.accept_drop)
            boards = {k: _board(r) for k, r in collection.rankings.items()}
            if collection.rankings or collection.ranking_errors:
                write_json(run_dir / "rankings.json", {"boards": boards, "errors": collection.ranking_errors})
        except (CollectError, LinkError) as exc:
            log.error("collection failed: %s", exc)
            changed = store.save_failed(str(exc))
            if args.publish:
                publish(repo, changed, f"Roster: collection failed ({utc_now():%Y-%m-%d})", pub["remote"], pub["branch"], pub["attempts"])
            return 3
        finally:
            if link is not None:
                link.close()
            if launched and cfg["game"]["close_if_launched"]:
                game.close(cfg["game"])

    write_json(run_dir / "snapshot.json", snapshot)
    for check in snapshot["validation"]["checks"]:
        log.info("check %-16s %s  %s", check["name"], "ok  " if check["ok"] else "FAIL", check["detail"])
    if not snapshot["validation"]["ok"]:
        failed = [c["detail"] for c in snapshot["validation"]["checks"] if c["blocking"] and not c["ok"]]
        reason = "checks failed: " + "; ".join(failed)
        log.error("%s. The published roster was not changed. Rejected snapshot: %s", reason, run_dir / "snapshot.json")
        changed = store.save_failed(reason)
        if args.publish:
            publish(repo, changed, f"Roster: run rejected by checks ({utc_now():%Y-%m-%d})", pub["remote"], pub["branch"], pub["attempts"])
        return 4

    changed = store.save_good(snapshot)
    changed += store.save_rankings(boards, collection.ranking_errors)
    changed += update_art_links(cfg, snapshot)
    v = snapshot["validation"]
    log.info("saved %d members (%s), collected %s", v["uniqueMembers"], v["completeness"], snapshot["collectedAt"])
    if args.publish:
        message = f"Roster: {v['uniqueMembers']} P0W members ({v['completeness']}), {snapshot['collectedAt']}"
        publish(repo, changed, message, pub["remote"], pub["branch"], pub["attempts"])
    return 0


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
            known = artlinks.known_players(repo_path(cfg, "data_dir") / "roster")
            doc = artlinks.add_manual(read_json(path), slug, uid, assets, known, rows, now)
            added = [{"slug": slug, "uid": uid}]
            problems: List[str] = []
        else:
            snapshot = read_json(repo_path(cfg, "data_dir") / "roster" / "latest.json")
            if not snapshot:
                print("no data/roster/latest.json yet; nothing to link")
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
        link.eval("__pow.logOutbound(true)")
        if args.roster:
            link.request({**cfg["roster"]["request"], "args": [cfg["alliance"]["id"]]})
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


def cmd_validate(cfg: dict, args) -> int:
    snapshot = read_json(Path(args.file))
    if snapshot is None:
        print(f"{args.file} not found")
        return 1
    previous = read_json(Path(args.previous)) if args.previous else None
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
    p.add_argument("--accept-drop", action="store_true", help="accept a large member drop this once")
    p = sub.add_parser("discover", parents=common, help="record the game's own requests and replies")
    p.add_argument("--minutes", type=float, default=5)
    p.add_argument("--roster", action="store_true", help="also send one roster request at the start")
    p = sub.add_parser("validate", parents=common, help="check a saved snapshot")
    p.add_argument("file")
    p.add_argument("--previous")
    p.add_argument("--accept-drop", action="store_true")
    p.add_argument("--ignore-age", action="store_true", help="skip the collection-time freshness check")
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
    handlers = {"check": cmd_check, "collect": cmd_collect, "discover": cmd_discover, "validate": cmd_validate,
                "link-art": cmd_link_art}
    try:
        return handlers[args.command](cfg, args)
    except (LinkError, PublishError, RuntimeError) as exc:
        log.error("%s", exc)
        return 1


if __name__ == "__main__":
    sys.exit(main())

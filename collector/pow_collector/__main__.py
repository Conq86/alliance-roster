"""Command line: python -m pow_collector {check,collect,discover,validate,link-art}.

  check     attach to the running game and load the helpers. Sends nothing to the game server.
  collect   read every configured alliance's roster (plus member count, profiles and configured
            rankings), check each one, save it under data/, and with --publish commit and push it.
            --alliance KEY (repeatable) limits the run to some alliances.
  discover  record which requests the game's own screens send and every reply they get, for a
            set number of minutes, into collector/runs/. Used to confirm field and request names.
  validate  run the checks on a saved snapshot file.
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

from . import __version__
from . import artlinks
from .alliance_reads import build_info, build_tech, tech_catalog
from .collect import CollectError, Options, run_collection, wait_until_ready
from .config import REPO_ROOT, ConfigError, alliance_dir, alliances, load_config, main_alliance, repo_path
from .link import GameLink, LinkError
from .normalize import build_snapshot
from .publish import PublishError, publish, sync
from .store import Store, read_json, site_index, write_json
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


def cmd_collect(cfg: dict, args) -> int:
    from . import game

    repo = REPO_ROOT
    pub = cfg["publish"]
    targets = alliances(cfg, args.alliance)
    stores = {a["key"]: store_for(cfg, a) for a in cfg["alliances"]}
    run_dir = new_run_dir(cfg)
    with RunLock(repo_path(cfg, "runs_dir") / "collector.lock"):
        if args.publish:
            sync(repo, pub["remote"], pub["branch"])
        launched = game.ensure_running(cfg["game"], allow_launch=args.launch)
        link: Optional[GameLink] = None
        try:
            ready_timeout = float(cfg["game"]["ready_timeout_s"])
            link = connect(cfg, timeout=ready_timeout if launched else 60)
            wait_until_ready(link, ready_timeout if launched else 60)
            # Every alliance's last good list, not just this run's: an alliance found by its tag
            # keeps its ID, and a player who moved between alliances keeps their profile.
            previous = {key: st.previous() for key, st in stores.items()}
            opts = Options(profiles=not args.no_profiles, rankings=not args.no_rankings,
                           extended_wait_s=ready_timeout if launched else 0,
                           all_profiles=args.all_profiles, previous=previous, only=[a["key"] for a in targets],
                           alliance_info=not args.no_alliance_reads, alliance_tech=not args.no_alliance_reads,
                           tech_previous={a["key"]: read_json(tech_path(cfg, a)) for a in cfg["alliances"]})
            collection = run_collection(link, cfg, opts)
        except (CollectError, LinkError) as exc:
            log.error("collection failed: %s", exc)
            changed = [p for a in targets for p in stores[a["key"]].save_failed(str(exc))]
            if args.publish:
                publish(repo, changed, f"Roster: collection failed ({utc_now():%Y-%m-%d})", pub["remote"], pub["branch"], pub["attempts"])
            return 3
        finally:
            if link is not None:
                link.close()
            if launched and cfg["game"]["close_if_launched"]:
                game.close(cfg["game"])

    changed: List[Path] = []
    codes: List[int] = []
    summary: List[str] = []
    for a in targets:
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
    if collection.territories or collection.territory_errors:
        write_json(run_dir / 'territory.json', {'documents': collection.territories,
                                              'errors': collection.territory_errors})
    changed += write_site_index(cfg)
    if args.publish:
        publish(repo, changed, f"Roster: {', '.join(summary)}, {iso(collection.started_at)}",
                pub["remote"], pub["branch"], pub["attempts"])
    return max(codes) if codes else 0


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
    p = sub.add_parser("discover", parents=common, help="record the game's own requests and replies")
    p.add_argument("--minutes", type=float, default=5)
    p.add_argument("--roster", action="store_true", help="also send one roster request at the start")
    p = sub.add_parser("validate", parents=common, help="check a saved snapshot")
    p.add_argument("file")
    p.add_argument("--previous")
    p.add_argument("--accept-drop", action="store_true")
    p.add_argument("--ignore-age", action="store_true", help="skip the collection-time freshness check")
    p.add_argument("--alliance", metavar="KEY", help="the alliance the file is for, if the file does not say")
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
    handlers = {"check": cmd_check, "collect": cmd_collect, "discover": cmd_discover, "validate": cmd_validate,
                "link-art": cmd_link_art, "site-index": cmd_site_index,
                "rebuild": cmd_rebuild}
    try:
        return handlers[args.command](cfg, args)
    except (LinkError, PublishError, RuntimeError, ConfigError) as exc:
        log.error("%s", exc)
        return 1


if __name__ == "__main__":
    sys.exit(main())

"""The collection run: for each configured alliance, ask the game for its member list, its entry
on the server's alliance list (member count, power, rank), member profiles, then any configured
leaderboards. These are the same requests the game's own screens make."""

from __future__ import annotations

import logging
import random
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple

from .alliance_reads import public_alliance_board, tech_due
from .link import BaseLink, LinkError, Reply, ReplyTimeout
from .config import alliances
from .normalize import as_int, as_uid, find_alliance_entry, find_alliance_id, find_alliances_by_tag, find_member_list
from .timeutil import parse_iso, utc_now
from .tracker_fields import public_player_board, build_territory

log = logging.getLogger("pow.collect")


class CollectError(RuntimeError):
    pass


@dataclass
class AllianceCollection:
    """What one run gathered for one alliance. error is set when its member list could not be
    read; the other alliances in the run are still collected and saved."""
    alliance: Dict[str, Any]  # the config entry, with "id" filled in once it is known
    id_source: Optional[str] = None  # "config", "previous run" or "server list"
    roster: Optional[Reply] = None
    alliance_entry: Optional[dict] = None
    profiles: Dict[str, Reply] = field(default_factory=dict)
    profiles_requested: int = 0
    info: Optional[Reply] = None  # get.al.info
    tech: Optional[Reply] = None  # science.data.refresh, only when the observer account is a member
    tech_membership: Dict[str, str] = field(default_factory=dict)  # own alliance ID before/after the tech read
    tech_note: Optional[str] = None  # why tech was not read this run
    warnings: List[str] = field(default_factory=list)
    error: Optional[str] = None


@dataclass
class Collection:
    started_at: datetime
    finished_at: Optional[datetime] = None
    alliances: Dict[str, AllianceCollection] = field(default_factory=dict)  # config order
    server_lists: Dict[int, Reply] = field(default_factory=dict)
    stored_profiles: Dict[str, dict] = field(default_factory=dict)  # uid -> newest stored profile, any alliance
    rankings: Dict[str, Reply] = field(default_factory=dict)
    ranking_errors: Dict[str, str] = field(default_factory=dict)
    territories: Dict[int, dict] = field(default_factory=dict)
    territory_errors: Dict[int, str] = field(default_factory=dict)
    intel: Dict[str, Any] = field(default_factory=dict)  # alliance ID -> (target, member rows, received_at); intel.py
    intel_errors: Dict[str, str] = field(default_factory=dict)
    worldscan: Optional[dict] = None  # worldscan.py: this run's map reads (tiles, cells read, cursor)
    applicant_profiles: List[dict] = field(default_factory=list)  # recruit.py, sent to the private Sheet, never saved here
    watch_profiles: List[dict] = field(default_factory=list)  # watch.py: the watchlist's public profile fields
    watch_requested: int = 0
    tech_table: Optional[List[dict]] = None  # the client's alliance tech table, read only when tech was read
    warnings: List[str] = field(default_factory=list)  # run-wide, shown on every alliance's snapshot


@dataclass
class Options:
    profiles: bool = True
    rankings: bool = True
    extended_wait_s: float = 0.0  # extra time to keep retrying the first roster while the game logs in
    all_profiles: bool = False  # refresh every member's profile this run (still paced), e.g. the first fill
    previous: Dict[str, Optional[dict]] = field(default_factory=dict)  # alliance key -> last good snapshot
    only: Optional[List[str]] = None  # alliance keys to collect; None = all configured
    alliance_info: bool = True  # get.al.info once per alliance (cfg alliance_info.enabled)
    alliance_tech: bool = True  # science.data.refresh, own alliance only (cfg alliance_tech.enabled)
    tech_previous: Dict[str, Optional[dict]] = field(default_factory=dict)  # alliance key -> last good tech file
    intel: bool = False  # other big alliances' member lists on our server this run (intel.py; set when due)
    applicants: List[str] = field(default_factory=list)  # applicants' player IDs to read (recruit.py)
    worldscan: Optional[dict] = None  # the last saved map document when the map scan is on (worldscan.py), else None
    rosters: bool = True  # member lists, member count, profiles, alliance info and tech; False for the day's other parts (parts.py)
    territory: bool = True  # the alliance cities read (cfg territory.enabled)
    watch: List[str] = field(default_factory=list)  # watched players' IDs to read (watch.py)


def pause(cfg: dict, rng: random.Random) -> float:
    """A random gap between requests (pacing.gap_min_s to gap_max_s), so they are spread out
    rather than sent in a burst or on an even beat."""
    pacing = cfg["pacing"]
    return rng.uniform(float(pacing["gap_min_s"]), float(pacing["gap_max_s"]))


def stored_profiles(snapshots: Iterable[Optional[dict]]) -> Dict[str, dict]:
    """Every stored profile in the given snapshots by player ID, the newest one when a player
    appears in more than one (someone who moved between the alliances keeps their profile)."""
    out: Dict[str, dict] = {}
    when: Dict[str, datetime] = {}
    for snap in snapshots:
        for member in (snap or {}).get("members") or []:
            prof = member.get("profile")
            uid = member.get("uid")
            if not uid or not isinstance(prof, dict):
                continue
            try:
                at = parse_iso(prof.get("collectedAt") or "")
            except (TypeError, ValueError):
                continue
            if uid not in when or at > when[uid]:
                out[uid], when[uid] = prof, at
    return out


def plan_profiles(groups: List[Tuple[str, List[str]]], stored: Dict[str, dict], cfg: dict, now: datetime,
                  everyone: bool) -> List[Tuple[str, str]]:
    """Which (alliance key, player ID) profiles to ask for this run, across all alliances.

    max_per_run is one budget for the whole run, not per alliance, so adding an alliance never
    adds game requests. Members with no stored profile come first (new joiners), taken in turn
    from each alliance so one alliance's first fill can't hold back another's joiners; then the
    oldest stored profiles past refresh_after_hours. Profiles not asked for are carried forward."""
    if everyone:
        return [(key, uid) for key, uids in groups for uid in uids]
    times: Dict[str, datetime] = {}
    for uid, prof in stored.items():
        try:
            times[uid] = parse_iso(prof.get("collectedAt") or "")
        except (TypeError, ValueError):
            continue
    queues = [[(key, u) for u in uids if u not in times] for key, uids in groups]
    missing: List[Tuple[str, str]] = []
    while any(queues):
        for q in queues:
            if q:
                missing.append(q.pop(0))
    refresh = timedelta(hours=float(cfg["refresh_after_hours"]))
    stale = sorted(((key, u) for key, uids in groups for u in uids if u in times and now - times[u] >= refresh),
                   key=lambda item: times[item[1]])
    return (missing + stale)[: int(cfg["max_per_run"])]


def profiles_due(uids: List[str], previous: Optional[dict], cfg: dict, now: datetime, everyone: bool) -> List[str]:
    """plan_profiles for a single alliance's member list."""
    return [u for _, u in plan_profiles([("", uids)], stored_profiles([previous]), cfg, now, everyone)]


def wait_until_ready(link: BaseLink, timeout: float, sleep: Callable[[float], None] = time.sleep) -> dict:
    """Wait until the game's network module, message names and reply handler are all loaded."""
    deadline = time.monotonic() + timeout
    last: dict = {}
    while True:
        try:
            last = link.status()
            if last.get("network") and last.get("msgDefines") and last.get("handler"):
                return last
        except LinkError as exc:
            last = {"error": str(exc)}
        if time.monotonic() >= deadline:
            raise CollectError(f"the game was not ready after {timeout:.0f}s: {last}")
        sleep(5)


def _request_and_wait(link: BaseLink, spec: dict, reply_cmds: Optional[List[str]], match, timeout: float) -> Reply:
    """Send one request and wait for its reply. Only replies that arrive after the request was
    sent count, so a late reply to an earlier try can never be taken for this one."""
    sent_at = utc_now()
    if reply_cmds:
        spec = dict(spec, replies=list(reply_cmds))
    cmd = link.request(spec)
    wanted = list(reply_cmds or [cmd])

    def accept(reply: Reply) -> bool:
        return reply.received_at >= sent_at and (match is None or match(reply))

    return link.wait_reply(wanted, accept, timeout)


def fetch_roster(link: BaseLink, cfg: dict, alliance: dict, extended_wait_s: float = 0.0,
                 sleep: Callable[[float], None] = time.sleep) -> Reply:
    rcfg = cfg["roster"]
    alliance_id = alliance["id"]
    spec = dict(rcfg["request"], args=[alliance_id])
    attempts = int(rcfg["attempts"])
    deadline = time.monotonic() + extended_wait_s
    problem = "no attempt made"
    attempt = 0
    while True:
        attempt += 1
        link.drop_replies([spec.get("cmd") or "", "al.rank"])
        try:
            reply = _request_and_wait(link, spec, None, None, float(rcfg["timeout_s"]))
        except ReplyTimeout as exc:
            problem = str(exc)
        else:
            got_id = find_alliance_id(reply.data)
            members, _ = find_member_list(reply.data)
            if reply.error:
                problem = f"the game could not encode the reply: {reply.error}"
            elif got_id != alliance_id:
                problem = f"reply was for alliance {got_id!r}, not {alliance_id}"
            elif members is None:
                problem = "reply had no member list"
            else:
                log.info("%s roster reply: %d member rows at %s", alliance["tag"], len(members), reply.received_at)
                return reply
        log.warning("%s roster attempt %d: %s", alliance["tag"], attempt, problem)
        if attempt >= attempts and time.monotonic() >= deadline:
            raise CollectError(f"could not get {alliance['tag']}'s member list after {attempt} tries: {problem}")
        sleep(float(rcfg["retry_wait_s"]))


def fetch_server_list(link: BaseLink, cfg: dict, server: int, collection: Collection) -> Optional[Reply]:
    """The server's alliance list (the game's alliance ranking screen for one server). It gives
    each alliance's member count, power and rank, and lets an alliance be found by its tag."""
    mcfg = cfg["member_count"]
    spec = dict(mcfg["request"], args=[server])
    try:
        reply = _request_and_wait(link, spec, None, None, float(mcfg["timeout_s"]))
    except LinkError as exc:
        collection.warnings.append(f"server {server} alliance list: {exc}")
        return None
    collection.server_lists[server] = reply
    return reply


def resolve_by_tag(ac: AllianceCollection, reply: Optional[Reply], taken: Iterable[str]) -> None:
    """Find an alliance with no known ID on its server's alliance list by its exact tag."""
    a = ac.alliance
    if reply is None:
        ac.error = (f"{a['tag']} has no saved alliance ID and the server {a['server']} alliance list could not be "
                    "read to find it")
        return
    found = find_alliances_by_tag(reply.data, a["tag"])
    if len(found) != 1:
        what = "was not on" if not found else f"matched {len(found)} alliances on"
        ac.error = (f"the tag {a['tag']} {what} the server {a['server']} alliance list; set its 32-character id in "
                    "collector/config.json")
        return
    if found[0] in set(taken):
        ac.error = f"the tag {a['tag']} led to an alliance that is already configured under another key"
        return
    a["id"], ac.id_source = found[0], "server list"
    log.info("%s: found alliance ID %s on the server %s alliance list", a["tag"], a["id"], a["server"])


def fetch_profiles(link: BaseLink, cfg: dict, collection: Collection, due: List[Tuple[str, str]],
                   sleep: Callable[[float], None] = time.sleep, rng: Optional[random.Random] = None) -> None:
    pcfg = cfg["profiles"]
    reply_cmds = list(pcfg["reply_cmds"])
    rng = rng or random.Random()
    misses = 0
    for key, uid in due:
        ac = collection.alliances[key]
        if misses >= int(pcfg["stop_after_misses"]):
            collection.warnings.append(
                f"profiles stopped after {misses} members in a row gave no reply; the rest wait for the next run")
            break
        ac.profiles_requested += 1
        for attempt in range(1, int(pcfg["attempts"]) + 1):
            spec = dict(pcfg["request"], args=[uid])
            try:
                reply = _request_and_wait(
                    link, spec, reply_cmds,
                    lambda r, uid=uid: isinstance(r.data, dict) and as_uid(r.data.get("uid")) == uid,
                    float(pcfg["timeout_s"]),
                )
                if reply.error or reply.data.get('errorCode') not in (None, 0, '0', ''):
                    # An error code can be the game refusing requests: stop asking, as for any refusal.
                    raise LinkError(f"profile {uid} returned error {reply.error or reply.data.get('errorCode')!r}")
                power = as_int(reply.data.get('power'))
                if power is None or power < 0:
                    # One odd reply: keep this member's previous profile and go on with the others.
                    log.info("profile %s: reply has no valid power; previous profile kept", uid)
                    ac.warnings.append(f"profile {uid}: reply had no valid power, previous profile kept")
                    break
                ac.profiles[uid] = reply
                break
            except ReplyTimeout:
                log.info("profile %s: no reply (try %d)", uid, attempt)
            except LinkError as exc:
                collection.warnings.append(f"profiles stopped: {exc}")
                return
            finally:
                sleep(pause(cfg, rng))
        misses = 0 if uid in ac.profiles else misses + 1
    for ac in collection.alliances.values():
        missing = ac.profiles_requested - len(ac.profiles)
        if missing:
            ac.warnings.append(f"profiles: {missing} of {ac.profiles_requested} did not reply")


def public_power_board(data: dict, server: int) -> dict:
    rows = data.get("serverRanking") if isinstance(data, dict) else None
    if not isinstance(rows, list) or not rows or len(rows) > 150:
        raise LinkError("power leaderboard has no valid bounded rows")
    ids = set()
    for row in rows:
        if (not isinstance(row, dict) or row.get("serverId") != server
                or not str(row.get("uid", "")).isdigit() or row["uid"] in ids
                or not isinstance(row.get("power"), int) or row["power"] < 0
                or not isinstance(row.get("rank"), int) or row["rank"] < 1):
            raise LinkError("power leaderboard scope or row validation failed")
        ids.add(row["uid"])
    return {"server": server, "coverage": "top-150", "serverRanking": [
        {k: row.get(k) for k in ("uid", "name", "rank", "power", "abbr", "serverId")}
        for row in rows]}


def fetch_rankings(link: BaseLink, cfg: dict, collection: Collection, sleep: Callable[[float], None] = time.sleep,
                   rng: Optional[random.Random] = None) -> None:
    rng = rng or random.Random()
    for board in cfg.get("rankings") or []:
        if board.get("from") == "server-alliance-list":
            # Built from the server alliance list this run already read: no request.
            source = collection.server_lists.get(int(board["server"]))
            try:
                if source is None:
                    raise ValueError(f"the server {board['server']} alliance list was not read this run")
                data = public_alliance_board(source.data, int(board["server"]), board.get("value", "fightpower"))
                collection.rankings[board["key"]] = Reply(cmd=source.cmd, data=data, received_at=source.received_at)
            except ValueError as exc:
                collection.ranking_errors[board["key"]] = str(exc)
            continue
        spec = {k: board[k] for k in ("define", "cmd", "args") if k in board}
        sleep(pause(cfg, rng))
        try:
            reply = _request_and_wait(link, spec, board.get("reply_cmds"), None, float(board.get("timeout_s", 20)))
            if reply.error or (isinstance(reply.data, dict) and reply.data.get('errorCode') not in (None, 0, '0', '')):
                raise LinkError('leaderboard returned an error')
            if board["key"] == "server713-power":
                reply.data = public_power_board(reply.data, int(board["args"][1]))
            elif board.get("kind") == "players":
                try:
                    reply.data = public_player_board(reply.data, board["server"], board["value"],
                                                     board.get("strongest", False))
                except ValueError as exc:
                    raise LinkError(str(exc)) from exc
            elif board.get("kind") == "alliances":
                try:
                    reply.data = public_alliance_board(reply.data, int(board["args"][1]), board["value"])
                except ValueError as exc:
                    raise LinkError(str(exc)) from exc
            collection.rankings[board["key"]] = reply
        except LinkError as exc:
            collection.ranking_errors[board["key"]] = str(exc)
            break  # No further leaderboard requests after a refusal or missing reply.


def fetch_alliance_info(link: BaseLink, cfg: dict, ac: AllianceCollection) -> None:
    """The alliance's info screen (get.al.info): power, members, leader, gift level. One request."""
    icfg = cfg["alliance_info"]
    aid = ac.alliance["id"]
    try:
        ac.info = _request_and_wait(link, dict(icfg["request"], args=[aid]), None,
                                    lambda r: isinstance(r.data, dict) and str(r.data.get("uid") or "") == aid,
                                    float(icfg.get("timeout_s", 20)))
    except LinkError as exc:
        ac.warnings.append(f"alliance info: {exc}")


def fetch_alliance_tech(link: BaseLink, cfg: dict, collection: Collection, opts: Options,
                        gap: Callable[[], None]) -> None:
    """Alliance tech (science.data.refresh) has no alliance argument: it answers for the observer
    account's own alliance. Each alliance is read only if the account is in it (checked in the client,
    no request) and its last good file is not from today. Otherwise nothing is sent."""
    tcfg = cfg["alliance_tech"]
    for ac in collection.alliances.values():
        aid = ac.alliance.get("id")
        if ac.error or not aid:
            continue
        if not tech_due(opts.tech_previous.get(ac.alliance["key"]), utc_now()):
            ac.tech_note = "already read today"
            continue
        try:
            before = link.own_alliance_id()
        except (LinkError, NotImplementedError) as exc:
            ac.tech_note = f"could not read the observer account's alliance: {exc}"
            continue
        if before != aid:
            ac.tech_note = (f"the observer account is not in {ac.alliance['tag']} (its alliance is {before or 'none'}); "
                            "the game only shows alliance tech to members")
            log.info("%s alliance tech: %s; nothing sent", ac.alliance["tag"], ac.tech_note)
            continue
        try:
            if collection.tech_table is None:
                collection.tech_table = link.alliance_tech_table()
            gap()
            reply = _request_and_wait(link, dict(tcfg["request"]), None, None, float(tcfg.get("timeout_s", 20)))
            after = link.own_alliance_id()
        except LinkError as exc:
            ac.warnings.append(f"alliance tech: {exc}")
            continue
        ac.tech, ac.tech_membership = reply, {"before": before, "after": after}


def _member_uids(reply: Reply) -> List[str]:
    members, _ = find_member_list(reply.data)
    uids: List[str] = []
    for member in members or []:
        uid = as_uid(member.get("uid"))
        if uid and uid not in uids:
            uids.append(uid)
    return uids


def fetch_territories(link: BaseLink, cfg: dict, collection: Collection, gap: Callable[[], None],
                      rosters_read: bool = True) -> None:
    """One read per distinct target server, shared between alliances; no retry after failure. In a run
    that reads member lists, only the servers of the alliances read; otherwise every configured one."""
    servers = sorted({ac.alliance['server'] for ac in collection.alliances.values() if ac.roster is not None or not rosters_read})
    for server in servers:
        gap()
        try:
            reply = _request_and_wait(link, {'cmd': 'world.get.alliance.city.info', 'args': [server]},
                                      None, None, 20)
            if reply.error:
                raise ValueError(reply.error)
            collection.territories[server] = build_territory(reply.data, server, reply.received_at)
        except (LinkError, ValueError) as exc:
            collection.territory_errors[server] = str(exc)
            break


def heard_nothing(collection: "Collection", rosters: bool = True) -> bool:
    """True when not one request of the run got a reply: no member list, no server alliance list,
    no leaderboard, and every alliance failed. A logged-in client whose server connection has
    dropped looks exactly like this (seen 2026-12-28: kicked by the server, the client still showed
    its player, and every request went unanswered for two days). For a part of the day without member
    lists (rosters=False): nothing at all came back (no board, city list, map cell or profile)."""
    if collection.server_lists or collection.rankings:
        return False
    if not rosters:
        scan = collection.worldscan or {}
        asked = bool(scan.get("read") or scan.get("errors") or collection.ranking_errors or collection.territory_errors
                     or collection.watch_requested)
        return asked and not (scan.get("read") or collection.territories or collection.watch_profiles)
    if not collection.alliances:
        return False
    return all(ac.roster is None and ac.error for ac in collection.alliances.values())


def run_collection(link: BaseLink, cfg: dict, opts: Options, sleep: Callable[[float], None] = time.sleep,
                   rng: Optional[random.Random] = None) -> Collection:
    """One paced pass over every configured alliance (or opts.only). Order: member lists of the
    alliances whose ID is known, each server's alliance list once, member lists of alliances found
    there by tag, then profiles (one shared budget) and leaderboards. Every request after the
    first waits a random gap. One alliance failing never stops the others."""
    collection = Collection(started_at=utc_now())
    rng = rng or random.Random()
    previous = opts.previous or {}
    collection.stored_profiles = stored_profiles(previous.values())
    for a in alliances(cfg, opts.only):
        ac = AllianceCollection(alliance=dict(a))
        if a.get("id"):
            ac.id_source = "config"
        else:
            prev = previous.get(a["key"]) or {}
            prev_id = (prev.get("alliance") or {}).get("id")
            if prev_id and (prev.get("validation") or {}).get("ok"):
                ac.alliance["id"], ac.id_source = prev_id, "previous run"
        collection.alliances[a["key"]] = ac

    sent = [False]

    def gap() -> None:
        if sent[0]:
            sleep(pause(cfg, rng))
        sent[0] = True

    def roster(ac: AllianceCollection) -> None:
        wait = opts.extended_wait_s if not sent[0] else 0.0
        gap()
        try:
            ac.roster = fetch_roster(link, cfg, ac.alliance, wait, sleep)
        except CollectError as exc:
            ac.error = str(exc)
            log.error("%s: %s", ac.alliance["tag"], exc)

    if not opts.rosters:
        _other_parts(link, cfg, collection, opts, gap, sleep, rng)
        collection.finished_at = utc_now()
        return collection

    for ac in collection.alliances.values():
        if ac.alliance.get("id"):
            roster(ac)

    unresolved = [ac for ac in collection.alliances.values() if not ac.alliance.get("id")]
    servers: List[int] = []
    for ac in collection.alliances.values():
        wanted = (cfg["member_count"].get("enabled") and ac.roster is not None) or ac in unresolved
        if wanted and ac.alliance["server"] not in servers:
            servers.append(ac.alliance["server"])
    for server in servers:
        gap()
        fetch_server_list(link, cfg, server, collection)

    known = [ac.alliance["id"] for ac in collection.alliances.values() if ac.alliance.get("id")]
    for ac in unresolved:
        resolve_by_tag(ac, collection.server_lists.get(ac.alliance["server"]), known)
        if ac.alliance.get("id"):
            known.append(ac.alliance["id"])
            roster(ac)

    for ac in collection.alliances.values():
        reply = collection.server_lists.get(ac.alliance["server"])
        if ac.roster is None or not cfg["member_count"].get("enabled"):
            continue
        if reply is None:
            ac.warnings.append(f"member count: the server {ac.alliance['server']} alliance list was not read")
            continue
        entry = find_alliance_entry(reply.data, ac.alliance["id"])
        if entry is None:
            ac.warnings.append(f"member count: {ac.alliance['tag']} was not in the server alliance list reply")
        else:
            ac.alliance_entry = entry

    if opts.profiles and cfg["profiles"].get("enabled"):
        groups = [(key, _member_uids(ac.roster)) for key, ac in collection.alliances.items() if ac.roster is not None]
        due = plan_profiles(groups, collection.stored_profiles, cfg["profiles"], utc_now(), opts.all_profiles)
        log.info("profiles: asking for %d of %d this run", len(due), sum(len(u) for _, u in groups))
        if due:
            gap()
        fetch_profiles(link, cfg, collection, due, sleep, rng)
    if opts.alliance_info and (cfg.get("alliance_info") or {}).get("enabled"):
        for ac in collection.alliances.values():
            if ac.roster is not None:
                gap()
                fetch_alliance_info(link, cfg, ac)
    if opts.alliance_tech and (cfg.get("alliance_tech") or {}).get("enabled"):
        fetch_alliance_tech(link, cfg, collection, opts, gap)
    if opts.rankings:
        fetch_rankings(link, cfg, collection, sleep, rng)
    if opts.territory and opts.alliance_info and cfg.get('territory', {}).get('enabled') and not collection.ranking_errors:
        fetch_territories(link, cfg, collection, gap)
    if opts.intel and not collection.ranking_errors:
        from .intel import fetch_intel
        fetch_intel(link, cfg, collection, gap, _request_and_wait)
    if opts.worldscan is not None and not collection.ranking_errors:
        from .worldscan import scan
        collection.worldscan = scan(link, cfg, opts.worldscan, gap, _request_and_wait)
    _profile_reads(link, cfg, collection, opts, gap)
    collection.finished_at = utc_now()
    return collection


def _profile_reads(link: BaseLink, cfg: dict, collection: Collection, opts: Options, gap: Callable[[], None]) -> None:
    """Applicants' (recruit.py) and watched players' (watch.py) profiles, public fields only."""
    if collection.ranking_errors:
        return
    from .recruit import read_profiles
    if opts.applicants:
        collection.applicant_profiles = read_profiles(link, cfg, opts.applicants, gap, _request_and_wait)
    if opts.watch:
        collection.watch_requested = len(opts.watch)
        collection.watch_profiles = read_profiles(link, cfg, opts.watch, gap, _request_and_wait, label="watchlist")


def _other_parts(link: BaseLink, cfg: dict, collection: Collection, opts: Options, gap: Callable[[], None],
                 sleep: Callable[[float], None], rng: random.Random) -> None:
    """A part of the day without member lists (parts.py): leaderboards and alliance cities, the map
    sweep, or the watchlist, whichever opts asks for. The alliance-power board is built from the
    server alliance list, so a run with leaderboards reads that list too (one request)."""
    if opts.rankings and any(b.get("from") == "server-alliance-list" for b in cfg.get("rankings") or []):
        for server in sorted({int(b["server"]) for b in cfg["rankings"] if b.get("from") == "server-alliance-list"}):
            gap()
            fetch_server_list(link, cfg, server, collection)
    if opts.rankings:
        fetch_rankings(link, cfg, collection, sleep, rng)
    if opts.territory and cfg.get('territory', {}).get('enabled') and not collection.ranking_errors:
        fetch_territories(link, cfg, collection, gap, rosters_read=False)
    if opts.worldscan is not None and not collection.ranking_errors:
        from .worldscan import scan
        collection.worldscan = scan(link, cfg, opts.worldscan, gap, _request_and_wait)
    _profile_reads(link, cfg, collection, opts, gap)

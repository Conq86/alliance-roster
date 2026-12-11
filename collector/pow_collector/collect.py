"""The collection run: ask the game for P0W's member list, the member count, member profiles and
any configured leaderboards, the same requests the game's own screens make."""

from __future__ import annotations

import logging
import random
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Callable, Dict, List, Optional

from .link import BaseLink, LinkError, Reply, ReplyTimeout
from .normalize import as_uid, find_alliance_entry, find_alliance_id, find_member_list
from .timeutil import parse_iso, utc_now

log = logging.getLogger("pow.collect")


class CollectError(RuntimeError):
    pass


@dataclass
class Collection:
    started_at: datetime
    finished_at: Optional[datetime] = None
    roster: Optional[Reply] = None
    alliance_entry: Optional[dict] = None
    profiles: Dict[str, Reply] = field(default_factory=dict)
    profiles_requested: int = 0
    rankings: Dict[str, Reply] = field(default_factory=dict)
    ranking_errors: Dict[str, str] = field(default_factory=dict)
    warnings: List[str] = field(default_factory=list)


@dataclass
class Options:
    profiles: bool = True
    rankings: bool = True
    extended_wait_s: float = 0.0  # extra time to keep retrying the roster while the game logs in
    all_profiles: bool = False  # refresh every member's profile this run (still paced), e.g. the first fill
    previous: Optional[dict] = None  # the last good snapshot, to see whose profile is due


def pause(cfg: dict, rng: random.Random) -> float:
    """A random gap between profile and leaderboard requests (pacing.gap_min_s to gap_max_s),
    so they are spread out rather than sent in a burst or on an even beat."""
    pacing = cfg["pacing"]
    return rng.uniform(float(pacing["gap_min_s"]), float(pacing["gap_max_s"]))


def profiles_due(uids: List[str], previous: Optional[dict], cfg: dict, now: datetime, everyone: bool) -> List[str]:
    """Which members' profiles to ask for this run. Members with no stored profile come first
    (new joiners), then the oldest stored profiles past refresh_after_hours. At most max_per_run,
    unless everyone is set. Profiles not asked for are carried forward from the last good run."""
    stored: Dict[str, datetime] = {}
    for member in (previous or {}).get("members") or []:
        try:
            when = parse_iso((member.get("profile") or {}).get("collectedAt") or "")
        except (TypeError, ValueError):
            continue
        if member.get("uid"):
            stored[member["uid"]] = when
    if everyone:
        return list(uids)
    refresh = timedelta(hours=float(cfg["refresh_after_hours"]))
    missing = [u for u in uids if u not in stored]
    stale = sorted((u for u in uids if u in stored and now - stored[u] >= refresh), key=lambda u: stored[u])
    return (missing + stale)[: int(cfg["max_per_run"])]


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


def fetch_roster(link: BaseLink, cfg: dict, opts: Options, sleep: Callable[[float], None] = time.sleep) -> Reply:
    rcfg = cfg["roster"]
    alliance_id = cfg["alliance"]["id"]
    spec = dict(rcfg["request"], args=[alliance_id])
    attempts = int(rcfg["attempts"])
    deadline = time.monotonic() + opts.extended_wait_s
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
                log.info("roster reply: %d member rows at %s", len(members), reply.received_at)
                return reply
        log.warning("roster attempt %d: %s", attempt, problem)
        if attempt >= attempts and time.monotonic() >= deadline:
            raise CollectError(f"could not get P0W's member list after {attempt} tries: {problem}")
        sleep(float(rcfg["retry_wait_s"]))


def fetch_alliance_entry(link: BaseLink, cfg: dict, collection: Collection) -> None:
    mcfg = cfg["member_count"]
    if not mcfg.get("enabled"):
        return
    alliance_id = cfg["alliance"]["id"]
    try:
        reply = _request_and_wait(link, dict(mcfg["request"]), None, None, float(mcfg["timeout_s"]))
    except LinkError as exc:
        collection.warnings.append(f"member count: {exc}")
        return
    entry = find_alliance_entry(reply.data, alliance_id)
    if entry is None:
        collection.warnings.append("member count: P0W was not in the server alliance list reply")
        return
    collection.alliance_entry = entry


def fetch_profiles(link: BaseLink, cfg: dict, collection: Collection, uids: List[str],
                   sleep: Callable[[float], None] = time.sleep, rng: Optional[random.Random] = None) -> None:
    pcfg = cfg["profiles"]
    reply_cmds = list(pcfg["reply_cmds"])
    rng = rng or random.Random()
    misses = 0
    for uid in uids:
        if misses >= int(pcfg["stop_after_misses"]):
            collection.warnings.append(
                f"profiles stopped after {misses} members in a row gave no reply; the rest wait for the next run")
            break
        collection.profiles_requested += 1
        for attempt in range(1, int(pcfg["attempts"]) + 1):
            spec = dict(pcfg["request"], args=[uid])
            try:
                reply = _request_and_wait(
                    link, spec, reply_cmds,
                    lambda r, uid=uid: isinstance(r.data, dict) and as_uid(r.data.get("uid")) == uid,
                    float(pcfg["timeout_s"]),
                )
                collection.profiles[uid] = reply
                break
            except ReplyTimeout:
                log.info("profile %s: no reply (try %d)", uid, attempt)
            except LinkError as exc:
                collection.warnings.append(f"profiles stopped: {exc}")
                return
            finally:
                sleep(pause(cfg, rng))
        misses = 0 if uid in collection.profiles else misses + 1
    missing = collection.profiles_requested - len(collection.profiles)
    if missing:
        collection.warnings.append(f"profiles: {missing} of {collection.profiles_requested} did not reply")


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
        spec = {k: board[k] for k in ("define", "cmd", "args") if k in board}
        sleep(pause(cfg, rng))
        try:
            reply = _request_and_wait(link, spec, board.get("reply_cmds"), None, float(board.get("timeout_s", 20)))
            if board["key"] == "server713-power":
                reply.data = public_power_board(reply.data, cfg["alliance"]["server"])
            collection.rankings[board["key"]] = reply
        except LinkError as exc:
            collection.ranking_errors[board["key"]] = str(exc)
            break  # No further leaderboard requests after a refusal or missing reply.


def run_collection(link: BaseLink, cfg: dict, opts: Options, sleep: Callable[[float], None] = time.sleep,
                   rng: Optional[random.Random] = None) -> Collection:
    collection = Collection(started_at=utc_now())
    rng = rng or random.Random()
    collection.roster = fetch_roster(link, cfg, opts, sleep)
    if cfg["member_count"].get("enabled"):
        sleep(pause(cfg, rng))
    fetch_alliance_entry(link, cfg, collection)
    if opts.profiles and cfg["profiles"].get("enabled"):
        members, _ = find_member_list(collection.roster.data)
        uids = []
        for member in members or []:
            uid = as_uid(member.get("uid"))
            if uid and uid not in uids:
                uids.append(uid)
        due = profiles_due(uids, opts.previous, cfg["profiles"], utc_now(), opts.all_profiles)
        log.info("profiles: asking for %d of %d this run", len(due), len(uids))
        if due:
            sleep(pause(cfg, rng))
        fetch_profiles(link, cfg, collection, due, sleep, rng)
    if opts.rankings:
        fetch_rankings(link, cfg, collection, sleep, rng)
    collection.finished_at = utc_now()
    return collection

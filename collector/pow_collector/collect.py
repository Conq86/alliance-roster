"""The collection run: ask the game for P0W's member list, the member count, member profiles and
any configured leaderboards, the same requests the game's own screens make."""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Callable, Dict, List, Optional

from .link import BaseLink, LinkError, Reply, ReplyTimeout
from .normalize import as_uid, find_alliance_entry, find_alliance_id, find_member_list
from .timeutil import utc_now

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
                   sleep: Callable[[float], None] = time.sleep) -> None:
    pcfg = cfg["profiles"]
    reply_cmds = list(pcfg["reply_cmds"])
    interval = float(pcfg["interval_s"])
    for uid in uids:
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
                sleep(interval)
    missing = collection.profiles_requested - len(collection.profiles)
    if missing:
        collection.warnings.append(f"profiles: {missing} of {collection.profiles_requested} did not reply")


def fetch_rankings(link: BaseLink, cfg: dict, collection: Collection, sleep: Callable[[float], None] = time.sleep) -> None:
    for board in cfg.get("rankings") or []:
        spec = {k: board[k] for k in ("define", "cmd", "args") if k in board}
        try:
            reply = _request_and_wait(link, spec, board.get("reply_cmds"), None, float(board.get("timeout_s", 20)))
            collection.rankings[board["key"]] = reply
        except LinkError as exc:
            collection.ranking_errors[board["key"]] = str(exc)
        sleep(float(board.get("interval_s", 2)))


def run_collection(link: BaseLink, cfg: dict, opts: Options, sleep: Callable[[float], None] = time.sleep) -> Collection:
    collection = Collection(started_at=utc_now())
    collection.roster = fetch_roster(link, cfg, opts, sleep)
    fetch_alliance_entry(link, cfg, collection)
    if opts.profiles and cfg["profiles"].get("enabled"):
        members, _ = find_member_list(collection.roster.data)
        uids = []
        for member in members or []:
            uid = as_uid(member.get("uid"))
            if uid and uid not in uids:
                uids.append(uid)
        fetch_profiles(link, cfg, collection, uids, sleep)
    if opts.rankings:
        fetch_rankings(link, cfg, collection, sleep)
    collection.finished_at = utc_now()
    return collection

"""State intel: the member lists of the other big alliances on our own server (713 only), for the
site's State 713 page (search any player there, see who is in a rival alliance, export the list).

Each alliance costs one `al.rank [allianceId]` request, the same read the roster uses for P0W, made with
the same random gaps between requests. The alliances come from the server alliance list the run already
reads, so finding them costs nothing extra. Off by default (`intel.enabled` in config.json), and read at
most once per `intel.every_hours`, so it never slows the daily roster read much. No profiles of other
alliances' players are read, no other server is read, and nothing private is kept.
"""

from __future__ import annotations

import logging
from typing import Any, Callable, Dict, List, Optional

from .alliance_reads import _alliance_rows
from .link import BaseLink, LinkError
from .normalize import as_int, find_alliance_id, find_member_list, normalize_member
from .timeutil import iso, utc_now

log = logging.getLogger(__name__)

KEEP = ("uid", "name", "allianceRank", "power", "kills", "hq", "homeServer", "joinedAt")


def targets(collection: Any, cfg: dict) -> List[Dict[str, Any]]:
    """The alliances to read: the top `top_alliances` on the server alliance list by rank, leaving out
    the alliances this collector already reads in full (P0W, P0WX)."""
    icfg = cfg.get("intel") or {}
    server = int(icfg.get("server", 713))
    reply = collection.server_lists.get(server)
    if reply is None:
        return []
    rows = _alliance_rows(reply.data) or []
    ours = {ac.alliance.get("id") for ac in collection.alliances.values() if ac.alliance.get("id")}
    out = []
    for row in sorted(rows, key=lambda r: as_int(r.get("rank")) or 10 ** 6):
        if row["uid"] in ours or as_int(row.get("rank")) is None:
            continue
        sid = row.get("serverId")
        if sid is not None and as_int(sid) != server:
            continue
        out.append({"id": row["uid"], "tag": row.get("abbr") or "", "name": row.get("alliancename") or "",
                    "rank": as_int(row.get("rank")), "power": as_int(row.get("fightpower")), "memberCount": as_int(row.get("curMember"))})
        if len(out) >= int(icfg.get("top_alliances", 15)):
            break
    return out


def due(cfg: dict, previous: Optional[dict], now=None) -> bool:
    """Whether intel is switched on and the last good read is older than `every_hours`."""
    icfg = cfg.get("intel") or {}
    if not icfg.get("enabled"):
        return False
    at = (previous or {}).get("collectedAt")
    if not at:
        return True
    from .timeutil import parse_iso
    try:
        age = ((now or utc_now()) - parse_iso(at)).total_seconds() / 3600
    except (TypeError, ValueError):
        return True
    return age >= float(icfg.get("every_hours", 20))


def fetch_intel(link: BaseLink, cfg: dict, collection: Any, gap: Callable[[], None], request) -> None:
    """One paced member-list read per target alliance. A failed read is noted and the rest go on; two
    failures in a row stop the reads for this run, in case the server has stopped answering."""
    icfg = cfg.get("intel") or {}
    misses = 0
    for t in targets(collection, cfg):
        gap()
        spec = dict(cfg["roster"]["request"], args=[t["id"]])
        try:
            reply = request(link, spec, None, None, float(icfg.get("timeout_s", 20)))
        except LinkError as exc:
            collection.intel_errors[t["id"]] = str(exc)
            misses += 1
        else:
            members, _ = find_member_list(reply.data)
            if reply.error or find_alliance_id(reply.data) != t["id"] or members is None:
                collection.intel_errors[t["id"]] = "the reply was not this alliance's member list"
                misses += 1
            else:
                collection.intel[t["id"]] = (t, members, reply.received_at)
                misses = 0
        if misses >= 2:
            log.warning("intel: two reads in a row failed, so the rest wait for the next run")
            break


def build_intel(collection: Any, cfg: dict) -> Optional[Dict[str, Any]]:
    """The saved document, or None when nothing was read. Members keep public fields only."""
    if not collection.intel:
        return None
    icfg = cfg.get("intel") or {}
    server = int(icfg.get("server", 713))
    limit = int(cfg["roster"].get("max_members", 150))
    alliances = []
    for t, members, received_at in collection.intel.values():
        seen, rows = set(), []
        for raw in members[:limit]:
            if not isinstance(raw, dict):
                continue
            m = normalize_member(raw, server)
            if not m["uid"] or m["uid"] in seen:
                continue
            seen.add(m["uid"])
            rows.append({k: m.get(k) for k in KEEP})
        rows.sort(key=lambda m: -(m.get("power") or 0))
        alliances.append(dict(t, readAt=iso(received_at), members=rows))
    alliances.sort(key=lambda a: a.get("rank") or 10 ** 6)
    return {"schema": 1, "server": server, "collectedAt": iso(collection.finished_at or utc_now()),
            "alliances": alliances, "errors": dict(collection.intel_errors),
            "validation": {"ok": all(a["members"] for a in alliances)}}

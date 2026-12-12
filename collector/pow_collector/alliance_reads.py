"""Alliance-level reads beyond the member list: alliance info (get.al.info), alliance tech
(science.data.refresh) and alliance leaderboards. Pure functions: they shape and check replies the
collection run already has. The requests themselves are sent from collect.py, paced like the rest.

Alliance tech is special. The game's request has no alliance argument: it always answers for the
logged-in account's own alliance, and the reply carries no alliance ID. So tech is only ever saved
for an alliance when the observer account was a member of it right before and right after the
request (read from the client, no request). On 2026-12-12 the observer account is in another
alliance on server 864, so P0W's and P0WX's tech can't be read and nothing is saved for them."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any, Dict, Iterable, List, Optional, Tuple

from .normalize import as_int, as_uid
from .timeutil import epoch_to_iso, iso, parse_iso

HEX_ID = re.compile(r"^[0-9a-f]{32}$")
TECH_TABS = {1: "Develop", 2: "Combat", 3: "Dominator"}


def _check(name: str, ok: bool, detail: str, blocking: bool = True) -> Dict[str, Any]:
    return {"name": name, "ok": bool(ok), "blocking": blocking, "detail": detail}


def _verdict(checks: List[Dict[str, Any]]) -> Dict[str, Any]:
    return {"ok": all(c["ok"] for c in checks if c["blocking"]), "checks": checks}


def _ref(alliance: Dict[str, Any]) -> Dict[str, Any]:
    return {k: alliance.get(k) for k in ("key", "label", "tag", "id", "server")}


# Alliance info ---------------------------------------------------------------------------------

def build_info(data: Any, alliance: Dict[str, Any], received_at: datetime) -> Dict[str, Any]:
    """data/<dir>/info.json from a get.al.info reply. Numbers only plus the leader; the in-game
    intro and announcement text are left out on purpose (diplomacy notes live there)."""
    d = data if isinstance(data, dict) else {}
    members, max_members = as_int(d.get("curMember")), as_int(d.get("maxMember"))
    info = {
        "tag": d.get("abbr"),
        "name": d.get("name"),
        "power": as_int(d.get("fightPower")),
        "members": members,
        "maxMembers": max_members,
        "leader": {"uid": as_uid(d.get("leaderUid")), "name": d.get("leaderName")},
        "giftLevel": as_int(d.get("giftLevel")),
        "giftExp": as_int(d.get("giftExp")),
        "giftMaxExp": as_int(d.get("giftMaxExp")),
        "powerRequirement": as_int(d.get("powerRestrictionN")),
        "hqRequirement": as_int(d.get("castleRestrictionN")),
        "createServer": as_int(d.get("createServer")),
        "createdAt": epoch_to_iso(d.get("createTime")),
    }
    checks = [
        _check("alliance_id", str(d.get("uid") or "") == alliance["id"],
               f"reply alliance ID {d.get('uid')!r}, expected {alliance['id']}"),
        _check("error_code", not d.get("errorCode"), f"errorCode {d.get('errorCode')!r}"),
        _check("power", isinstance(info["power"], int) and info["power"] >= 0, f"power {info['power']!r}"),
        _check("members", isinstance(members, int) and isinstance(max_members, int) and 0 <= members <= max_members <= 150,
               f"{members!r} of {max_members!r} members"),
        _check("tag", info["tag"] == alliance["tag"], f"tag {info['tag']!r}, configured {alliance['tag']}", blocking=False),
    ]
    return {"schema": 1, "alliance": _ref(alliance), "collectedAt": iso(received_at),
            "source": {"request": "get.al.info", "args": [alliance["id"]]}, "info": info,
            "validation": _verdict(checks)}


# Alliance tech ---------------------------------------------------------------------------------

def _level_values(info: Any) -> Dict[int, str]:
    """'1;+2%|2;+4%' -> {1: '+2%', 2: '+4%'}."""
    out: Dict[int, str] = {}
    for part in str(info or "").split("|"):
        level, _, value = part.partition(";")
        lv = as_int(level)
        if lv is not None and value:
            out[lv] = value
    return out


def _position(text: Any) -> Optional[List[int]]:
    parts = [as_int(p) for p in str(text or "").split(";")]
    return parts if len(parts) == 2 and all(isinstance(p, int) for p in parts) else None  # type: ignore[return-value]


def tech_catalog(rows: Iterable[dict]) -> Dict[int, Dict[str, Any]]:
    """The client's alliance tech table by node ID."""
    out: Dict[int, Dict[str, Any]] = {}
    for row in rows or []:
        node = as_int(row.get("id"))
        if node is None:
            continue
        out[node] = {
            "name": row.get("nameText"),
            "effect": row.get("effectText"),
            "tab": TECH_TABS.get(as_int(row.get("tab")) or 0, str(row.get("tab"))),
            "position": _position(row.get("position")),
            "maxLevel": as_int(row.get("max_lv")),
            "values": _level_values(row.get("info")),
        }
    return out


def tech_rows(data: Any) -> Optional[List[dict]]:
    rows = data.get("allianceScience") if isinstance(data, dict) else None
    return rows if isinstance(rows, list) else None


def build_tech(data: Any, catalog: Dict[int, Dict[str, Any]], alliance: Dict[str, Any], received_at: datetime,
               membership: Dict[str, str]) -> Dict[str, Any]:
    """data/alliance-tech-<key>.json from a science.data.refresh reply and the client's tech table.
    membership: the account's own alliance ID read right before and right after the request."""
    rows = tech_rows(data) or []
    nodes: List[Dict[str, Any]] = []
    bad: List[str] = []
    seen: Dict[int, int] = {}
    for raw in rows:
        node = as_int(raw.get("scienceId")) if isinstance(raw, dict) else None
        level = as_int(raw.get("level", raw.get("curLevel"))) if isinstance(raw, dict) else None
        meta = catalog.get(node) if node is not None else None
        if node is None or meta is None:
            bad.append(f"unknown node {raw.get('scienceId') if isinstance(raw, dict) else raw!r}")
            continue
        seen[node] = seen.get(node, 0) + 1
        top = meta["maxLevel"]
        if not isinstance(level, int) or not isinstance(top, int) or not 0 <= level <= top:
            bad.append(f"node {node} level {level!r} outside 0..{top!r}")
        values = meta["values"]
        nodes.append({
            "id": node, "name": meta["name"], "tab": meta["tab"], "position": meta["position"],
            "level": level, "maxLevel": top, "effect": meta["effect"],
            "value": values.get(level) if isinstance(level, int) and level > 0 else None,
            "maxValue": values.get(top) if isinstance(top, int) else None,
            "effectId": as_int(raw.get("para1")), "gameValue": raw.get("para2"),
        })
    nodes.sort(key=lambda n: (list(TECH_TABS.values()).index(n["tab"]) if n["tab"] in TECH_TABS.values() else 9,
                              n["position"] or [99, 99], n["id"]))
    repeated = [str(n) for n, c in seen.items() if c > 1]
    missing = sorted(set(catalog) - set(seen))
    before, after = membership.get("before"), membership.get("after")
    checks = [
        _check("member_of_alliance", before == alliance["id"] and after == alliance["id"],
               f"observer account's alliance before {before!r} and after {after!r}, expected {alliance['id']}"),
        _check("error_code", not (isinstance(data, dict) and data.get("errorCode")),
               f"errorCode {data.get('errorCode') if isinstance(data, dict) else None!r}"),
        _check("nodes_present", bool(rows), f"{len(rows)} nodes in the reply"),
        _check("known_nodes_and_levels", not bad, "; ".join(bad[:5]) or "every node is in the game's table and within its max level"),
        _check("unique_nodes", not repeated, f"repeated: {', '.join(repeated)}" if repeated else "no repeated nodes"),
        _check("all_nodes", not missing, f"missing: {', '.join(map(str, missing[:10]))}" if missing else
               f"all {len(catalog)} nodes of the game's table"),
    ]
    return {"schema": 1, "alliance": _ref(alliance), "collectedAt": iso(received_at),
            "source": {"request": "science.data.refresh", "args": [],
                       "scope": "the observer account's own alliance; the reply has no alliance ID",
                       "catalog": "alScienceTab in the game client"},
            "nodes": nodes, "validation": _verdict(checks)}


def tech_due(previous: Optional[Dict[str, Any]], now: datetime) -> bool:
    """At most one read per UTC day: due when there is no good file from today."""
    if not previous or not (previous.get("validation") or {}).get("ok"):
        return True
    try:
        return parse_iso(previous.get("collectedAt") or "").date() != now.date()
    except (TypeError, ValueError):
        return True


# Alliance leaderboards -------------------------------------------------------------------------

def _alliance_rows(data: Any, depth: int = 0) -> Optional[List[dict]]:
    """The first list of alliance rows (dicts with a 32-character uid and a tag) in a reply."""
    if depth > 6:
        return None
    if isinstance(data, list):
        if data and all(isinstance(r, dict) and HEX_ID.match(str(r.get("uid", ""))) and "abbr" in r for r in data):
            return data
        children: Iterable[Any] = data
    elif isinstance(data, dict):
        children = data.values()
    else:
        return None
    for child in children:
        found = _alliance_rows(child, depth + 1)
        if found is not None:
            return found
    return None


def public_alliance_board(data: Any, server: int, value_key: str, limit: int = 200) -> Dict[str, Any]:
    """A server's alliance leaderboard (power from alliance.rank.limit, kills from kill.al.rank),
    checked and reduced to public fields. Raises ValueError if anything doesn't hold."""
    rows = _alliance_rows(data)
    if not rows or len(rows) > limit:
        raise ValueError("alliance leaderboard has no bounded alliance rows")
    ids, out = set(), []
    for row in rows:
        value, rank = as_int(row.get(value_key)), as_int(row.get("rank"))
        sid = row.get("serverId")
        if (row["uid"] in ids or not isinstance(value, int) or value < 0 or not isinstance(rank, int) or rank < 1
                or (sid is not None and as_int(sid) != server)):
            raise ValueError("alliance leaderboard row validation failed")
        ids.add(row["uid"])
        out.append({"uid": row["uid"], "abbr": row.get("abbr"), "name": row.get("alliancename"), "rank": rank,
                    value_key: value, "members": as_int(row.get("curMember")), "leader": row.get("leader")})
    out.sort(key=lambda r: r["rank"])
    return {"server": server, "value": value_key, "coverage": f"top-{len(out)}", "alliances": out}

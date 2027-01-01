"""Every player seen on our state, by player ID: the name history, alliance and last spot behind the site's
Player tracker page (data/intel/players<server>.json).

Built from files the runs already save, with no game request of its own: the map sweep (worldscan.py:
each HQ's spot, name, alliance tag, HQ level), both alliances' member lists and their name-change log
(membership.json), the state leaderboards (name, tag, power) and the watchlist profiles (watch.py). A
player is keyed by the game's player ID, which never changes, so a new name adds to their name list
instead of losing them. Rebuilt after every part of the day that saved one of those files.

A spot is where the last sweep saw the player's HQ, with when. `onMap` is false when the newest map no
longer has their HQ: they moved and the sweep hasn't passed their new spot yet, or they are visiting
another state. `prevSpot` is where they were before their last move.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional

from .config import repo_path
import json
import os
import tempfile

from .store import read_json
from .timeutil import iso, parse_iso, utc_now

KEEP_DAYS = 120          # a player not seen for this long is dropped, unless watched
CITY = 6                 # map record kind of a player building (only HQs are kept, worldscan.buildings)


def path(cfg: dict, server: int = 713) -> Path:
    return repo_path(cfg, "data_dir") / "intel" / f"players{server}.json"


def sightings(server: int, map_doc: Optional[dict], rosters: Iterable[Optional[dict]], membership: Iterable[Optional[dict]],
              boards: Optional[dict], watch_doc: Optional[dict]) -> List[dict]:
    """Every (player ID, time, fields) seen in the saved files, oldest first."""
    out: List[dict] = []
    for pid, t in ((map_doc or {}).get("tiles") or {}).items():
        # An HQ record always carries its name; a nameless kind 6 tile in a map saved before the HQ filter
        # (schema 1) is one of the player's other buildings, so it is no spot of theirs.
        if t.get("kind") == CITY and t.get("uid") and t.get("at") and t.get("name"):
            out.append({"uid": str(t["uid"]), "at": t["at"], "name": t.get("name"), "tag": t.get("tag") or "",
                        "allianceId": t.get("allianceId"), "hq": t.get("level"), "spot": {"x": t["x"], "y": t["y"], "at": t["at"]},
                        "source": "map"})
    for doc in rosters:
        if not doc or not doc.get("collectedAt"):
            continue
        a = doc.get("alliance") or {}
        if int(a.get("server") or server) != server:
            continue
        for m in doc.get("members") or []:
            if m.get("uid"):
                out.append({"uid": str(m["uid"]), "at": doc["collectedAt"], "name": m.get("name"), "tag": a.get("tag") or "",
                            "allianceId": a.get("id"), "hq": m.get("hq"), "power": m.get("power"), "source": "roster"})
    for doc in membership:
        for e in (doc or {}).get("events") or []:
            if e.get("type") == "renamed" and e.get("uid") and e.get("after") and e.get("at"):
                out.append({"uid": str(e["uid"]), "at": e["after"], "name": e.get("from"), "source": "roster", "nameOnly": True})
                out.append({"uid": str(e["uid"]), "at": e["at"], "name": e.get("to"), "source": "roster", "nameOnly": True})
    for key, b in ((boards or {}).get("boards") or {}).items():
        data = b.get("data") if isinstance(b, dict) else None
        rows = data.get("serverRanking") if isinstance(data, dict) else None
        if not rows or not b.get("receivedAt"):
            continue
        for r in rows:
            if not isinstance(r, dict) or not r.get("uid") or int(r.get("serverId") or server) != server:
                continue
            s = {"uid": str(r["uid"]), "at": b["receivedAt"], "name": r.get("name"), "tag": r.get("abbr") or "", "source": "board"}
            if key.endswith("-power") and "power" in r:
                s["power"] = r["power"]
            if key.endswith("-hq") and "level" in r:
                s["hq"] = r["level"]
            out.append(s)
    for uid, p in ((watch_doc or {}).get("players") or {}).items():
        if p.get("readAt"):
            out.append({"uid": str(uid), "at": p["readAt"], "name": p.get("name"), "tag": p.get("allianceTag") or "",
                        "allianceId": p.get("allianceId") or None, "hq": p.get("hq"), "power": p.get("power"), "source": "profile"})
    out.sort(key=lambda s: s["at"])
    return out


def _history(entries: List[dict], field: str, value: Any, at: str) -> None:
    """Add to a [{<field>, first, last}] history: extend the last entry, or start a new one on a change."""
    if value in (None, ""):
        return
    if entries and entries[-1][field] == value:
        entries[-1]["last"] = max(entries[-1]["last"], at)
        entries[-1]["first"] = min(entries[-1]["first"], at)
        return
    for e in entries:
        if e[field] == value and e["first"] <= at <= e["last"]:
            return
    entries.append({field: value, "first": at, "last": at})
    entries.sort(key=lambda e: e["first"])


def build(previous: Optional[dict], seen: List[dict], server: int, map_doc: Optional[dict], watched: Iterable[str] = (),
          now=None) -> dict:
    now = now or utc_now()
    players: Dict[str, dict] = {uid: dict(p, names=[dict(n) for n in p.get("names") or []], tags=[dict(t) for t in p.get("tags") or []])
                                for uid, p in ((previous or {}).get("players") or {}).items()}
    for s in seen:
        p = players.setdefault(s["uid"], {"names": [], "tags": []})
        at = s["at"]
        _history(p["names"], "name", s.get("name"), at)
        if s.get("name") and at >= p.get("nameAt", ""):
            p["name"], p["nameAt"] = s["name"], at
        if at >= p.get("seen", ""):
            p["seen"] = at
        if s.get("nameOnly"):
            continue
        if "tag" in s:
            _history(p["tags"], "tag", s.get("tag") or "none", at)
        if "tag" in s and at >= p.get("tagAt", ""):
            p["tag"], p["tagAt"] = s.get("tag") or "", at
            if s.get("allianceId") is not None or s["source"] in ("map", "profile"):
                p["allianceId"] = s.get("allianceId")
        if s.get("hq") is not None and at >= p.get("hqAt", ""):
            p["hq"], p["hqAt"] = s["hq"], at
        if s.get("power") is not None and at >= p.get("powerAt", ""):
            p["power"], p["powerAt"] = s["power"], at
        spot = s.get("spot")
        if spot and at >= (p.get("spot") or {}).get("at", ""):
            old = p.get("spot")
            if old and (old["x"], old["y"]) != (spot["x"], spot["y"]):
                p["prevSpot"] = old
            p["spot"] = dict(spot)
    on_map = {str(t["uid"]) for t in ((map_doc or {}).get("tiles") or {}).values() if t.get("kind") == CITY and t.get("uid")}
    keep, cutoff = set(watched), now.timestamp() - KEEP_DAYS * 86400
    out = {}
    for uid, p in players.items():
        try:
            fresh = parse_iso(p.get("seen") or "").timestamp() >= cutoff
        except (TypeError, ValueError):
            fresh = False
        if not fresh and uid not in keep:
            continue
        if p.get("spot") is not None:
            p["onMap"] = uid in on_map
        p["names"], p["tags"] = p["names"][-20:], p["tags"][-20:]
        out[uid] = p
    return {"schema": 1, "server": server, "collectedAt": iso(now), "players": dict(sorted(out.items()))}


def dumps(doc: dict) -> str:
    """One player to a line: the file stays small for phones, and a day's git change is only the
    lines of the players who changed."""
    head = {k: v for k, v in doc.items() if k != "players"}
    lines = [json.dumps(uid, ensure_ascii=False) + ":" + json.dumps(p, ensure_ascii=False, separators=(",", ":"))
             for uid, p in doc["players"].items()]
    return (json.dumps(head, ensure_ascii=False)[:-1] + ',"players":{\n' + ",\n".join(lines) + "\n}}\n")


def save(cfg: dict, doc: dict, server: int = 713) -> List[Path]:
    p = path(cfg, server)
    old = read_json(p)
    if old and old.get("players") == doc.get("players"):
        return []
    p.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=p.name + ".", suffix=".tmp", dir=str(p.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(dumps(doc))
        os.replace(tmp, p)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise
    return [p]

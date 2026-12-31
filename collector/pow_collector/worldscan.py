"""Map scan of our own server (713 only): where every city sits, whose alliance it is, and, once the
field is known, when its shield ends. For the site's State 713 map and shield timers.

Each read is one `world.get.new` for a point, the request the game itself sends when the map is moved
there (recorded Dec 31 2026: x, y, 0, view level, state, 0, "", 0, 600). Its reply lists the map objects
near that point as packed protobuf records (protowire.py), which pow.lua keeps whole for this reply.

Pacing: the same random 4 to 12 second gaps as every other read, and at most `max_requests` reads a
run. The map is swept in rows of cells; each run carries on where the last stopped (`cursor` in the
saved document), so the whole map is refreshed over many runs instead of in one long burst. Cells in
the `focus` areas (the capital zone by default) are read first in every run, so where the fighting is
stays fresh while the rest of the map is swept slowly. Off by default (`worldscan.enabled`).

What a record's fields mean is set in config (`worldscan.fields`, field paths such as "2" or "3.14"),
from comparing records with the map (explore/warroom/map-bytes/NOTES.md on explore/warroom-capture,
Dec 31 2026: kind 2, and for a city (kind 6) uid 3.1, HQ level 3.4, alliance 3.7, shield end 3.11, name
3.14, tag 3.15; for a turret (kind 11) protection end 101.2). A field not set is not published.
`kinds` keeps only those record kinds (cities and turrets), so resource and monster tiles are left out.
"""

from __future__ import annotations

import logging
from typing import Any, Callable, Dict, List, Optional, Tuple

from . import protowire as pw
from .link import BaseLink, LinkError
from .timeutil import iso, parse_iso, utc_now

log = logging.getLogger(__name__)

REQUEST = "world.get.new"
NAMES = ("name", "tag", "allianceId", "uid", "level", "kind", "shieldEnd", "protectEnd", "power")
TIMES = ("shieldEnd", "protectEnd")


def settings(cfg: dict) -> dict:
    w = dict(cfg.get("worldscan") or {})
    w.setdefault("server", 713)
    w.setdefault("area", {"x0": 0, "y0": 0, "x1": 999, "y1": 999})
    w.setdefault("step", 24)
    w.setdefault("view_level", 0)
    w.setdefault("max_requests", 30)
    w.setdefault("timeout_s", 20)
    w.setdefault("fields", {})
    w.setdefault("kinds", [])
    w.setdefault("focus", [{"x0": 465, "y0": 465, "x1": 535, "y1": 535}])
    return w


def cells(w: dict, area: Optional[dict] = None) -> List[Tuple[int, int]]:
    """Centres of the scan cells, row by row across the area."""
    a, step = area or w["area"], max(4, int(w["step"]))
    half = step // 2
    out = []
    for y in range(int(a["y0"]) + half, int(a["y1"]) + half + 1, step):
        for x in range(int(a["x0"]) + half, int(a["x1"]) + half + 1, step):
            out.append((min(x, int(a["x1"])), min(y, int(a["y1"]))))
    return out


def due(cfg: dict) -> bool:
    return bool((cfg.get("worldscan") or {}).get("enabled"))


def spec(w: dict, x: int, y: int) -> dict:
    return {"cmd": REQUEST, "args": [x, y, 0, int(w["view_level"]), int(w["server"]), 0, "", 0, 600], "bytes": True}


def pick(tree: Any, path: str) -> Any:
    """The first value at a field path ("10", "4.2") of a decoded record, or None."""
    node = tree
    for part in str(path).split("."):
        if not isinstance(node, dict):
            return None
        vals = node.get(int(part)) if int(part) in node else node.get(part)
        if not vals:
            return None
        node = vals[0]
    return node


def epoch_iso(v: Any) -> Optional[str]:
    """A time field as ISO text: seconds or milliseconds since 1970, or None if it isn't one."""
    if not isinstance(v, int) or v <= 0:
        return None
    s = v / 1000 if v > 10 ** 11 else v
    if not 1.5e9 < s < 4e9:
        return None
    from datetime import datetime, timezone
    return iso(datetime.fromtimestamp(s, tz=timezone.utc))


def tile(point_id: int, rec: Any, fields: Dict[str, str], at, kinds=()) -> Optional[dict]:
    """One map record as a tile, or None when it doesn't parse or is a kind not kept (`kinds`, e.g. 6 for
    cities; empty keeps every kind)."""
    try:
        tree = pw.decode(pw.raw(rec))
    except pw.WireError:
        return None
    if kinds and fields.get("kind") and pick(tree, fields["kind"]) not in kinds:
        return None
    x, y = pw.point_xy(point_id)
    t: Dict[str, Any] = {"x": x, "y": y, "at": iso(at)}
    for name in NAMES:
        path = fields.get(name)
        if not path:
            continue
        v = pick(tree, path)
        if name in TIMES:
            v = epoch_iso(v)
        elif isinstance(v, bytes) or isinstance(v, dict):
            v = None
        if v is not None:
            t[name] = v
    return t


def tiles_of(reply_data: Any, fields: Dict[str, str], at, kinds=()) -> Dict[str, dict]:
    data = reply_data if isinstance(reply_data, dict) else {}
    out = {}
    for pid, rec in zip(data.get("pointsIds") or [], data.get("points") or []):
        try:
            t = tile(int(pid), rec, fields, at, kinds)
        except (TypeError, ValueError):
            t = None
        if t:
            out[str(int(pid))] = t
    return out


def scan(link: BaseLink, cfg: dict, previous: Optional[dict], gap: Callable[[], None], request) -> dict:
    """Read the next cells after the saved cursor. Returns {tiles, read, cursor, errors, extent}: the
    tiles seen, the cells read (centre and whether the reply came), where the next run starts, and the
    widest distance from a cell centre at which a tile came back (to check `step` is not too wide)."""
    w = settings(cfg)
    plan = cells(w)
    start = int((previous or {}).get("cursor") or 0) % max(1, len(plan))
    focus: List[Tuple[int, int]] = []
    for area in w["focus"] or []:
        focus += [c for c in cells(w, area) if c not in focus]
    budget = int(w["max_requests"])
    order = [(None, c) for c in focus[:budget]]
    order += [(i % len(plan), plan[i % len(plan)]) for i in range(start, start + min(budget - len(order), len(plan)))]
    tiles: Dict[str, dict] = {}
    read, errors, extent, misses, swept = [], {}, 0, 0, 0
    cursor = start
    for i, (x, y) in order:
        gap()
        try:
            reply = request(link, spec(w, x, y), None, None, float(w["timeout_s"]))
        except LinkError as exc:
            errors[f"{x},{y}"] = str(exc)
            misses += 1
            if misses >= 2:
                log.warning("worldscan: two reads in a row failed, so the rest wait for the next run")
                return {"tiles": tiles, "read": read, "cursor": cursor, "errors": errors, "extent": extent}
            continue
        misses = 0
        if i is not None:
            cursor = (i + 1) % len(plan)
        got = tiles_of(reply.data, w["fields"], reply.received_at, w["kinds"])
        for t in got.values():
            extent = max(extent, abs(t["x"] - x), abs(t["y"] - y))
        tiles.update(got)
        read.append({"x": x, "y": y, "tiles": len(got)})
    return {"tiles": tiles, "read": read, "cursor": cursor, "errors": errors, "extent": extent}


def merge(previous: Optional[dict], result: dict, cfg: dict, now=None) -> dict:
    """The new saved document. Tiles seen now replace the old ones; an old tile inside a cell that was
    read again and no longer came back is dropped (the city moved or went), but only when the replies
    reached at least the cell's edge, so a too-wide `step` never drops tiles that were never re-read."""
    w = settings(cfg)
    half = max(4, int(w["step"])) // 2
    tiles = dict((previous or {}).get("tiles") or {})
    if result["extent"] >= half:
        for c in result["read"]:
            for pid in [p for p, t in tiles.items() if abs(t["x"] - c["x"]) <= half and abs(t["y"] - c["y"]) <= half]:
                if pid not in result["tiles"]:
                    del tiles[pid]
    tiles.update(result["tiles"])
    return {"schema": 1, "server": int(w["server"]), "collectedAt": iso(now or utc_now()), "cursor": result["cursor"],
            "cells": len(cells(w)), "step": int(w["step"]), "fieldsKnown": sorted(k for k in NAMES if w["fields"].get(k)),
            "tiles": dict(sorted(tiles.items(), key=lambda kv: int(kv[0])))}


def shields(doc: dict, now=None) -> List[dict]:
    """Tiles whose shield end is still ahead, soonest first."""
    now = now or utc_now()
    out = []
    for pid, t in (doc.get("tiles") or {}).items():
        end = t.get("shieldEnd")
        if end and parse_iso(end) > now:
            out.append(dict(t, pointId=int(pid)))
    return sorted(out, key=lambda t: t["shieldEnd"])

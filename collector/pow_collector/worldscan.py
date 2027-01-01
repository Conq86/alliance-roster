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

Daily sweep (Jan 1 2027, C:/POW713/explore/player-location-2027-01-01.md): the request's 8th argument is
the game's portrait flag and the 4th its zoom level. At zoom 2 with the flag on, one reply holds every
player HQ in a box about 71 tiles wide and 141 tall, so a grid of 70 by 140 (`step_x`, `step_y`) reads the
whole 1000 x 1000 state in 120 reads. Kind 6 is any player building; only building 400000 (field 3.3) is
an HQ, so `buildings` keeps just those ({"6": [400000]}) and a player shows in one place only. The
capital zone (`focus`) can keep its own zoom and grid (zoom 0 shows the turrets) and, with
`focus_every_hours`, is read once a day instead of every run. Both zooms return the turrets (Jan 1 2027:
4 at zoom 0 in the capital zone, 22 at zoom 2 across the state).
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
    w.setdefault("portrait", 0)
    w.setdefault("step_x", w["step"])
    w.setdefault("step_y", w["step"])
    w.setdefault("buildings", {})
    w.setdefault("focus_every_hours", 0)
    return w


def _reach(v) -> Optional[int]:
    try:
        return int(v) if v is not None else None
    except (TypeError, ValueError):
        return None


def sweep_mode(w: dict) -> dict:
    """How the sweep reads: zoom level, portrait flag, grid, and how far one reply reaches from its centre
    (`reach_x`, `reach_y`: the client's own view box for that zoom, ViewLevelRange, halved)."""
    return {"key": "sweep", "view_level": int(w["view_level"]), "portrait": int(w["portrait"]),
            "step_x": max(4, int(w["step_x"])), "step_y": max(4, int(w["step_y"])),
            "reach_x": _reach(w.get("reach_x")), "reach_y": _reach(w.get("reach_y"))}


def focus_mode(w: dict, area: dict) -> dict:
    """A focus area's own zoom and grid, where it sets them; otherwise the sweep's."""
    m = sweep_mode(w)
    step = area.get("step")
    m.update(key="focus", view_level=int(area.get("view_level", m["view_level"])), portrait=int(area.get("portrait", m["portrait"])),
             step_x=max(4, int(area.get("step_x", step or m["step_x"]))), step_y=max(4, int(area.get("step_y", step or m["step_y"]))),
             reach_x=_reach(area.get("reach_x")), reach_y=_reach(area.get("reach_y")))
    return m


def cells(w: dict, area: Optional[dict] = None, mode: Optional[dict] = None) -> List[Tuple[int, int]]:
    """Centres of the scan cells, row by row across the area (the last row and column held at the edge)."""
    a, m = area or w["area"], mode or sweep_mode(w)
    sx, sy = m["step_x"], m["step_y"]
    out = []
    for y in range(int(a["y0"]) + sy // 2, int(a["y1"]) + sy // 2 + 1, sy):
        for x in range(int(a["x0"]) + sx // 2, int(a["x1"]) + sx // 2 + 1, sx):
            c = (min(x, int(a["x1"])), min(y, int(a["y1"])))
            if c not in out:
                out.append(c)
    return out


def due(cfg: dict) -> bool:
    return bool((cfg.get("worldscan") or {}).get("enabled"))


def spec(w: dict, x: int, y: int, mode: Optional[dict] = None) -> dict:
    m = mode or sweep_mode(w)
    return {"cmd": REQUEST, "args": [x, y, 0, int(m["view_level"]), int(w["server"]), 0, "", int(m["portrait"]), 600], "bytes": True}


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


def tile(point_id: int, rec: Any, fields: Dict[str, str], at, kinds=(), buildings=None) -> Optional[dict]:
    """One map record as a tile, or None when it doesn't parse, is a kind not kept (`kinds`, e.g. 6 for
    cities; empty keeps every kind) or is a building not kept (`buildings`: kind -> building IDs, read
    at fields["building"]; {"6": [400000]} keeps a player's HQ and leaves out their other buildings)."""
    try:
        tree = pw.decode(pw.raw(rec))
    except pw.WireError:
        return None
    kind = pick(tree, fields["kind"]) if fields.get("kind") else None
    if kinds and fields.get("kind") and kind not in kinds:
        return None
    allowed = (buildings or {}).get(str(kind)) if kind is not None else None
    if allowed and (not fields.get("building") or pick(tree, fields["building"]) not in allowed):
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


def tiles_of(reply_data: Any, fields: Dict[str, str], at, kinds=(), buildings=None) -> Dict[str, dict]:
    data = reply_data if isinstance(reply_data, dict) else {}
    out = {}
    for pid, rec in zip(data.get("pointsIds") or [], data.get("points") or []):
        try:
            t = tile(int(pid), rec, fields, at, kinds, buildings)
        except (TypeError, ValueError):
            t = None
        if t:
            out[str(int(pid))] = t
    return out


def focus_due(w: dict, previous: Optional[dict], now=None) -> bool:
    """Whether the focus areas are read this run: every run, or once per `focus_every_hours`."""
    every = float(w.get("focus_every_hours") or 0)
    if not w["focus"]:
        return False
    if every <= 0:
        return True
    try:
        return ((now or utc_now()) - parse_iso((previous or {})["focusAt"])).total_seconds() >= every * 3600
    except (KeyError, TypeError, ValueError):
        return True


def scan(link: BaseLink, cfg: dict, previous: Optional[dict], gap: Callable[[], None], request, now=None) -> dict:
    """Read the next cells after the saved cursor. Returns {tiles, read, cursor, errors, extent, extents,
    focusAt}: the tiles seen, the cells read (centre, how it was read, how far the box reaches and how many
    tiles came back), where the next run starts, and per way of reading the widest distance from a cell
    centre at which a tile came back (to check the grid is not too wide)."""
    w = settings(cfg)
    sweep = sweep_mode(w)
    plan = cells(w, None, sweep)
    start = int((previous or {}).get("cursor") or 0) % max(1, len(plan))
    budget = int(w["max_requests"])
    order: List[Tuple[Optional[int], Tuple[int, int], dict]] = []
    with_focus = focus_due(w, previous, now)
    every = float(w.get("focus_every_hours") or 0)
    if with_focus:
        for area in w["focus"] or []:
            fm = focus_mode(w, area)
            for c in cells(w, area, fm):
                if not any(o[1] == c and o[2]["key"] == "focus" for o in order):
                    order.append((None, c, fm))
        if every <= 0:
            order = order[:budget]   # the old way: focus cells come out of the run's budget
    left = budget - (len(order) if every <= 0 else 0)
    order += [(i % len(plan), plan[i % len(plan)], sweep) for i in range(start, start + min(max(0, left), len(plan)))]
    tiles: Dict[str, dict] = {}
    read, errors, extents, misses = [], {}, {}, 0
    cursor, focus_at = start, (previous or {}).get("focusAt")

    def finish() -> dict:
        extent = max([max(e) for e in extents.values()] or [0])
        return {"tiles": tiles, "read": read, "cursor": cursor, "errors": errors, "extent": extent, "extents": extents,
                "focusAt": focus_at}

    for i, (x, y), m in order:
        gap()
        try:
            reply = request(link, spec(w, x, y, m), None, None, float(w["timeout_s"]))
        except LinkError as exc:
            errors[f"{x},{y}"] = str(exc)
            misses += 1
            if misses >= 2:
                log.warning("worldscan: two reads in a row failed, so the rest wait for the next run")
                return finish()
            continue
        misses = 0
        if i is not None:
            cursor = (i + 1) % len(plan)
        elif every > 0:
            focus_at = iso(reply.received_at)
        got = tiles_of(reply.data, w["fields"], reply.received_at, w["kinds"], w["buildings"])
        e = extents.setdefault(m["key"], [0, 0])
        for t in got.values():
            e[0], e[1] = max(e[0], abs(t["x"] - x)), max(e[1], abs(t["y"] - y))
            t["via"] = m["key"]
        tiles.update(got)
        read.append({"x": x, "y": y, "tiles": len(got), "via": m["key"], "hx": m["step_x"] // 2, "hy": m["step_y"] // 2,
                     "rx": m["reach_x"], "ry": m["reach_y"]})
    return finish()


def short_reach(result: dict) -> List[str]:
    """Warnings for a way of reading whose grid is wider than its replies reach: the known reach where
    the config gives it, else the widest tile seen."""
    out, seen = [], set()
    for c in result.get("read") or []:
        via = c.get("via", "sweep")
        if via in seen:
            continue
        seen.add(via)
        rx, ry = c.get("rx"), c.get("ry")
        if rx is None or ry is None:
            rx, ry = (result.get("extents") or {}).get(via) or [result.get("extent", 0)] * 2
            if not c.get("tiles"):
                continue
        if rx < c["hx"] or ry < c["hy"]:
            out.append(f"worldscan: {via} replies reach {rx} x {ry} tiles from a cell centre but the grid needs "
                       f"{c['hx']} x {c['hy']}; narrow that grid")
    return out


SCHEMA = 2


def merge(previous: Optional[dict], result: dict, cfg: dict, now=None) -> dict:
    """The new saved document. Tiles seen now replace the old ones; an old tile inside a cell that was
    read again the same way and no longer came back is dropped (the city moved or went), but only when
    the replies reached at least the cell's edge, so a too-wide grid never drops tiles that were never
    re-read. How far a reply reaches is the client's own view box for that zoom where the config gives it
    (`reach_x`, `reach_y`; the widest tile seen is a poor measure, since the farthest HQ is rarely on the
    box edge: on Jan 1 2027 the farthest was 68 of 70), else the widest tile seen. A read only drops tiles
    it saw the same way (sweep or capital zone), so the two never undo each other. A player has one HQ,
    so when the same player ID shows at two spots the older one goes (they moved). A map saved before
    the HQ filter (schema 1) keeps only its named cities: every named city record in the Dec 31 recording
    was an HQ, the unnamed ones were other buildings."""
    w = settings(cfg)
    sweep = sweep_mode(w)
    tiles = dict((previous or {}).get("tiles") or {})
    if w["buildings"] and int((previous or {}).get("schema") or 1) < SCHEMA:
        kept_kinds = {str(k) for k in w["buildings"]}
        tiles = {p: t for p, t in tiles.items() if str(t.get("kind")) not in kept_kinds or t.get("name")}
    extents = result.get("extents") or {}
    for c in result["read"]:
        via = c.get("via", "sweep")
        hx, hy = c.get("hx", sweep["step_x"] // 2), c.get("hy", sweep["step_y"] // 2)
        if c.get("rx") is not None and c.get("ry") is not None:
            ex, ey = c["rx"], c["ry"]
        else:
            ex, ey = extents.get(via) or [result.get("extent", 0)] * 2
        if ex < hx or ey < hy:
            continue
        for pid in [p for p, t in tiles.items() if abs(t["x"] - c["x"]) <= hx and abs(t["y"] - c["y"]) <= hy
                    and t.get("via", via) == via]:
            if pid not in result["tiles"]:
                del tiles[pid]
    tiles.update(result["tiles"])
    newest: Dict[str, str] = {}
    for pid, t in tiles.items():
        uid = t.get("uid")
        if t.get("kind") == 6 and uid:
            keep = newest.get(uid)
            if keep is None or (t.get("at") or "", pid in result["tiles"]) > (tiles[keep].get("at") or "", keep in result["tiles"]):
                newest[uid] = pid
    tiles = {pid: t for pid, t in tiles.items() if not (t.get("kind") == 6 and t.get("uid") and newest.get(t["uid"]) != pid)}
    doc = {"schema": SCHEMA, "server": int(w["server"]), "collectedAt": iso(now or utc_now()), "cursor": result["cursor"],
           "cells": len(cells(w, None, sweep)), "step": int(w["step"]), "stepX": sweep["step_x"], "stepY": sweep["step_y"],
           "viewLevel": sweep["view_level"], "portrait": sweep["portrait"],
           "fieldsKnown": sorted(k for k in NAMES if w["fields"].get(k)),
           "tiles": dict(sorted(tiles.items(), key=lambda kv: int(kv[0])))}
    if w["buildings"]:
        doc["onlyBuildings"] = {str(k): list(v) for k, v in w["buildings"].items()}
    if result.get("focusAt"):
        doc["focusAt"] = result["focusAt"]
    return doc


def shields(doc: dict, now=None) -> List[dict]:
    """Tiles whose shield end is still ahead, soonest first."""
    now = now or utc_now()
    out = []
    for pid, t in (doc.get("tiles") or {}).items():
        end = t.get("shieldEnd")
        if end and parse_iso(end) > now:
            out.append(dict(t, pointId=int(pid)))
    return sorted(out, key=lambda t: t["shieldEnd"])

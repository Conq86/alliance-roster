"""The watchlist: problem players the leaders follow by player ID, so a new name never loses them.

Leaders keep the list on the site (the Player tracker page). It is saved with the leaders' key as a
war-room board (kind "watch", slot "main") in the alliance's Apps Script, the same web app and key the
SvS plan uses, and anyone can read it: Shawn (Jan 1 2027) "The watch list is so people can hunt that
target so every one should see".

Once a day, in the "watch" part (parts.py), the run reads that board (a plain web read, no game
request), then reads each watched player's game profile with the member-profile request and the same
random gaps (at most `watch.max_players`, 10). Their public profile fields go to
data/intel/watch<server>.json. Where they are comes from the map sweep (worldscan.py), which finds
every HQ on the state with its player ID; players.py joins the two.
"""

from __future__ import annotations

import json
import logging
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from .config import repo_path
from .store import read_json, write_json
from .timeutil import iso, utc_now

log = logging.getLogger(__name__)
UID_CHARS = set("0123456789")


def settings(cfg: dict) -> dict:
    w = dict(cfg.get("watch") or {})
    w.setdefault("enabled", False)
    if not w.get("endpoint"):
        w["endpoint"] = (cfg.get("recruit") or {}).get("endpoint")
    w.setdefault("max_players", 10)
    w.setdefault("timeout_s", 30)
    w.setdefault("server", 713)
    return w


def enabled(cfg: dict) -> bool:
    w = settings(cfg)
    return bool(w["enabled"] and w["endpoint"])


def valid_uid(v: Any) -> bool:
    s = str(v) if isinstance(v, (str, int)) and not isinstance(v, bool) else ""
    return 6 <= len(s) <= 24 and set(s) <= UID_CHARS


def parse_board(answer: Any, limit: int) -> Optional[List[dict]]:
    """The board reply (?action=board&kind=watch&slot=main) as [{uid, note}], at most `limit`, or None
    when the reply isn't a board answer. An empty board is []."""
    if not isinstance(answer, dict) or not answer.get("board") or not answer.get("ok"):
        return None
    if not answer.get("data"):
        return []
    try:
        data = json.loads(answer["data"])
    except (TypeError, ValueError):
        return None
    out, seen = [], set()
    for p in (data.get("players") if isinstance(data, dict) else None) or []:
        if not isinstance(p, dict) or not valid_uid(p.get("uid")) or str(p["uid"]) in seen:
            continue
        seen.add(str(p["uid"]))
        out.append({"uid": str(p["uid"])})
        if len(out) >= limit:
            break
    return out


def fetch_list(cfg: dict, opener: Callable = urllib.request.urlopen) -> Optional[List[dict]]:
    """The watched players' IDs from the public board, or None when it could not be read."""
    w = settings(cfg)
    url = w["endpoint"] + "?" + urllib.parse.urlencode({"action": "board", "kind": "watch", "slot": "main"})
    try:
        with opener(urllib.request.Request(url, method="GET"), timeout=float(w["timeout_s"])) as resp:
            answer = json.loads(resp.read().decode("utf-8"))
    except Exception as exc:  # network, HTTP, not JSON
        log.warning("watchlist: could not read the list: %s: %s", type(exc).__name__, exc)
        return None
    players = parse_board(answer, int(w["max_players"]))
    if players is None:
        log.warning("watchlist: the board answer was not a watchlist (%s)", str(answer)[:120])
    return players


def path(cfg: dict) -> Path:
    return repo_path(cfg, "data_dir") / "intel" / f"watch{int(settings(cfg)['server'])}.json"


def build(previous: Optional[dict], watched: List[str], profiles: List[dict], cfg: dict, now=None) -> dict:
    """data/intel/watch713.json: each watched player's newest public profile. A player not read this
    run keeps the last profile read; a player taken off the list is left out."""
    old = (previous or {}).get("players") or {}
    got = {p["uid"]: p for p in profiles}
    players = {}
    for uid in watched:
        if uid in got:
            players[uid] = got[uid]
        elif uid in old:
            players[uid] = old[uid]
    return {"schema": 1, "server": int(settings(cfg)["server"]), "collectedAt": iso(now or utc_now()),
            "watched": list(watched), "players": players}


def save(cfg: dict, doc: dict) -> List[Path]:
    p = path(cfg)
    old = read_json(p)
    if old and {k: v for k, v in old.items() if k != "collectedAt"} == {k: v for k, v in doc.items() if k != "collectedAt"}:
        return []
    write_json(p, doc)
    return [p]

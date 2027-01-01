"""The day's crawl, spread out: each hourly try of the scheduled task runs one part, not everything at once.

Shawn (Jan 1 2027): "we need to space all the crawls out not put them all in the am we need to spread it
all over the day". The PC's task still fires every hour from the morning (collector/windows); each try
asks which slot is due and runs only that part, so the game sees a few paced reads at a time through
the day instead of one long burst at 6 AM.

Parts:
  rosters   both alliances' member lists, member count, member profiles, alliance info and tech (the
            profiles stay here because they are saved inside the roster snapshot)
  boards    the state leaderboards and the alliance cities (territory)
  watch     the watchlist's player profiles (watch.py) and recruiting applicants (recruit.py)
  map       one slice of the daily map sweep (worldscan.py); several map slots make the whole sweep

`schedule.slots` in config.json lists the slots in order, each with its part and the PC's local clock
time from which it may run ("08:00"). A slot is done for the day when it succeeds, or once it has used
`schedule.tries_per_slot` tries that reached the game; the next hourly try then takes the next slot.
Nothing here sends anything to the game.
"""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from .config import repo_path
from .store import read_json, write_json
from .timeutil import iso, parse_iso, utc_now

PARTS = ("rosters", "boards", "watch", "map")


def slots(cfg: dict) -> List[dict]:
    """The configured slots, in order: [{part, at}]. Empty means the old single daily run."""
    out = []
    for s in (cfg.get("schedule") or {}).get("slots") or []:
        if s.get("part") in PARTS and _minutes(s.get("at")) is not None:
            out.append({"part": s["part"], "at": s["at"]})
    return out


def _minutes(text) -> Optional[int]:
    try:
        h, m = str(text).split(":")
        h, m = int(h), int(m)
    except (TypeError, ValueError):
        return None
    return h * 60 + m if 0 <= h < 24 and 0 <= m < 60 else None


def local_day(when: Optional[datetime] = None) -> str:
    return (when or utc_now()).astimezone().strftime("%Y-%m-%d")


def day_path(cfg: dict, day: str) -> Path:
    return repo_path(cfg, "runs_dir") / f"slots-{day}.json"


def day_state(cfg: dict, day: str) -> dict:
    doc = read_json(day_path(cfg, day)) or {}
    doc.setdefault("slots", {})
    return doc


def enabled(cfg: dict, part: str) -> bool:
    """Parts with nothing switched on are skipped (the map sweep off, no watchlist or recruiting)."""
    from . import recruit, watch, worldscan
    if part == "map":
        return worldscan.due(cfg)
    if part == "watch":
        return watch.enabled(cfg) or recruit.enabled(cfg)
    if part == "boards":
        return bool(cfg.get("rankings")) or bool((cfg.get("territory") or {}).get("enabled"))
    return True


def due_slot(cfg: dict, now: Optional[datetime] = None, rosters_done: bool = False) -> Optional[Tuple[int, dict]]:
    """The first slot whose time has come today and that isn't done: (index, slot), or None.
    rosters_done: every alliance was already read today (a run by hand counts too)."""
    now = now or utc_now()
    local = now.astimezone()
    minute = local.hour * 60 + local.minute
    state = day_state(cfg, local_day(now))["slots"]
    tries = int((cfg.get("schedule") or {}).get("tries_per_slot", 2))
    for i, s in enumerate(slots(cfg)):
        if _minutes(s["at"]) > minute or not enabled(cfg, s["part"]):
            continue
        st = state.get(str(i)) or {}
        if st.get("result") == "ok" or int(st.get("tries") or 0) >= tries:
            continue
        if s["part"] == "rosters" and rosters_done:
            continue
        return i, s
    return None


def record(cfg: dict, index: int, slot: dict, ok: bool, reached_game: bool, reason: Optional[str] = None,
           now: Optional[datetime] = None) -> None:
    """Note how a slot's try went, in collector/runs/slots-<day>.json (local to the PC)."""
    now = now or utc_now()
    day = local_day(now)
    doc = day_state(cfg, day)
    st = doc["slots"].setdefault(str(index), {"part": slot["part"], "at": slot["at"], "tries": 0})
    if reached_game:
        st["tries"] = int(st.get("tries") or 0) + 1
    st.update(result="ok" if ok else "failed", lastTryAt=iso(now), reason=reason)
    write_json(day_path(cfg, day), doc)


# ---- published part status (data/crawl-status.json), for the site and the cloud health check ----

def status_path(cfg: dict) -> Path:
    return repo_path(cfg, "data_dir") / "crawl-status.json"


def save_status(cfg: dict, part: str, ok: bool, reason: Optional[str] = None, good_at: Optional[str] = None,
                now: Optional[datetime] = None, repeat_after_hours: float = 6.0) -> List[Path]:
    """Record a part's result where the site and the health check can see it. The same failure is
    only rewritten once every repeat_after_hours (the hourly tries would otherwise push it every hour);
    a success, or a new reason, is always written."""
    now = now or utc_now()
    path = status_path(cfg)
    doc = read_json(path) or {"schema": 1, "parts": {}}
    old = doc["parts"].get(part) or {}
    if not ok and old.get("result") == "failed" and old.get("reason") == reason and old.get("lastAttemptAt"):
        try:
            if (now - parse_iso(old["lastAttemptAt"])).total_seconds() < repeat_after_hours * 3600:
                return []
        except ValueError:
            pass
    entry = {"lastAttemptAt": iso(now), "result": "ok" if ok else "failed", "reason": None if ok else reason,
             "lastGoodAt": (good_at or iso(now)) if ok else old.get("lastGoodAt")}
    doc["parts"][part] = entry
    write_json(path, doc)
    return [path]


def health_lines(cfg: dict, now: Optional[datetime] = None) -> Tuple[List[str], int]:
    """One line per scheduled part other than rosters (those have their own status.json): a part
    whose last good run is older than health.max_good_age_hours is a problem."""
    now = now or utc_now()
    max_good = float((cfg.get("health") or {}).get("max_good_age_hours", 30))
    doc = read_json(status_path(cfg)) or {"parts": {}}
    lines, problems = [], 0
    for part in sorted({s["part"] for s in slots(cfg) if s["part"] != "rosters" and enabled(cfg, s["part"])}):
        st = doc["parts"].get(part)
        if st is None:
            lines.append(f"- {part}: not run yet (the part is new in the schedule)")
            continue
        try:
            age = (now - parse_iso(st["lastGoodAt"])).total_seconds() / 3600
        except (KeyError, TypeError, ValueError):
            age = None
        if age is None or age > max_good:
            problems += 1
            lines.append(f"- {part}: STALE. last good run {st.get('lastGoodAt') or 'never'}"
                         + (f" ({age:.0f} h ago, limit {max_good:.0f} h)" if age is not None else "")
                         + (f"; last try {st.get('lastAttemptAt')} failed: {st.get('reason')}" if st.get("result") == "failed" else ""))
        else:
            lines.append(f"- {part}: ok, last good run {st.get('lastGoodAt')}"
                         + (f"; last try failed: {st.get('reason')}" if st.get("result") == "failed" else ""))
    return lines, problems

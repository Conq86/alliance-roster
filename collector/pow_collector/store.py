"""Write snapshots to data/. A run that fails its checks never replaces the last good roster."""

from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional

from . import config as _config
from .timeutil import iso, parse_iso, utc_now


def write_json(path: Path, obj: Any) -> None:
    """Write via a temporary file and rename, so a crash never leaves half a file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=path.name + ".", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as fh:
            json.dump(obj, fh, ensure_ascii=False, indent=1)
            fh.write("\n")
        os.replace(tmp, path)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def read_json(path: Path) -> Optional[Any]:
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except FileNotFoundError:
        return None


def compute_changes(previous: Optional[Dict[str, Any]], current: Dict[str, Any]) -> Dict[str, Any]:
    if not previous:
        return {"since": None, "joined": [], "left": [], "renamed": []}
    before = {m["uid"]: m for m in previous.get("members") or [] if m.get("uid")}
    after = {m["uid"]: m for m in current.get("members") or [] if m.get("uid")}
    return {
        "since": previous.get("collectedAt"),
        "joined": [{"uid": u, "name": after[u].get("name")} for u in after if u not in before],
        "left": [{"uid": u, "name": before[u].get("name")} for u in before if u not in after],
        "renamed": [
            {"uid": u, "from": before[u].get("name"), "to": after[u].get("name")}
            for u in after if u in before and before[u].get("name") != after[u].get("name")
        ],
    }


def membership_log(docs: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Who joined, left or changed name, from each pair of consecutive good reads (oldest first).
    A change is dated by the read that first saw it: it happened between "after" and "at". A joined
    member also carries the game's own join time (joinedAt), which is exact."""
    events: List[Dict[str, Any]] = []
    for before_doc, after_doc in zip(docs, docs[1:]):
        before = {m["uid"]: m for m in before_doc.get("members") or [] if m.get("uid")}
        after = {m["uid"]: m for m in after_doc.get("members") or [] if m.get("uid")}
        span = {"after": before_doc["collectedAt"], "at": after_doc["collectedAt"]}
        for uid, m in after.items():
            if uid not in before:
                events.append({"type": "joined", "uid": uid, "name": m.get("name"), "joinedAt": m.get("joinedAt"),
                               "power": m.get("power"), **span})
            elif before[uid].get("name") != m.get("name"):
                events.append({"type": "renamed", "uid": uid, "from": before[uid].get("name"), "to": m.get("name"),
                               **span})
        for uid, m in before.items():
            if uid not in after:
                events.append({"type": "left", "uid": uid, "name": m.get("name"), "joinedAt": m.get("joinedAt"),
                               "power": m.get("power"), **span})
    return {"schema": 1, "reads": len(docs),
            "from": docs[0]["collectedAt"] if docs else None,
            "to": docs[-1]["collectedAt"] if docs else None,
            "events": events}


def site_index(cfg: Dict[str, Any], root: Optional[Path] = None) -> Dict[str, Any]:
    """data/alliances.json: which alliances the website shows and where each one's files are.
    Written from collector/config.json, so the site never hard-codes an alliance. An alliance's
    tech file (data/alliance-tech-<key>.json) is listed only once it exists: the game shows alliance
    tech only to that alliance's members, so the site asks for a file only when one was read."""
    data_dir = cfg["paths"]["data_dir"].strip("/")
    base = _config.repo_path(cfg, "data_dir", root)

    def tech(a: Dict[str, Any]) -> Dict[str, str]:
        name = f"alliance-tech-{a['key']}.json"
        return {"tech": f"{data_dir}/{name}"} if (base / name).is_file() else {}

    return {
        "schema": 1,
        "note": "Written by the collector from collector/config.json (python -m pow_collector site-index). "
                "Edit the config, not this file.",
        "alliances": [
            {"key": a["key"], "label": a["label"], "tag": a["tag"], "name": a.get("name"), "server": a["server"],
             "dir": f"{data_dir}/{a['dir']}", "main": i == 0, "artwork": bool(a.get("artwork")), **tech(a)}
            for i, a in enumerate(cfg["alliances"])
        ],
    }


class Store:
    """One alliance's roster files under data/<dir>/, plus the server leaderboards in data/rankings/."""

    def __init__(self, data_dir: Path, roster_dir: str = "roster"):
        self.data_dir = Path(data_dir)
        self.roster_dir = self.data_dir / roster_dir
        self.rankings_dir = self.data_dir / "rankings"
        self.latest = self.roster_dir / "latest.json"
        self.status = self.roster_dir / "status.json"

    def previous(self) -> Optional[Dict[str, Any]]:
        return read_json(self.latest)

    def save_good(self, snapshot: Dict[str, Any]) -> List[Path]:
        previous = self.previous()
        snapshot = dict(snapshot, changes=compute_changes(previous, snapshot))
        day = snapshot["collectedAt"][:10]
        history = self.roster_dir / "history" / f"{day}.json"
        write_json(history, snapshot)
        write_json(self.latest, snapshot)
        write_json(self.status, {
            "lastAttemptAt": iso(utc_now()),
            "result": "ok",
            "reason": None,
            "lastGoodCollectedAt": snapshot["collectedAt"],
            "completeness": snapshot["validation"]["completeness"],
            "members": snapshot["validation"]["uniqueMembers"],
        })
        return [history, self.latest, self.status] + self.write_derived()

    def good_history(self) -> List[Dict[str, Any]]:
        """The saved daily snapshots that passed their checks, oldest first (the last 366 days)."""
        docs = []
        for path in sorted((self.roster_dir / "history").glob("*.json"))[-366:]:
            doc = read_json(path)
            if doc and doc.get("validation", {}).get("ok") and doc.get("collectedAt"):
                docs.append(doc)
        return docs

    def write_derived(self) -> List[Path]:
        """The website's compact files, rebuilt from the saved daily snapshots with no game requests:
        growth.json (power, kills and HQ per member per day) and membership.json (who joined, left
        or changed name between two reads). Rebuilding from history means older days count too."""
        docs = self.good_history()
        days = [{"collectedAt": doc["collectedAt"],
                 "alliancePower": doc.get("alliance", {}).get("power"),
                 "members": [{"uid": m["uid"], "power": m.get("power"),
                              "kills": m.get("kills"), "hq": m.get("hq")}
                             for m in doc.get("members", [])]}
                for doc in docs]
        growth = self.roster_dir / "growth.json"
        membership = self.roster_dir / "membership.json"
        write_json(growth, {"schema": 1, "days": days})
        write_json(membership, membership_log(docs))
        return [growth, membership]

    def save_failed(self, reason: str, repeat_after_hours: float = 6.0) -> List[Path]:
        """Record a failed attempt. The scheduled task retries every hour until a run succeeds, so the
        same failure is only rewritten (and published) once every repeat_after_hours; a new reason
        or a failure after a good run is always written straight away."""
        previous = self.previous() or {}
        old = read_json(self.status) or {}
        if old.get("result") == "failed" and old.get("reason") == reason and old.get("lastAttemptAt"):
            try:
                age_h = (utc_now() - parse_iso(old["lastAttemptAt"])).total_seconds() / 3600
            except ValueError:
                age_h = repeat_after_hours
            if age_h < repeat_after_hours:
                return []
        write_json(self.status, {
            "lastAttemptAt": iso(utc_now()),
            "result": "failed",
            "reason": reason,
            "lastGoodCollectedAt": previous.get("collectedAt"),
            "completeness": (previous.get("validation") or {}).get("completeness"),
            "members": (previous.get("validation") or {}).get("uniqueMembers"),
        })
        return [self.status]

    def save_rankings(self, boards: Dict[str, Any], errors: Dict[str, str]) -> List[Path]:
        if not boards:
            return []
        latest = self.rankings_dir / "latest.json"
        previous = read_json(latest) or {}
        # A missing/failed board keeps its own receivedAt, never today's timestamp.
        merged = dict(previous.get('boards') or {})
        merged.update(boards)
        doc = {"schema": 1, "collectedAt": iso(utc_now()), "boards": merged, "errors": errors}
        history = self.rankings_dir / "history" / f"{doc['collectedAt'][:10]}.json"
        write_json(history, doc)
        write_json(latest, doc)
        return [history, latest]

    def save_intel(self, doc: Optional[dict]) -> List[Path]:
        """The other alliances on our server (intel.py): latest only, written when the read held together."""
        if not doc or not doc.get('validation', {}).get('ok'):
            return []
        path = self.data_dir / 'intel' / f"server{doc['server']}.json"
        write_json(path, doc)
        return [path]

    def save_map(self, doc: Optional[dict]) -> List[Path]:
        """Our server's map (worldscan.py): latest only, written when at least one cell was read."""
        if not doc:
            return []
        path = self.data_dir / 'intel' / f"map{doc['server']}.json"
        write_json(path, doc)
        return [path]

    def save_territories(self, documents: Dict[int, dict]) -> List[Path]:
        paths = []
        for server, doc in documents.items():
            if doc.get('server') != server or not doc.get('validation', {}).get('ok'):
                continue
            path = self.data_dir / 'territory' / f'server{server}.json'
            history = self.data_dir / 'territory' / 'history' / f"server{server}-{doc['collectedAt'][:10]}.json"
            write_json(history, doc)
            write_json(path, doc)
            paths.extend([history, path])
        return paths

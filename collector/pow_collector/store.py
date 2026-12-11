"""Write snapshots to data/. A run that fails its checks never replaces the last good roster."""

from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional

from .timeutil import iso, utc_now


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


class Store:
    def __init__(self, data_dir: Path):
        self.data_dir = Path(data_dir)
        self.roster_dir = self.data_dir / "roster"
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
        # Compact daily series for the website; derived from saved data, no game requests.
        series_path = self.roster_dir / "growth.json"
        days = []
        for path in sorted((self.roster_dir / "history").glob("*.json"))[-366:]:
            doc = read_json(path)
            if not doc or not doc.get("validation", {}).get("ok"):
                continue
            days.append({"collectedAt": doc["collectedAt"],
                         "alliancePower": doc.get("alliance", {}).get("power"),
                         "members": [{"uid": m["uid"], "power": m.get("power"),
                                      "kills": m.get("kills"), "hq": m.get("hq")}
                                     for m in doc.get("members", [])]})
        write_json(series_path, {"schema": 1, "days": days})
        return [history, self.latest, self.status, series_path]

    def save_failed(self, reason: str) -> List[Path]:
        previous = self.previous() or {}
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
        doc = {"schema": 1, "collectedAt": iso(utc_now()), "boards": boards, "errors": errors}
        latest = self.rankings_dir / "latest.json"
        history = self.rankings_dir / "history" / f"{doc['collectedAt'][:10]}.json"
        write_json(history, doc)
        write_json(latest, doc)
        return [history, latest]

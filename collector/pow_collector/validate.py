"""Checks a snapshot must pass before it can replace the published roster."""

from __future__ import annotations

from datetime import timedelta
from typing import Any, Dict, List, Optional

from .timeutil import parse_iso, utc_now


def _check(checks: List[dict], name: str, ok: bool, detail: str, blocking: bool = True) -> bool:
    checks.append({"name": name, "ok": bool(ok), "blocking": blocking, "detail": detail})
    return ok


def expected_alliance(snapshot: Dict[str, Any], cfg: Dict[str, Any]) -> Dict[str, Any]:
    """The configured alliance a snapshot is for (by key; older snapshots have none: the main one)."""
    key = (snapshot.get("alliance") or {}).get("key")
    for a in cfg["alliances"]:
        if a["key"] == key:
            return a
    return cfg["alliances"][0]


def validate(snapshot: Dict[str, Any], previous: Optional[Dict[str, Any]], cfg: Dict[str, Any],
             accept_drop: bool = False, now=None) -> Dict[str, Any]:
    """Return {"ok", "completeness", "uniqueMembers", "checks"}.

    ok is False when any blocking check fails; the caller then keeps the last good roster.
    completeness is "verified" only when the game's own member count matched the list.
    """
    now = now or utc_now()
    checks: List[dict] = []
    alliance = expected_alliance(snapshot, cfg)
    # The ID asked for: the configured one, or for an alliance found by its tag, the one found.
    expected_id = alliance.get("id") or (snapshot.get("alliance") or {}).get("id")
    run = snapshot.get("run") or {}
    members = snapshot.get("members") or []

    reply_id = run.get("replyAllianceId")
    _check(checks, "alliance_id", bool(expected_id) and reply_id == expected_id,
           f"reply alliance ID {reply_id!r}, expected {expected_id}")

    _check(checks, "members_present", len(members) > 0, f"{len(members)} members in the reply")

    bad_uids = [m.get("uid") for m in members if not (isinstance(m.get("uid"), str) and m["uid"].isdigit())]
    _check(checks, "player_ids", not bad_uids,
           "every member has a numeric player ID" if not bad_uids else f"bad or missing player IDs: {bad_uids[:5]}")

    nameless = [m["uid"] for m in members if not m.get("name")]
    _check(checks, "names", not nameless,
           "every member has a name" if not nameless else f"{len(nameless)} members have no name")

    dupes = run.get("duplicateUids") or []
    conflicting = [d for d in dupes if d.get("conflicting")]
    _check(checks, "unique_ids", not conflicting,
           f"{len(dupes)} repeated IDs, {len(conflicting)} with different names" if dupes else "no repeated IDs")

    unique = len({m["uid"] for m in members if m.get("uid")})
    max_members = int(cfg["roster"]["max_members"])
    _check(checks, "size_limit", unique <= max_members, f"{unique} members (limit {max_members})")

    reported = (snapshot.get("alliance") or {}).get("reportedMemberCount")
    count_verified = False
    if reported is not None:
        count_verified = _check(checks, "member_count", unique == reported,
                                f"{unique} unique members, the game reports {reported}")
    else:
        _check(checks, "member_count", True,
               "the game's member count was not found, so the list size could not be confirmed",
               blocking=False)

    if previous and not count_verified:
        prev_n = len(previous.get("members") or [])
        drop = prev_n - unique
        limit = max(int(cfg["roster"]["max_drop_members"]), int(prev_n * float(cfg["roster"]["max_drop_fraction"])))
        ok = drop <= limit or accept_drop
        detail = f"{unique} now, {prev_n} in the last good roster"
        if drop > limit:
            detail += " (allowed by --accept-drop)" if accept_drop else f": a drop of {drop} is more than {limit}"
        _check(checks, "no_sudden_drop", ok, detail)

    collected = snapshot.get("collectedAt")
    if collected:
        at = parse_iso(collected)
        fresh = now - timedelta(hours=2) <= at <= now + timedelta(minutes=5)
        _check(checks, "collection_time", fresh, f"collected at {collected}")
    else:
        _check(checks, "collection_time", False, "no collection time")

    ok = all(c["ok"] for c in checks if c["blocking"])
    return {
        "ok": ok,
        "completeness": "verified" if ok and count_verified else ("count-unverified" if ok else "rejected"),
        "uniqueMembers": unique,
        "checks": checks,
    }

"""Applicants' game profiles for the site's Join POW page.

A player who applies gives their player ID. Once a day, if switched on, the run asks the alliance's Apps
Script (the same web app the site saves to) which waiting applicants have no recent profile, reads at most
`recruit.max_per_run` of those profiles from the game with the same request and the same random gaps as a
member's profile, and sends back public fields only. The answers go to the private recruiting Sheet,
never to the public site. Off by default; needs `recruit.key` (the leaders' key) in config.local.json.
"""

from __future__ import annotations

import json
import logging
import urllib.parse
import urllib.request
from typing import Any, Callable, Dict, List, Optional

from .link import BaseLink, LinkError, ReplyTimeout
from .normalize import as_int, as_uid, normalize_profile
from .timeutil import iso

log = logging.getLogger(__name__)
UID_CHARS = set("0123456789")


def enabled(cfg: dict) -> bool:
    r = cfg.get("recruit") or {}
    return bool(r.get("enabled") and r.get("endpoint") and r.get("key"))


def post(cfg: dict, fields: Dict[str, str], opener: Callable = urllib.request.urlopen) -> dict:
    """One form post to the Apps Script; its JSON answer, or {ok: False, error} on any failure."""
    r = cfg["recruit"]
    body = urllib.parse.urlencode(dict(fields, key=r["key"])).encode()
    try:
        with opener(urllib.request.Request(r["endpoint"], data=body, method="POST"), timeout=float(r.get("timeout_s", 30))) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception as exc:  # network, HTTP, not JSON: the roster run goes on regardless
        return {"ok": False, "error": f"{type(exc).__name__}: {exc}"}


def pending(cfg: dict, opener: Callable = urllib.request.urlopen) -> List[str]:
    answer = post(cfg, {"action": "recruitPending", "max": str(int(cfg["recruit"].get("max_per_run", 5)))}, opener)
    if not answer.get("ok"):
        log.warning("recruiting: could not ask for applicants: %s", answer.get("error"))
        return []
    uids = [str(u) for u in answer.get("uids") or [] if isinstance(u, (str, int)) and 6 <= len(str(u)) <= 24 and set(str(u)) <= UID_CHARS]
    return uids[: int(cfg["recruit"].get("max_per_run", 5))]


def public(uid: str, raw: dict, received_at) -> dict:
    """The fields leaders see: what any player can see on the applicant's profile in game."""
    p = normalize_profile(raw, iso(received_at))
    extra = p.get("extra") or {}
    return {"uid": uid, "readAt": p["collectedAt"], "name": p["name"], "power": p["power"], "maxPower": p["maxPower"],
            "powerBreakdown": p["powerBreakdown"], "kills": p["kills"], "hq": p["hq"], "homeServer": p["homeServer"],
            "allianceId": p["allianceId"], "migratePower": as_int(extra.get("migratePower")),
            "allianceTag": extra.get("abbr") if isinstance(extra.get("abbr"), str) else None}


def read_profiles(link: BaseLink, cfg: dict, uids: List[str], gap: Callable[[], None], request,
                  label: str = "recruiting") -> List[dict]:
    """Paced profile reads, the member-profile request, as public fields (public()). Stops at the first
    error code (it may be a refusal). Also used for the watchlist (watch.py), with its own log label."""
    pcfg, out = cfg["profiles"], []
    for uid in uids:
        gap()
        try:
            reply = request(link, dict(pcfg["request"], args=[uid]), list(pcfg["reply_cmds"]),
                            lambda r, uid=uid: isinstance(r.data, dict) and as_uid(r.data.get("uid")) == uid, float(pcfg["timeout_s"]))
        except ReplyTimeout:
            log.info("%s: no profile reply for %s", label, uid)
            continue
        except LinkError as exc:
            log.warning("%s: profile reads stopped: %s", label, exc)
            break
        if reply.error or reply.data.get("errorCode") not in (None, 0, "0", ""):
            log.warning("%s: profile %s gave an error, so the rest wait", label, uid)
            break
        if as_int(reply.data.get("power")) is None:
            continue
        out.append(public(uid, reply.data, reply.received_at))
    return out


def send(cfg: dict, profiles: List[dict], opener: Callable = urllib.request.urlopen) -> Optional[int]:
    if not profiles:
        return 0
    answer = post(cfg, {"action": "recruitProfiles", "profiles": json.dumps(profiles)}, opener)
    if not answer.get("ok"):
        log.warning("recruiting: could not send profiles: %s", answer.get("error"))
        return None
    return int(answer.get("saved") or 0)

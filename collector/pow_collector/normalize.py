"""Turn raw game replies into the roster snapshot the site reads.

The field names below are the ones the game is known to use (seen in other client tools for
Last Z and Last War). Each field lists every known spelling. Fields the game sends that are
not listed are kept per member under "extra" when they are plain values, so nothing is lost
while the real names are confirmed by the first discovery run.
"""

from __future__ import annotations

from typing import Any, Dict, Iterable, List, Optional, Tuple

from .timeutil import epoch_to_iso, iso

ALLIANCE_ID_KEYS = ("allianceId", "alliance_id", "aid", "allianceUid", "alId")
MEMBER_LIST_KEYS = ("list", "members", "memberList", "userList", "data")
ENTRY_ID_KEYS = ("uid", "allianceId", "aid", "id", "alId")

MEMBER_FIELDS = {
    "uid": ("uid", "userId", "playerId", "user_id"),
    "name": ("name", "userName", "nickName", "nickname"),
    "allianceRank": ("rank", "allianceRank", "alRank", "title"),
    "power": ("power", "fightpower", "fightPower", "totalPower"),
    "kills": ("armyKill", "kills", "killNum"),
    "hq": ("mainCityLv", "baseLevel", "cityLevel", "level"),
    "joined": ("joinTime", "joinAllianceTime"),
    "homeServer": ("serverId", "homeServerId", "originalServerId"),
    "currentServer": ("curServerId", "currentServerId"),
}

# Presence fields the member list carries. They are kept only as the raw values the game sent
# ("presenceRaw"), never turned into an online/offline status: on 2026-12-11 the observer
# account's list had online=true and offLineTime=0 for all 98 members, so these fields do not
# show real activity for this feed. Every member's activity is "unknown".
PRESENCE_FIELDS = ("online", "isOnline", "offLineTime", "offlineTime", "lastOnlineTime", "lastLoginOutTime")

PROFILE_FIELDS = {
    "uid": ("uid",),
    "name": ("name",),
    "allianceId": ALLIANCE_ID_KEYS,
    "power": ("power",),
    "maxPower": ("playerMaxPower", "maxPower"),
    "buildingPower": ("buildingPower",),
    "researchPower": ("sciencePower", "researchPower"),
    "armyPower": ("armyPower",),
    "heroPower": ("heroPower",),
    "vehiclePower": ("tankPower", "vehiclePower"),
    "kills": ("armyKill", "kills"),
    "hq": ("baseLevel", "mainCityLv"),
    "vip": ("vipLevel", "vip"),
    "vipHidden": ("notShowVip",),
    "nation": ("countryflag",),
    "homeServer": ("serverId",),
    "created": ("createTime",),
    "allianceRank": ("rank",),
}

_SCALARS = (str, int, float, bool)

# Sent by the game (in the member list and in profiles) but never stored or published: members
# agreed these stay private. monthCardEndTime is when a player's paid pass (ApocaAid) ends.
PRIVATE_FIELDS = ("monthCardEndTime",)


def pick(raw: Dict[str, Any], names: Iterable[str]) -> Any:
    for name in names:
        if name in raw and raw[name] is not None:
            return raw[name]
    return None


def as_int(value: Any) -> Optional[int]:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str) and value.strip().lstrip("-").isdigit():
        return int(value.strip())
    return None


def as_uid(value: Any) -> Optional[str]:
    """Player IDs are long digit strings. Numbers are turned into the same digit text."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int) and value > 0:
        return str(value)
    if isinstance(value, float) and value.is_integer() and value > 0:
        return str(int(value))
    if isinstance(value, str):
        text = value.strip()
        return text or None
    return None


def as_bool(value: Any) -> Optional[bool]:
    if isinstance(value, bool):
        return value
    if isinstance(value, int) and value in (0, 1):
        return bool(value)
    return None


def find_alliance_id(data: Any) -> Optional[str]:
    if not isinstance(data, dict):
        return None
    value = pick(data, ALLIANCE_ID_KEYS)
    return str(value).strip() if value is not None else None


def find_member_list(data: Any) -> Tuple[Optional[List[dict]], Optional[str]]:
    """Return the member list and the key it was under."""
    if isinstance(data, list):
        return [m for m in data if isinstance(m, dict)], "(top level)"
    if not isinstance(data, dict):
        return None, None
    for key in MEMBER_LIST_KEYS:
        value = data.get(key)
        if isinstance(value, list) and value and all(isinstance(m, dict) for m in value):
            return value, key
        if isinstance(value, dict) and value and all(isinstance(m, dict) for m in value.values()):
            return list(value.values()), key
    for key in MEMBER_LIST_KEYS:
        if isinstance(data.get(key), list):
            return [], key
    return None, None


def find_count(data: Any, keys: Iterable[str]) -> Tuple[Optional[int], Optional[str]]:
    if not isinstance(data, dict):
        return None, None
    for key in keys:
        value = as_int(data.get(key))
        if value is not None and value >= 0:
            return value, key
    return None, None


def find_alliance_entry(data: Any, alliance_id: str, depth: int = 0) -> Optional[dict]:
    """Search a reply (for example a server's alliance list) for the entry about one alliance."""
    if depth > 8:
        return None
    if isinstance(data, dict):
        for key in ENTRY_ID_KEYS:
            if str(data.get(key, "")).strip() == alliance_id:
                return data
        children: Iterable[Any] = data.values()
    elif isinstance(data, list):
        children = data
    else:
        return None
    for child in children:
        found = find_alliance_entry(child, alliance_id, depth + 1)
        if found is not None:
            return found
    return None


_HEX_ID = __import__("re").compile(r"^[0-9a-f]{32}$")
TAG_KEYS = ("abbr", "allianceAbbr", "alAbbr", "shortName")


def find_alliances_by_tag(data: Any, tag: str, depth: int = 0) -> List[str]:
    """The IDs of every alliance entry in a reply (a server's alliance list) whose tag is exactly
    tag. Tags are compared as the game sends them, so P0W and P0WX never match each other."""
    found: List[str] = []
    if depth > 8:
        return found
    if isinstance(data, dict):
        if any(data.get(k) == tag for k in TAG_KEYS):
            for key in ENTRY_ID_KEYS:
                value = str(data.get(key, "")).strip()
                if _HEX_ID.match(value):
                    found.append(value)
                    break
        children: Iterable[Any] = data.values()
    elif isinstance(data, list):
        children = data
    else:
        return found
    for child in children:
        for value in find_alliances_by_tag(child, tag, depth + 1):
            if value not in found:
                found.append(value)
    return found


def _extra(raw: Dict[str, Any], used: Iterable[str]) -> Dict[str, Any]:
    skip = set(used)
    return {k: v for k, v in sorted(raw.items()) if k not in skip and isinstance(v, _SCALARS)}


def _used(fields: Dict[str, Tuple[str, ...]]) -> List[str]:
    return [name for names in fields.values() for name in names]


def normalize_member(raw: Dict[str, Any], server: int) -> Dict[str, Any]:
    f = {key: pick(raw, names) for key, names in MEMBER_FIELDS.items()}
    home = as_int(f["homeServer"])
    current = as_int(f["currentServer"])
    return {
        "uid": as_uid(f["uid"]),
        "name": f["name"] if isinstance(f["name"], str) else (str(f["name"]) if f["name"] is not None else None),
        "allianceRank": as_int(f["allianceRank"]),
        "power": as_int(f["power"]),
        "kills": as_int(f["kills"]),
        "hq": as_int(f["hq"]),
        "vip": None,
        # Online status and last activity are not known from this feed (see PRESENCE_FIELDS).
        "activity": "unknown",
        "presenceRaw": {k: raw[k] for k in PRESENCE_FIELDS if k in raw and isinstance(raw[k], _SCALARS)},
        "joinedAt": epoch_to_iso(f["joined"]),
        "homeServer": home,
        "currentServer": current,
        "migrated": (home != server) if home else None,
        "profile": None,
        "extra": _extra(raw, _used(MEMBER_FIELDS) + list(PRESENCE_FIELDS) + list(PRIVATE_FIELDS)),
    }


def normalize_profile(raw: Dict[str, Any], received_at: str) -> Dict[str, Any]:
    f = {key: pick(raw, names) for key, names in PROFILE_FIELDS.items()}
    hidden = as_bool(as_int(f["vipHidden"])) if not isinstance(f["vipHidden"], bool) else f["vipHidden"]
    return {
        "collectedAt": received_at,
        "name": f["name"] if isinstance(f["name"], str) else None,
        "allianceId": str(f["allianceId"]).strip() if f["allianceId"] is not None else None,
        "power": as_int(f["power"]),
        "maxPower": as_int(f["maxPower"]),
        "powerBreakdown": {
            "building": as_int(f["buildingPower"]),
            "research": as_int(f["researchPower"]),
            "army": as_int(f["armyPower"]),
            "hero": as_int(f["heroPower"]),
            "vehicle": as_int(f["vehiclePower"]),
        },
        "kills": as_int(f["kills"]),
        "hq": as_int(f["hq"]),
        # A VIP level the player hides in game is not published.
        "vip": None if hidden else as_int(f["vip"]),
        "vipHidden": hidden,
        "nation": f["nation"] if isinstance(f["nation"], str) else None,
        "homeServer": as_int(f["homeServer"]),
        "accountCreatedAt": epoch_to_iso(f["created"]),
        "extra": _extra(raw, _used(PROFILE_FIELDS) + list(PRIVATE_FIELDS)),
    }


def private_scrubbed(profile: Dict[str, Any]) -> Dict[str, Any]:
    """A stored profile with the private fields taken out. Profiles are carried forward between
    reads, so ones saved before a field became private are cleaned here as they pass through."""
    out = dict(profile)
    for key in ("apocaAidExpiresAt", "apocaAidEndTimeRaw"):
        out.pop(key, None)
    extra = out.get("extra")
    if isinstance(extra, dict):
        out["extra"] = {k: v for k, v in extra.items() if k not in PRIVATE_FIELDS}
        if "vipHidden" not in out and extra.get("notShowVip") in (0, 1):
            out["vipHidden"] = extra["notShowVip"] == 1
    if out.get("vipHidden") is True:
        out["vip"] = None
    return out


def merge_profile(member: Dict[str, Any], profile: Dict[str, Any], server: int) -> None:
    member["profile"] = profile
    for key in ("kills", "hq"):
        if member[key] is None and profile[key] is not None:
            member[key] = profile[key]
    member["vip"] = profile["vip"]
    if member["homeServer"] is None and profile["homeServer"] is not None:
        member["homeServer"] = profile["homeServer"]
        member["migrated"] = profile["homeServer"] != server


def dedupe(members: List[Dict[str, Any]]) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Keep one entry per player ID. Returns (members, duplicates) where duplicates lists IDs
    that appeared more than once and the names they had."""
    seen: Dict[str, Dict[str, Any]] = {}
    names: Dict[str, List[str]] = {}
    out: List[Dict[str, Any]] = []
    for member in members:
        uid = member["uid"]
        if uid is None:
            out.append(member)
            continue
        names.setdefault(uid, []).append(member["name"])
        if uid not in seen:
            seen[uid] = member
            out.append(member)
    duplicates = [
        {"uid": uid, "names": sorted({str(n) for n in found}), "conflicting": len({n for n in found}) > 1}
        for uid, found in names.items() if len(found) > 1
    ]
    return out, duplicates


def sort_members(members: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    return sorted(members, key=lambda m: (-(m["power"] or 0), str(m["name"] or "").lower(), m["uid"] or ""))


def build_snapshot(collection: "Any", cfg: Dict[str, Any], version: str,
                   previous: Optional[Dict[str, Any]] = None, key: Optional[str] = None) -> Dict[str, Any]:
    """collection is a collect.Collection; key picks the alliance (default: the first one
    collected). Returns that alliance's snapshot before validation.

    Profiles are refreshed a few members per run. A member whose profile was not asked for this
    run keeps the newest stored one (from this alliance's last good snapshot, or from another
    alliance's if the player moved between them), with that profile's own collectedAt."""
    ac = collection.alliances[key] if key else next(iter(collection.alliances.values()))
    alliance = ac.alliance
    server = alliance["server"]
    reply = ac.roster
    data = reply.data if reply is not None else None
    raw_members, list_key = find_member_list(data)
    members = [normalize_member(m, server) for m in (raw_members or [])]
    members, duplicates = dedupe(members)

    stored = dict(getattr(collection, "stored_profiles", {}) or {})
    stored.update({m.get("uid"): m.get("profile") for m in (previous or {}).get("members") or []
                   if m.get("uid") and isinstance(m.get("profile"), dict)})
    profile_mismatch = []
    carried = 0
    for member in members:
        prof = ac.profiles.get(member["uid"] or "")
        if prof is None:
            old = stored.get(member["uid"])
            if old is not None:
                merge_profile(member, private_scrubbed(old), server)
                carried += 1
            continue
        profile = normalize_profile(prof.data if isinstance(prof.data, dict) else {}, iso(prof.received_at))
        merge_profile(member, profile, server)
        if profile["allianceId"] and profile["allianceId"] != alliance["id"]:
            profile_mismatch.append(member["uid"])

    reported, count_source = None, None
    top_count, top_key = find_count(data, cfg["member_count"]["count_keys"])
    if top_count is not None:
        reported, count_source = top_count, f"roster reply field {top_key}"
    entry = ac.alliance_entry
    entry_count, entry_key = find_count(entry, cfg["member_count"]["count_keys"])
    if entry_count is not None:
        reported, count_source = entry_count, f"server alliance list field {entry_key}"

    return {
        "schema": 2,
        "alliance": {
            "key": alliance["key"],
            "label": alliance["label"],
            "id": alliance["id"],
            "idSource": ac.id_source,
            "tag": (entry or {}).get("abbr") or alliance["tag"],
            "name": (entry or {}).get("alliancename") or alliance.get("name"),
            "server": server,
            "power": as_int((entry or {}).get("fightpower")),
            "serverRank": as_int((entry or {}).get("rank")),
            "reportedMemberCount": reported,
            "memberCountSource": count_source,
        },
        "collectedAt": iso(reply.received_at) if reply is not None else None,
        "run": {
            "collector": version,
            "method": "Official Last Z PC client on a separate observer account",
            "startedAt": iso(collection.started_at),
            "finishedAt": iso(collection.finished_at) if collection.finished_at else None,
            "replyAllianceId": find_alliance_id(data),
            "memberListKey": list_key,
            "rawMemberRows": len(raw_members or []),
            "duplicateUids": duplicates,
            "profilesRequested": ac.profiles_requested,
            "profilesReceived": len(ac.profiles),
            "profilesCarriedForward": carried,
            "profileAllianceMismatch": profile_mismatch,
            "warnings": list(ac.warnings) + list(collection.warnings),
        },
        "members": sort_members(members),
        "notes": [
            "collectedAt is when the game server sent this member list.",
            "It is not anyone's last login or last activity.",
            "activity is \"unknown\" for every member: this feed does not reliably show who is online or when "
            "they were last active. presenceRaw keeps the game's raw values as evidence only.",
        ],
    }

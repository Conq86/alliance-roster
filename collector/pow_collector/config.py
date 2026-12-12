"""Load collector/config.json, with collector/config.local.json (not committed) laid over it."""

from __future__ import annotations

import copy
import json
import re
from pathlib import Path
from typing import Any, Dict, List, Optional

COLLECTOR_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = COLLECTOR_DIR.parent
DEFAULT_CONFIG = COLLECTOR_DIR / "config.json"
LOCAL_CONFIG = COLLECTOR_DIR / "config.local.json"

_ALLIANCE_ID = re.compile(r"^[0-9a-f]{32}$")
_KEY = re.compile(r"^[a-z0-9][a-z0-9_-]*$")
_DIR = re.compile(r"^[a-z0-9_-]+(/[a-z0-9_-]+)*$")
_DOTTED = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$")


class ConfigError(ValueError):
    pass


def deep_merge(base: Dict[str, Any], over: Dict[str, Any]) -> Dict[str, Any]:
    out = copy.deepcopy(base)
    for key, value in over.items():
        if isinstance(value, dict) and isinstance(out.get(key), dict):
            out[key] = deep_merge(out[key], value)
        else:
            out[key] = copy.deepcopy(value)
    return out


def _check_request(where: str, spec: Any) -> None:
    if not isinstance(spec, dict) or not (spec.get("define") or spec.get("cmd")):
        raise ConfigError(f"{where} needs a define or a cmd")
    if "args" in spec and not isinstance(spec["args"], list):
        raise ConfigError(f"{where}.args must be a list")


def _fold_legacy_alliance(cfg: Dict[str, Any]) -> None:
    """Configs from before more than one alliance was collected had a single "alliance" block.
    A config.local.json that still overrides it is applied to the main (first) alliance, so an
    older local file keeps working instead of stopping the daily run."""
    legacy = cfg.pop("alliance", None)
    if legacy is None:
        return
    if not isinstance(legacy, dict):
        raise ConfigError("alliance must be an object; list alliances under \"alliances\" instead")
    if not cfg.get("alliances"):
        cfg["alliances"] = [dict({"key": "p0w", "label": "POW", "dir": "roster", "artwork": True}, **legacy)]
    else:
        cfg["alliances"][0] = dict(cfg["alliances"][0], **legacy)


def validate_alliances(alliances: Any) -> None:
    if not isinstance(alliances, list) or not alliances:
        raise ConfigError("alliances must list at least one alliance")
    keys, ids, dirs, tags = set(), set(), set(), set()
    for i, a in enumerate(alliances):
        where = f"alliances[{i}]"
        if not isinstance(a, dict):
            raise ConfigError(f"{where} must be an object")
        key = a.get("key")
        if not isinstance(key, str) or not _KEY.match(key) or key in keys:
            raise ConfigError(f"{where}.key must be a unique lowercase name such as p0wx")
        keys.add(key)
        aid = a.get("id")
        if aid is not None and (not _ALLIANCE_ID.match(str(aid)) or aid in ids):
            raise ConfigError(f"{where}.id must be a unique 32-character alliance ID, or null to find it by tag")
        ids.add(aid)
        tag = a.get("tag")
        if not isinstance(tag, str) or not tag.strip():
            raise ConfigError(f"{where}.tag must be the alliance's in-game tag, such as P0WX")
        if not isinstance(a.get("server"), int) or isinstance(a.get("server"), bool):
            raise ConfigError(f"{where}.server must be a number")
        if (tag, a["server"]) in tags:
            raise ConfigError(f"{where}: two alliances share the tag {tag} on server {a['server']}")
        tags.add((tag, a["server"]))
        d = a.get("dir")
        if not isinstance(d, str) or not _DIR.match(d) or d == "rankings" or d.startswith("artwork") or d in dirs:
            raise ConfigError(f"{where}.dir must be a unique folder under data/, such as alliances/{key}")
        if any(d.startswith(o + "/") or o.startswith(d + "/") for o in dirs):
            raise ConfigError(f"{where}.dir must not be inside another alliance's folder")
        dirs.add(d)
        if not isinstance(a.get("label"), str) or not a["label"].strip():
            raise ConfigError(f"{where}.label must be the name the website shows, such as POWX")
    if sum(1 for a in alliances if a.get("artwork")) > 1:
        raise ConfigError("only one alliance can have artwork links (artwork: true)")


def alliances(cfg: Dict[str, Any], only: Optional[List[str]] = None) -> List[Dict[str, Any]]:
    """The configured alliances in config order (the first is the main alliance), or just the
    ones named in only."""
    found = list(cfg["alliances"])
    if only:
        known = {a["key"] for a in found}
        unknown = [k for k in only if k not in known]
        if unknown:
            raise ConfigError(f"unknown alliance {', '.join(unknown)}; configured: {', '.join(sorted(known))}")
        found = [a for a in found if a["key"] in only]
    return found


def main_alliance(cfg: Dict[str, Any]) -> Dict[str, Any]:
    return cfg["alliances"][0]


def validate_config(cfg: Dict[str, Any]) -> None:
    _fold_legacy_alliance(cfg)
    validate_alliances(cfg.get("alliances"))
    game = cfg.get("game") or {}
    if not _DOTTED.match(str(game.get("handler", ""))):
        raise ConfigError("game.handler must be a dotted Lua name such as GameMain.Protocal")
    _check_request("roster.request", cfg["roster"]["request"])
    if cfg["member_count"].get("enabled"):
        _check_request("member_count.request", cfg["member_count"]["request"])
    if cfg["profiles"].get("enabled"):
        prof = cfg["profiles"]
        _check_request("profiles.request", prof["request"])
        try:
            per_run, refresh = int(prof["max_per_run"]), float(prof["refresh_after_hours"])
            misses = int(prof["stop_after_misses"])
        except (KeyError, TypeError, ValueError) as exc:
            raise ConfigError(f"profiles settings are missing or not numbers: {exc}") from None
        if per_run < 1 or refresh <= 0 or misses < 1:
            raise ConfigError("profiles.max_per_run, refresh_after_hours and stop_after_misses must be above 0")
    try:
        lo, hi = float(cfg["pacing"]["gap_min_s"]), float(cfg["pacing"]["gap_max_s"])
    except (KeyError, TypeError, ValueError) as exc:
        raise ConfigError(f"pacing.gap_min_s and gap_max_s must be numbers: {exc}") from None
    if not 0 <= lo <= hi:
        raise ConfigError("pacing.gap_min_s must be 0 or more and not above gap_max_s")
    keys = set()
    for name in ("alliance_info", "alliance_tech"):
        if (cfg.get(name) or {}).get("enabled"):
            _check_request(f"{name}.request", cfg[name].get("request"))
    for i, board in enumerate(cfg.get("rankings") or []):
        if board.get("from") == "server-alliance-list":
            # Built from the server alliance list the run already reads: no request of its own.
            if not isinstance(board.get("server"), int):
                raise ConfigError(f"rankings[{i}].server must be a server number")
        else:
            _check_request(f"rankings[{i}]", board)
        key = board.get("key")
        if not isinstance(key, str) or not re.match(r"^[a-z0-9_-]+$", key) or key in keys:
            raise ConfigError(f"rankings[{i}].key must be a unique lowercase name")
        keys.add(key)


def load_config(path: Optional[Path] = None, local: Optional[Path] = None) -> Dict[str, Any]:
    path = path or DEFAULT_CONFIG
    local = LOCAL_CONFIG if local is None else local
    with open(path, encoding="utf-8") as fh:
        cfg = json.load(fh)
    if local and Path(local).exists():
        with open(local, encoding="utf-8") as fh:
            cfg = deep_merge(cfg, json.load(fh))
    validate_config(cfg)
    return cfg


def repo_path(cfg: Dict[str, Any], key: str, root: Optional[Path] = None) -> Path:
    return (root or REPO_ROOT) / cfg["paths"][key]


def alliance_dir(cfg: Dict[str, Any], alliance: Dict[str, Any], root: Optional[Path] = None) -> Path:
    """Where one alliance's roster files live: data/<dir>/ (latest.json, status.json, growth.json, history/)."""
    return repo_path(cfg, "data_dir", root) / alliance["dir"]

"""Load collector/config.json, with collector/config.local.json (not committed) laid over it."""

from __future__ import annotations

import copy
import json
import re
from pathlib import Path
from typing import Any, Dict, Optional

COLLECTOR_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = COLLECTOR_DIR.parent
DEFAULT_CONFIG = COLLECTOR_DIR / "config.json"
LOCAL_CONFIG = COLLECTOR_DIR / "config.local.json"

_ALLIANCE_ID = re.compile(r"^[0-9a-f]{32}$")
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


def validate_config(cfg: Dict[str, Any]) -> None:
    alliance = cfg.get("alliance") or {}
    if not _ALLIANCE_ID.match(str(alliance.get("id", ""))):
        raise ConfigError("alliance.id must be the 32-character alliance ID")
    if not isinstance(alliance.get("server"), int):
        raise ConfigError("alliance.server must be a number")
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
    for i, board in enumerate(cfg.get("rankings") or []):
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

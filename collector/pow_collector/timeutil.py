"""Time helpers. Every stored time is UTC in ISO 8601 with a trailing Z."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).replace(microsecond=0).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_iso(text: str) -> datetime:
    return datetime.strptime(text, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)


def epoch_to_iso(value: Any) -> Optional[str]:
    """Convert a game timestamp to ISO text.

    Game servers send either seconds or milliseconds since 1970. Anything that is not a
    plausible time (zero, negative, text, before 2015) gives None rather than a made-up date.
    """
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        if isinstance(value, str) and value.isdigit():
            value = int(value)
        else:
            return None
    if value <= 0:
        return None
    seconds = value / 1000 if value >= 1e12 else value
    if seconds < 1_420_070_400:  # 2015-01-01: older values are counters, not dates
        return None
    try:
        return iso(datetime.fromtimestamp(seconds, tz=timezone.utc))
    except (OverflowError, OSError, ValueError):
        return None

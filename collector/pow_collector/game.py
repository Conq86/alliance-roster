"""Find, start and close the Last Z PC client."""

from __future__ import annotations

import logging
import subprocess
import time
from typing import Iterable, Optional

log = logging.getLogger("pow.game")


class GameNotReady(RuntimeError):
    """The game is not running and could not be started. Nothing was sent to the game server."""


class WrongAccount(RuntimeError):
    """The game is logged in to an account other than the spare observer account. Nothing was sent."""


def find_pid(process_name: str) -> Optional[int]:
    import frida

    wanted = process_name.lower()
    for proc in frida.get_local_device().enumerate_processes():
        if proc.name.lower() == wanted:
            return proc.pid
    return None


def ensure_running(game_cfg: dict, allow_launch: bool) -> bool:
    """Return True if this call started the game. Raises if it is not running and can't be started."""
    if find_pid(game_cfg["process"]) is not None:
        return False
    launch = game_cfg.get("launch")
    if not allow_launch or not launch:
        raise GameNotReady(
            f"{game_cfg['process']} is not running. Open Last Z on the observer account, "
            "or set game.launch in collector/config.local.json and pass --launch."
        )
    log.info("starting the game: %s", launch)
    try:
        subprocess.Popen([launch], close_fds=True)
    except OSError as exc:
        raise GameNotReady(f"could not start the game from game.launch ({launch}): {exc}") from exc
    deadline = time.monotonic() + float(game_cfg["launch_wait_s"])
    while time.monotonic() < deadline:
        time.sleep(5)
        if find_pid(game_cfg["process"]) is not None:
            return True
    raise GameNotReady(f"{game_cfg['process']} did not start within {game_cfg['launch_wait_s']}s")


def close(game_cfg: dict) -> None:
    import frida

    pid = find_pid(game_cfg["process"])
    if pid is not None:
        log.info("closing the game (pid %s)", pid)
        frida.get_local_device().kill(pid)


def check_account(link, game_cfg: dict, alliance_ids: Iterable[str]) -> dict:
    """Refuse to read with any account but the spare observer account. Reads only the client's own
    memory, so nothing is sent. With game.observer_uid set, the logged-in player ID must match it.
    Without it, the account must not be a member of an alliance the collector reads, because the
    only account on this PC in P0W or P0WX is a real member's (Shawn's main)."""
    own_alliance = link.own_alliance_id()
    want_uid = str(game_cfg.get("observer_uid") or "").strip()
    uid = ""
    if want_uid:
        uid = str(link.own_account().get("uid") or "")
        if not uid:
            raise WrongAccount("could not read the logged-in player ID to compare with game.observer_uid; "
                               "nothing was sent. Run `python -m pow_collector check` to see what the client reports.")
        if uid != want_uid:
            raise WrongAccount(f"the game is logged in to player {uid}, not the spare account {want_uid}; "
                               "nothing was sent. Log the PC's Last Z client in to the spare account.")
    elif own_alliance and own_alliance in {a for a in alliance_ids if a}:
        raise WrongAccount("the game is logged in to an account in an alliance the collector reads "
                           "(a real member's account, not the spare one); nothing was sent. "
                           "Log the PC's Last Z client in to the spare account.")
    log.info("account check passed (player %s, alliance %s)", uid or "not compared", own_alliance or "none")
    return {"uid": uid, "allianceId": own_alliance}

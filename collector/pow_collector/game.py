"""Find, start and close the Last Z PC client."""

from __future__ import annotations

import logging
import ntpath
import subprocess
import time
from typing import Iterable, Optional

log = logging.getLogger("pow.game")


class GameNotReady(RuntimeError):
    """The game is not running and could not be started. Nothing was sent to the game server."""


class NotLoggedIn(GameNotReady):
    """The game is running and its network module is loaded, but no player is logged in (the
    client is at its login screen or was disconnected). Nothing was sent to the game server."""


class WrongAccount(RuntimeError):
    """The game is logged in to an account other than the spare observer account. Nothing was sent."""


def find_pid(process_name: str) -> Optional[int]:
    import frida

    wanted = process_name.lower()
    for proc in frida.get_local_device().enumerate_processes():
        if proc.name.lower() == wanted:
            return proc.pid
    return None


def _starts_game_directly(launch: str, process_name: str) -> bool:
    """True when game.launch points at the game executable itself rather than the Last Z.exe stub."""
    name = str(launch).replace("\\", "/").rsplit("/", 1)[-1]
    return name.lower() == process_name.lower()


DIRECT_START_HINT = (
    "Started directly, Survival.exe quits itself at its update check (seen on 2026-12-14). "
    "Set game.launch in collector/config.local.json to the Last Z.exe launcher stub, the file the "
    "desktop shortcut opens (for example C:\\Users\\<you>\\AppData\\Local\\Last Z\\Last Z.exe)."
)


def ensure_running(game_cfg: dict, allow_launch: bool) -> bool:
    """Return True if this call started the game. Raises GameNotReady if it is not running and
    can't be started, or if it started and then quit by itself.

    game.launch must be the Last Z.exe stub (what the desktop shortcut opens). The stub runs the
    game's update check and then starts Survival.exe. Starting Survival.exe directly makes the game
    quit itself about 10 seconds in, at that update check, so a process that merely appeared is not
    proof the game started: it has to stay up for game.launch_settle_s seconds."""
    process = game_cfg["process"]
    if find_pid(process) is not None:
        return False
    launch = game_cfg.get("launch")
    if not allow_launch or not launch:
        raise GameNotReady(
            f"{process} is not running. Open Last Z on the observer account, "
            "or set game.launch in collector/config.local.json and pass --launch."
        )
    direct = _starts_game_directly(launch, process)
    if direct:
        log.warning("game.launch starts %s directly; this usually quits at the update check. %s", process,
                    DIRECT_START_HINT)
    log.info("starting the game: %s", launch)
    workdir = ntpath.dirname(str(launch)) or None  # the game is Windows-only; ntpath takes / and \
    try:
        subprocess.Popen([launch], cwd=workdir, close_fds=True)
    except OSError as exc:
        raise GameNotReady(f"could not start the game from game.launch ({launch}): {exc}") from exc

    deadline = time.monotonic() + float(game_cfg["launch_wait_s"])
    pid = None
    while pid is None:
        if time.monotonic() >= deadline:
            raise GameNotReady(f"{process} did not start within {game_cfg['launch_wait_s']}s after "
                               f"opening {launch}")
        time.sleep(5)
        pid = find_pid(process)

    settle_s = float(game_cfg.get("launch_settle_s", 30))
    settled_at = time.monotonic() + settle_s
    while time.monotonic() < settled_at:
        time.sleep(2)
        if find_pid(process) is None:
            reason = f"{process} started (pid {pid}) and quit by itself within {settle_s:.0f}s."
            raise GameNotReady(f"{reason} {DIRECT_START_HINT}" if direct else
                               f"{reason} Check the game's Player.log for why it closed.")
    log.info("game started (pid %s) and stayed up for %.0fs", pid, settle_s)
    return True


def close(game_cfg: dict, wait_s: float = 30.0) -> None:
    """Close the game and wait until its process is gone, so a start right after is a real start."""
    import frida

    pid = find_pid(game_cfg["process"])
    if pid is None:
        return
    log.info("closing the game (pid %s)", pid)
    frida.get_local_device().kill(pid)
    deadline = time.monotonic() + wait_s
    while find_pid(game_cfg["process"]) is not None:
        if time.monotonic() >= deadline:
            raise GameNotReady(f"{game_cfg['process']} (pid {pid}) did not close within {wait_s:.0f}s")
        time.sleep(1)


def logged_in_uid(link) -> str:
    """The logged-in player's ID, or "" when the client has no player logged in. Sends nothing."""
    try:
        return str(link.own_account().get("uid") or "")
    except Exception as exc:  # an unreadable player object is what a logged-out client looks like
        log.info("player not readable yet: %s", exc)
        return ""


def wait_until_logged_in(link, timeout: float) -> str:
    """Wait until a player is logged in and return its ID. The network module, message names and
    reply handler load before login, so "ready" alone doesn't mean a player is in the game: on
    2026-12-18 the client was disconnected back to its login screen and stayed there for days
    while every hourly run found it "ready". Raises NotLoggedIn; nothing is sent either way."""
    deadline = time.monotonic() + timeout
    while True:
        uid = logged_in_uid(link)
        if uid:
            return uid
        if time.monotonic() >= deadline:
            raise NotLoggedIn(
                f"Last Z is open but no player is logged in after {timeout:.0f}s (the client is at its "
                "login screen or was disconnected); nothing was sent."
            )
        time.sleep(5)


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

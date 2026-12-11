"""Find, start and close the Last Z PC client."""

from __future__ import annotations

import logging
import subprocess
import time
from typing import Optional

log = logging.getLogger("pow.game")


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
        raise RuntimeError(
            f"{game_cfg['process']} is not running. Open Last Z on the observer account, "
            "or set game.launch in collector/config.local.json and pass --launch."
        )
    log.info("starting the game: %s", launch)
    subprocess.Popen([launch], close_fds=True)
    deadline = time.monotonic() + float(game_cfg["launch_wait_s"])
    while time.monotonic() < deadline:
        time.sleep(5)
        if find_pid(game_cfg["process"]) is not None:
            return True
    raise RuntimeError(f"{game_cfg['process']} did not start within {game_cfg['launch_wait_s']}s")


def close(game_cfg: dict) -> None:
    import frida

    pid = find_pid(game_cfg["process"])
    if pid is not None:
        log.info("closing the game (pid %s)", pid)
        frida.get_local_device().kill(pid)

"""Commit the data files and push them to GitHub with the PC's own git sign-in."""

from __future__ import annotations

import logging
import subprocess
from pathlib import Path
from typing import Iterable, List

log = logging.getLogger("pow.publish")


class PublishError(RuntimeError):
    pass


def git(repo: Path, *args: str, check: bool = True) -> subprocess.CompletedProcess:
    proc = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True)
    if check and proc.returncode != 0:
        raise PublishError(f"git {' '.join(args)} failed: {proc.stderr.strip() or proc.stdout.strip()}")
    return proc


def current_branch(repo: Path) -> str:
    return git(repo, "rev-parse", "--abbrev-ref", "HEAD").stdout.strip()


def check_branch(repo: Path, branch: str) -> None:
    here = current_branch(repo)
    if here != branch:
        raise PublishError(f"the checkout is on {here!r}; scheduled runs publish from {branch!r} only")


def sync(repo: Path, remote: str, branch: str) -> None:
    """Bring the checkout up to date before collecting, so changes are compared with the newest roster."""
    check_branch(repo, branch)
    git(repo, "pull", "--rebase", "--autostash", remote, branch)


def publish(repo: Path, paths: Iterable[Path], message: str, remote: str, branch: str, attempts: int = 3) -> bool:
    """Commit only the given files and push. Returns False when nothing changed."""
    check_branch(repo, branch)
    rel: List[str] = [str(Path(p).resolve().relative_to(Path(repo).resolve())) for p in paths]
    if not rel:
        return False
    git(repo, "add", "--", *rel)
    if git(repo, "diff", "--cached", "--quiet", "--", *rel, check=False).returncode == 0:
        log.info("nothing new to publish")
        return False
    git(repo, "commit", "-m", message, "--", *rel)
    for attempt in range(1, attempts + 1):
        pushed = git(repo, "push", remote, f"HEAD:{branch}", check=False)
        if pushed.returncode == 0:
            log.info("pushed to %s/%s", remote, branch)
            return True
        log.warning("push %d failed: %s", attempt, pushed.stderr.strip())
        git(repo, "pull", "--rebase", "--autostash", remote, branch)
    raise PublishError(f"could not push after {attempts} tries")

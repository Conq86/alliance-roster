"""Starting the game unattended: a process that appears and then quits is a failed start, and a
game.launch that points at Survival.exe itself gets the reason (it quits at the update check)."""

import pytest

from pow_collector import game as game_mod

STUB = r"C:\Users\shawn\AppData\Local\Last Z\Last Z.exe"
DIRECT = r"C:\Users\shawn\AppData\Local\Last Z\Game\Survival.exe"


def cfg(launch, **extra):
    c = {"process": "Survival.exe", "launch": launch, "launch_wait_s": 180, "launch_settle_s": 30}
    c.update(extra)
    return c


class FakeClock:
    def __init__(self):
        self.now = 0.0

    def monotonic(self):
        return self.now

    def sleep(self, s):
        self.now += s


@pytest.fixture
def world(monkeypatch):
    """pids(t) says which pid Survival.exe has at time t (None = not running)."""
    clock = FakeClock()
    state = {"pids": lambda t: None, "popen": []}
    monkeypatch.setattr(game_mod.time, "monotonic", clock.monotonic)
    monkeypatch.setattr(game_mod.time, "sleep", clock.sleep)
    monkeypatch.setattr(game_mod, "find_pid", lambda name: state["pids"](clock.now))

    def popen(args, cwd=None, close_fds=True):
        state["popen"].append((args, cwd))
    monkeypatch.setattr(game_mod.subprocess, "Popen", popen)
    state["clock"] = clock
    return state


def test_already_running_is_left_alone(world):
    world["pids"] = lambda t: 4242
    assert game_mod.ensure_running(cfg(STUB), allow_launch=True) is False
    assert world["popen"] == []


def test_launcher_stub_start_that_stays_up_works(world):
    # Dec 14 test A: Last Z.exe started Survival.exe within 5 s and it stayed up.
    world["pids"] = lambda t: 19572 if t >= 4 else None
    assert game_mod.ensure_running(cfg(STUB), allow_launch=True) is True
    args, cwd = world["popen"][0]
    assert args == [STUB]
    assert cwd == r"C:\Users\shawn\AppData\Local\Last Z"
    assert world["clock"].now >= 5 + 30  # waited out the settle time


def test_direct_start_that_quits_at_update_check_fails_with_the_reason(world):
    # Dec 14 test B and the Dec 14 6:47 AM run: Survival.exe appeared, then quit itself ~10 s in.
    world["pids"] = lambda t: 44940 if 4 <= t < 14 else None
    with pytest.raises(game_mod.GameNotReady) as err:
        game_mod.ensure_running(cfg(DIRECT), allow_launch=True)
    msg = str(err.value)
    assert "quit by itself" in msg and "Last Z.exe" in msg and "update check" in msg


def test_stub_start_that_quits_points_to_player_log_not_the_stub_hint(world):
    world["pids"] = lambda t: 777 if 4 <= t < 10 else None
    with pytest.raises(game_mod.GameNotReady) as err:
        game_mod.ensure_running(cfg(STUB), allow_launch=True)
    assert "quit by itself" in str(err.value) and "Player.log" in str(err.value)


def test_game_that_never_appears_times_out(world):
    with pytest.raises(game_mod.GameNotReady) as err:
        game_mod.ensure_running(cfg(STUB), allow_launch=True)
    assert "did not start within 180s" in str(err.value)


def test_no_launch_path_or_flag_is_not_ready(world):
    with pytest.raises(game_mod.GameNotReady):
        game_mod.ensure_running(cfg(None), allow_launch=True)
    with pytest.raises(game_mod.GameNotReady):
        game_mod.ensure_running(cfg(STUB), allow_launch=False)
    assert world["popen"] == []


def test_popen_error_is_not_ready(world, monkeypatch):
    def boom(*a, **k):
        raise OSError("not found")
    monkeypatch.setattr(game_mod.subprocess, "Popen", boom)
    with pytest.raises(game_mod.GameNotReady):
        game_mod.ensure_running(cfg(STUB), allow_launch=True)


@pytest.mark.parametrize("launch,direct", [
    (DIRECT, True), ("C:/Games/LastZ/survival.EXE", True), (STUB, False), ("Survival.exe", True),
])
def test_direct_start_detection(launch, direct):
    assert game_mod._starts_game_directly(launch, "Survival.exe") is direct


class Link:
    def __init__(self, uids):
        self.uids = list(uids)

    def own_account(self):
        uid = self.uids.pop(0) if len(self.uids) > 1 else self.uids[0]
        if isinstance(uid, Exception):
            raise uid
        return {"uid": uid}


def test_wait_until_logged_in_waits_for_the_player(world):
    assert game_mod.wait_until_logged_in(Link(["", RuntimeError("Player is nil"), "1638345312000864"]), 60) == "1638345312000864"


def test_wait_until_logged_in_gives_up_with_the_reason(world):
    with pytest.raises(game_mod.NotLoggedIn) as err:
        game_mod.wait_until_logged_in(Link([""]), 30)
    assert "no player is logged in" in str(err.value)
    assert isinstance(err.value, game_mod.GameNotReady)


def test_close_waits_until_the_process_is_gone(world, monkeypatch):
    import sys, types
    killed = []
    fake_frida = types.SimpleNamespace(get_local_device=lambda: types.SimpleNamespace(kill=killed.append))
    monkeypatch.setitem(sys.modules, "frida", fake_frida)
    world["pids"] = lambda t: 20116 if t < 3 else None
    game_mod.close({"process": "Survival.exe"})
    assert killed == [20116] and world["clock"].now >= 3


def test_close_that_never_finishes_is_not_ready(world, monkeypatch):
    import sys, types
    monkeypatch.setitem(sys.modules, "frida", types.SimpleNamespace(
        get_local_device=lambda: types.SimpleNamespace(kill=lambda pid: None)))
    world["pids"] = lambda t: 20116
    with pytest.raises(game_mod.GameNotReady):
        game_mod.close({"process": "Survival.exe"}, wait_s=10)

"""End to end: the real agent.js and pow.lua inside a running process that uses a real Lua library.

fakegame.c stands in for Survival.exe: it calls lua_pcallk every frame and delivers "server"
replies through GameMain.Protocal, the same shape as the Last Z client. Frida attaches to it and
the whole collector runs against it. Skipped where Frida, a C compiler or Lua 5.4 is missing.
"""

import ctypes.util
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

frida = pytest.importorskip("frida")

from pow_collector.collect import Options, run_collection, wait_until_ready
from pow_collector.link import GameLink
from pow_collector.normalize import build_snapshot
from pow_collector.validate import validate

from .helpers import AID, cfg

HERE = Path(__file__).resolve().parent / "e2e"
pytestmark = pytest.mark.skipif(
    not sys.platform.startswith("linux") or shutil.which("cc") is None
    or not Path("/lib/x86_64-linux-gnu/liblua5.4.so.0").exists(),
    reason="needs Linux, a C compiler and liblua5.4",
)


@pytest.fixture
def game(tmp_path):
    exe = tmp_path / "fakegame"
    subprocess.run(["cc", "-O1", "-o", str(exe), str(HERE / "fakegame.c"), "-ldl"], check=True)
    proc = subprocess.Popen([str(exe), str(HERE / "game.lua")], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    assert proc.stdout.readline().strip() == "ready"
    yield proc
    proc.kill()
    proc.wait()


def test_collect_through_real_agent(game):
    c = cfg(game__process="fakegame", game__module="liblua5.4.so.0.0.0")
    c["pacing"] = {"gap_min_s": 0.01, "gap_max_s": 0.05}
    link = GameLink(c["game"])
    try:
        info = link.attach()
        assert info["ok"] and info["registry"] == -1001000  # no xlua export here: the default index is used
        boot = link.bootstrap()
        assert boot["ok"] and boot["lua"] == "Lua 5.4"
        assert boot["handler"]["ok"] and boot["capture"]["ok"]
        assert wait_until_ready(link, 10)["handler"] is True

        collection = run_collection(link, c, Options(), sleep=lambda s: None)
        snap = build_snapshot(collection, c, "e2e")
        snap["validation"] = validate(snap, None, c)
        assert snap["validation"]["ok"], snap["validation"]
        assert snap["validation"]["completeness"] == "verified"
        assert [m["name"] for m in snap["members"]] == ["RuthlessX", "Conq86", "仈仟"]
        assert snap["members"][1]["uid"] == "1703200000000713"  # a numeric ID came through exactly
        assert all(m["profile"] and m["profile"]["powerBreakdown"]["vehicle"] == 9 for m in snap["members"])
        stats = link.agent_stats()
        assert stats["captured"] >= 5 and stats["errors"] == 0, stats

        # discovery: the game's own requests are recorded, and the original send is restored after
        link.eval("__pow.logOutbound(true)")
        link.request({"cmd": "server.battle.score.info", "args": [1]})
        log = link.eval("__pow.drainOutbound()")
        assert log[0]["cmd"] == "server.battle.score.info" and log[0]["args"] == [1]
    finally:
        link.close()
    assert game.poll() is None, game.stderr.read()  # the game kept running through all of it


def test_game_closing_mid_run_is_an_error_not_a_hang(game):
    from pow_collector.link import LinkError

    c = cfg(game__process="fakegame", game__module="liblua5.4.so.0.0.0")
    link = GameLink(c["game"])
    try:
        link.attach()
        link.bootstrap()
        game.kill()
        with pytest.raises(LinkError):
            link.wait_reply(["al.rank"], None, timeout=20)
    finally:
        link.close()

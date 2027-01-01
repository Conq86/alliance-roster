"""Runs pow.lua in real Lua 5.3 and 5.4 (through lupa) against a stand-in for the game's globals."""

import json
from pathlib import Path

import pytest

lupa = pytest.importorskip("lupa")

from pow_collector.luaval import lua_literal

POW = (Path(__file__).resolve().parent.parent / "agent" / "pow.lua").read_text(encoding="utf-8")
VERSIONS = []
for name in ("lua53", "lua54"):
    try:
        VERSIONS.append(__import__(f"lupa.{name}", fromlist=["LuaRuntime"]))
    except ImportError:
        pass

GAME = """
sent = {}
SFSNetwork = { SendMessage = function(cmd, ...) sent[#sent + 1] = { cmd = cmd, args = { ... } } end }
MsgDefines = { AlRank = "al.rank" }
GameMain = { Protocal = function(cmd, data) end }
"""


@pytest.fixture(params=VERSIONS, ids=lambda m: m.__name__.split(".")[-1])
def lua(request):
    rt = request.param.LuaRuntime(unpack_returned_tuples=True)
    rt.execute(GAME)
    loaded = json.loads(rt.execute(POW))
    assert loaded["ok"] is True
    return rt


def call(lua, expr):
    return json.loads(lua.execute(f"return __pow.json({expr})"))


def test_json_values(lua):
    out = call(lua, '{ s = "a\\"b\\\\c\\n\\1", i = 1703227458000713, f = 1.5, t = true, arr = {1, 2, 3}, '
                    'empty = {}, nested = { x = { y = "z" } }, fn = function() end }')
    assert out == {"s": 'a"b\\c\n\x01', "i": 1703227458000713, "f": 1.5, "t": True, "arr": [1, 2, 3],
                   "empty": {}, "nested": {"x": {"y": "z"}}, "fn": None}


def test_json_sparse_and_numeric_keys_become_objects(lua):
    assert call(lua, "{ [1] = 'a', [3] = 'c' }") == {"1": "a", "3": "c"}


def test_json_unicode_and_bad_bytes(lua):
    assert call(lua, lua_literal("仈仟 ŁIØN ¥")) == "仈仟 ŁIØN ¥"
    if lua.eval("_VERSION") != "Lua 5.1":
        assert call(lua, '"ok\\255"') == "ok?"


def test_json_cycles_are_cut(lua):
    lua.execute("loop = { name = 'x' }; loop.self = loop")
    assert call(lua, "loop") == {"name": "x", "self": None}


def test_json_nan_and_huge(lua):
    assert call(lua, "{ a = 0/0, b = math.huge }") == {"a": None, "b": None}


def test_request_uses_define_and_watches_reply(lua):
    sent = call(lua, '__pow.request({ define = "AlRank", args = {"6e999ab705b6409b81d480b0b27c7718"} })')
    assert sent == {"ok": True, "cmd": "al.rank"}
    assert lua.eval("sent[1].cmd") == "al.rank"
    assert lua.eval("sent[1].args[1]") == "6e999ab705b6409b81d480b0b27c7718"
    body = lua.eval('__pow.capture("al.rank", { allianceId = "x", list = { { uid = "1", name = "A" } } })')
    assert json.loads(body) == {"cmd": "al.rank", "data": {"allianceId": "x", "list": [{"uid": "1", "name": "A"}]}}
    assert lua.eval('__pow.capture("other.cmd", {})') is None


def test_request_falls_back_to_cmd_and_extra_replies(lua):
    sent = call(lua, '__pow.request({ define = "Missing", cmd = "get.new.user.info", args = {"123"}, replies = {"migrate.user.info"} })')
    assert sent["cmd"] == "get.new.user.info"
    assert lua.eval('__pow.capture("migrate.user.info", {uid = "123"})') is not None


def test_request_reports_missing_network(lua):
    lua.execute("SFSNetwork = nil")
    out = call(lua, '__pow.request({ cmd = "al.rank" })')
    assert out["ok"] is False and "SFSNetwork" in out["error"]


def test_request_reports_send_error(lua):
    lua.execute("SFSNetwork.SendMessage = function() error('boom') end")
    out = call(lua, '__pow.request({ cmd = "al.rank" })')
    assert out["ok"] is False and "boom" in out["error"]


def test_status(lua):
    out = call(lua, "__pow.status()")
    assert out["network"] and out["msgDefines"] and out["handler"]


def test_outbound_logging_wraps_and_restores(lua):
    lua.execute("original_send = SFSNetwork.SendMessage")
    assert call(lua, "__pow.logOutbound(true)")["logging"] is True
    lua.execute('SFSNetwork.SendMessage("alliance.rank", 0, "x")')
    assert lua.eval("sent[#sent].cmd") == "alliance.rank"  # the game's call still goes through
    log = call(lua, "__pow.drainOutbound()")
    assert log[0]["cmd"] == "alliance.rank" and log[0]["args"] == [0, "x"] and log[0]["argc"] == 2
    assert call(lua, "__pow.drainOutbound()") == {}
    call(lua, "__pow.logOutbound(false)")
    assert lua.eval("SFSNetwork.SendMessage == original_send") is True


def test_watch_all(lua):
    call(lua, "__pow.setWatch({}, true)")
    assert lua.eval('__pow.capture("anything", 5)') == '{"cmd":"anything","data":5}'
    call(lua, "__pow.setWatch({}, false)")
    assert lua.eval('__pow.capture("anything", 5)') is None


def test_reload_keeps_state(lua):
    call(lua, '__pow.setWatch({"al.rank"}, false)')
    lua.execute(POW)
    assert lua.eval('__pow.capture("al.rank", 1)') is not None


def test_lua_literal_round_trip(lua):
    value = {"cmd": "x", "args": ["a\"b", 713, True, ["nested", "仈仟"]], "if": "keyword key"}
    lua.execute(f"rt_value = {lua_literal(value)}")
    assert call(lua, "rt_value") == value


def test_own_alliance_reads_the_client_and_sends_nothing(lua):
    lua.execute('LuaEntry = { Player = { GetAllianceUid = function(self) return "521cf73e40234505a99f8ae2fae61bb7" end } }')
    assert call(lua, "__pow.ownAlliance()") == {"ok": True, "id": "521cf73e40234505a99f8ae2fae61bb7"}
    lua.execute('LuaEntry = { Player = { allianceId = "" } }')
    assert call(lua, "__pow.ownAlliance()") == {"ok": True, "id": ""}
    lua.execute("LuaEntry = nil")
    assert call(lua, "__pow.ownAlliance()")["ok"] is False
    assert call(lua, "sent") == {}


def test_alliance_tech_table_uses_the_tables_own_columns(lua):
    assert call(lua, "__pow.allianceTechTable()")["ok"] is False  # not loaded: a clear error, not a guess
    lua.execute("""
      package.loaded["LuaDatatable.alScienceTab"] = {
        index = { id = {1, "number"}, name = {2, "number"}, description = {3, "number"}, max_lv = {4, "number"},
                  tab = {5, "number"}, info = {6, "string"} },
        data = { [2050100] = { 2050100, 200500, 220100, 10, 2, "1;+1%" } } }
      Localization = { GetString = function(self, id) return ({["200500"] = "Stronger Armor", ["220100"] = "Rider DEF"})[id] end }
    """)
    out = call(lua, "__pow.allianceTechTable()")
    assert out == {"ok": True, "rows": [{"id": 2050100, "name": 200500, "description": 220100, "max_lv": 10, "tab": 2,
                                         "info": "1;+1%", "nameText": "Stronger Armor", "effectText": "Rider DEF"}]}
    assert call(lua, "sent") == {}


def test_own_account_reads_the_player_id_and_sends_nothing(lua):
    lua.execute('LuaEntry = { Player = { GetUid = function(self) return 4242000713 end } }')
    assert call(lua, "__pow.ownAccount()") == {"ok": True, "uid": "4242000713"}
    lua.execute('LuaEntry = { Player = { uid = "1234567890000864" } }')
    assert call(lua, "__pow.ownAccount()") == {"ok": True, "uid": "1234567890000864"}
    lua.execute('LuaEntry = { Player = { } }')
    assert call(lua, "__pow.ownAccount()") == {"ok": True, "uid": ""}


def test_base64_matches_python(lua):
    import base64
    for raw in (b"", b"a", b"ab", b"abc", b"\x00\x80\xff\x10", bytes(range(256))):
        lit = "".join("\\%d" % b for b in raw)
        assert lua.execute(f'return __pow.base64("{lit}")') == base64.b64encode(raw).decode()


def test_bytes_replies_keep_every_byte(lua):
    import base64
    lua.execute('__pow.setWatch({"world.get.new", "other"}, false)')
    lua.execute('__pow.setBytes({"world.get.new"})')
    body = json.loads(lua.execute('return __pow.capture("world.get.new", {points = {"\\8\\200\\255ab", "plain"}})'))
    assert body["data"]["points"][0] == {"$b64": base64.b64encode(b"\x08\xc8\xffab").decode()}
    assert body["data"]["points"][1] == "plain"
    other = json.loads(lua.execute('return __pow.capture("other", {s = "\\200x"})'))
    assert other["data"]["s"] == "?x"


def test_request_with_bytes_marks_its_replies(lua):
    import base64
    lua.execute('__pow.request({cmd = "world.get.new", args = {1, 2}, bytes = true})')
    body = json.loads(lua.execute('return __pow.capture("world.get.new", {p = "\\255"})'))
    assert body["data"]["p"] == {"$b64": base64.b64encode(b"\xff").decode()}

"""Alliance info, alliance tech and alliance leaderboards: what is sent, what is saved, and what is refused.

Alliance tech (science.data.refresh) has no alliance argument and its reply no alliance ID, so it must
only ever be sent and saved when the observer account is a member of that alliance."""
import random
from datetime import timedelta

import pytest

from pow_collector import __main__ as cli
from pow_collector.alliance_reads import build_info, build_tech, public_alliance_board, tech_catalog, tech_due
from pow_collector.collect import Options, run_collection
from pow_collector.config import ConfigError, load_config, validate_config
from pow_collector.store import read_json
from pow_collector.timeutil import iso, utc_now

from .helpers import AID, FakeGame, cfg, member, no_sleep, roster
from .test_alliances import game as two_alliance_game

NOW = utc_now()
TABLE = [  # three rows in the shape of the client's alScienceTab (2026-12-12)
    {"id": 2030100, "nameText": "Mobility Enhancement", "effectText": "Rider ATK", "tab": 2, "position": "6;1",
     "max_lv": 5, "info": "1;+1%|2;+2%|3;+3%|4;+4%|5;+5%"},
    {"id": 2050100, "nameText": "Stronger Armor", "effectText": "Rider DEF", "tab": 2, "position": "7;1",
     "max_lv": 10, "info": "|".join(f"{i};+{i}%" for i in range(1, 11))},
    {"id": 1010100, "nameText": "Go Hand in Hand", "effectText": "Allied Help Duration", "tab": 1, "position": "1;2",
     "max_lv": 1, "info": "1;+150s"},
]
TECH_REPLY = {"allianceScience": [
    {"scienceId": 2030100, "level": 4, "para1": "35003", "para2": "4"},
    {"scienceId": 2050100, "level": 4, "para1": "35007", "para2": "4"},
    {"scienceId": 1010100, "level": 0, "para1": "30001", "para2": "0"},
]}
INFO_REPLY = {"uid": AID, "abbr": "P0W", "name": "iCe", "fightPower": 22774467614, "curMember": 98, "maxMember": 100,
              "leaderUid": "1167476734000713", "leaderName": "RuthlessX", "giftLevel": 25, "giftExp": 54309355,
              "giftMaxExp": 1107200000, "powerRestrictionN": 199999999, "castleRestrictionN": 29, "createServer": 713,
              "createTime": 1775153596623, "announce": "NAP list", "intro": "Join iCe"}
P0W_ALLIANCE = {"key": "p0w", "label": "POW", "tag": "P0W", "id": AID, "server": 713}


def game(own=""):
    def al_rank(args):
        return [("al.rank", roster([member("1703227458000713", "RuthlessX", 250_000_000, 5)]))]

    def state_list(args):
        return [("alliance.rank.limit", {"allianceRanking": [
            {"uid": AID, "abbr": "P0W", "alliancename": "iCe", "curMember": 1, "fightpower": 999, "rank": 1,
             "serverId": 713, "leader": "RuthlessX"},
            {"uid": "f" * 32, "abbr": "ZRPX", "alliancename": "Z", "curMember": 90, "fightpower": 500, "rank": 2,
             "serverId": 713, "leader": "Z1"}]})]

    g = FakeGame({"al.rank": al_rank, "alliance.rank.limit": state_list,
                  "get.al.info": lambda a: [("get.al.info", dict(INFO_REPLY, uid=a[0]))],
                  "science.data.refresh": lambda a: [("science.data.refresh", TECH_REPLY)],
                  "kill.al.rank": lambda a: [("kill.al.rank", {"allianceRanking": [
                      {"uid": AID, "abbr": "P0W", "alliancename": "iCe", "armyKill": 270281400, "rank": 1,
                       "serverId": 713, "curMember": 98}]})]})
    g.own_alliance = own
    g.tech_table_rows = TABLE
    return g


def run(g, c=None, **opts):
    c = c or cfg()
    return run_collection(g, c, Options(profiles=False, rankings=False, **opts), sleep=no_sleep, rng=random.Random(2))


def test_tech_is_not_sent_when_the_observer_is_not_a_member():
    g = game(own="521cf73e40234505a99f8ae2fae61bb7")  # the observer's own alliance on server 864
    col = run(g)
    ac = col.alliances["p0w"]
    assert "science.data.refresh" not in [cmd for cmd, _ in g.sent]
    assert ac.tech is None and "not in P0W" in ac.tech_note
    assert "allianceTechTable" not in g.evals  # nothing more read than needed


def test_tech_is_read_and_saved_only_for_a_member():
    g = game(own=AID)
    col = run(g)
    ac = col.alliances["p0w"]
    assert [cmd for cmd, _ in g.sent].count("science.data.refresh") == 1
    assert ac.tech_membership == {"before": AID, "after": AID}
    doc = build_tech(ac.tech.data, tech_catalog(col.tech_table), ac.alliance, ac.tech.received_at, ac.tech_membership)
    assert doc["validation"]["ok"], doc["validation"]
    first = doc["nodes"][0]
    assert first["tab"] == "Develop" and first["name"] == "Go Hand in Hand" and first["value"] is None
    armor = next(n for n in doc["nodes"] if n["id"] == 2050100)
    assert armor == {"id": 2050100, "name": "Stronger Armor", "tab": "Combat", "position": [7, 1], "level": 4,
                     "maxLevel": 10, "effect": "Rider DEF", "value": "+4%", "maxValue": "+10%", "effectId": 35007,
                     "gameValue": "4"}


def test_tech_is_rejected_if_the_account_changed_alliance_during_the_read():
    doc = build_tech(TECH_REPLY, tech_catalog(TABLE), P0W_ALLIANCE, NOW, {"before": AID, "after": "other"})
    assert not doc["validation"]["ok"]
    assert not next(c for c in doc["validation"]["checks"] if c["name"] == "member_of_alliance")["ok"]


@pytest.mark.parametrize("reply,check", [
    ({"allianceScience": TECH_REPLY["allianceScience"][:2]}, "all_nodes"),
    ({"allianceScience": TECH_REPLY["allianceScience"] + [{"scienceId": 999, "level": 1}]}, "known_nodes_and_levels"),
    ({"allianceScience": [dict(TECH_REPLY["allianceScience"][0], level=6)] + TECH_REPLY["allianceScience"][1:]},
     "known_nodes_and_levels"),
    ({"allianceScience": TECH_REPLY["allianceScience"] + TECH_REPLY["allianceScience"][:1]}, "unique_nodes"),
    ({"allianceScience": []}, "nodes_present"),
    (dict(TECH_REPLY, errorCode="E001"), "error_code"),
])
def test_tech_checks(reply, check):
    doc = build_tech(reply, tech_catalog(TABLE), P0W_ALLIANCE, NOW, {"before": AID, "after": AID})
    assert not doc["validation"]["ok"]
    assert not next(c for c in doc["validation"]["checks"] if c["name"] == check)["ok"]


def test_tech_at_most_once_a_day():
    good = {"collectedAt": iso(NOW), "validation": {"ok": True}}
    assert not tech_due(good, NOW)
    assert tech_due(dict(good, collectedAt=iso(NOW - timedelta(days=1))), NOW)
    assert tech_due(dict(good, validation={"ok": False}), NOW)
    assert tech_due(None, NOW)
    g = game(own=AID)
    col = run(g, tech_previous={"p0w": good})
    assert "science.data.refresh" not in [cmd for cmd, _ in g.sent]
    assert col.alliances["p0w"].tech_note == "already read today"


def test_alliance_info_is_one_request_and_leaves_out_free_text():
    g = game()
    col = run(g)
    assert [cmd for cmd, _ in g.sent].count("get.al.info") == 1 and ("get.al.info", [AID]) in g.sent
    reply = col.alliances["p0w"].info
    doc = build_info(reply.data, P0W_ALLIANCE, reply.received_at)
    assert doc["validation"]["ok"]
    info = doc["info"]
    assert info["power"] == 22774467614 and info["members"] == 98 and info["giftLevel"] == 25
    assert info["leader"] == {"uid": "1167476734000713", "name": "RuthlessX"}
    assert "announce" not in str(doc) and "intro" not in str(doc)


def test_alliance_info_for_another_alliance_is_refused():
    doc = build_info(dict(INFO_REPLY, uid="f" * 32), P0W_ALLIANCE, NOW)
    assert not doc["validation"]["ok"]
    doc = build_info(dict(INFO_REPLY, curMember=101), P0W_ALLIANCE, NOW)
    assert not doc["validation"]["ok"]


def test_alliance_boards_power_is_free_and_kills_cost_one_request():
    c = load_config(local=False)
    c["alliances"] = c["alliances"][:1]
    c["rankings"] = [b for b in c["rankings"] if b["key"].startswith("server713-alliance")]
    c['territory']['enabled'] = False  # this test isolates the two alliance boards
    g = game()
    order = []
    real = g.request
    g.request = lambda spec: (order.append("request"), real(spec))[1]
    col = run_collection(g, c, Options(profiles=False), sleep=lambda s: order.append(s), rng=random.Random(5))
    assert [cmd for cmd, _ in g.sent].count("kill.al.rank") == 1 and len(g.sent) == 4  # al.rank, list, info, kills
    for before, after in zip(order, order[1:]):
        assert not (before == "request" and after == "request")
    power = col.rankings["server713-alliance-power"].data
    assert [a["abbr"] for a in power["alliances"]] == ["P0W", "ZRPX"] and power["alliances"][0]["fightpower"] == 999
    kills = col.rankings["server713-alliance-kills"].data
    assert kills["alliances"][0]["armyKill"] == 270281400 and kills["value"] == "armyKill"


def test_alliance_board_checks():
    ok = {"allianceRanking": [{"uid": "a" * 32, "abbr": "A", "rank": 1, "armyKill": 5, "serverId": 713}]}
    assert public_alliance_board(ok, 713, "armyKill")["alliances"][0]["armyKill"] == 5
    for bad in ({"allianceRanking": []},
                {"allianceRanking": [dict(ok["allianceRanking"][0], serverId=864)]},
                {"allianceRanking": [dict(ok["allianceRanking"][0], armyKill=-1)]},
                {"allianceRanking": ok["allianceRanking"] * 2}):
        with pytest.raises(ValueError):
            public_alliance_board(bad, 713, "armyKill")


def test_no_alliance_reads_option_sends_neither():
    g = game(own=AID)
    run(g, alliance_info=False, alliance_tech=False)
    assert [cmd for cmd, _ in g.sent] == ["al.rank", "alliance.rank.limit"]


def test_config_checks_for_the_new_blocks():
    c = load_config(local=False)
    validate_config(c)
    assert c["profiles"]["max_per_run"] == 20  # limits unchanged
    c["alliance_tech"]["request"] = {}
    with pytest.raises(ConfigError):
        validate_config(c)


def test_cli_saves_info_and_never_saves_another_alliances_tech(tmp_path, monkeypatch):
    g = two_alliance_game()
    g.handlers["get.al.info"] = lambda a: [("get.al.info", dict(INFO_REPLY, uid=a[0], abbr="P0W" if a[0] == AID else "P0WX"))]
    g.handlers["science.data.refresh"] = lambda a: [("science.data.refresh", TECH_REPLY)]
    g.own_alliance = "521cf73e40234505a99f8ae2fae61bb7"
    monkeypatch.setattr(cli, "REPO_ROOT", tmp_path)
    from .test_alliances import run_cli
    assert run_cli(tmp_path, monkeypatch, g, ("collect", "--no-profiles")) == 0
    assert read_json(tmp_path / "data" / "roster" / "info.json")["info"]["giftLevel"] == 25
    assert read_json(tmp_path / "data" / "alliances" / "p0wx" / "info.json")["info"]["tag"] == "P0WX"
    assert read_json(tmp_path / "data" / "alliance-tech-p0w.json") is None
    assert read_json(tmp_path / "data" / "alliance-tech-p0wx.json") is None
    assert "science.data.refresh" not in [cmd for cmd, _ in g.sent]


def test_cli_saves_tech_for_a_member(tmp_path, monkeypatch):
    g = two_alliance_game()
    g.handlers["science.data.refresh"] = lambda a: [("science.data.refresh", TECH_REPLY)]
    g.own_alliance, g.tech_table_rows = AID, TABLE
    # A spare account inside P0W is only accepted when pinned by its player ID (game.observer_uid).
    g.own_uid = "4242000713"
    from .test_alliances import run_cli
    assert run_cli(tmp_path, monkeypatch, g, ("collect", "--no-profiles", "--alliance", "p0w"),
                   game_cfg={"observer_uid": "4242000713"}) == 0
    doc = read_json(tmp_path / "data" / "alliance-tech-p0w.json")
    assert doc["validation"]["ok"] and len(doc["nodes"]) == 3 and doc["alliance"]["tag"] == "P0W"

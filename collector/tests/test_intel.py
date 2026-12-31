"""State intel: other big alliances' member lists on our own server, paced like the roster."""

import random
from datetime import timedelta

from pow_collector.collect import Options, run_collection
from pow_collector.intel import build_intel, due, targets
from pow_collector.store import Store
from pow_collector.timeutil import iso, utc_now

from .helpers import AID, XID, cfg, member, roster
from .test_alliances import P0W, game as two_game

ZID = "fedcba9876543210fedcba9876543210"
QID = "11112222333344445555666677778888"


def intel_game():
    g = two_game(entries=[
        {"uid": AID, "abbr": "P0W", "alliancename": "iCe", "curMember": 2, "fightpower": 999, "rank": 1},
        {"uid": ZID, "abbr": "ZRPX", "alliancename": "ZeroPhux", "curMember": 2, "fightpower": 800, "rank": 2},
        {"uid": XID, "abbr": "P0WX", "alliancename": "iCe X", "curMember": 1, "fightpower": 555, "rank": 3},
        {"uid": QID, "abbr": "QQ", "alliancename": "Quiet", "curMember": 1, "fightpower": 100, "rank": 4},
    ])
    lists = {ZID: [member("1700000000000713", "Rival", 500), member("1700000000000714", "Rival2", 900),
                   member("1700000000000714", "dup", 1)],
             QID: [member("1700000000000715", "Q1", 10)]}
    real = g.handlers["al.rank"]
    g.handlers["al.rank"] = lambda a: [("al.rank", roster(lists[a[0]], aid=a[0]))] if a[0] in lists else real(a)
    return g


def test_off_by_default_and_due_only_after_its_interval():
    c = cfg(multi=True)
    assert c["intel"]["enabled"] is False
    assert not due(c, None)
    c["intel"]["enabled"] = True
    assert due(c, None)
    assert not due(c, {"collectedAt": iso(utc_now() - timedelta(hours=2))})
    assert due(c, {"collectedAt": iso(utc_now() - timedelta(hours=30))})


def test_reads_the_other_alliances_on_our_server_paced_and_keeps_public_fields_only():
    c = cfg(multi=True)
    c["intel"]["enabled"] = True
    c["rankings"] = []
    g = intel_game()
    order = []
    real = g.request
    g.request = lambda spec: (order.append("request"), real(spec))[1]
    col = run_collection(g, c, Options(profiles=False, alliance_info=False, alliance_tech=False, intel=True),
                         sleep=lambda s: order.append(s), rng=random.Random(3))
    assert [t["tag"] for t in targets(col, c)] == ["ZRPX", "QQ"], "our own alliances are left out"
    assert sorted(col.intel) == sorted([ZID, QID])
    assert all(not (a == b == "request") for a, b in zip(order, order[1:])), "a gap before every request"
    assert all(4 <= n <= 12 for n in order if n != "request")
    doc = build_intel(col, c)
    assert doc["server"] == 713 and doc["validation"]["ok"]
    z = doc["alliances"][0]
    assert z["tag"] == "ZRPX" and [m["name"] for m in z["members"]] == ["Rival2", "Rival"], "deduped, strongest first"
    assert set(z["members"][0]) == {"uid", "name", "allianceRank", "power", "kills", "hq", "homeServer", "joinedAt"}


def test_two_failures_in_a_row_stop_the_reads_and_nothing_bad_is_saved(tmp_path):
    c = cfg(multi=True)
    c["intel"]["enabled"] = True
    c["rankings"] = []
    g = intel_game()
    real = g.handlers["al.rank"]
    g.handlers["al.rank"] = lambda a: [] if a[0] in (ZID, QID) else real(a)
    c["intel"]["timeout_s"] = 0.05
    col = run_collection(g, c, Options(profiles=False, alliance_info=False, alliance_tech=False, intel=True),
                         sleep=lambda s: None)
    assert not col.intel and len(col.intel_errors) == 2
    assert build_intel(col, c) is None
    assert Store(tmp_path).save_intel(None) == []


def test_without_the_switch_no_extra_request_is_sent():
    c = cfg(multi=True)
    c["rankings"] = []
    g = intel_game()
    run_collection(g, c, Options(profiles=False, alliance_info=False, alliance_tech=False), sleep=lambda s: None)
    assert not any(cmd == "al.rank" and args and args[0] in (ZID, QID) for cmd, args in g.sent)


def test_protocols_lists_matching_request_names_without_sending_anything():
    from pow_collector.__main__ import DEFAULT_MATCH, build_parser, matching_defines
    d = {"AlRank": "al.rank", "WorldGetMarchInfos": "world.get.march.infos", "GetCityShield": "city.protect.info", "Chat": "chat.send"}
    assert list(matching_defines(d, DEFAULT_MATCH)) == ["GetCityShield", "WorldGetMarchInfos"]
    assert build_parser().parse_args(["protocols"]).command == "protocols"

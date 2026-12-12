"""Profiles are spread out: random gaps between requests, a few members per run (new joiners
first, then the oldest), stored profiles carried forward, and a stop when the game goes quiet."""
import random
from datetime import timedelta

from pow_collector.collect import Options, pause, profiles_due, run_collection
from pow_collector.normalize import build_snapshot
from pow_collector.timeutil import iso, utc_now
from pow_collector.validate import validate

from tests.helpers import cfg, member
from tests.test_pipeline import MEMBERS, game, profile

NOW = utc_now()


def snap_with_profiles(ages_h):
    """A previous snapshot whose members have profiles of the given ages (hours); None = no profile."""
    members = []
    for i, age in enumerate(ages_h):
        prof = None if age is None else {"collectedAt": iso(NOW - timedelta(hours=age)), "vip": 1, "hq": 20,
                                         "kills": None, "homeServer": 713, "allianceId": None}
        members.append({"uid": f"u{i}", "name": f"m{i}", "profile": prof})
    return {"members": members}


def test_gaps_are_random_and_inside_the_configured_range():
    c = cfg()
    rng = random.Random(7)
    gaps = [pause(c, rng) for _ in range(200)]
    assert all(c["pacing"]["gap_min_s"] <= g <= c["pacing"]["gap_max_s"] for g in gaps)
    assert len({round(g, 3) for g in gaps}) > 150  # not an even beat


def test_every_request_after_the_roster_waits_a_paced_gap():
    c = cfg()
    g = game(count=3)
    order = []
    real_request = g.request
    g.request = lambda spec: (order.append("request"), real_request(spec))[1]
    run_collection(g, c, Options(rankings=False), sleep=lambda s: order.append(s), rng=random.Random(1))
    # roster, then a gap before each later request: no two requests back to back
    assert order[0] == "request"
    for before, after in zip(order, order[1:]):
        assert not (before == "request" and after == "request")
    gaps = [x for x in order if x != "request"]
    assert gaps and all(c["pacing"]["gap_min_s"] <= x <= c["pacing"]["gap_max_s"] for x in gaps)


def test_due_profiles_new_members_first_then_oldest_and_capped():
    c = cfg()["profiles"]
    c = dict(c, max_per_run=3, refresh_after_hours=100)
    previous = snap_with_profiles([10, 300, None, 150, 500, 99])
    uids = [f"u{i}" for i in range(6)] + ["new"]
    due = profiles_due(uids, previous, c, NOW, everyone=False)
    assert due == ["u2", "new", "u4"]  # no profile yet (roster order), then the oldest past 100 h


def test_due_profiles_everyone_and_first_run():
    c = cfg()["profiles"]
    uids = [f"u{i}" for i in range(50)]
    assert profiles_due(uids, None, c, NOW, everyone=True) == uids
    assert len(profiles_due(uids, None, c, NOW, everyone=False)) == c["max_per_run"]
    assert profiles_due(uids, snap_with_profiles([1] * 50), c, NOW, everyone=False) == []


def test_profiles_not_asked_for_are_carried_forward():
    c = cfg()
    first = run_collection(game(count=3), c, Options(rankings=False, all_profiles=True), sleep=lambda s: None)
    prev = build_snapshot(first, c, "t")
    assert prev["run"]["profilesReceived"] == 3

    g = game(count=3)
    second = run_collection(g, c, Options(rankings=False, previous={"p0w": prev}), sleep=lambda s: None)
    assert second.alliances["p0w"].profiles_requested == 0  # all fresh: nobody due
    snap = build_snapshot(second, c, "t", prev)
    assert snap["run"]["profilesCarriedForward"] == 3
    for old, new in zip(prev["members"], snap["members"]):
        assert new["profile"] == old["profile"] and new["vip"] == old["vip"]
    assert validate(snap, prev, c)["ok"]


def test_member_who_left_is_not_carried_and_joiner_is_asked_first():
    c = cfg()
    first = run_collection(game(count=3), c, Options(rankings=False, all_profiles=True), sleep=lambda s: None)
    prev = build_snapshot(first, c, "t")
    joined = MEMBERS[:2] + [member("900000000099", "Joiner", 5, rank=1)]
    g = game(joined, count=3)
    second = run_collection(g, c, Options(rankings=False, previous={"p0w": prev}), sleep=lambda s: None)
    assert list(second.alliances["p0w"].profiles) == ["900000000099"]
    snap = build_snapshot(second, c, "t", prev)
    assert snap["run"]["profilesCarriedForward"] == 2
    assert all(m["profile"] for m in snap["members"])


def test_profiles_stop_when_the_game_goes_quiet():
    c = cfg()
    c["profiles"]["stop_after_misses"] = 2
    many = [member(str(1000 + i), f"m{i}", 10 + i) for i in range(10)]
    g = game(many)
    g.handlers["get.new.user.info"] = lambda a: []
    col = run_collection(g, c, Options(rankings=False, all_profiles=True), sleep=lambda s: None)
    assert col.alliances["p0w"].profiles_requested == 2
    assert any("in a row gave no reply" in w for w in col.warnings)

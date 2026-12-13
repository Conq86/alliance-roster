"""normalize + validate + store + collect, driven by a fake game."""

from datetime import timedelta

import pytest

from pow_collector.collect import CollectError, Collection, Options, run_collection, wait_until_ready
from pow_collector.link import Reply
from pow_collector.normalize import build_snapshot, find_alliance_entry, normalize_member
from pow_collector.store import Store, compute_changes, membership_log, read_json
from pow_collector.timeutil import epoch_to_iso, iso, utc_now
from pow_collector.validate import validate

from .helpers import AID, FakeGame, cfg, member, no_sleep, roster

MEMBERS = [
    member("1703227458000713", "RuthlessX", 250_000_000, 5, offLineTime=1765400000000, serverId=713, armyKill=12345),
    member("1703200000000712", "Migrant", 90_000_000, 3, serverId=712),
    member("1703200000000713", "Conq86", 120_000_000, 4, online=1),
]


def profile(uid, **extra):
    data = {"uid": uid, "name": "x", "allianceId": AID, "power": 1, "buildingPower": 10, "sciencePower": 20,
            "armyPower": 30, "heroPower": 40, "tankPower": 50, "baseLevel": 30, "vipLevel": 12, "serverId": 713}
    data.update(extra)
    return data


def game(members=MEMBERS, count=None, aid=AID):
    def al_rank(args):
        return [("al.rank", roster(members, aid=aid))]

    def state_list(args):
        entry = {"uid": AID, "abbr": "P0W", "alliancename": "iCe", "fightpower": 999, "rank": 1}
        if count is not None:
            entry["curMember"] = count
        return [("alliance.rank.limit", {"list": [{"uid": "other", "abbr": "ZZZ"}, entry]})]

    def user_info(args):
        uid = args[0]
        cmd = "migrate.user.info" if uid.endswith("712") else "get.new.user.info"
        return [(cmd, profile(uid))]

    return FakeGame({"al.rank": al_rank, "alliance.rank.limit": state_list, "get.new.user.info": user_info})


def collect_snapshot(g, c=None, previous=None, opts=None):
    c = c or cfg()
    collection = run_collection(g, c, opts or Options(), sleep=no_sleep)
    assert not collection.alliances["p0w"].error, collection.alliances["p0w"].error
    snap = build_snapshot(collection, c, "test", previous)
    snap["validation"] = validate(snap, previous, c)
    return snap


def test_full_run_with_verified_count():
    g = game(count=3)
    snap = collect_snapshot(g)
    v = snap["validation"]
    assert v["ok"] and v["completeness"] == "verified" and v["uniqueMembers"] == 3
    assert [m["name"] for m in snap["members"]] == ["RuthlessX", "Conq86", "Migrant"]
    top = snap["members"][0]
    assert top["uid"] == "1703227458000713" and top["allianceRank"] == 5 and top["kills"] == 12345
    # Presence values are kept as raw evidence only; activity is never inferred from them.
    assert top["activity"] == "unknown" and "online" not in top and "lastOfflineAt" not in top
    assert top["presenceRaw"] == {"offLineTime": 1765400000000}
    conq = next(m for m in snap["members"] if m["name"] == "Conq86")
    assert conq["activity"] == "unknown" and conq["presenceRaw"] == {"online": 1}
    assert snap["schema"] == 2
    assert top["profile"]["powerBreakdown"] == {"building": 10, "research": 20, "army": 30, "hero": 40, "vehicle": 50}
    assert top["vip"] == 12 and top["hq"] == 30
    migrant = next(m for m in snap["members"] if m["name"] == "Migrant")
    assert migrant["migrated"] is True and migrant["profile"] is not None  # migrate.user.info reply was used
    assert snap["alliance"]["reportedMemberCount"] == 3
    assert snap["alliance"]["memberCountSource"] == "server alliance list field curMember"
    assert snap["alliance"]["power"] == 999
    assert g.sent[0] == ("al.rank", [AID])
    assert ("alliance.rank.limit", [713]) in g.sent
    assert snap["alliance"]["key"] == "p0w" and snap["alliance"]["idSource"] == "config"
    assert snap["run"]["profilesRequested"] == 3 and snap["run"]["profilesReceived"] == 3


def test_count_mismatch_is_rejected():
    snap = collect_snapshot(game(count=4))
    assert not snap["validation"]["ok"]
    assert any(c["name"] == "member_count" and not c["ok"] for c in snap["validation"]["checks"])


def test_count_unknown_is_accepted_but_marked():
    snap = collect_snapshot(game(count=None))
    assert snap["validation"]["ok"] and snap["validation"]["completeness"] == "count-unverified"


def test_wrong_alliance_reply_is_retried_then_fails():
    g = game(aid="ffffffffffffffffffffffffffffffff")
    col = run_collection(g, cfg(), Options(), sleep=no_sleep)
    assert "not 6e999" in col.alliances["p0w"].error and col.alliances["p0w"].roster is None
    assert len([s for s in g.sent if s[0] == "al.rank"]) == 3
    assert not any(s[0] == "get.new.user.info" for s in g.sent)  # no profiles without a member list


def test_no_reply_fails():
    g = FakeGame({})
    col = run_collection(g, cfg(), Options(), sleep=no_sleep)
    assert "after 3 tries" in col.alliances["p0w"].error


def test_stale_reply_is_not_taken():
    g = game()
    old = Reply(cmd="al.rank", data=roster([member("1", "Old", 1)]), received_at=utc_now() - timedelta(minutes=5))
    g.replies.append(old)
    snap = collect_snapshot(g, opts=Options(profiles=False))
    assert {m["name"] for m in snap["members"]} == {"RuthlessX", "Migrant", "Conq86"}


def test_conflicting_duplicate_ids_rejected():
    dup = MEMBERS + [member("1703227458000713", "Impostor", 5)]
    snap = collect_snapshot(game(dup), opts=Options(profiles=False))
    assert not snap["validation"]["ok"]
    assert snap["validation"]["uniqueMembers"] == 3


def test_same_name_duplicate_is_merged():
    dup = MEMBERS + [member("1703227458000713", "RuthlessX", 5)]
    snap = collect_snapshot(game(dup, count=3), opts=Options(profiles=False))
    assert snap["validation"]["ok"]


def test_bad_uid_rejected():
    snap = collect_snapshot(game(MEMBERS + [member(None, "NoId", 5)]), opts=Options(profiles=False))
    assert not snap["validation"]["ok"]


def test_sudden_drop_rejected_unless_accepted():
    c = cfg()
    previous = {"members": [{"uid": str(i)} for i in range(40)]}
    snap = collect_snapshot(game(), c, previous=previous, opts=Options(profiles=False))
    assert not snap["validation"]["ok"]
    again = validate(snap, previous, c, accept_drop=True)
    assert again["ok"] and again["completeness"] == "count-unverified"


def test_stale_collection_time_rejected():
    snap = collect_snapshot(game(), opts=Options(profiles=False))
    later = utc_now() + timedelta(hours=3)
    assert not validate(snap, None, cfg(), now=later)["ok"]


def test_profile_for_other_alliance_is_flagged():
    g = game()
    g.handlers["get.new.user.info"] = lambda a: [("get.new.user.info", profile(a[0], allianceId="other"))]
    snap = collect_snapshot(g)
    assert len(snap["run"]["profileAllianceMismatch"]) == 3


def test_missing_profiles_are_warnings_not_failures():
    g = game(count=3)
    g.handlers["get.new.user.info"] = lambda a: []
    snap = collect_snapshot(g)
    assert snap["validation"]["ok"]
    assert any("did not reply" in w for w in snap["run"]["warnings"])
    assert all(m["profile"] is None for m in snap["members"])


def test_rankings_are_collected():
    c = cfg(rankings=[{"key": "player-power", "cmd": "rank.power", "args": [1]}])
    g = game()
    g.handlers["rank.power"] = lambda a: [("rank.power", {"list": [{"uid": "1", "power": 5}]})]
    collection = run_collection(g, c, Options(profiles=False), sleep=no_sleep)
    assert collection.rankings["player-power"].data["list"][0]["power"] == 5


def test_wait_until_ready():
    assert wait_until_ready(FakeGame({}), 1, sleep=no_sleep)["handler"]
    with pytest.raises(CollectError):
        wait_until_ready(FakeGame({}, ready=False), 0, sleep=no_sleep)


def test_validate_refuses_a_reply_for_the_wrong_alliance():
    snap = collect_snapshot(game(count=3), opts=Options(profiles=False))
    snap["run"]["replyAllianceId"] = "ffffffffffffffffffffffffffffffff"
    assert not validate(snap, None, cfg())["ok"]


def test_store_keeps_last_good_on_failure(tmp_path):
    store = Store(tmp_path)
    snap = collect_snapshot(game(count=3))
    store.save_good(snap)
    good = read_json(store.latest)
    store.save_failed("checks failed: test")
    assert read_json(store.latest) == good
    status = read_json(store.status)
    assert status["result"] == "failed" and status["lastGoodCollectedAt"] == snap["collectedAt"]
    assert (tmp_path / "roster" / "history" / f"{snap['collectedAt'][:10]}.json").exists()


def test_changes_between_snapshots(tmp_path):
    store = Store(tmp_path)
    store.save_good(collect_snapshot(game(count=3)))
    changed = [member("1703227458000713", "RuthlessX2", 1), member("9", "New", 1)]
    snap = collect_snapshot(game(changed, count=2), opts=Options(profiles=False))
    store.save_good(snap)
    ch = read_json(store.latest)["changes"]
    assert {j["name"] for j in ch["joined"]} == {"New"}
    assert {x["name"] for x in ch["left"]} == {"Migrant", "Conq86"}
    assert ch["renamed"] == [{"uid": "1703227458000713", "from": "RuthlessX", "to": "RuthlessX2"}]


def test_membership_log_is_rebuilt_from_saved_days(tmp_path):
    store = Store(tmp_path)
    first = collect_snapshot(game(count=3))
    store.save_good(first)
    log1 = read_json(tmp_path / "roster" / "membership.json")
    assert log1["reads"] == 1 and log1["events"] == []
    changed = [member("1703227458000713", "RuthlessX2", 1), member("9", "New", 1)]
    second = collect_snapshot(game(changed, count=2), opts=Options(profiles=False))
    # A second day, so both reads are kept as separate history files.
    from datetime import datetime
    next_day = datetime.strptime(first["collectedAt"], "%Y-%m-%dT%H:%M:%SZ") + timedelta(days=1)
    second = dict(second, collectedAt=next_day.strftime("%Y-%m-%dT%H:%M:%SZ"))
    store.save_good(second)
    log2 = read_json(tmp_path / "roster" / "membership.json")
    assert log2["reads"] == 2 and log2["from"] == first["collectedAt"] and log2["to"] == second["collectedAt"]
    by = {(e["type"], e.get("name") or e.get("to")) for e in log2["events"]}
    assert by == {("joined", "New"), ("left", "Migrant"), ("left", "Conq86"), ("renamed", "RuthlessX2")}
    assert all(e["after"] == first["collectedAt"] and e["at"] == second["collectedAt"] for e in log2["events"])
    joined = next(e for e in log2["events"] if e["type"] == "joined")
    assert "joinedAt" in joined
    # Rebuilding from the saved days gives the same files.
    before = (tmp_path / "roster" / "membership.json").read_text()
    store.write_derived()
    assert (tmp_path / "roster" / "membership.json").read_text() == before
    assert len(read_json(tmp_path / "roster" / "growth.json")["days"]) == 2


def test_membership_log_pairs_reads_and_skips_failed_days(tmp_path):
    store = Store(tmp_path)
    (tmp_path / "roster" / "history").mkdir(parents=True)
    from pow_collector.store import write_json
    write_json(tmp_path / "roster" / "history" / "2026-12-10.json",
               {"collectedAt": "2026-12-10T00:00:00Z", "validation": {"ok": False}, "members": []})
    write_json(tmp_path / "roster" / "history" / "2026-12-11.json",
               {"collectedAt": "2026-12-11T00:00:00Z", "validation": {"ok": True}, "members": [{"uid": "1", "name": "A"}]})
    assert [d["collectedAt"] for d in store.good_history()] == ["2026-12-11T00:00:00Z"]
    good = {"collectedAt": "2026-12-11T00:00:00Z", "members": [{"uid": "1", "name": "A"}]}
    later = {"collectedAt": "2026-12-12T00:00:00Z", "members": [{"uid": "2", "name": "B"}]}
    log = membership_log([good, later])
    assert [e["type"] for e in log["events"]] == ["joined", "left"]
    assert membership_log([])["events"] == [] and membership_log([])["from"] is None


def test_first_snapshot_has_empty_changes():
    assert compute_changes(None, {"members": []})["since"] is None


def test_normalize_handles_numbers_and_strings():
    m = normalize_member({"uid": 1703227458000713, "name": "A", "power": "123", "rank": 2.0, "online": 0}, 713)
    assert m["uid"] == "1703227458000713" and m["power"] == 123 and m["allianceRank"] == 2
    assert m["activity"] == "unknown" and m["presenceRaw"] == {"online": 0} and "online" not in m["extra"]
    assert m["migrated"] is None


def test_all_true_presence_from_observer_feed_stays_unknown():
    # The real 2026-12-11 reply: every row had online=true, offLineTime=0. Not a live status.
    raw = {"uid": "1076190406000713", "name": "Hannibal Brc", "online": True, "offLineTime": 0, "alsign": True}
    m = normalize_member(raw, 713)
    assert m["activity"] == "unknown"
    assert m["presenceRaw"] == {"online": True, "offLineTime": 0}
    assert "online" not in m["extra"] and "offLineTime" not in m["extra"] and m["extra"]["alsign"] is True


def test_epoch_to_iso():
    assert epoch_to_iso(1765400000) == epoch_to_iso(1765400000000)
    assert epoch_to_iso(0) is None and epoch_to_iso(12345) is None and epoch_to_iso("x") is None


def test_find_alliance_entry_nested():
    assert find_alliance_entry({"a": [{"b": {"allianceId": AID, "n": 1}}]}, AID) == {"allianceId": AID, "n": 1}

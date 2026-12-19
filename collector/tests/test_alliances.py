"""More than one alliance: P0W by its configured ID, P0WX found on the server 713 alliance list by
its tag, one shared profile budget, one alliance failing without touching the other, and the
website's alliance list (data/alliances.json) kept in step with the config."""
import json
import random
from types import SimpleNamespace

import pytest

from pow_collector import __main__ as cli
from pow_collector import config as config_mod
from pow_collector.collect import Options, plan_profiles, run_collection
from pow_collector.config import DEFAULT_CONFIG, ConfigError, load_config, validate_alliances
from pow_collector.normalize import build_snapshot, find_alliances_by_tag
from pow_collector.store import read_json, site_index
from pow_collector.timeutil import iso, utc_now
from pow_collector.validate import validate

from .helpers import AID, XID, FakeGame, cfg, member, no_sleep, roster

P0W = [member("1703227458000713", "RuthlessX", 250_000_000, 5), member("1703200000000713", "Conq86", 120_000_000, 4)]
P0WX = [member("1801000000000713", "XLeader", 90_000_000, 5), member("1801000000001713", "XOne", 40_000_000, 1),
        member("1801000000002713", "XTwo", 30_000_000, 1)]


def game(p0wx=P0WX, entries=None, p0wx_aid=XID):
    """A server whose alliance list has P0W, P0WX and a look-alike tag."""
    lists = {AID: P0W, p0wx_aid: p0wx}

    def al_rank(args):
        aid = args[0]
        return [("al.rank", roster(lists[aid], aid=aid))] if aid in lists else []

    def state_list(args):
        assert args == [713]
        rows = entries if entries is not None else [
            {"uid": AID, "abbr": "P0W", "alliancename": "iCe", "curMember": len(P0W), "fightpower": 999, "rank": 1},
            {"uid": "fedcba9876543210fedcba9876543210", "abbr": "ZRPX", "alliancename": "Other", "curMember": 9},
            {"uid": XID, "abbr": "P0WX", "alliancename": "iCe X", "curMember": len(p0wx), "fightpower": 555, "rank": 3},
        ]
        return [("alliance.rank.limit", {"list": rows})]

    def user_info(args):
        aid = XID if args[0].startswith("1801") else AID
        return [("get.new.user.info", {"uid": args[0], "allianceId": aid, "power": 1, "vipLevel": 3})]

    return FakeGame({"al.rank": al_rank, "alliance.rank.limit": state_list, "get.new.user.info": user_info})


def snapshots(collection, c, previous=None):
    out = {}
    for key, ac in collection.alliances.items():
        if ac.error:
            continue
        snap = build_snapshot(collection, c, "t", (previous or {}).get(key), key)
        snap["validation"] = validate(snap, (previous or {}).get(key), c)
        out[key] = snap
    return out


def test_both_alliances_in_one_paced_run():
    c = cfg(multi=True)
    g = game()
    order = []
    real = g.request
    g.request = lambda spec: (order.append("request"), real(spec))[1]
    col = run_collection(g, c, Options(rankings=False), sleep=lambda s: order.append(s), rng=random.Random(3))
    snaps = snapshots(col, c)
    assert set(snaps) == {"p0w", "p0wx"}
    x = snaps["p0wx"]
    assert x["validation"]["ok"] and x["validation"]["completeness"] == "verified"
    assert x["alliance"]["id"] == XID and x["alliance"]["idSource"] == "server list"
    assert x["alliance"]["tag"] == "P0WX" and x["alliance"]["label"] == "POWX" and x["alliance"]["power"] == 555
    assert [m["name"] for m in x["members"]] == ["XLeader", "XOne", "XTwo"]
    assert x["run"]["profileAllianceMismatch"] == []
    assert snaps["p0w"]["validation"]["completeness"] == "verified"
    # P0W's list first, the server list once for both, then P0WX's list, then profiles.
    cmds = [cmd for cmd, _ in g.sent]
    assert cmds[:3] == ["al.rank", "alliance.rank.limit", "al.rank"] and cmds.count("alliance.rank.limit") == 1
    assert g.sent[2] == ("al.rank", [XID])
    for before, after in zip(order, order[1:]):
        assert not (before == "request" and after == "request")


def test_tag_match_is_exact():
    rows = {"list": [{"uid": AID, "abbr": "P0W"}, {"uid": XID, "abbr": "P0WX"}, {"uid": "x" * 32, "abbr": "P0WX"}]}
    assert find_alliances_by_tag(rows, "P0W") == [AID]
    assert find_alliances_by_tag(rows, "P0WX") == [XID]  # a non-hex ID is not an alliance ID
    assert find_alliances_by_tag(rows, "p0wx") == []


def test_missing_tag_fails_only_that_alliance():
    c = cfg(multi=True)
    entries = [{"uid": AID, "abbr": "P0W", "curMember": len(P0W)}]
    col = run_collection(game(entries=entries), c, Options(rankings=False), sleep=no_sleep)
    assert "P0WX was not on the server 713 alliance list" in col.alliances["p0wx"].error
    assert snapshots(col, c)["p0w"]["validation"]["ok"]


def test_two_alliances_with_the_tag_is_an_error_not_a_guess():
    c = cfg(multi=True)
    entries = [{"uid": AID, "abbr": "P0W"}, {"uid": XID, "abbr": "P0WX"},
               {"uid": "abcdefabcdefabcdefabcdefabcdefab", "abbr": "P0WX"}]
    col = run_collection(game(entries=entries), c, Options(rankings=False, profiles=False), sleep=no_sleep)
    assert "matched 2 alliances" in col.alliances["p0wx"].error


def test_found_id_is_reused_from_the_last_good_run():
    c = cfg(multi=True)
    first = snapshots(run_collection(game(), c, Options(rankings=False), sleep=no_sleep), c)
    # The tag changed in game; the saved ID still finds the alliance.
    entries = [{"uid": AID, "abbr": "P0W", "curMember": 2}, {"uid": XID, "abbr": "NEWX", "curMember": 3}]
    g = game(entries=entries)
    col = run_collection(g, c, Options(rankings=False, previous=first), sleep=no_sleep)
    snap = snapshots(col, c, first)["p0wx"]
    assert col.alliances["p0wx"].id_source == "previous run" and snap["validation"]["ok"]
    assert snap["alliance"]["tag"] == "NEWX" and snap["validation"]["completeness"] == "verified"
    assert [cmd for cmd, _ in g.sent][:3] == ["al.rank", "al.rank", "alliance.rank.limit"]


def test_rejected_previous_run_does_not_pin_an_id():
    c = cfg(multi=True)
    bad = {"alliance": {"id": "abcdefabcdefabcdefabcdefabcdefab"}, "validation": {"ok": False}, "members": []}
    col = run_collection(game(), c, Options(rankings=False, profiles=False, previous={"p0wx": bad}), sleep=no_sleep)
    assert col.alliances["p0wx"].alliance["id"] == XID and col.alliances["p0wx"].id_source == "server list"


def test_one_profile_budget_for_the_whole_run():
    c = cfg(multi=True)
    c["profiles"]["max_per_run"] = 3
    col = run_collection(game(), c, Options(rankings=False), sleep=no_sleep)
    # Joiners from each alliance in turn, three in all, not three per alliance.
    got = {k: list(ac.profiles) for k, ac in col.alliances.items()}
    assert sum(len(v) for v in got.values()) == 3
    assert got == {"p0w": ["1703227458000713", "1703200000000713"], "p0wx": ["1801000000000713"]}


def test_plan_profiles_takes_turns_then_oldest():
    now = utc_now()
    stored = {"a1": {"collectedAt": iso(now)}, "b1": {"collectedAt": "2026-01-01T00:00:00Z"}}
    groups = [("a", ["a1", "a2", "a3"]), ("b", ["b1", "b2"])]
    plan = plan_profiles(groups, stored, {"max_per_run": 4, "refresh_after_hours": 120}, now, everyone=False)
    assert plan == [("a", "a2"), ("b", "b2"), ("a", "a3"), ("b", "b1")]


def test_player_who_moved_keeps_their_profile():
    c = cfg(multi=True)
    first = snapshots(run_collection(game(), c, Options(rankings=False, all_profiles=True), sleep=no_sleep), c)
    moved = P0WX + [P0W[1]]  # Conq86 moved from P0W to P0WX
    g = game(p0wx=moved)
    g.handlers["al.rank"] = (lambda old: lambda a: [("al.rank", roster(P0W[:1], aid=AID))] if a[0] == AID
                             else old(a))(g.handlers["al.rank"])
    col = run_collection(g, c, Options(rankings=False, previous=first), sleep=no_sleep)
    assert not any(cmd == "get.new.user.info" for cmd, _ in g.sent)  # nobody is due
    snap = snapshots(col, c, first)["p0wx"]
    conq = next(m for m in snap["members"] if m["name"] == "Conq86")
    assert conq["profile"] is not None and snap["run"]["profilesCarriedForward"] == 4


def test_config_checks():
    base = load_config(local=False)["alliances"]
    for bad in (
        base + [dict(base[1])],                                        # same key twice
        [base[0], dict(base[1], key="x", dir="roster")],              # same folder
        [base[0], dict(base[1], key="x", dir="roster/x")],            # folder inside another
        [base[0], dict(base[1], key="x", dir="rankings")],            # the leaderboards folder
        [base[0], dict(base[1], key="x", tag="P0W")],                 # same tag on the same server
        [base[0], dict(base[1], id="P0WX")],                          # not an alliance ID
        [base[0], dict(base[1], artwork=True)],                       # two artwork alliances
        [base[0], dict(base[1], dir="../x")],
        [],
    ):
        with pytest.raises(ConfigError):
            validate_alliances(bad)
    validate_alliances(base)


def test_older_local_config_with_one_alliance_still_loads(tmp_path):
    local = tmp_path / "local.json"
    local.write_text(json.dumps({"alliance": {"name": "iCe renamed"}}))
    c = load_config(DEFAULT_CONFIG, local)
    assert "alliance" not in c and c["alliances"][0]["name"] == "iCe renamed" and len(c["alliances"]) == 2


def test_committed_site_index_matches_the_config():
    c = load_config(local=False)
    committed = read_json(config_mod.REPO_ROOT / "data" / "alliances.json")
    assert committed == site_index(c), "run: python -m pow_collector site-index"
    keys = [a["key"] for a in committed["alliances"]]
    assert keys == ["p0w", "p0wx"] and committed["alliances"][0]["dir"] == "data/roster"
    assert committed["alliances"][0]["main"] and not committed["alliances"][1]["main"]


def run_cli(tmp_path, monkeypatch, g, argv=("collect",), game_cfg=None):
    monkeypatch.setattr(config_mod, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(cli, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(cli, "connect", lambda cfg, timeout: g)
    monkeypatch.setattr(cli, "wait_until_ready", lambda link, timeout: {})
    monkeypatch.setattr(cli, "update_art_links", lambda cfg, snap: [])
    real_run = cli.run_collection
    monkeypatch.setattr(cli, "run_collection", lambda link, cfg, opts: real_run(link, cfg, opts, sleep=no_sleep))
    import pow_collector.game as game_mod
    monkeypatch.setattr(game_mod, "ensure_running", lambda gcfg, allow_launch: False)
    g.close = lambda: None
    c = load_config(local=False)
    c["rankings"] = []
    c["game"]["login_wait_s"] = 0  # a logged-out client fails at once instead of waiting
    c["game"].update(game_cfg or {})
    args = cli.build_parser().parse_args(list(argv))
    return cli.cmd_collect(c, args)


def test_cli_saves_each_alliance_in_its_own_folder(tmp_path, monkeypatch):
    assert run_cli(tmp_path, monkeypatch, game()) == 0
    main = read_json(tmp_path / "data" / "roster" / "latest.json")
    x = read_json(tmp_path / "data" / "alliances" / "p0wx" / "latest.json")
    assert main["alliance"]["key"] == "p0w" and len(main["members"]) == 2
    assert x["alliance"]["key"] == "p0wx" and len(x["members"]) == 3
    assert read_json(tmp_path / "data" / "alliances" / "p0wx" / "status.json")["result"] == "ok"
    assert read_json(tmp_path / "data" / "alliances" / "p0wx" / "growth.json")["days"]
    assert read_json(tmp_path / "data" / "alliances.json") == site_index(load_config(local=False))


def test_cli_one_alliance_failing_keeps_the_other(tmp_path, monkeypatch):
    entries = [{"uid": AID, "abbr": "P0W", "curMember": 2}]
    assert run_cli(tmp_path, monkeypatch, game(entries=entries)) == 3
    assert read_json(tmp_path / "data" / "roster" / "status.json")["result"] == "ok"
    status = read_json(tmp_path / "data" / "alliances" / "p0wx" / "status.json")
    assert status["result"] == "failed" and "P0WX" in status["reason"] and status["lastGoodCollectedAt"] is None
    assert read_json(tmp_path / "data" / "alliances" / "p0wx" / "latest.json") is None


def test_cli_alliance_option_collects_only_that_alliance(tmp_path, monkeypatch):
    g = game()
    assert run_cli(tmp_path, monkeypatch, g, ("collect", "--alliance", "p0wx", "--no-profiles")) == 0
    assert read_json(tmp_path / "data" / "roster" / "latest.json") is None
    assert len(read_json(tmp_path / "data" / "alliances" / "p0wx" / "latest.json")["members"]) == 3
    # Then its info screen (one get.al.info). No alliance tech request: the observer account isn't in P0WX.
    assert [cmd for cmd, _ in g.sent] == ["alliance.rank.limit", "al.rank", "get.al.info",
                                        "world.get.alliance.city.info"]


def test_site_index_lists_an_alliance_tech_file_only_when_it_exists(tmp_path):
    c = load_config(local=False)
    assert all("tech" not in a for a in site_index(c, tmp_path)["alliances"])
    (tmp_path / "data").mkdir()
    (tmp_path / "data" / "alliance-tech-p0w.json").write_text("{}")
    listed = {a["key"]: a.get("tech") for a in site_index(c, tmp_path)["alliances"]}
    assert listed == {"p0w": "data/alliance-tech-p0w.json", "p0wx": None}

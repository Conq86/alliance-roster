"""The day's crawl spread over slots (parts.py), the daily map sweep at zoom 2 with only real HQs
(worldscan.py), the watchlist (watch.py) and the Player tracker's index (players.py)."""

import base64
import json
from datetime import datetime, timedelta, timezone

from pow_collector import __main__ as cli
from pow_collector import config as config_mod
from pow_collector import parts, players, watch
from pow_collector import worldscan as ws
from pow_collector.config import load_config
from pow_collector.link import Reply
from pow_collector.store import read_json, write_json

from tests.test_protowire import enc_varint, field
from tests.test_worldscan import REAL_CITY, REAL_TURRET
from .helpers import FakeGame
from .test_alliances import game, no_sleep

NOW = datetime(2027, 1, 1, 20, 0, tzinfo=timezone.utc)


def s(num, text):
    b = text.encode()
    return field(num, 2, enc_varint(len(b)) + b)


def v(num, value):
    return field(num, 0, enc_varint(value))


def city(uid, name, tag, building=400000, level=20, aid="a" * 32):
    inner = s(1, uid) + v(3, building) + v(4, level) + s(7, aid) + s(14, name) + s(15, tag)
    body = v(2, 6) + field(3, 2, enc_varint(len(inner)) + inner)
    return {"$b64": base64.b64encode(body).decode()}


def pid(x, y):
    return y * 1000 + x + 1


def real_cfg():
    return load_config(local=False)


# -- the sweep ----------------------------------------------------------------------------------

def test_the_real_config_sweeps_713_in_120_zoom_2_portrait_reads():
    w = ws.settings(real_cfg())
    plan = ws.cells(w)
    assert len(plan) == 120
    xs, ys = sorted({x for x, _ in plan}), sorted({y for _, y in plan})
    assert xs == [35, 105, 175, 245, 315, 385, 455, 525, 595, 665, 735, 805, 875, 945, 999]
    assert ys == [70, 210, 350, 490, 630, 770, 910, 999]
    assert ws.spec(w, 360, 70) == {"cmd": "world.get.new", "args": [360, 70, 0, 2, 713, 0, "", 1, 600], "bytes": True}


def test_the_capital_zone_keeps_zoom_0_and_its_own_grid():
    w = ws.settings(real_cfg())
    fm = ws.focus_mode(w, w["focus"][0])
    assert ws.cells(w, w["focus"][0], fm) == [(477, 477), (501, 477), (525, 477), (477, 501), (501, 501), (525, 501),
                                             (477, 525), (501, 525), (525, 525)]
    assert ws.spec(w, 501, 501, fm)["args"] == [501, 501, 0, 0, 713, 0, "", 0, 600]


def test_only_a_players_hq_is_kept_not_their_other_buildings():
    w = ws.settings(real_cfg())
    f, k, b = w["fields"], w["kinds"], w["buildings"]
    hq = ws.tile(pid(360, 70), city("1889355789000713", "luxer 12", "PLHU"), f, NOW, k, b)
    assert (hq["uid"], hq["name"], hq["tag"], hq["level"], hq["kind"]) == ("1889355789000713", "luxer 12", "PLHU", 20, 6)
    assert "building" not in hq
    assert ws.tile(pid(354, 793), city("1605837738000713", "", "", building=862000), f, NOW, k, b) is None
    # The real Dec 31 records still read: the LyNx HQ and Turret 1 (no building field on a turret).
    assert ws.tile(698419, REAL_CITY, f, NOW, k, b)["name"] == "1stnotlast"
    assert ws.tile(516493, REAL_TURRET, f, NOW, k, b)["kind"] == 11


def sweep_cfg(**over):
    c = {"worldscan": {"enabled": True, "server": 713, "area": {"x0": 0, "y0": 0, "x1": 139, "y1": 279},
                       "step_x": 70, "step_y": 140, "view_level": 2, "portrait": 1, "max_requests": 2,
                       "fields": {"kind": "2", "uid": "3.1", "building": "3.3", "level": "3.4", "name": "3.14", "tag": "3.15"},
                       "buildings": {"6": [400000]}, "kinds": [6, 11],
                       "focus": [{"x0": 0, "y0": 0, "x1": 23, "y1": 23, "view_level": 0, "portrait": 0, "step": 24}],
                       "focus_every_hours": 20}}
    c["worldscan"].update(over)
    return c


def scan(c, previous, replies, now=NOW):
    sent = []

    def request(link, spec, cmds, match, timeout):
        sent.append(spec["args"])
        return Reply("world.get.new", replies.pop(0) if replies else {}, now)

    return ws.scan(None, c, previous, lambda: None, request, now=now), sent


def test_the_capital_read_comes_once_a_day_on_top_of_the_sweep_slice():
    c = sweep_cfg()
    out, sent = scan(c, {}, [])
    assert [a[:4] for a in sent] == [[12, 12, 0, 0], [35, 70, 0, 2], [105, 70, 0, 2]]
    assert out["cursor"] == 2 and out["focusAt"] == "2027-01-01T20:00:00Z"
    out2, sent2 = scan(c, {"cursor": 2, "focusAt": out["focusAt"]}, [], now=NOW + timedelta(hours=3))
    assert [a[:2] for a in sent2] == [[35, 210], [105, 210]] and out2["focusAt"] == out["focusAt"]
    _, sent3 = scan(c, {"cursor": 0, "focusAt": out["focusAt"]}, [], now=NOW + timedelta(hours=21))
    assert [a[:2] for a in sent3][0] == [12, 12]


def test_a_sweep_read_drops_a_city_that_left_but_never_a_turret_only_the_capital_read_saw():
    c = sweep_cfg()
    old = {"schema": 2, "tiles": {
        str(pid(40, 60)): {"x": 40, "y": 60, "kind": 6, "uid": "1", "name": "Gone", "via": "sweep", "at": "x"},
        str(pid(50, 50)): {"x": 50, "y": 50, "kind": 11, "via": "focus", "at": "x"}}}
    res = {"tiles": {}, "read": [{"x": 35, "y": 70, "tiles": 0, "via": "sweep", "hx": 35, "hy": 70}], "cursor": 1,
           "errors": {}, "extent": 70, "extents": {"sweep": [35, 70]}}
    doc = ws.merge(old, res, c, NOW)
    assert list(doc["tiles"]) == [str(pid(50, 50))]
    assert doc["schema"] == 2 and doc["stepX"] == 70 and doc["stepY"] == 140 and doc["onlyBuildings"] == {"6": [400000]}
    # Without a known reach, a reply that didn't reach the cell's edge drops nothing.
    res["extents"] = {"sweep": [10, 20]}
    assert str(pid(40, 60)) in ws.merge(old, res, c, NOW)["tiles"]


def test_the_known_view_box_decides_the_drop_not_the_farthest_city_seen():
    # Jan 1 2027 on the PC: the farthest HQ in a reply was 68 tiles from the centre of a box that reaches 70,
    # so going by the farthest city seen, no moved city was ever dropped.
    c = sweep_cfg(reach_x=35, reach_y=70)
    old = {"schema": 2, "tiles": {str(pid(36, 138)): {"x": 36, "y": 138, "kind": 6, "uid": "7", "name": "Stale", "via": "sweep", "at": "x"}}}
    out, _ = scan(c, {"cursor": 0, "focusAt": "2027-01-01T19:00:00Z"},
                  [{"pointsIds": [pid(35, 2)], "points": [city("8000713", "Near", "ZRPX")]}])
    assert out["read"][0]["rx"] == 35 and out["read"][0]["ry"] == 70 and out["extents"]["sweep"] == [0, 68]
    doc = ws.merge(old, out, c, NOW)
    assert str(pid(36, 138)) not in doc["tiles"] and str(pid(35, 2)) in doc["tiles"]
    assert ws.short_reach(out) == []
    assert ws.short_reach(dict(out, read=[dict(out["read"][0], rx=20)]))   # a box too small for the grid is reported


def test_a_player_who_moved_shows_once_at_the_newer_spot():
    # Burakköker was on the PC's test map at both 488,537 (new) and 487,557 (old, not yet re-read).
    old = {"schema": 2, "tiles": {str(pid(487, 557)): {"x": 487, "y": 557, "kind": 6, "uid": "1633326362000713", "name": "Burakköker", "via": "sweep", "at": "2026-12-31T19:33:54Z"}}}
    res = {"tiles": {str(pid(488, 537)): {"x": 488, "y": 537, "kind": 6, "uid": "1633326362000713", "name": "Burakköker", "via": "sweep", "at": "2027-01-01T19:20:00Z"}},
           "read": [], "cursor": 1, "errors": {}, "extent": 0, "extents": {}}
    assert list(ws.merge(old, res, sweep_cfg(), NOW)["tiles"]) == [str(pid(488, 537))]


def test_the_real_config_knows_each_zooms_view_box():
    w = ws.settings(real_cfg())
    assert (ws.sweep_mode(w)["reach_x"], ws.sweep_mode(w)["reach_y"]) == (35, 70)
    fm = ws.focus_mode(w, w["focus"][0])
    assert (fm["reach_x"], fm["reach_y"]) == (24, 20) and fm["step_x"] // 2 <= 24 and fm["step_y"] // 2 <= 20


def test_a_map_saved_before_the_hq_filter_keeps_only_its_named_cities():
    old = {"schema": 1, "tiles": {"1": {"x": 0, "y": 0, "kind": 6, "uid": "5", "name": "Real HQ"},
                                  "2": {"x": 1, "y": 0, "kind": 6, "uid": "5"},
                                  "3": {"x": 2, "y": 0, "kind": 11}}}
    doc = ws.merge(old, {"tiles": {}, "read": [], "cursor": 0, "errors": {}, "extent": 0}, sweep_cfg(), NOW)
    assert sorted(doc["tiles"]) == ["1", "3"]


# -- the day's slots ----------------------------------------------------------------------------

def local_at(hour, minute=0):
    return datetime.now().astimezone().replace(hour=hour, minute=minute, second=0, microsecond=0)


def slot_cfg(tmp_path, monkeypatch):
    monkeypatch.setattr(config_mod, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(cli, "REPO_ROOT", tmp_path)
    return load_config(local=False)


def test_the_real_schedule_spreads_the_day_over_seven_slots():
    got = [(x["part"], x["at"]) for x in parts.slots(real_cfg())]
    assert got == [("rosters", "06:00"), ("map", "08:00"), ("boards", "10:00"), ("map", "12:00"),
                   ("watch", "14:00"), ("map", "16:00"), ("map", "19:00")]


def test_each_hourly_try_takes_the_first_slot_due_and_not_done(tmp_path, monkeypatch):
    c = slot_cfg(tmp_path, monkeypatch)
    assert parts.due_slot(c, now=local_at(5, 50)) is None
    i, slot = parts.due_slot(c, now=local_at(6, 20))
    assert (i, slot["part"]) == (0, "rosters")
    parts.record(c, 0, slot, ok=True, reached_game=True, now=local_at(6, 30))
    assert parts.due_slot(c, now=local_at(7, 30)) is None
    assert parts.due_slot(c, now=local_at(8, 5))[1]["part"] == "map"
    # A late morning catches up in order, one slot per try.
    assert parts.due_slot(c, now=local_at(12, 5))[0] == 1


def test_a_slot_that_keeps_failing_is_left_after_its_tries_and_not_ready_doesnt_count(tmp_path, monkeypatch):
    c = slot_cfg(tmp_path, monkeypatch)
    slot = parts.slots(c)[0]
    parts.record(c, 0, slot, ok=False, reached_game=False, now=local_at(6, 10))
    assert parts.due_slot(c, now=local_at(7, 10))[0] == 0
    parts.record(c, 0, slot, ok=False, reached_game=True, now=local_at(7, 10))
    parts.record(c, 0, slot, ok=False, reached_game=True, now=local_at(8, 10))
    assert parts.due_slot(c, now=local_at(9, 0))[0] == 1


def test_rosters_read_by_hand_today_skip_the_rosters_slot(tmp_path, monkeypatch):
    c = slot_cfg(tmp_path, monkeypatch)
    assert parts.due_slot(c, now=local_at(8, 30), rosters_done=True)[1]["part"] == "map"


def test_a_part_switched_off_is_skipped(tmp_path, monkeypatch):
    c = slot_cfg(tmp_path, monkeypatch)
    c["worldscan"]["enabled"] = False
    c["watch"]["enabled"] = False
    parts.record(c, 0, parts.slots(c)[0], ok=True, reached_game=True, now=local_at(6, 30))
    assert parts.due_slot(c, now=local_at(23, 0))[1]["part"] == "boards"


def test_part_status_is_published_and_the_same_failure_only_every_six_hours(tmp_path, monkeypatch):
    c = slot_cfg(tmp_path, monkeypatch)
    assert parts.save_status(c, "map", ok=False, reason="no map cell could be read", now=NOW)
    assert parts.save_status(c, "map", ok=False, reason="no map cell could be read", now=NOW + timedelta(hours=1)) == []
    assert parts.save_status(c, "map", ok=False, reason="no map cell could be read", now=NOW + timedelta(hours=7))
    parts.save_status(c, "map", ok=True, now=NOW + timedelta(hours=8))
    st = read_json(tmp_path / "data" / "crawl-status.json")["parts"]["map"]
    assert st["result"] == "ok" and st["lastGoodAt"] == "2027-01-02T04:00:00Z"


def test_health_reports_a_stale_part_but_not_one_that_never_ran_yet(tmp_path, monkeypatch):
    c = slot_cfg(tmp_path, monkeypatch)
    lines, problems = parts.health_lines(c, NOW)
    assert problems == 0 and any("map: not run yet" in line for line in lines)
    parts.save_status(c, "map", ok=True, now=NOW - timedelta(hours=40))
    parts.save_status(c, "boards", ok=True, now=NOW - timedelta(hours=2))
    lines, problems = parts.health_lines(c, NOW)
    assert problems == 1 and any(line.startswith("- map: STALE") for line in lines)
    assert any(line.startswith("- boards: ok") for line in lines)


# -- one part per run, through the command line -------------------------------------------------

def run_part(tmp_path, monkeypatch, g, argv, watch_list=None):
    monkeypatch.setattr(config_mod, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(cli, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(cli, "connect", lambda cfg, timeout: g)
    monkeypatch.setattr(cli, "wait_until_ready", lambda link, timeout: {})
    monkeypatch.setattr(cli, "update_art_links", lambda cfg, snap: [])
    monkeypatch.setattr(watch, "fetch_list", lambda cfg, opener=None: watch_list)
    real_run = cli.run_collection
    monkeypatch.setattr(cli, "run_collection", lambda link, cfg, opts: real_run(link, cfg, opts, sleep=no_sleep))
    import pow_collector.game as game_mod
    launched = []
    monkeypatch.setattr(game_mod, "ensure_running", lambda gcfg, allow_launch: launched.append(1) or False)
    g.close = lambda: None
    c = load_config(local=False)
    c["game"]["login_wait_s"] = 0
    c["worldscan"]["max_requests"] = 3
    c["worldscan"]["focus"] = []
    args = cli.build_parser().parse_args(list(argv))
    return cli.cmd_collect(c, args), launched


def map_game():
    g = game()

    def world(args):
        x, y = args[0], args[1]
        return [("world.get.new", {"pointsIds": [pid(x, y)], "points": [city(f"{x}{y}000713", f"P{x}-{y}", "ZRPX")]})]

    g.handlers["world.get.new"] = world
    return g


def test_a_map_part_reads_only_its_sweep_slice_and_leaves_the_rosters_alone(tmp_path, monkeypatch):
    g = map_game()
    code, _ = run_part(tmp_path, monkeypatch, g, ["collect", "--part", "map"])
    assert code == 0
    assert [e[0] for e in g.sent] == ["world.get.new"] * 3
    assert read_json(tmp_path / "data" / "roster" / "latest.json") is None
    doc = read_json(tmp_path / "data" / "intel" / "map713.json")
    assert len(doc["tiles"]) == 3 and doc["cursor"] == 3
    assert read_json(tmp_path / "data" / "crawl-status.json")["parts"]["map"]["result"] == "ok"
    idx = read_json(tmp_path / "data" / "intel" / "players713.json")["players"]
    assert idx["3570000713"]["spot"]["x"] == 35 and idx["3570000713"]["name"] == "P35-70"


def test_a_map_part_that_reads_nothing_is_recorded_as_failed(tmp_path, monkeypatch):
    g = game()
    code, _ = run_part(tmp_path, monkeypatch, g, ["collect", "--part", "map"])
    assert code == cli.EXIT_FAILED
    st = read_json(tmp_path / "data" / "crawl-status.json")["parts"]["map"]
    assert st["result"] == "failed" and "no map cell" in st["reason"]
    assert read_json(tmp_path / "data" / "roster" / "status.json") is None  # the roster status is not touched


def test_an_empty_watchlist_never_opens_the_game(tmp_path, monkeypatch):
    code, launched = run_part(tmp_path, monkeypatch, game(), ["collect", "--part", "watch"], watch_list=[])
    assert code == 0 and launched == []
    assert read_json(tmp_path / "data" / "crawl-status.json")["parts"]["watch"]["result"] == "ok"


def test_the_watch_part_reads_each_watched_profile_and_saves_public_fields(tmp_path, monkeypatch):
    g = game()
    g.handlers["get.new.user.info"] = lambda args: [("get.new.user.info", {"uid": args[0], "name": "Trouble", "power": 123,
                                                                           "baseLevel": 22, "allianceId": "b" * 32})]
    code, launched = run_part(tmp_path, monkeypatch, g, ["collect", "--part", "watch"],
                              watch_list=[{"uid": "1234567000713"}])
    assert code == 0 and launched
    assert g.sent == [("get.new.user.info", ["1234567000713"])]
    doc = read_json(tmp_path / "data" / "intel" / "watch713.json")
    assert doc["watched"] == ["1234567000713"] and doc["players"]["1234567000713"]["name"] == "Trouble"
    idx = read_json(tmp_path / "data" / "intel" / "players713.json")["players"]
    assert idx["1234567000713"]["name"] == "Trouble" and idx["1234567000713"]["power"] == 123


def test_a_watchlist_that_cant_be_read_fails_the_watch_part_without_the_game(tmp_path, monkeypatch):
    code, launched = run_part(tmp_path, monkeypatch, game(), ["collect", "--part", "watch"], watch_list=None)
    assert code == cli.EXIT_WEB and launched == []
    # It never uses up one of the day's game attempts.
    assert not list((tmp_path / "collector" / "runs").glob("attempts-*.json"))
    assert "watchlist could not be read" in read_json(tmp_path / "data" / "crawl-status.json")["parts"]["watch"]["reason"]


def test_scheduled_with_nothing_due_sends_nothing(tmp_path, monkeypatch):
    monkeypatch.setattr(parts, "due_slot", lambda cfg, now=None, rosters_done=False: None)
    g = game()
    code, launched = run_part(tmp_path, monkeypatch, g, ["collect", "--scheduled"])
    assert code == 0 and launched == [] and g.sent == []


def test_scheduled_runs_the_due_part_and_records_the_slot(tmp_path, monkeypatch):
    c0 = load_config(local=False)
    monkeypatch.setattr(parts, "due_slot", lambda cfg, now=None, rosters_done=False: (1, parts.slots(c0)[1]))
    g = map_game()
    code, _ = run_part(tmp_path, monkeypatch, g, ["collect", "--scheduled"])
    assert code == 0 and {e[0] for e in g.sent} == {"world.get.new"}
    day = next((tmp_path / "collector" / "runs").glob("slots-*.json"))
    assert read_json(day)["slots"]["1"] == {**read_json(day)["slots"]["1"], "part": "map", "result": "ok", "tries": 1}


# -- the watchlist board ------------------------------------------------------------------------

def test_the_board_answer_is_read_as_at_most_ten_distinct_player_ids():
    rows = [{"uid": str(1000000000000713 + i), "note": "x"} for i in range(12)] + [{"uid": "abc"}, {"uid": "1000000000000713"}]
    answer = {"ok": True, "board": True, "data": json.dumps({"players": rows})}
    got = watch.parse_board(answer, 10)
    assert len(got) == 10 and got[0] == {"uid": "1000000000000713"}
    assert watch.parse_board({"ok": True, "board": True, "data": None}, 10) == []
    assert watch.parse_board({"ok": False, "board": True, "error": "Unknown board."}, 10) is None


def test_a_player_off_the_list_is_dropped_and_one_not_read_keeps_the_last_profile():
    c = real_cfg()
    prev = {"players": {"1": {"uid": "1", "name": "Old"}, "2": {"uid": "2", "name": "Gone"}}}
    doc = watch.build(prev, ["1", "3"], [{"uid": "3", "name": "New"}], c, NOW)
    assert doc["players"] == {"1": {"uid": "1", "name": "Old"}, "3": {"uid": "3", "name": "New"}}


# -- the player index ---------------------------------------------------------------------------

def tile_doc(uid, name, x, y, at, tag="BAD"):
    return {"tiles": {str(pid(x, y)): {"x": x, "y": y, "kind": 6, "uid": uid, "name": name, "tag": tag, "level": 20, "at": at}}}


def test_a_new_name_and_a_move_are_both_kept_by_player_id():
    day1 = tile_doc("9000713", "Trouble", 100, 200, "2027-01-01T12:00:00Z")
    idx = players.build(None, players.sightings(713, day1, [], [], None, None), 713, day1, now=NOW)
    day2 = tile_doc("9000713", "N3wName", 400, 600, "2027-01-02T12:00:00Z", tag="ZRPX")
    idx = players.build(idx, players.sightings(713, day2, [], [], None, None), 713, day2, now=NOW + timedelta(days=1))
    p = idx["players"]["9000713"]
    assert p["name"] == "N3wName" and [n["name"] for n in p["names"]] == ["Trouble", "N3wName"]
    assert [t["tag"] for t in p["tags"]] == ["BAD", "ZRPX"] and p["tag"] == "ZRPX"
    assert (p["spot"]["x"], p["spot"]["y"]) == (400, 600) and (p["prevSpot"]["x"], p["prevSpot"]["y"]) == (100, 200)
    assert p["onMap"] is True
    empty = {"tiles": {}}
    idx = players.build(idx, [], 713, empty, now=NOW + timedelta(days=2))
    assert idx["players"]["9000713"]["onMap"] is False


def test_an_older_sighting_never_overwrites_a_newer_one():
    seen = [{"uid": "1", "at": "2027-01-02T00:00:00Z", "name": "New", "tag": "A", "source": "board"},
            {"uid": "1", "at": "2027-01-01T00:00:00Z", "name": "Old", "tag": "B", "source": "board"}]
    p = players.build(None, seen, 713, None, now=NOW)["players"]["1"]
    assert p["name"] == "New" and p["tag"] == "A" and [n["name"] for n in p["names"]] == ["Old", "New"]


def test_the_roster_name_change_log_fills_in_old_names():
    log = {"events": [{"type": "renamed", "uid": "5", "from": "MØRAX LIMBUS", "to": "MØRAX",
                       "after": "2026-12-12T13:00:38Z", "at": "2026-12-15T12:27:36Z"}]}
    p = players.build(None, players.sightings(713, None, [], [log], None, None), 713, None, now=NOW)["players"]["5"]
    assert [n["name"] for n in p["names"]] == ["MØRAX LIMBUS", "MØRAX"]


def test_players_not_seen_for_months_are_dropped_unless_watched():
    seen = [{"uid": "1", "at": "2026-06-01T00:00:00Z", "name": "Gone", "source": "board"},
            {"uid": "2", "at": "2026-06-01T00:00:00Z", "name": "Watched", "source": "board"}]
    got = players.build(None, seen, 713, None, watched=["2"], now=NOW)["players"]
    assert list(got) == ["2"]


def test_the_index_builds_from_the_real_saved_files():
    from pow_collector.config import REPO_ROOT
    data = REPO_ROOT / "data"
    seen = players.sightings(713, read_json(data / "intel" / "map713.json"),
                             [read_json(data / "roster" / "latest.json"), read_json(data / "alliances" / "p0wx" / "latest.json")],
                             [read_json(data / "roster" / "membership.json")], read_json(data / "rankings" / "latest.json"), None)
    idx = players.build(None, seen, 713, read_json(data / "intel" / "map713.json"), now=NOW)["players"]
    assert len(idx) > 150 and all(p.get("name") for p in idx.values())
    assert idx["1710576364000713"]["name"] == "Trip2ER"


def test_a_boards_part_asks_for_leaderboards_and_cities_only_never_member_lists(tmp_path, monkeypatch):
    g = game()
    code, _ = run_part(tmp_path, monkeypatch, g, ["collect", "--part", "boards"])
    cmds = [e[0] for e in g.sent]
    assert "al.rank" not in cmds and "get.new.user.info" not in cmds and "world.get.new" not in cmds
    assert cmds[0] == "alliance.rank.limit" and "server.rank" in cmds
    # The fake server answers no leaderboard, so the part is recorded as failed, and the rosters are untouched.
    assert code == cli.EXIT_FAILED
    assert read_json(tmp_path / "data" / "crawl-status.json")["parts"]["boards"]["result"] == "failed"
    assert read_json(tmp_path / "data" / "roster" / "status.json") is None


def test_the_rosters_part_reads_no_leaderboard_map_or_watchlist(tmp_path, monkeypatch):
    g = game()
    code, _ = run_part(tmp_path, monkeypatch, g, ["collect", "--part", "rosters"], watch_list=[{"uid": "1234567000713"}])
    cmds = [e[0] for e in g.sent]
    assert code == 0 and "al.rank" in cmds
    assert not {"server.rank", "kill.rank", "world.get.new", "world.get.alliance.city.info"} & set(cmds)
    assert read_json(tmp_path / "data" / "roster" / "status.json")["result"] == "ok"
    assert read_json(tmp_path / "data" / "intel" / "watch713.json") is None

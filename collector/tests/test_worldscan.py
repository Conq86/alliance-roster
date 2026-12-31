import base64
from datetime import datetime, timedelta, timezone

from pow_collector import worldscan as ws
from pow_collector.link import LinkError, Reply

from tests.test_protowire import enc_varint, field

NOW = datetime(2026, 12, 31, 20, 0, tzinfo=timezone.utc)


def rec(name, tag, shield_s):
    inner = field(1, 2, enc_varint(len(tag)) + tag.encode())
    body = field(10, 2, enc_varint(len(name)) + name.encode()) + field(4, 2, enc_varint(len(inner)) + inner) + field(7, 0, enc_varint(shield_s))
    return {"$b64": base64.b64encode(body).decode()}


def cfg(**over):
    w = {"enabled": True, "server": 713, "area": {"x0": 0, "y0": 0, "x1": 47, "y1": 47}, "step": 24, "max_requests": 2,
         "fields": {"name": "10", "tag": "4.1", "shieldEnd": "7"}, "focus": []}
    w.update(over)
    return {"worldscan": w}


def pid(x, y):
    return y * 1000 + x + 1


def test_cells_cover_the_area_row_by_row():
    assert ws.cells(ws.settings(cfg())) == [(12, 12), (36, 12), (12, 36), (36, 36)]


def test_spec_is_the_games_own_request():
    assert ws.spec(ws.settings(cfg()), 12, 36) == {"cmd": "world.get.new", "args": [12, 36, 0, 0, 713, 0, "", 0, 600], "bytes": True}


def test_tile_reads_only_the_mapped_fields():
    end = int((NOW + timedelta(hours=3)).timestamp())
    t = ws.tile(pid(10, 20), rec("Conq", "P0W", end), {"name": "10", "tag": "4.1", "shieldEnd": "7"}, NOW)
    assert t == {"x": 10, "y": 20, "at": "2026-12-31T20:00:00Z", "name": "Conq", "tag": "P0W", "shieldEnd": "2026-12-31T23:00:00Z"}
    assert ws.tile(pid(10, 20), rec("Conq", "P0W", end), {}, NOW) == {"x": 10, "y": 20, "at": "2026-12-31T20:00:00Z"}


def test_epoch_reads_seconds_and_milliseconds_and_ignores_other_numbers():
    assert ws.epoch_iso(1798761600) == ws.epoch_iso(1798761600000) == "2027-01-01T00:00:00Z"
    assert ws.epoch_iso(5) is None and ws.epoch_iso(-1) is None


def run_scan(replies, previous=None, c=None):
    c = c or cfg()
    sent = []

    def request(link, spec, cmds, match, timeout):
        sent.append(spec["args"][:2])
        r = replies.pop(0)
        if isinstance(r, Exception):
            raise r
        return Reply("world.get.new", r, NOW)

    gaps = []
    out = ws.scan(None, c, previous, lambda: gaps.append(1), request)
    return out, sent, gaps


def test_scan_reads_max_requests_cells_and_moves_the_cursor():
    out, sent, gaps = run_scan([{"pointsIds": [pid(1, 1)], "points": [rec("A", "X", 0)]}, {"pointsIds": [], "points": []}])
    assert sent == [[12, 12], [36, 12]] and len(gaps) == 2
    assert out["cursor"] == 2 and list(out["tiles"]) == [str(pid(1, 1))]
    out2, sent2, _ = run_scan([{}, {}], previous={"cursor": out["cursor"]})
    assert sent2 == [[12, 36], [36, 36]] and out2["cursor"] == 0


def test_two_failed_reads_stop_the_run_and_keep_the_place():
    out, sent, _ = run_scan([LinkError("timeout"), LinkError("timeout")], c=cfg(max_requests=4))
    assert len(sent) == 2 and out["cursor"] == 0 and len(out["errors"]) == 2


def test_focus_cells_come_first_every_run_and_leave_the_sweep_cursor_alone():
    c = cfg(max_requests=3, focus=[{"x0": 24, "y0": 24, "x1": 47, "y1": 47}])
    out, sent, _ = run_scan([{}, {}, {}], c=c)
    assert sent == [[36, 36], [12, 12], [36, 12]] and out["cursor"] == 2
    out, sent, _ = run_scan([{}, {}, {}], previous={"cursor": 2}, c=c)
    assert sent == [[36, 36], [12, 36], [36, 36]] and out["cursor"] == 0


def test_merge_drops_a_city_that_moved_only_when_the_reply_reached_the_cell_edge():
    old = {"tiles": {str(pid(5, 5)): {"x": 5, "y": 5, "at": "x"}}}
    res = {"tiles": {str(pid(20, 20)): {"x": 20, "y": 20, "at": "y"}}, "read": [{"x": 12, "y": 12, "tiles": 1}], "cursor": 1, "errors": {}, "extent": 12}
    doc = ws.merge(old, res, cfg(), NOW)
    assert list(doc["tiles"]) == [str(pid(20, 20))]
    res["extent"] = 3
    doc = ws.merge(old, res, cfg(), NOW)
    assert sorted(doc["tiles"]) == sorted([str(pid(5, 5)), str(pid(20, 20))])
    assert doc["fieldsKnown"] == ["name", "shieldEnd", "tag"]


def test_shields_lists_the_ones_still_up_soonest_first():
    doc = {"tiles": {"1": {"x": 0, "y": 0, "shieldEnd": "2026-12-31T22:00:00Z"}, "2": {"x": 1, "y": 0, "shieldEnd": "2026-12-31T21:00:00Z"},
                     "3": {"x": 2, "y": 0, "shieldEnd": "2026-12-31T19:00:00Z"}, "4": {"x": 3, "y": 0}}}
    assert [t["pointId"] for t in ws.shields(doc, NOW)] == [2, 1]


# Two records exactly as the game sent them (explore/warroom/map-bytes/inbound-map.jsonl, Dec 31 2026).
REAL_CITY = {"$b64": "CLPQKhAGGokBChAxNTc3NTU2MzAzMDAwNzEzELiSi4L2l8noEhiAtRggGjogODIwZjg5OTkyYTZjNDcyODg1NWI5NWI1MmM3MGRiNWNQ85fX2QZYwtX82QZo3BtyCjFzdG5vdGxhc3R6BEx5TniQAf///////////wHAAYCl19kG2gECVVPwAf///////////wGgBriSi4L2l8noErAGyQW4BskF"}        # 418,698, seen shielded on the map
REAL_TURRET = {"$b64": "CI3DHxALoAatk4uwmaePjxSqBiIIZRDg4t7ZBhgBIKDT39kGQNCGA0j3lJXZBrAB7+yG76c0sAbJBbgGyQXIBgE="}      # Turret 1, 492,516; popup said protected until Jan 1 08:00 (UTC-6)


def test_real_city_and_turret_records_from_the_dec_31_recording():
    import json
    from pathlib import Path
    conf = json.loads((Path(__file__).resolve().parent.parent / "config.json").read_text(encoding="utf-8"))
    w = ws.settings(conf)
    city = ws.tile(698419, REAL_CITY, w["fields"], NOW, w["kinds"])
    assert (city["x"], city["y"], city["kind"], city["name"], city["tag"], city["level"]) == (418, 698, 6, "1stnotlast", "LyNx", 26)
    assert city["shieldEnd"] == "2027-01-07T06:03:46Z"
    turret = ws.tile(516493, REAL_TURRET, w["fields"], NOW, w["kinds"])
    assert (turret["x"], turret["y"], turret["kind"], turret["protectEnd"]) == (492, 516, 11, "2027-01-01T14:00:00Z")

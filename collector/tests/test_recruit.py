"""Applicants' profiles: asked for, read paced from the game, sent to the private Sheet."""

import io
import json
import random

from pow_collector.collect import Options, run_collection
from pow_collector import recruit

from .helpers import cfg
from .test_alliances import game as two_game


class Answer(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def opener(answers, sent):
    def open_(req, timeout):
        sent.append(dict(x.split("=", 1) for x in req.data.decode().split("&")))
        a = answers.pop(0)
        if isinstance(a, Exception):
            raise a
        return Answer(json.dumps(a).encode())
    return open_


def on(c):
    c["recruit"].update(enabled=True, key="k")
    return c


def test_off_without_the_switch_and_the_key():
    c = cfg()
    assert not recruit.enabled(c)
    c["recruit"]["enabled"] = True
    assert not recruit.enabled(c), "no leaders' key, no reads"
    assert recruit.enabled(on(c))


def test_pending_keeps_real_player_ids_only_and_never_more_than_the_limit():
    c = on(cfg())
    c["recruit"]["max_per_run"] = 2
    sent = []
    got = recruit.pending(c, opener([{"ok": True, "uids": ["1700000000000713", "x", "12", 1700000000000714, "1700000000000715"]}], sent))
    assert got == ["1700000000000713", "1700000000000714"]
    assert sent[0]["action"] == "recruitPending" and sent[0]["key"] == "k"
    assert recruit.pending(c, opener([OSError("offline")], [])) == [], "a network failure never stops the run"


def test_applicant_profiles_are_read_paced_and_keep_public_fields_only():
    c = on(cfg(multi=True))
    c["rankings"] = []
    g = two_game()
    g.handlers["get.new.user.info"] = lambda a: [("get.new.user.info", {"uid": a[0], "power": 412000000, "baseLevel": 30, "abbr": "ZRPX",
                                                                         "migratePower": 180000000, "monthCardEndTime": 99, "allianceId": "a" * 32})]
    order = []
    real = g.request
    g.request = lambda spec: (order.append("request"), real(spec))[1]
    col = run_collection(g, c, Options(profiles=False, alliance_info=False, alliance_tech=False, applicants=["1700000000000713"]),
                         sleep=lambda s: order.append(s), rng=random.Random(1))
    assert len(col.applicant_profiles) == 1
    p = col.applicant_profiles[0]
    assert p["uid"] == "1700000000000713" and p["power"] == 412000000 and p["migratePower"] == 180000000 and p["allianceTag"] == "ZRPX"
    assert "monthCardEndTime" not in json.dumps(p), "the paid pass date is never sent"
    assert all(not (a == b == "request") for a, b in zip(order, order[1:]))
    sent = []
    assert recruit.send(c, col.applicant_profiles, opener([{"ok": True, "saved": 1}], sent)) == 1
    assert sent[0]["action"] == "recruitProfiles"

"""The daily schedule: every failure is recorded, the wrong account is refused, the hourly task
knows when a run is due, and the cloud health check notices stale data."""

from datetime import timedelta

import pytest

from pow_collector import __main__ as cli
from pow_collector import config as config_mod
from pow_collector import game as game_mod
from pow_collector.publish import PublishError
from pow_collector.store import read_json, write_json
from pow_collector.timeutil import iso, utc_now

from .helpers import AID, FakeGame
from .test_alliances import game, run_cli

GOOD = {"result": "ok", "reason": None, "lastGoodCollectedAt": "2026-12-12T13:00:38Z",
        "completeness": "verified", "members": 98}


def status(tmp_path, key="p0w"):
    sub = "roster" if key == "p0w" else "alliances/p0wx"
    return read_json(tmp_path / "data" / sub / "status.json")


def seed_status(tmp_path, doc, key="p0w"):
    sub = "roster" if key == "p0w" else "alliances/p0wx"
    write_json(tmp_path / "data" / sub / "status.json", doc)


def cfg_at(tmp_path, monkeypatch):
    monkeypatch.setattr(config_mod, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(cli, "REPO_ROOT", tmp_path)
    return config_mod.load_config(local=False)


# -- the account guard ------------------------------------------------------------------------

def test_main_account_in_p0w_is_refused_and_nothing_is_sent(tmp_path, monkeypatch):
    g = game()
    g.own_alliance = AID  # logged in to an account that is a member of P0W
    assert run_cli(tmp_path, monkeypatch, g) == cli.EXIT_NOT_READY
    assert g.sent == []
    st = status(tmp_path)
    assert st["result"] == "failed" and "spare account" in st["reason"]
    assert not list((tmp_path / "collector" / "runs").glob("attempts-*.json"))


def test_pinned_observer_uid_must_match(tmp_path, monkeypatch):
    g = game()
    g.own_uid = "111"
    assert run_cli(tmp_path, monkeypatch, g, game_cfg={"observer_uid": "222"}) == cli.EXIT_NOT_READY
    assert g.sent == [] and "not the spare account 222" in status(tmp_path)["reason"]


def test_pinned_observer_uid_unreadable_fails_closed(tmp_path, monkeypatch):
    g = game()
    g.own_uid = ""
    assert run_cli(tmp_path, monkeypatch, g, game_cfg={"observer_uid": "222"}) == cli.EXIT_NOT_READY
    assert g.sent == []


# -- a game left open and logged out (2026-12-18 to 12-19) ---------------------------------------

def test_open_game_at_login_screen_without_launch_fails_with_the_reason(tmp_path, monkeypatch):
    # The PC's client was disconnected back to its login screen on Dec 18 and stayed there; its
    # network module still counted as "ready", and every hourly run failed on the account check.
    g = game()
    g.own_uid = ""
    assert run_cli(tmp_path, monkeypatch, g, game_cfg={"observer_uid": "1638000000000864"}) == cli.EXIT_NOT_READY
    assert g.sent == []
    assert "no player is logged in" in status(tmp_path)["reason"]


def _restart_world(monkeypatch, first, second, launch_result=True):
    calls = {"closed": 0, "ensure": [], "connects": 0}
    links = [first, second]

    def connect(cfg, timeout):
        calls["connects"] += 1
        return links[min(calls["connects"], 2) - 1]

    def ensure(gcfg, allow_launch):
        calls["ensure"].append(allow_launch)
        return len(calls["ensure"]) > 1 and launch_result

    def close(gcfg, wait_s=30.0):
        calls["closed"] += 1

    for g in links:
        g.close = lambda: None
    return calls, connect, ensure, close


def _run_with(tmp_path, monkeypatch, connect, ensure, close, argv, game_cfg):
    monkeypatch.setattr(config_mod, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(cli, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(cli, "connect", connect)
    monkeypatch.setattr(cli, "wait_until_ready", lambda link, timeout: {})
    monkeypatch.setattr(cli, "update_art_links", lambda cfg, snap: [])
    real_run = cli.run_collection
    monkeypatch.setattr(cli, "run_collection", lambda link, cfg, opts: real_run(link, cfg, opts, sleep=lambda s: None))
    monkeypatch.setattr(game_mod, "ensure_running", ensure)
    monkeypatch.setattr(game_mod, "close", close)
    c = config_mod.load_config(local=False)
    c["rankings"] = []
    c["game"].update({"login_wait_s": 0, "ready_timeout_s": 0}, **game_cfg)
    return cli.cmd_collect(c, cli.build_parser().parse_args(list(argv)))


def test_open_game_at_login_screen_is_restarted_once_and_read(tmp_path, monkeypatch):
    stuck, fresh = game(), game()
    stuck.own_uid = ""
    calls, connect, ensure, close = _restart_world(monkeypatch, stuck, fresh)
    code = _run_with(tmp_path, monkeypatch, connect, ensure, close, ("collect", "--launch"),
                     {"observer_uid": "1638000000000864"})
    assert code == cli.EXIT_OK
    assert stuck.sent == [] and fresh.sent  # nothing went through the logged-out client
    # closed the stuck game, started it again, and closed the one it started after the read
    assert calls["ensure"] == [True, True] and calls["closed"] == 2
    assert status(tmp_path)["result"] == "ok"


def test_restart_can_be_switched_off(tmp_path, monkeypatch):
    stuck, fresh = game(), game()
    stuck.own_uid = ""
    calls, connect, ensure, close = _restart_world(monkeypatch, stuck, fresh)
    code = _run_with(tmp_path, monkeypatch, connect, ensure, close, ("collect", "--launch"),
                     {"restart_if_logged_out": False})
    assert code == cli.EXIT_NOT_READY and calls["closed"] == 0 and calls["ensure"] == [True]


def test_a_restarted_game_that_never_logs_in_is_not_restarted_again(tmp_path, monkeypatch):
    stuck, still_stuck = game(), game()
    stuck.own_uid = still_stuck.own_uid = ""
    calls, connect, ensure, close = _restart_world(monkeypatch, stuck, still_stuck)
    code = _run_with(tmp_path, monkeypatch, connect, ensure, close, ("collect", "--launch"), {})
    assert code == cli.EXIT_NOT_READY
    assert calls["ensure"] == [True, True]  # one restart, no loop
    assert stuck.sent == [] and still_stuck.sent == []
    assert "no player is logged in" in status(tmp_path)["reason"]


def test_observer_outside_our_alliances_is_accepted(tmp_path, monkeypatch):
    g = game()
    g.own_alliance = "ffffffffffffffffffffffffffffffff"
    assert run_cli(tmp_path, monkeypatch, g) == cli.EXIT_OK


# -- failures that used to leave no trace ------------------------------------------------------

def test_game_not_running_is_recorded(tmp_path, monkeypatch):

    def not_running(gcfg, allow_launch):
        raise game_mod.GameNotReady("Survival.exe is not running.")

    g = game()
    monkeypatch.setattr(game_mod, "ensure_running", not_running)
    # run_cli sets ensure_running itself, so call cmd_collect the same way with this one kept.
    monkeypatch.setattr(config_mod, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(cli, "REPO_ROOT", tmp_path)
    c = config_mod.load_config(local=False)
    code = cli.cmd_collect(c, cli.build_parser().parse_args(["collect"]))
    assert code == cli.EXIT_NOT_READY and g.sent == []
    st = status(tmp_path)
    assert st["result"] == "failed" and "not running" in st["reason"]
    assert status(tmp_path, "p0wx")["result"] == "failed"


def test_checkout_update_failure_is_recorded_and_published(tmp_path, monkeypatch):
    c = cfg_at(tmp_path, monkeypatch)
    published = []

    def bad_sync(repo, remote, branch):
        raise PublishError("git pull failed: conflict")

    monkeypatch.setattr(cli, "sync", bad_sync)
    monkeypatch.setattr(cli, "publish", lambda repo, paths, msg, *a: published.append((list(paths), msg)))
    code = cli.cmd_collect(c, cli.build_parser().parse_args(["collect", "--publish"]))
    assert code == cli.EXIT_SETUP
    assert "could not update" in status(tmp_path)["reason"]
    assert published and "collection failed" in published[0][1]


def test_unexpected_error_is_recorded(tmp_path, monkeypatch):
    g = game()

    def boom(link, cfg, opts):
        raise KeyError("surprise")

    assert run_cli(tmp_path, monkeypatch, g) == cli.EXIT_OK  # sets up the patches
    monkeypatch.setattr(cli, "run_collection", boom)
    code = cli.cmd_collect(config_mod.load_config(local=False), cli.build_parser().parse_args(["collect"]))
    assert code == cli.EXIT_FAILED and "unexpected error" in status(tmp_path)["reason"]


def test_another_run_holding_the_lock_is_not_a_failure(tmp_path, monkeypatch):
    c = cfg_at(tmp_path, monkeypatch)
    lock = tmp_path / "collector" / "runs" / "collector.lock"
    lock.parent.mkdir(parents=True)
    lock.write_text("1")
    assert cli.cmd_collect(c, cli.build_parser().parse_args(["collect"])) == cli.EXIT_BUSY
    assert status(tmp_path) is None


# -- repeated failures don't flood the site's history ------------------------------------------

def test_same_failure_is_rewritten_only_every_six_hours(tmp_path, monkeypatch):
    c = cfg_at(tmp_path, monkeypatch)
    store = cli.store_for(c, c["alliances"][0])
    assert store.save_failed("game closed")
    assert store.save_failed("game closed") == []
    assert store.save_failed("wrong account")
    st = read_json(store.status)
    st["lastAttemptAt"] = iso(utc_now() - timedelta(hours=7))
    write_json(store.status, st)
    assert store.save_failed("wrong account")


# -- the hourly task's "is a run due?" ---------------------------------------------------------

def one_run_a_day(c):
    """The config without schedule.slots: the old single daily run."""
    c.pop("schedule", None)
    return c


def test_due_until_every_alliance_is_read_today(tmp_path, monkeypatch):
    c = one_run_a_day(cfg_at(tmp_path, monkeypatch))
    now = iso(utc_now())
    assert cli.cmd_due(c, None) == 0
    seed_status(tmp_path, dict(GOOD, lastAttemptAt=now))
    assert cli.cmd_due(c, None) == 0  # P0WX not read yet
    seed_status(tmp_path, dict(GOOD, lastAttemptAt=now), "p0wx")
    assert cli.cmd_due(c, None) == 10
    seed_status(tmp_path, dict(GOOD, result="failed", reason="x", lastAttemptAt=now), "p0wx")
    assert cli.cmd_due(c, None) == 0


def test_yesterdays_good_run_does_not_count_for_today(tmp_path, monkeypatch):
    c = one_run_a_day(cfg_at(tmp_path, monkeypatch))
    old = iso(utc_now() - timedelta(days=1, hours=1))
    for key in ("p0w", "p0wx"):
        seed_status(tmp_path, dict(GOOD, lastAttemptAt=old), key)
    assert cli.cmd_due(c, None) == 0


def test_runs_that_reached_the_game_are_capped_per_day(tmp_path, monkeypatch):
    c = one_run_a_day(cfg_at(tmp_path, monkeypatch))
    c["game"]["max_game_attempts_per_day"] = 3
    for code in (cli.EXIT_NOT_READY, cli.EXIT_BUSY, cli.EXIT_FAILED, cli.EXIT_REJECTED):
        cli.record_attempt(c, code)
    assert cli.cmd_due(c, None) == 0  # only 2 of those reached the game
    cli.record_attempt(c, cli.EXIT_FAILED)
    assert cli.cmd_due(c, None) == 10


# -- the cloud health check --------------------------------------------------------------------

def test_health_ok_when_fresh(tmp_path, monkeypatch):
    c = cfg_at(tmp_path, monkeypatch)
    now = iso(utc_now())
    for key in ("p0w", "p0wx"):
        seed_status(tmp_path, dict(GOOD, lastAttemptAt=now, lastGoodCollectedAt=now), key)
    assert cli.cmd_health(c, None) == 0


def test_health_fails_when_stale_or_never_tried(tmp_path, monkeypatch, capsys):
    c = cfg_at(tmp_path, monkeypatch)
    now = iso(utc_now())
    seed_status(tmp_path, dict(GOOD, lastAttemptAt=now, lastGoodCollectedAt=now))
    seed_status(tmp_path, dict(GOOD, lastAttemptAt="2026-12-12T13:02:18Z"), "p0wx")
    summary = tmp_path / "summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary))
    assert cli.cmd_health(c, None) == 1
    out = capsys.readouterr().out
    assert "P0WX: STALE" in out and "daily task is not running" in out and "P0W: ok" in out
    assert "out of date" in summary.read_text()


def test_attach_failure_like_dec_14_counts_as_not_ready(tmp_path, monkeypatch):
    g = game()
    assert run_cli(tmp_path, monkeypatch, g) == cli.EXIT_OK

    def no_attach(cfg, timeout):
        raise cli.LinkError("could not attach to Survival.exe: unable to find process with name 'Survival.exe'")

    monkeypatch.setattr(cli, "connect", no_attach)
    code = cli.cmd_collect(config_mod.load_config(local=False), cli.build_parser().parse_args(["collect"]))
    assert code == cli.EXIT_NOT_READY and "unable to find process" in status(tmp_path)["reason"]
    assert not list((tmp_path / "collector" / "runs").glob("attempts-*.json"))


# -- a game kicked by the server while still showing its player (2026-12-28 to 12-29) ------------

class Counting:
    """Wraps a fake game with the reply handler's message count, like the real agent's."""

    def __init__(self, g, chatter=0):
        self.g, self.chatter, self.n = g, chatter, 0

    def __getattr__(self, name):
        return getattr(self.g, name)

    def request(self, spec):
        before = len(self.g.replies)
        cmd = self.g.request(spec)
        self.n += len(self.g.replies) - before
        return cmd

    def server_messages(self):
        self.n += self.chatter  # server pushes that aren't replies to us
        return self.n


def test_kicked_game_that_answers_nothing_is_restarted_once_and_read(tmp_path, monkeypatch):
    # Dec 28: the client still showed the spare account's player, but every request went
    # unanswered (the game had been kicked by the server). The run restarts it and reads.
    dead, fresh = Counting(FakeGame({})), Counting(game())
    calls, connect, ensure, close = _restart_world(monkeypatch, dead, fresh)
    code = _run_with(tmp_path, monkeypatch, connect, ensure, close, ("collect", "--launch"),
                     {"observer_uid": "1638000000000864"})
    assert code == cli.EXIT_OK
    assert calls["ensure"] == [True, True] and calls["closed"] == 2
    assert status(tmp_path)["result"] == "ok"


def test_kicked_game_without_launch_fails_with_the_reason(tmp_path, monkeypatch):
    dead = Counting(FakeGame({}))
    calls, connect, ensure, close = _restart_world(monkeypatch, dead, game())
    code = _run_with(tmp_path, monkeypatch, connect, ensure, close, ("collect",), {})
    assert code == cli.EXIT_FAILED and calls["closed"] == 0
    assert "server connection is down" in status(tmp_path)["reason"]


def test_still_dead_after_one_restart_fails_without_a_second_restart(tmp_path, monkeypatch):
    calls, connect, ensure, close = _restart_world(monkeypatch, Counting(FakeGame({})), Counting(FakeGame({})))
    code = _run_with(tmp_path, monkeypatch, connect, ensure, close, ("collect", "--launch"), {})
    assert code == cli.EXIT_FAILED and calls["ensure"] == [True, True]
    reason = status(tmp_path)["reason"]
    assert "server connection is down" in reason and "redo the spare account's login" in reason


def test_unanswered_requests_while_the_server_still_talks_is_not_a_dead_link(tmp_path, monkeypatch):
    # The server is pushing messages, so the connection is alive: a missing reply is some other
    # problem, and restarting the game would not fix it.
    quiet = Counting(FakeGame({}), chatter=1)
    calls, connect, ensure, close = _restart_world(monkeypatch, quiet, game())
    code = _run_with(tmp_path, monkeypatch, connect, ensure, close, ("collect", "--launch"), {})
    assert code == cli.EXIT_FAILED and calls["closed"] == 0
    assert "server connection is down" not in status(tmp_path)["reason"]


def test_check_reports_a_logged_out_client_and_does_not_crash(monkeypatch, capsys):
    # PR 70 shipped `check` with a NameError on its new login line; it must run end to end.
    class Stub:
        def __init__(self, uid):
            self.uid = uid

        def status(self):
            return {"network": True, "msgDefines": True, "handler": True}

        def own_account(self):
            return {"uid": self.uid}

        def own_alliance_id(self):
            return ""

        def agent_stats(self):
            return {"handlerCalls": 0}

        def eval(self, expr, timeout=15.0):
            return {}

        def close(self):
            pass

    for uid, code, word in (("1638000000000864", 0, "READY"), ("", 2, "no player is logged in")):
        monkeypatch.setattr(cli, "connect", lambda cfg, timeout, s=Stub(uid): s)
        assert cli.cmd_check({"game": {}}, None) == code
        assert word in capsys.readouterr().out

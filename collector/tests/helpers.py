"""A fake game connection with the same methods the collector uses."""

import copy
import time
from typing import Callable, Dict, List

from pow_collector.config import load_config
from pow_collector.link import BaseLink, LuaError, Reply, ReplyTimeout
from pow_collector.timeutil import utc_now

AID = "6e999ab705b6409b81d480b0b27c7718"


XID = "0123456789abcdef0123456789abcdef"  # a stand-in P0WX alliance ID


def cfg(multi=False, **over):
    """The real config. Without multi, only the main alliance (P0W), as the older single-alliance
    tests expect; with multi, every configured alliance (P0W, and P0WX found by its tag)."""
    c = load_config(local=False)
    # Legacy fixtures do not model territory; tracker tests enable it explicitly.
    c['territory']['enabled'] = False
    if not multi:
        c["alliances"] = c["alliances"][:1]
    for path, value in over.items():
        node = c
        keys = path.split("__")
        for k in keys[:-1]:
            node = node[k]
        node[keys[-1]] = value
    return c


def member(uid, name, power, rank=1, **extra):
    m = {"uid": uid, "name": name, "power": power, "rank": rank}
    m.update(extra)
    return m


def roster(members, aid=AID, **extra):
    data = {"allianceId": aid, "list": members}
    data.update(extra)
    return data


class FakeGame(BaseLink):
    """handlers: cmd -> function(args) -> list of (reply_cmd, data)."""

    def __init__(self, handlers: Dict[str, Callable], ready=True):
        self.handlers = handlers
        self.ready = ready
        self.sent: List[tuple] = []
        self.replies: List[Reply] = []
        self.defines = {"AlRank": "al.rank", "AllianceRankLimit": "alliance.rank.limit"}
        self.own_alliance = ""  # the observer account's own alliance; "" = in none of ours (the real case)
        self.own_uid = "1638000000000864"  # the logged-in player ID the client reports; "" = no player logged in
        self.tech_table_rows: List[dict] = []
        self.evals: List[str] = []

    def own_account(self):
        self.evals.append("ownAccount")
        return {"uid": self.own_uid}

    def own_alliance_id(self):
        self.evals.append("ownAlliance")
        return self.own_alliance

    def alliance_tech_table(self):
        self.evals.append("allianceTechTable")
        return list(self.tech_table_rows)

    def status(self):
        return {"network": self.ready, "msgDefines": self.ready, "handler": self.ready}

    def request(self, spec):
        cmd = self.defines.get(spec.get("define")) or spec.get("cmd")
        if cmd is None:
            raise LuaError("unknown define")
        args = list(spec.get("args") or [])
        self.sent.append((cmd, args))
        time.sleep(0.001)
        for reply_cmd, data in self.handlers.get(cmd, lambda a: [])(args):
            self.replies.append(Reply(cmd=reply_cmd, data=copy.deepcopy(data), received_at=utc_now()))
        return cmd

    def set_watch(self, names, watch_all=False):
        pass

    def eval(self, expr, timeout=15.0):
        raise NotImplementedError(expr)

    def wait_reply(self, cmds, match, timeout):
        wanted = set(cmds)
        for i, r in enumerate(self.replies):
            if r.cmd in wanted and (match is None or match(r)):
                return self.replies.pop(i)
        raise ReplyTimeout("no reply")

    def drop_replies(self, cmds):
        before = len(self.replies)
        self.replies = [r for r in self.replies if r.cmd not in set(cmds)]
        return before - len(self.replies)

    def take_replies(self):
        out, self.replies = self.replies, []
        return out


def no_sleep(_):
    pass

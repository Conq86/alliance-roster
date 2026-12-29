"""The connection to the running game: a Frida session with agent.js and pow.lua loaded."""

from __future__ import annotations

import itertools
import json
import logging
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, List, Optional

from .luaval import lua_literal
from .timeutil import utc_now

AGENT_DIR = Path(__file__).resolve().parent.parent / "agent"
log = logging.getLogger("pow.link")


class LinkError(RuntimeError):
    pass


class LuaError(LinkError):
    pass


class ReplyTimeout(LinkError):
    pass


@dataclass
class Reply:
    cmd: str
    data: Any
    received_at: datetime
    error: Optional[str] = None
    raw_size: int = 0


@dataclass
class _Pending:
    event: threading.Event = field(default_factory=threading.Event)
    result: Optional[dict] = None


class BaseLink:
    """What the collector needs from a game connection. Tests use a fake with the same methods."""

    def eval(self, expr: str, timeout: float = 15.0) -> Any:
        raise NotImplementedError

    def wait_reply(self, cmds: Iterable[str], match: Optional[Callable[[Reply], bool]], timeout: float) -> Reply:
        raise NotImplementedError

    def drop_replies(self, cmds: Iterable[str]) -> int:
        raise NotImplementedError

    def take_replies(self) -> List[Reply]:
        raise NotImplementedError

    def server_messages(self) -> Optional[int]:
        """How many messages from the game server the reply handler has seen since the helpers
        loaded, replies to other screens and server pushes included; None if unknown."""
        return None

    def close(self) -> None:
        pass

    # Convenience calls into pow.lua, shared by the real and fake links.
    def status(self) -> dict:
        return self.eval("__pow.status()")

    def request(self, spec: dict) -> str:
        sent = self.eval(f"__pow.request({lua_literal(spec)})")
        if not isinstance(sent, dict) or not sent.get("ok"):
            raise LuaError(f"request {spec} failed: {sent.get('error') if isinstance(sent, dict) else sent}")
        return sent["cmd"]

    def own_alliance_id(self) -> str:
        """The logged-in (observer) account's own alliance ID, read from the client. Sends nothing."""
        got = self.eval("__pow.ownAlliance()")
        if not isinstance(got, dict) or not got.get("ok"):
            raise LuaError(f"could not read the account's alliance: {got.get('error') if isinstance(got, dict) else got}")
        return str(got.get("id") or "")

    def own_account(self) -> dict:
        """The logged-in player's own ID, read from the client ({"uid": ...}, "" if unknown). Sends nothing."""
        got = self.eval("__pow.ownAccount()")
        if not isinstance(got, dict) or not got.get("ok"):
            raise LuaError(f"could not read the logged-in player: {got.get('error') if isinstance(got, dict) else got}")
        return {"uid": str(got.get("uid") or "")}

    def alliance_tech_table(self) -> List[dict]:
        """The alliance tech table shipped with the client (names, max levels, effects). Sends nothing."""
        got = self.eval("__pow.allianceTechTable()", timeout=30)
        if not isinstance(got, dict) or not got.get("ok"):
            raise LuaError(f"could not read the alliance tech table: {got.get('error') if isinstance(got, dict) else got}")
        return list(got.get("rows") or [])

    def set_watch(self, names: List[str], watch_all: bool = False) -> None:
        self.eval(f"__pow.setWatch({lua_literal(list(names))}, {lua_literal(watch_all)})")


class GameLink(BaseLink):
    def __init__(self, game_cfg: dict, agent_dir: Path = AGENT_DIR):
        self.game_cfg = game_cfg
        self.agent_dir = agent_dir
        self.session = None
        self.script = None
        self._ids = itertools.count(1)
        self._pending: Dict[str, _Pending] = {}
        self._lock = threading.Lock()
        self._cond = threading.Condition(self._lock)
        self._replies: List[Reply] = []
        self.agent_errors: List[str] = []
        self.detached_reason: Optional[str] = None
        self.ready = False  # agent init done and pow.lua loaded

    # -- setup -------------------------------------------------------------------------------
    def attach(self) -> dict:
        import frida  # imported here so tests and offline commands do not need Frida

        self.session = frida.attach(self.game_cfg["process"])
        self.session.on("detached", self._on_detached)
        source = (self.agent_dir / "agent.js").read_text(encoding="utf-8")
        self.script = self.session.create_script(source)
        self.script.on("message", self._on_message)
        self.script.load()
        info = self.script.exports_sync.init({"module": self.game_cfg["module"], "handler": self.game_cfg["handler"]})
        log.info("agent attached: %s", info)
        return info

    def bootstrap(self, timeout: float = 30.0) -> dict:
        code = (self.agent_dir / "pow.lua").read_text(encoding="utf-8")
        result = self._job("bootstrap", code, timeout)
        value = json.loads(result["value"])
        value["capture"] = result.get("capture")
        value["handler"] = result.get("handler")
        self.ready = True
        log.info("pow.lua loaded: %s", value)
        return value

    def resolve_handler(self, timeout: float = 15.0) -> dict:
        result = self._job("resolve", None, timeout)
        return json.loads(result["value"])

    def agent_stats(self) -> dict:
        return self.script.exports_sync.stats()

    def server_messages(self) -> Optional[int]:
        try:
            return int(self.agent_stats().get("handlerCalls"))
        except Exception:  # unknown is safer than a wrong count
            return None

    def close(self) -> None:
        try:
            if self.script is not None and self.detached_reason is None and self.ready:
                try:
                    self.eval("__pow.logOutbound(false)", timeout=5)
                    self.eval("__pow.setWatch({}, false)", timeout=5)
                except LinkError as exc:
                    log.warning("could not reset game-side helpers: %s", exc)
            if self.script is not None and self.detached_reason is None:
                self.script.exports_sync.dispose()
                self.script.unload()
        except Exception as exc:  # the game may already have closed
            log.warning("closing the agent: %s", exc)
        finally:
            if self.session is not None and self.detached_reason is None:
                try:
                    self.session.detach()
                except Exception:
                    pass
            self.script = None
            self.session = None

    # -- calls -------------------------------------------------------------------------------
    def eval(self, expr: str, timeout: float = 15.0) -> Any:
        result = self._job("eval", f"return __pow.json({expr})", timeout)
        return json.loads(result["value"])

    def _job(self, kind: str, code: Optional[str], timeout: float) -> dict:
        if self.script is None:
            raise LinkError("not attached to the game")
        job_id = f"j{next(self._ids)}"
        pending = _Pending()
        with self._lock:
            self._pending[job_id] = pending
        job = {"id": job_id, "kind": kind}
        if code is not None:
            job["code"] = code
        self.script.exports_sync.submit(job)
        if not pending.event.wait(timeout):
            with self._lock:
                self._pending.pop(job_id, None)
            raise LinkError(
                f"the game did not run the {kind} job within {timeout:.0f}s "
                "(is the game window open and past the loading screen?)"
            )
        result = pending.result or {}
        if not result.get("ok"):
            raise LuaError(result.get("error") or f"{kind} job failed")
        return result

    # -- replies -----------------------------------------------------------------------------
    def wait_reply(self, cmds: Iterable[str], match: Optional[Callable[[Reply], bool]], timeout: float) -> Reply:
        wanted = set(cmds)
        deadline = time.monotonic() + timeout
        with self._cond:
            while True:
                for i, reply in enumerate(self._replies):
                    if reply.cmd in wanted and (match is None or match(reply)):
                        return self._replies.pop(i)
                if self.detached_reason is not None:
                    raise LinkError(f"lost the game connection: {self.detached_reason}")
                left = deadline - time.monotonic()
                if left <= 0:
                    raise ReplyTimeout(f"no {'/'.join(sorted(wanted))} reply within {timeout:.0f}s")
                self._cond.wait(left)

    def drop_replies(self, cmds: Iterable[str]) -> int:
        wanted = set(cmds)
        with self._lock:
            before = len(self._replies)
            self._replies = [r for r in self._replies if r.cmd not in wanted]
            return before - len(self._replies)

    def take_replies(self) -> List[Reply]:
        with self._lock:
            out, self._replies = self._replies, []
            return out

    # -- Frida callbacks (run on Frida's thread) --------------------------------------------
    def _on_message(self, message: dict, data: Any) -> None:
        if message.get("type") == "error":
            text = message.get("stack") or message.get("description") or str(message)
            self.agent_errors.append(text)
            log.error("agent script error: %s", text)
            return
        payload = message.get("payload") or {}
        kind = payload.get("type")
        if kind == "job":
            with self._lock:
                pending = self._pending.pop(payload.get("id"), None)
            if pending is not None:
                pending.result = payload
                pending.event.set()
        elif kind == "reply":
            self._add_reply(payload.get("body") or "")
        elif kind == "error":
            text = f"{payload.get('where')}: {payload.get('message')}"
            self.agent_errors.append(text)
            log.warning("agent: %s", text)

    def _add_reply(self, body: str) -> None:
        try:
            parsed = json.loads(body)
            reply = Reply(cmd=str(parsed.get("cmd")), data=parsed.get("data"), received_at=utc_now(),
                          error=parsed.get("error"), raw_size=len(body))
        except (ValueError, AttributeError) as exc:
            log.warning("unreadable reply from the game: %s", exc)
            return
        with self._cond:
            self._replies.append(reply)
            if len(self._replies) > 2000:  # nobody is collecting these; keep memory bounded
                del self._replies[:1000]
            self._cond.notify_all()

    def _on_detached(self, reason: str, *args: Any) -> None:
        with self._cond:
            self.detached_reason = str(reason)
            for pending in self._pending.values():
                pending.result = {"ok": False, "error": f"game connection closed ({reason})"}
                pending.event.set()
            self._cond.notify_all()
        log.warning("detached from the game: %s", reason)

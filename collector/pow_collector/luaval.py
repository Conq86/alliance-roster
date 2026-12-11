"""Write Python values as Lua source literals, for the snippets sent into the game."""

from __future__ import annotations

import math
import re
from typing import Any

_IDENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
_LUA_KEYWORDS = {
    "and", "break", "do", "else", "elseif", "end", "false", "for", "function", "goto", "if", "in",
    "local", "nil", "not", "or", "repeat", "return", "then", "true", "until", "while",
}


def lua_string(text: str) -> str:
    out = ['"']
    for byte in text.encode("utf-8"):
        if 32 <= byte < 127 and byte not in (34, 92):
            out.append(chr(byte))
        else:
            out.append("\\%03d" % byte)  # decimal escapes work in every Lua version
    out.append('"')
    return "".join(out)


def lua_literal(value: Any) -> str:
    if value is None:
        return "nil"
    if value is True:
        return "true"
    if value is False:
        return "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError("Lua literal cannot hold a non-finite number")
        return repr(value)
    if isinstance(value, str):
        return lua_string(value)
    if isinstance(value, (list, tuple)):
        return "{" + ", ".join(lua_literal(v) for v in value) + "}"
    if isinstance(value, dict):
        parts = []
        for key, item in value.items():
            if not isinstance(key, str):
                raise ValueError("Lua table keys must be text")
            if _IDENT.match(key) and key not in _LUA_KEYWORDS:
                parts.append(f"{key} = {lua_literal(item)}")
            else:
                parts.append(f"[{lua_string(key)}] = {lua_literal(item)}")
        return "{" + ", ".join(parts) + "}"
    raise ValueError(f"cannot write {type(value).__name__} as a Lua literal")

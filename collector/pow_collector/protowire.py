"""Reading the map's packed point records.

`world.get.new` sends each map object as a byte string. They are protocol buffers (the wire format:
a tag byte of field number and type, then a varint or a length and bytes), without the client's
message definitions. pow.lua sends such strings as {"$b64": "..."} once the reply is in its bytes list
(`__pow.setBytes`), so nothing is lost; before that, every byte above 127 arrived as "?".

`decode` reads one record into a plain tree of field numbers and values, trying each length-delimited
value as a nested message first, then as text. Which field means what (owner, alliance, level, shield
end) is learned by comparing records with what the map shows; this module only reads the format.
"""

from __future__ import annotations

import base64
from typing import Any, Dict, List, Tuple, Union

Value = Union[int, bytes, str, "Fields"]
Fields = Dict[int, List[Any]]


class WireError(ValueError):
    pass


def raw(v: Any) -> bytes:
    """The bytes of a string from pow.lua: {"$b64": ...} as sent in bytes mode, or plain text (a string
    whose bytes were all valid UTF-8 needs no base64)."""
    if isinstance(v, dict) and "$b64" in v:
        return base64.b64decode(v["$b64"])
    if isinstance(v, str):
        return v.encode("utf-8")
    if isinstance(v, (bytes, bytearray)):
        return bytes(v)
    raise WireError(f"not a byte string: {type(v).__name__}")


def varint(buf: bytes, i: int) -> Tuple[int, int]:
    shift = out = 0
    while True:
        if i >= len(buf):
            raise WireError("varint runs past the end")
        b = buf[i]
        i += 1
        out |= (b & 0x7F) << shift
        if not b & 0x80:
            return out, i
        shift += 7
        if shift > 70:
            raise WireError("varint too long")


def signed64(n: int) -> int:
    """A varint read as a signed 64-bit int (protobuf int64 writes negatives as 10-byte varints)."""
    return n - (1 << 64) if n >= 1 << 63 else n


def zigzag(n: int) -> int:
    return (n >> 1) ^ -(n & 1)


def parse(buf: bytes) -> List[Tuple[int, int, Any]]:
    """The top-level (field, wire type, value) list of one message. Raises WireError if buf is not one."""
    out, i = [], 0
    while i < len(buf):
        key, i = varint(buf, i)
        field, wt = key >> 3, key & 7
        if field == 0:
            raise WireError("field 0")
        if wt == 0:
            v, i = varint(buf, i)
        elif wt == 1:
            if i + 8 > len(buf):
                raise WireError("fixed64 runs past the end")
            v, i = int.from_bytes(buf[i:i + 8], "little"), i + 8
        elif wt == 2:
            n, i = varint(buf, i)
            if i + n > len(buf):
                raise WireError("length runs past the end")
            v, i = buf[i:i + n], i + n
        elif wt == 5:
            if i + 4 > len(buf):
                raise WireError("fixed32 runs past the end")
            v, i = int.from_bytes(buf[i:i + 4], "little"), i + 4
        else:
            raise WireError(f"wire type {wt}")
        out.append((field, wt, v))
    return out


def decode(buf: bytes, depth: int = 0) -> Fields:
    """One record as {field: [values]}: varints as signed ints, length-delimited values as a nested
    record when they parse as one, else as text when they are printable UTF-8, else as bytes."""
    tree: Fields = {}
    for field, wt, v in parse(buf):
        if wt == 0:
            v = signed64(v)
        elif wt == 2:
            v = _inner(v, depth)
        tree.setdefault(field, []).append(v)
    return tree


def _inner(b: bytes, depth: int) -> Any:
    try:
        text = b.decode("utf-8")
        if text and all(c.isprintable() or c in "\n\t" for c in text):
            return text
    except UnicodeDecodeError:
        pass
    if depth < 6 and b:
        try:
            return decode(b, depth + 1)
        except WireError:
            pass
    return b


def plain(tree: Any) -> Any:
    """A decoded tree in JSON-friendly form (bytes as hex), for saving and comparing."""
    if isinstance(tree, dict):
        return {str(k): [plain(x) for x in v] for k, v in tree.items()}
    if isinstance(tree, bytes):
        return {"hex": tree.hex()}
    return tree


def point_xy(point_id: int) -> Tuple[int, int]:
    """pointId = Y * 1000 + X + 1 (checked against tapped tiles, Dec 31 2026)."""
    p = int(point_id) - 1
    return p % 1000, p // 1000

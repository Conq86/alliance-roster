import base64

import pytest

from pow_collector import protowire as pw


def enc_varint(n):
    n &= (1 << 64) - 1
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        out.append(b | (0x80 if n else 0))
        if not n:
            return bytes(out)


def field(num, wt, payload):
    return enc_varint(num << 3 | wt) + payload


def test_raw_reads_base64_and_plain_text():
    assert pw.raw({"$b64": base64.b64encode(b"\x00\x80\xff").decode()}) == b"\x00\x80\xff"
    assert pw.raw("abc") == b"abc"
    with pytest.raises(pw.WireError):
        pw.raw(5)


def test_decode_varints_text_and_nested():
    inner = field(1, 0, enc_varint(5)) + field(2, 2, enc_varint(3) + b"abc")
    rec = (field(1, 0, enc_varint(516493)) + field(2, 0, enc_varint(11)) + field(4, 2, enc_varint(len(inner)) + inner)
           + field(10, 2, enc_varint(8) + b"ZeroPhux") + field(3, 0, enc_varint(-1)))
    t = pw.decode(rec)
    assert t[1] == [516493] and t[2] == [11] and t[3] == [-1]
    assert t[4] == [{1: [5], 2: ["abc"]}]
    assert t[10] == ["ZeroPhux"]


def test_bytes_that_are_not_a_message_stay_bytes():
    rec = field(7, 2, enc_varint(3) + b"\xff\xfe\xfd")
    assert pw.decode(rec)[7] == [b"\xff\xfe\xfd"]
    assert pw.plain(pw.decode(rec)) == {"7": [{"hex": "fffefd"}]}


def test_truncated_record_is_an_error():
    with pytest.raises(pw.WireError):
        pw.decode(field(1, 2, enc_varint(10) + b"ab"))


def test_point_id_round_trip():
    assert pw.point_xy(516493) == (492, 516)
    assert pw.point_xy(500501) == (500, 500)


def test_decode_points_command(tmp_path, capsys):
    import json
    from pow_collector.__main__ import cmd_decode_points

    rec = field(1, 0, enc_varint(7)) + field(10, 2, enc_varint(4) + b"Conq")
    line = {"cmd": "world.get.new", "at": "2026-12-31T19:00:00Z",
            "data": {"pointsIds": [516493], "points": [{"$b64": base64.b64encode(rec).decode()}]}}
    src = tmp_path / "inbound.jsonl"
    src.write_text(json.dumps(line) + "\n" + json.dumps({"cmd": "other", "data": {}}) + "\n", encoding="utf-8")

    class A:
        file = str(src)
        out = None

    assert cmd_decode_points({}, A()) == 0
    got = json.loads((tmp_path / "points.json").read_text(encoding="utf-8"))
    assert got["points"]["516493"] == {"x": 492, "y": 516, "at": "2026-12-31T19:00:00Z", "fields": {"1": [7], "10": ["Conq"]}}

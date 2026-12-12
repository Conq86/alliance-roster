"""Verified public fields from the December 12 game reads. No third-party tracker data.

The two protobuf messages below come from the client's pb.fields() descriptors:
WorldAllAllianceCityInfo.infoes=1, repeated AllianceCityOccupyInfo. Only a small
allowlist is retained; unknown protobuf fields are skipped, not interpreted.
"""
from __future__ import annotations

import base64
import re

from .normalize import as_int, as_uid
from .timeutil import iso


def public_player_board(data: dict, server: int, value: str, strongest: bool = False) -> dict:
    rows = data.get('serverRanking') if isinstance(data, dict) else None
    if not rows or not isinstance(rows, list) or len(rows) > 150 or data.get('errorCode') not in (None, 0, '0', ''):
        raise ValueError('player board has no valid bounded rows or returned an error')
    if data.get('rangeType', 0) != 0:
        raise ValueError('not a state-local board')
    ids, ranks, out = set(), set(), []
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError('invalid player row')
        uid, score, rank = as_uid(row.get('uid')), as_int(row.get(value)), as_int(row.get('rank'))
        if (not uid or not uid.isdigit() or uid in ids or as_int(row.get('serverId')) != server
                or score is None or score < 0 or rank is None or not 1 <= rank <= 150 or rank in ranks
                or not isinstance(row.get('name'), str)):
            raise ValueError('player board scope or row validation failed')
        ids.add(uid)
        ranks.add(rank)
        item = {k: row.get(k) for k in ('name', 'abbr')}
        item.update(uid=uid, serverId=server, rank=rank, **{value: score})
        if strongest:
            hero = as_int(row.get('heroId'))
            if hero is None or hero <= 0:
                raise ValueError('strongest hero ID missing')
            item['heroId'] = hero
        out.append(item)
    return {'server': server, 'coverage': f'top-{len(out)}', 'value': value,
            'serverRanking': sorted(out, key=lambda r: r['rank'])}


def _varint(buf: bytes, pos: int):
    value = 0
    for shift in range(0, 70, 7):
        if pos >= len(buf):
            raise ValueError('truncated protobuf varint')
        byte = buf[pos]
        pos += 1
        if shift == 63 and byte > 1:
            raise ValueError('protobuf varint overflow')
        value |= (byte & 127) << shift
        if byte < 128:
            return value, pos
    raise ValueError('protobuf varint overflow')


def _fields(buf: bytes):
    pos = 0
    while pos < len(buf):
        tag, pos = _varint(buf, pos)
        field, wire = tag >> 3, tag & 7
        if field == 0:
            raise ValueError('invalid protobuf field')
        if wire == 0:
            value, pos = _varint(buf, pos)
        elif wire in (1, 2, 5):
            if wire == 2:
                size, pos = _varint(buf, pos)
            else:
                size = 8 if wire == 1 else 4
            if pos + size > len(buf):
                raise ValueError('truncated protobuf field')
            value, pos = buf[pos:pos + size], pos + size
        else:
            raise ValueError('unsupported protobuf wire type')
        yield field, wire, value


CITY_FIELDS = {1: ('cityId', 0), 2: ('tag', 2), 3: ('allianceId', 2),
               5: ('name', 2), 11: ('state', 0), 12: ('allianceName', 2),
               13: ('server', 0), 14: ('ownerAllianceId', 2)}


def build_territory(data: dict, server: int, received_at) -> dict:
    if (not isinstance(data, dict) or data.get('serverId') != server
            or data.get('errorCode') not in (None, 0, '0', '')):
        raise ValueError('territory reply scope/error')
    content = data.get('content')
    if not isinstance(content, str) or not 0 < len(content) <= 2_000_000:
        raise ValueError('territory content missing or oversized')
    raw = base64.b64decode(content, validate=True)
    cities, seen = [], set()
    for field, wire, value in _fields(raw):
        if field != 1:
            continue
        if wire != 2:
            raise ValueError('invalid city message')
        city = {}
        for f, w, v in _fields(value):
            if f not in CITY_FIELDS:
                continue
            name, expected = CITY_FIELDS[f]
            if w != expected or name in city:
                raise ValueError('invalid or duplicate city field')
            city[name] = v.decode('utf8') if w == 2 else v
        cid = city.get('cityId')
        if not isinstance(cid, int) or cid <= 0 or cid in seen:
            raise ValueError('missing or duplicate city ID')
        for key in ('allianceId', 'ownerAllianceId'):
            aid = city.get(key)
            if aid and not re.fullmatch('[0-9a-f]{32}', aid):
                raise ValueError('invalid territory alliance ID')
        # Unoccupied cities have no server field. Occupied cities must attest scope.
        if city.get('allianceId') and city.get('server') != server:
            raise ValueError('occupied city belongs to another server')
        seen.add(cid)
        cities.append(city)
    if not cities or len(cities) > 2000:
        raise ValueError('territory has no bounded city list')
    return {'schema': 1, 'server': server, 'collectedAt': iso(received_at),
            'source': {'request': 'world.get.alliance.city.info', 'args': [server],
                       'decoder': 'protobuf.WorldAllAllianceCityInfo / AllianceCityOccupyInfo'},
            'cities': sorted(cities, key=lambda c: c['cityId']), 'validation': {'ok': True}}

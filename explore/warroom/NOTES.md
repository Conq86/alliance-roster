# War room capture: state 713 map, coloured text, map requests

Taken 31 December 2026 in the Last Z PC client on the spare account, viewing state 713 through the map search box (`#` = state, then X and Y). View only: nothing was sent, bought, moved, attacked or scouted.

"Seen" means read off the screen. "Worked out" means calculated from what was seen.

## 1. Capital and turrets

| Object | X | Y | Footprint | Tiles |
|---|---|---|---|---|
| Capital (Lv. 7) | 500 | 500 | hexagon, radius 4 (9 tiles across) | 61 |
| Turret 1 (south-west) | 492 | 516 | hexagon, radius 2 (5 across) | 19 |
| Turret 2 (north-west) | 492 | 484 | hexagon, radius 2 (5 across) | 19 |
| Turret 3 (east) | 515 | 499 | hexagon, radius 2 (5 across) | 19 |
| Player HQ | centre tile | | hexagon, radius 1 (3 across) | 7 |

- Coordinates: seen in each popup. The popup gives the centre tile.
- Footprints: found by tapping tiles outward. A tile inside opens the building; a tile outside shows its own X and Y.
  - Capital: 504,500 and 500,504 open it. 505,500, 495,500, 500,505 and 503,504 are free ground.
  - Turret 1: 494,516 and 492,518 open it. 495,516, 489,516, 492,519 and 494,518 are free ground.
  - HQ (city at 410,686): 411,686, 409,686 and the tile to the south-east open it. 412,686, 408,686 and 410,688 are free ground.
  - Tile totals are worked out from the radius. Turrets 2 and 3 look identical to Turret 1 but were not tapped around. One HQ was tested (level 21).
- All three turrets are exactly 16 tiles from the capital centre (worked out).

**`data/svs/map.json` on feat/war-kit has the turrets wrong.** It has 482,535 / 482,465 / 535,500 with size 3. Those are three corners of the capital zone, not the turrets. Use the table above.

## 2. Capital zone

The white border is a hexagon of radius 35 around 500,500 (3,781 tiles, worked out). Tiles just inside the corners:

| Corner | X | Y |
|---|---|---|
| North-west | 482 | 465 |
| North-east | 517 | 465 |
| West | 465 | 500 |
| East | 535 | 500 |
| South-west | 482 | 535 |
| South-east | 517 | 535 |

482,464, 482,536 and 464,500 are just outside. State 864 shows the same layout.

## 3. Grid

**Hex, not square.** Pointy-top hexes in straight rows. X grows to the right, Y grows downward. Odd rows (odd Y) sit half a tile to the right of even rows.

Distance between two tiles:

```js
const q = (x, y) => x - (y - (y & 1)) / 2;
const dist = (a, b) => { const dq = q(a.x, a.y) - q(b.x, b.y), dr = a.y - b.y;
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr)); };
```

A building of radius r covers every tile with `dist <= r`. Two HQs can be no closer than `dist = 3` (worked out from the footprint, not tested).

Map requests use one number per tile: `pointId = Y * 1000 + X + 1`. Example: 516493 is Turret 1 at 492,516.

## 4. Coloured text

- **Profile signature: yes.** Players type tags by hand and the game shows the result (`16-signature-colour-tags.jpg`). The roster data already holds the raw text in `moodStr`.
- Tags seen in current P0WX signatures: `<color=#C00>text</color>`, `<color=#800020>`, `<#EA5>`, `<b>`, `<i>`, `<size=30>`, `<align=left>`, `<cspace=...>`, `<line-height=...>`, `<pos=1%>`. This looks like Unity TextMeshPro rich text.
- **No colour picker or format help** on the screens I could open: signature line, name box, mail, chat.
- **Alliance announcement: not checked.** The spare account has no alliance, so it cannot open that editor.
- **Mail: not checked.** The mail screen has no compose button for this account.
- Chat has a text box, emoji and Red Packet. I did not test tags there, because that means sending a message.

## 5. Map requests

`defines.json` has all 2,367 request names in the client. `summary.json` is the 8 minute recording. `replies/` has the first 2 replies of each map-related command, one JSON object per line.

| Request | Arguments seen | Gives |
|---|---|---|
| `world.get.new` | x, y, 0, view level, state, 0, (empty), 0, 600 | Everything near a point. `pointsIds` lists the tiles and `points` the packed records |
| `world.get.detail.new` | pointId, state, 0, false | A player city popup: name, uid, power, kills, alliance |
| `world.get.alliance.city.detail` | cityId, state | A town: owner, durability, first capture |
| `get.king.info`, `get.kingdom.positions` | state | President and officials |
| `push.world.march.world.get.new`, `push.world.march.new` | (pushed) | Marches in view |

Things to know before building on this:

- **View level** is 0 when close up and rises as you zoom out: 1, 2, then 3 for the state overview. Levels 0 and 1 list single objects. Level 2 returned only 9 of the objects here, and level 3 returned 93 alliance records and no points.
- **`points` cannot be decoded from this recording.** They are packed binary, and the collector replaces every byte above 127 with `?` (`agent/pow.lua`, the "Not valid UTF-8" branch), so numbers inside are lost. Sending those strings as base64 would fix it. Names, tags and uids are still readable, and `pointsIds` is complete.
- **Shields:** the shielded city (418,698) shows a blue bubble on the map. Its popup and its `world.get.detail.new` reply have no shield field. If the shield is sent, it is probably in the packed `points` record, which needs the base64 fix to confirm.
- Left out of `replies/` on purpose: `push.sig.token.refresh` (it carries a session token), chat, player lookups and general notices.

## 6. Screenshots

01 whole zone, 02 capital, 03 to 06 popups with coordinates, 07 the six zone corners, 09 HQ footprint taps, 10 capital and turret footprint taps, 11 to 14 city popups (11 is shielded), 15 state overview, 16 coloured signature, 17 empty signature line. Cropped to leave out the spare account's details and chat. There is no 08.

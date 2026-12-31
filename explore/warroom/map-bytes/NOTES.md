# Map records with whole bytes, and shields

Recorded Dec 31 2026, 13:32 to 13:38 on the PC clock (UTC-6), state 713, spare account, viewing only. Made with `discover --map-bytes --minutes 6` at feat/war-kit 788bd01, then `decode-points`: 997 tiles decoded, 0 failed. Times below are PC clock.

- `points.json`: the decoded records, one per tile.
- `inbound-map.jsonl`: all `world.get.new` (51), `push.world.march.world.get.new` (51) and `push.world.march.new` (74) replies. Every other reply type is left out, including the session token and player lookups.
- `../screens/18-shields-and-capital-timer.jpg`: the capital and the three shielded cities as seen.

## Result: the shield end time is field 3.11

In a city record (`fields.2` = 6), `fields.3[0].11` is a Unix time in seconds. Later than now means the shield is up; past or missing means no shield.

| | Cities |
|---|---|
| Recorded | 217 |
| `3.11` in the future | 3 |
| `3.11` in the past | 74 |
| No `3.11` | 140 |

The three with a future time are the three cities seen with a blue bubble.

## Shield notes

**The game shows no shield time for another player's city**, in the popup or in the profile (profile checked on luali only). So the "time left on screen" column is empty, and the end times come from the record. They have not been checked against an on-screen timer.

| X, Y | City | Seen at | Time left on screen | End from `3.11` |
|---|---|---|---|---|
| 418, 698 | [LyNx] 1stnotlast | 13:34:46 | not shown | Jan 6 23:03:46 |
| 426, 706 | [LyNx] luali | 13:35:46 | not shown | Jan 7 02:36:01 |
| 682, 597 | [ObH] FrostyAnubis | 13:39:24 | not shown | Jan 5 13:25:49 |

FrostyAnubis's popup was opened just after the recording ended, but the city's record is in it.

## Capital and turret protection

The capital's popup showed "Protecting 18:26:28" at 13:33:33, so it ends Jan 1 08:00:01. The Turret 1 record (492,516) has `fields.101[0].2` = 1798812000, which is Jan 1 08:00:00. So `101.2` looks like the end of protection. `101.4` is four hours later (Jan 1 12:00:00), possibly the end of the fight; that is a guess. No record came back for the capital's own centre tile.

## City fields (type 6, inside `fields.3[0]`)

| Field | Meaning | Basis |
|---|---|---|
| 1 | Player uid | Matches the profile request for luali |
| 4 | HQ level | Matches the map |
| 7 | Alliance id | Same for every LyNx city checked |
| 11 | Shield end | Above |
| 14 | Name | Matches the map |
| 15 | Alliance tag | Matches the map |
| 27 | Country | Matches the flag |

Fields 8 and 18 also hold future times on some cities (14 and 15 of them). They do not line up with the shields and their meaning is unknown. Do not use them for shields.

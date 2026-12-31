# alliance-roster

Alliance character roster: full-body character art for all ~100 members, plus the showcase page and the members' Music & Videos hub.

## Layout
- `index.html` loads one app shell (`headquarters.js` + `headquarters.css`; the HQ page, both navigation bars and the menu sheet are drawn by `hq-home.js`). Wide screens name every main page in the top bar: **HQ**, **Planner**, **Canyon Clash**, **Members**, **Events**, **Artwork**, **Resources** and **Community**, then **Menu**, **Get the app** and search. On tablets and laptops (701 to 1399px) Events, Artwork, Resources and Community step into Menu and Menu is lit while on one of them; Get the app stays. On phones the bottom bar holds **HQ**, **Planner**, **Canyon**, **Members** and **Menu**. Every Menu (and the search button) opens **Everything POW**, a sheet with every page in four groups (War room, Alliance, Tools, Creative) and a search box that finds pages and members. Members has **Members**, **Rankings**, **Growth**, **History** and **Cities** tabs and a POW / POWX switch; every tab works the same for both alliances. Resources holds the season guides, the warbook reader, the POW Planner and the Last Z Tools card. Community holds Music & Videos, Fan Art and Submit.
- HQ (`hq-home.js`, `window.POWHome`): live at the top the Lucky Rose and newest gift code in compact boxes (`gifts.js`), then the player banner or the box to link, the alliance line and today's duel and reset (`events.js`), then Canyon Clash (Team 1 and Team 2, in the event's desert colours), big **POW Planner** and **Members** buttons, nine **More tools** tiles (Events, Rankings, Find my player, Growth, Warbook, Artwork, Videos and music, Submit, Cities) and the membership change line. No hero picture and no sister alliance card (POWX is on the Members page). Once a member links their player, the same page turns personal: under the rose and code comes their banner, with no box (their name, their power and its change, their place by power and a tap to My Player, with their character art fading in behind on the right, else their badge, else the first letter of their name). Canyon Clash stays a compact header with two team buttons, and lights and marks the team whose plan this week names them. The planner button shows their next goal from the plan open on that device (`POWPlannerCore.planSummary`: HQ first, then other buildings or the vehicle, and a count of the rest), the Members button shows their place, and **Find my player** becomes **My player**. The Members list marks their row *You*. The player ID and its **Copy** button stay on My Player, not HQ. Unlinked, the banner's place holds the box to link: type a name or paste the player ID, pick yourself and confirm right there (the same search and confirm as My Player), and the box turns into the banner. **Hide** keeps the box hidden on that device (`pow713.home.linkHidden`). Tests: `tests/hq-home.test.js`.
- `hq-route.js` (`window.POWRoute`): reads and writes the page address, so every page, tab, member, artwork and warbook page has its own link and the phone's Back button steps back through them (see Addresses).
- `guide-render.js` (`window.POWGuides`): builds season guide sections, graphics and sources from `guides.json` as plain text elements.
- `directory.js` and `data/artwork/links.json`: the shared player directory. It joins the live member list with the artwork in `characters/` and `badges/` by stable player ID (see Player directory and artwork progress).
- `characters/` and `badges/`: one file per member, named after the member (e.g. `characters/scatcat.png`). Every edit is a new commit, so each file keeps its history.
- `media.json` and `media/`: the Music & Videos list and approved member files. `fanart.json` and `fanart/`: approved fan art. `guides.json` and `guides/`: season guides and warbooks.
- `data/roster/` (POW) and `data/alliances/<key>/` (sister alliances such as POWX): the member lists, written daily by `collector/` from the Last Z PC client. `data/alliances.json` lists the alliances.
- `events-core.js` / `events.js` / `events.css`: the Events page (server clock, Alliance Duel week, alliance events) and the HQ "Today" bar. Data: `data/events/schedule.json`.
- My Player (`me-core.js`, `window.POWMe`; page drawn by `me-view.js`, `window.POWMeView`; `?view=me`, **My player** in the menu under Tools): a member says which player they are, by name or by pasting the player ID the game copies from their profile, and confirms once. The choice is saved on that device only under `pow713.me.v1` (`{ v, uid, alliance, name, linkedAt }`); there is no password and nothing is sent anywhere. The UID is the key, so a renamed member stays linked. Once linked, My Player shows their power, kills and place in their alliance, their change over about a week (the Growth tab's window), **Where you're behind** (their profile's power split next to the average of members at the same HQ, widened to one HQ level either side when fewer than 3 have a profile read), their state rankings, the planner, and **Copy my player ID** for the gift center. Unlinked or linked to someone missing from every read, it shows the steps to link or change. The planner's old "Start from your game profile" link (`player` inside `pow713.planner.v1`) is carried over once and kept in step: picking yourself in the planner links the site, unlinking clears the planner's copy too, and a backup's player links a device only when nobody is linked yet. Every change fires a `pow:me` event so the pages drawn by `headquarters.js` redraw. Tests: `tests/me-core.test.js`, `tests/me-view.test.js`.
- `canyon-core.js` / `canyon.js` / `canyon.css`: Canyon Clash, each team's weekly plan on our own map and the editor team leaders post it with. Data: `data/canyon/map.json` (the map) and `data/canyon/plans.json` (starting plans); saved plans live in the submissions Sheet.
- `planner*.js` / `planner*.css`: the POW Planner. `tracker-view.js`: the member details pop-up. `submit.js`: the submission form. `sw.js` / `app-install.js`: the phone app.
- `apps-script/`: the Google Apps Script backend (public submissions endpoint and private owner approval screen). See `apps-script/README.md`.

## Addresses
Every view is an ordinary link that works when copied, and the browser's Back button returns to the last page, tab or pop-up:
- Pages: `?view=hq`, `?view=members`, `?view=artwork`, `?view=resources`, `?view=community`, `?view=planner`, `?view=events` (also `?view=calendar`), `?view=canyon` (the team whose plan names the linked player, or the name this device last looked up; `&team=1` or `&team=2` for a team, `&edit=1` for the editor).
- Members: `&tab=rankings` (with `&board=kills`, `hq`, `hero-power`, `strongest-hero`, `alliance-power` or `alliance-kills`), `&tab=growth`, `&tab=history` or `&tab=cities`, `&alliance=p0wx`, `&player=<id>` opens that member, and `&player=<id>&compare=<id>` puts two members side by side.
- Artwork: `&type=bd` for badges, `&art=<slug>` opens one piece.
- Resources: `&season=s3` and `&page=N` open the warbook at that page (arrow keys and swipes turn pages).
- Community: `&community=fanart`.
- Older links still work: `?view=badges`, `?view=characters`, `?view=powx`, `?view=guides`, `?view=media`, `?view=fanart`, `?view=tools` and `?view=submit` are mapped to the new pages. A link to a member who is no longer listed opens the list and drops the member from the address.
- If one data file fails to load, only the part that uses it shows a "couldn't load" panel; the rest of the site still works.

## Small copies of artwork and video covers
Lists and grids show small WebP copies from `thumbs/` (about 6 MB in all, against about 280 MB of originals); the artwork pop-up and **Full size** always show the original. Community → Videos shows a saved cover for each YouTube video from `thumbs/videos/`, so the page asks YouTube for nothing until someone taps **Watch**.

- The **Artwork thumbnails** workflow (`.github/workflows/thumbs.yml`) runs after any push that changes `characters/`, `badges/`, `fanart/` or `media.json`. It runs `tools/make_thumbs.py` (new or replaced originals get a new copy; copies of deleted files are removed; `thumbs/manifest.json` records which original each copy came from) and `tools/video_covers.py` (saves `mqdefault` covers and writes `thumbs/videos/index.json`), then commits the result.
- Until a copy exists the site shows the original, or a plain card for a video, so an upload never shows a broken picture. Animated GIFs always show as they are.
- To run it by hand: `python tools/make_thumbs.py` (needs Pillow) and `python tools/video_covers.py`. `python tools/make_thumbs.py --check` lists anything missing or out of date.

## City names
Members → Cities lists the cities each alliance holds, from the daily read, and ranks the alliances on the server by how many they hold. The game leaves many cities unnamed. Leaders can name those in `data/territory/city-names.json` (`"names": { "55": "North Gate" }`, keyed by the city number shown on the tab). A name set in the game always wins; a city with neither shows as **Unnamed city** with its number.

## Uploading badges
1. Find the member's exact name and filename in `ROSTER.md`. Upload the approved original PNG to `badges/` with that filename, preserving the image bytes and artist credit. Do not regenerate or recompress it.
2. For someone without a completed character, add one row to **Badge-first members** in `ROSTER.md`: the exact game name and `badges/<confirmed-filename>.png`. Confirm unusual handles instead of guessing. Use lowercase ASCII letters, numbers, hyphens or underscores in filenames. The exact game name stays in the Member column.
3. Commit the upload (and any new roster row) to `main`. After Pages succeeds, reload `?view=badges`. No webpage or JSON edits are needed. Select a member and use **View full badge** to open their original artwork.

Badges may be `.png`, `.gif` or `.webp`. When a member has more than one format, the site shows the animated one first (`.gif`, then `.webp`, then `.png`); keep the PNG as well. There are no animated badges yet: the badge source folder in Drive (checked 2026-12-11) holds the same 63 static PNGs that are in this repo, with no GIFs, and none of the repo's PNGs are animated (APNG). Animated badges appear automatically once real `.gif`/`.webp` files are added under the same names. Current members without a badge show a clean **BADGE NEEDED** card; a badge file that fails to load shows **ARTWORK UNAVAILABLE**. The first badge batch is complete: the source folder held 63 original PNGs, imported byte-for-byte as 62 member badges plus one general alliance badge. Registered members total 76 (48 character members and 28 badge-first members); 14 existing character members have no badge supplied yet and show the placeholder. The general POW 713 alliance badge is not a member and is not listed in the roster: [badges/alliance-pow-713.png](badges/alliance-pow-713.png). Which members each tab lists now comes from the live member list (see Player directory and artwork progress).

`ROSTER.md` is the single authority for artwork (who each file is, names, canon); current membership comes from the live roster. `gallery-data.json` is a Jekyll template, generated automatically from its Member/File tables and the files in `characters/` and `badges/`. Do not maintain a separate member list in that template. The Artwork page shows both. If the artwork list fails to load, Artwork says so and the other pages keep working.

When a badge-first member's character is completed, upload `characters/<same-filename>.png` and move their row to the Committed table, preserving their game name. Keep the existing committed order; the filename identifies the same person across both galleries. Never reuse one filename for different members. Existing search aliases for unusual handles are preserved.

Pages must continue to build with Jekyll from `main` at `/`; do not add `.nojekyll`. The roster JSON is generated at deployment, so uploads become available after the next successful Pages build.

## Player directory and artwork progress
The live member list decides **who is in P0W now**. `ROSTER.md` and the files in `characters/` and `badges/` stay the authority for **the artwork** (names, file names, canon). `data/artwork/links.json` connects the two: one row per artwork file name (the *slug*, e.g. `scatcat` for `characters/scatcat.png` and `badges/scatcat.png`) and the player ID it belongs to.

- **Artwork** (characters and badges). Above the list they show the shared totals for current members: characters done/needed with %, badges done/needed with %, members with both and members missing both. Tapping a total opens that list.
- Filters: **Current members** (default; members without that artwork show a clean *needed* card), **Completed**, **Still needed**, **Missing both**, **Former members** (artwork linked to a player ID who is not in the latest list; kept, not deleted) and **Unmatched art** (artwork not linked to any player yet). Former and unmatched art are never counted as current.
- Selecting someone shows their status and links to their other artwork and their Live Roster row. Links are ordinary URLs (`?view=badges&player=<id>`, `?view=characters&filter=needed`, `?view=members&player=<id>`, `&art=<slug>` for unlinked art) and work when copied.
- **Live Roster** shows each member's badge (small, lazy-loaded) before their name; it opens their badge. An *Artwork* column links to their character and badge or says which is missing.
- Renames: art stays with the player ID, so a renamed member keeps their character and badge (the site notes the name the art was registered under). Members who leave move to *Former members* with their art; if they return they are current again with the same art.
- New members appear automatically as needing a character and badge. New artwork for a linked slug (e.g. a new `badges/<slug>.gif`) appears automatically.
- If the live list cannot be loaded, the galleries show the whole artwork library, say so, and hide the totals instead of guessing. If it is older than 3 days or the newest check failed, totals are labelled with the list's date. If `gallery-data.json` cannot be loaded, the page shows its saved character list and says so.

**How links are made.** When the daily collector saves a good roster it adds links for artwork whose `ROSTER.md` name is *exactly* the same as one live member's name (ignoring case, extra spaces and invisible characters) and unique on both sides. Saved links are never changed or removed automatically. There is no fuzzy matching: names like `JessyIvs` (capital i) vs `Jessylvs` (lower-case L), or `MOSA` vs `MØSA`, are never linked automatically. Those were linked by hand after Shawn confirmed them on 2026-12-11 (`"method": "owner-confirmed"`).

**Linking unmatched artwork (owner/R4/R5).** Open **Characters** or **Badges**, choose **Unmatched art**, and confirm in game who each one belongs to. Then, on the collector PC from the repo root:
```
set PYTHONPATH=collector
C:\POW713\venv\Scripts\python.exe -m pow_collector link-art --manual <slug> <player ID>
```
The player ID is the number in that member's `?view=members&player=` link (or `uid` in `data/roster/latest.json`). The command refuses unknown IDs, missing files and anything already linked. Commit `data/artwork/links.json`. To correct a wrong link, edit that row in the file by hand. Files that are not a member (the general `alliance-pow-713` badge) are listed under `notMembers`.

**One person, two file names.** If someone's character and badge were saved under different file names (Honeybee's badge is `badges/honeybee.png`, their character is `characters/xhoneybeex.png`), do not copy or rename either file. Group them instead:
```
C:\POW713\venv\Scripts\python.exe -m pow_collector link-art --alias honeybee xhoneybeex
```
This adds `{"slug": "honeybee", "sameAs": "xhoneybeex"}` to `assetAliases` in `data/artwork/links.json`. Both files keep their paths; the site shows and counts them as one person (whoever `xhoneybeex` is linked to), `?art=honeybee` still finds them, and `honeybee` is never matched or linked on its own. It is refused if both names already have a file in the same folder, or if either is already grouped.

## Music & Videos
Community → Music & Videos (`?view=community`) has **Music** and **Videos** sections. Everything in it comes from `media.json`; adding a creator, track or video is a manifest edit only. No layout, HTML, CSS or JS changes.

- **Music**: one playlist per creator. DaWG and KelGris (Kels) playlists exist and are empty until their approved files arrive. The page uses one native audio player with Previous/Next and a track list. Selecting a playlist cues its first track without downloading it (`preload="none"`). Playback starts only when someone presses play or picks a track. After that, the next track in the same playlist plays when one ends. If the browser blocks playback, the player says "Press play to start".
- **Videos**: grouped by creator, newest first, with a creator filter. For YouTube entries, the poster is a **Watch on YouTube** link that opens the video in a new tab. **Play here** loads a `youtube-nocookie.com` embed in the card instead (nothing is requested from YouTube before then). YouTube sometimes shows "Sign in to confirm you're not a bot" inside embeds. The site can't detect or bypass that, so while a video plays inline a **Watch on YouTube** link and a short note appear above the player. On Android the poster and that link say **Open YouTube app** and use a Chrome intent link (`intent://…;package=com.google.android.youtube;S.browser_fallback_url=…`). It opens in the same tab and only when tapped, so the YouTube app can open instead of an in-app browser. If the app isn't installed, Chrome falls back to the normal YouTube page. Android cards also get a **Watch in browser** HTTPS link next to **Play here**, plus the hint "If the app does not open, open this page in Chrome and try again." Some in-app browsers ignore intent links, so the app may not open. Other systems keep normal **Watch on YouTube** links. Opening a video on YouTube stops whatever is playing on the page. Shorts switch to a portrait frame when playing. Local MP4s use the native video player.
- Only one item plays at a time. Starting a track or video stops the others. Changing Music/Videos, playlist or creator filter, or leaving the tab, stops playback and unloads any YouTube embed.
- The initial videos are all 18 owner-approved MED uploads from the month before 2026-11-08 (published 2026-10-10 to 2026-11-07) (channel MED LAST Z) and every public POW Ruthless upload (30). Titles, video IDs, publish dates and durations come from the public channel listings. New uploads from these two channels are added automatically by the daily Admin channel sync (see below).
- If no music has been added, the tab opens on Videos. Once any track exists it opens on Music.

### `media.json` schema
```json
{
  "music": [
    { "creatorId": "dawg", "creator": "DaWG", "member": "dawg", "tracks": [ TRACK, ... ] }
  ],
  "videos": [
    { "creatorId": "med", "creator": "MED", "member": "med",
      "channel": "MED LAST Z", "channelUrl": "https://www.youtube.com/@med.713",
      "items": [ VIDEO, ... ] }
  ]
}
```
- `creatorId` (required): a stable lowercase id (`a-z 0-9 - _`), unique within `music` and within `videos`. Use the member's roster filename where there is one (`dawg`, `kelgris`, `med`). POW Ruthless uses `ruthless` and links to the existing RuthlessX roster identity through `member`. `ROSTER.md` stays the identity authority; do not add members here.
- `creator` (required): the credit shown on the page, i.e. the creator's game name.
- `member` (optional): roster filename without `.png`. That member's existing badge is shown as the creator avatar (the original file is displayed, never edited).
- `channel` and `channelUrl` (optional, videos only): the YouTube channel name and its `https://www.youtube.com/@handle` URL.
- Array order is display order: playlists and creators appear as listed, tracks play top to bottom, and videos should be listed newest first.

A TRACK (music) is:
```json
{ "type": "audio", "title": "Song title", "src": "media/dawg/Song title.mp3", "duration": "3:12" }
```
A VIDEO is either a YouTube entry or a local MP4:
```json
{ "type": "youtube", "youtubeId": "AbCdEfGhIjK", "title": "Video title", "format": "video", "published": "2026-11-07", "duration": 286 }
{ "type": "video", "src": "media/med/Raid recap.mp4", "title": "Raid recap", "format": "short" }
```
(These are illustrations only. They are not in the live list.)
- `title` (required): exact title as supplied by the creator. Unicode and emoji are fine.
- `src` (local files): must start with `media/`, end in `.mp3` or `.m4a` (tracks) or `.mp4` (videos), and must not contain `..`, `\`, `%`, `?`, `#` or `:`. Write the real filename, spaces included. Do not URL-encode it; the page encodes it, and it works under the `/alliance-roster/` Pages path. M4A playback is supported by the player but has not been verified with a real M4A file yet — play the first approved M4A on the owner's phone before relying on it.
- `youtubeId`: the 11-character id from `youtube.com/watch?v=<id>` or `youtube.com/shorts/<id>`.
- `format` (optional): `"short"` for portrait/Shorts, otherwise `"video"`.
- `duration` (optional): seconds (`286`) or `"m:ss"` / `"h:mm:ss"`. `published` (optional): `YYYY-MM-DD`. Only fill these in from real data. Leave them out if unknown.
- Invalid entries are skipped and reported in the browser console. The rest of the list still shows.

### Adding approved uploads
The normal path is the approval screen (see Submissions & approvals): approve a
submission and it publishes itself — no manual download or commit. The manual
intake below is the fallback for files that arrive outside the form (e.g. Drive
folders shared directly by an artist).

Each artist's Google Drive folder (DaWG's and KelGris's are separate) is an **intake source only**. It is not a streaming URL and does not sync. Do not put Drive links in `media.json`.
1. Confirm the owner approved the file and get its title and the creator's game name from the submission.
2. Download it from Drive. MP3/M4A goes in `media/<creatorId>/` (e.g. `media/dawg/`), MP4 in `media/<creatorId>/` as well. Keep files modest: a few MB per track. Large videos should be uploaded to YouTube and added as a `youtube` entry instead. GitHub rejects files over 100 MB, and Pages sites should stay small. No paid hosting is needed.
3. Add one TRACK or VIDEO object to that creator's `tracks`/`items` array in the position it should appear. A new creator is one new object in `music` or `videos`.
4. Commit to `main`. The Pages build deploys it. Reload `?view=media` once Pages succeeds.

## Season Guides
Season 3 includes a **Volcano Battles** graphic above the original warbook, visible in both reading modes. Share `?view=resources&season=s3`. Members can open it full size, download it, or expand its text walkthrough. The cinematic graphic lives in `guides/season-3/volcano/volcano-battles.png`; its approximate scoring figures are the owner's alliance briefing. The original warbook is unchanged.

Optional season `graphic`: `{ id, heading, src, alt, sections }`, with a guide image path and existing section schema for the accessible text equivalent. Images load lazily when Guides is opened.

**Resources** (`?view=resources`) shows the season guides from `guides.json` in listed order. Link straight to a season with `?view=resources&season=s3`, or to a warbook page with `&page=N`; without `season`, the manifest's `default` opens. A book can list `highlights` (page numbers) to show as chapter shortcuts; every page stays one tap away under **All pages**.

- A season with no `sections` shows "No Season N guide yet", so future seasons can be listed before their guide is written.
- Each season: `id` (`a-z 0-9 - _`), `label`, optional `title`, `tagline`, `updated` (`YYYY-MM-DD`), `downloads` (`{ "label", "src": "guides/..." }`, PDF/PPTX/images only), `sources` (`{ "label", "url": "https://..." }`) and `sections`.
- A section has `id`, `heading` and any of: `intro`, `stats` (`{ value, label }`), `flow` (+ `flowLabel`), `list`, `steps` (`{ title, tag?, text }` + `stepsLabel`), `cards` (`{ title, tag?, tone?: "warn", lines }`), `table` (`{ columns, rows, highlightLast? }`) and `note`. A list/card line or note is a string or `{ "lead": "bold lime start", "text": "rest" }`. Everything renders as plain text.
- Adding or editing a guide is a manifest edit (plus any download files in `guides/<season>/`). Commit to `main` and reload once Pages succeeds.
- Guides are community-sourced; have them checked for accuracy before publishing.
- A season can also have an illustrated `book` (a page-by-page reader): `{ "label", "pdf", "pdfLabel", "width", "height", "pages": [{ "title", "chapter", "image", "thumb" }] }`, with files under `guides/<season>/`. Pages lazy-load; a contents grid, a sticky previous/jump/next bar and `&page=N` deep links handle navigation, and each page opens full size in a new tab for zooming. When a season has both a `book` and `sections`, readers switch between **Warbook** and **Text guide** (`&mode=text`).
- Season 3's warbook (`guides/season-3/warbook/`: 37 page images at 1280×1920, 37 thumbnails and the 6 MB PDF) is the owner's ChatGPT-made "Cinematic Warbook" pack, published unchanged. The PDF is byte-identical to the Drive original.

## Phone and desktop layout
The page scrolls as one page. The top bar stays at the top; at 700px and below the five-item bottom bar stays at the bottom. At 700px and below the top bar is 60px tall, pop-ups open full screen, and buttons, chips and switches are at least 44px tall. No text is smaller than 12px.

## Rankings, growth, history and compare
All from files the daily read already saves; none adds a game request.
- **Rankings** shows all seven server boards the collector reads (power, kills, HQ level, hero power, strongest hero, alliance power, alliance kills), with the alliance's own rows highlighted and a line saying where it stands.
- **Growth** compares the latest read with the one a week earlier (or the first saved day until a week exists): alliance power, a day-by-day chart once three days are saved, the top 10 gainers and the 5 biggest drops. Members who joined in between are left out of the lists, and nothing is shown from a single day.
- **History** lists who joined, left or changed name, from `membership.json`, which the collector rebuilds from every saved day (so older days count too), plus the 10 newest members by the join date the game records.
- **Compare**: a member's details have *Compare with another member*, which starts with the member closest in power. It shows power, kills, HQ, power change and, when both have a profile read, where the power comes from (buildings, research, army, heroes, vehicle). Either side can be any member of POW or POWX.
- **Planner start**: a planner with no HQ level offers *Start from your game profile*. Picking your name fills HQ from the daily read and remembers who you are; it then asks for your Laboratory level, which the read can't see and which opens the research trees. When a later read shows a higher HQ, the planner offers to update it. The link is kept in backups.

## Live Roster
The **Members** page (`?view=members`) shows P0W's current member list as read from the game: name (with the member's badge), rank, power and, where the game gave them, kills and HQ level. It reads `data/roster/latest.json` and `data/roster/status.json`, which the collector in `collector/` writes and pushes once a day (see `collector/README.md`). Nothing here is typed by hand.

- **"Read from the game"** is when the collector got the list, not when anyone last logged in.
- **No online status.** The game's member list marked all 98 members `online: true` with no offline time on 2026-12-11, read by a separate observer account. That says nothing reliable about who is online or last active, so the collector stores activity as `unknown` (keeping the raw values under `presenceRaw` as evidence) and the site shows a short note instead of an Online/Last offline column. Older files' `online`/`lastOfflineAt` values are ignored.
- A run that fails its checks never replaces `latest.json`. The tab keeps showing the last good list and notes that the latest attempt failed.
- **Changes since the last check** lists who joined, left or changed name between the last two good lists; the History tab has every change across the saved days.
- Members who moved from another server show a "from N" tag.
- Until the first good run is published, the tab says the roster isn't published yet.
- `data/roster/history/YYYY-MM-DD.json` keeps one good list per day.

### Sister alliances (POWX)
The Members tab has a **POW / POWX** switch, and Headquarters has a Sister alliance card. POWX's list comes from the same daily run, the same way as POW's, and lives in `data/alliances/p0wx/`. Share it as `?view=powx` (or `?view=members&alliance=p0wx`).

- Until POWX's first good read is published, its page says it is waiting and lists the P0WX players already on the server 713 power board.
- The artwork library was drawn for POW, so POWX members show "Character and badge coming later". A player who moved from POW keeps their art through the saved player-ID link.
- To add another alliance, add it to `alliances` in `collector/config.json` and run `python -m pow_collector site-index` (see `collector/README.md`). The site needs no code change.

`ROSTER.md` is still the art roster authority. The live list decides current membership for the Characters and Badges tabs (see Player directory and artwork progress).

## Tools & Trackers
The **Last Z Tools** card on Resources is a landing card for POW xD3V3LOP3Rx's public tools site, https://lastztools.xd3v3lop3rx.dev/ (research, building, hero and vehicle planning, plus progress tracking). **Open Full Screen** is an ordinary HTTPS link (`rel="noreferrer"`, no `target`) that opens that exact address in the same tab; members use the browser's Back button to return to POW 713, and the hint under the button says so. It is same-tab on purpose: a plain link works in browsers and in-app browsers that block or mishandle new tabs. The card is static markup in `index.html` with no loading state. The page requests nothing from the tools site until a member clicks the link.

**Why it isn't embedded.** The tools site's HTML response currently sends both `Content-Security-Policy: … frame-ancestors 'none'` and `X-Frame-Options: DENY`. Either header alone stops browsers from showing it in an iframe. Do not proxy, mirror or work around this. Keep the launch card until the site owner changes the headers.

**Exact change for the tools site's developer** (public tools site only; nothing on any private site):
1. In the existing `Content-Security-Policy` **response header**, change only the `frame-ancestors` directive to `frame-ancestors 'self' https://conq86.github.io`. Keep every other CSP directive as it is. It must be a response header. `frame-ancestors` is ignored in a `<meta http-equiv>` tag.
2. Remove `X-Frame-Options: DENY` from the response. Do not replace it with `SAMEORIGIN`, which still blocks a different origin. `ALLOW-FROM` is obsolete and modern browsers ignore it.
3. Apply this to the tools site's public HTML responses only. Do not change headers on any other or private site.

Notes:
- Browsers check `frame-ancestors` against every ancestor frame, not just the direct parent. Each origin in the chain must be listed.
- `frame-ancestors` matches origins only. `https://conq86.github.io` allows every page on that origin, not just `/alliance-roster/`. A path can't be restricted this way.
- The response headers show a Cloudflare front end. The actual origin server, framework and hosting behind it are unknown. Do not assume Cloudflare Pages. The developer should change the headers wherever they are actually set: origin server, framework config, or a Cloudflare/proxy rule (a proxy rule may be adding or overriding them). Then purge the Cloudflare cache so stale headers aren't served.
- After that, check the live response headers. Then test a real iframe of https://lastztools.xd3v3lop3rx.dev/ in a browser from the live https://conq86.github.io/alliance-roster/ page. Only add an iframe here once that test passes; don't assume it works. Even with an iframe, keep **Open Full Screen** as the reliable path.

## Submissions & approvals
Members submit from the **Submit** tab — no account, no Google sign-in. They pick
Music, Fan Art or YouTube video link, enter their game name and a title, upload the
original file or paste the link, and optionally add a description. They only see
"Submitted — awaiting approval" after the file is safely stored. Their game name is
remembered on their own device. Nothing goes public until the owner approves it.

- **Backend:** two Google Apps Script projects in `apps-script/` — a public
  submissions endpoint (private Drive folder + tracking Sheet) and a private,
  owner-only approval screen. Full setup takes ~15 minutes; see
  `apps-script/README.md`. Until the endpoint URL is pasted into `submit.js`, the
  Submit tab shows "Submissions are not open yet" and the form stays disabled.
- **Owner approval link:** the Admin web app URL (bookmark it; only the owner's
  Google account can open it). On it the owner previews submissions, corrects titles
  and game names, approves (publishes to GitHub automatically), rejects, or unpublishes
  an approved entry later. Approval reports the commit and a "Check live" button
  confirms the file is actually serving — approval and live deployment are different
  steps and the screen shows which one you are looking at.
- **Storage:** approved songs start on GitHub Pages (`media/<creatorId>/`, ~1–3.7 MB
  each). The site is ~280 MB of a 1 GB Pages limit; the approval screen refuses to
  publish past a 900 MB safety limit and shows the current size. Fan art publishes to
  `fanart/`. Originals stay private in Drive either way.
- **Fan art:** approved artwork appears in the **Fan Art** tab with its title, creator
  game name and description; tapping a piece opens it full size. The gallery shows an
  honest "No fan art yet" until the first piece is approved. Entries live in
  `fanart.json`: `{ "title", "creator", "description", "src": "fanart/<file>", "submissionId", "approved" }`.
- **YouTube:** the 48 existing approved entries (18 MED, 30 POW Ruthless) are untouched.
  Individual submitted links go through the approval queue. The Admin script syncs the
  owner-trusted MED and POW Ruthless channels once daily around 9 AM script time. With a
  YouTube API key saved in the private Admin settings it uses only the official YouTube Data
  API (uploads playlist → video details; new entries are `format: "video"` with the API's
  publish date; see `apps-script/README.md` for key setup). Without a key it reads the public
  Videos + Shorts tabs as follows. Each tab is read from the `/channel/<id>` URL, falling back
  to the channel's `@handle` URL; either page must report the configured channel ID.
  POW Ruthless: every new upload on its own grid is added. MED: unknown uploads listed
  above the newest already-listed one in the same tab are added; ones below it only with a
  real upload date on or after 2026-10-10 (no old backlog). The real upload date and length
  come from the watch page when YouTube returns them; otherwise the entry has no `published`
  date (it is never guessed), gets `discoveredAt`, and is placed in the tab's source order
  just above the already-listed entries. Videos whose watch page names another owner are
  skipped. Sync deduplicates by video ID, never changes or removes entries, notes a tab that
  failed, and fails without writing anything if both tabs of a channel can't be read.

## Visual theme
The site shares the look of the public Last Z Tools site while keeping the POW 713 identity: near-black `#05070c` background, navy-charcoal `#0a0e16` panels, lime `#84cc16` / `#a3e635` accents, white and slate text, thin borders and modest rectangular corners. Errors and warnings keep their own red/coral colors. Fonts come from Google Fonts with `display=swap` and system fallbacks: Inter (body and tabs), Russo One (the POW 713 title and large display headings) and JetBrains Mono (small technical labels). The palette and fonts are set in `headquarters.css`; `index.html` (`theme-color`) and `site.webmanifest` use the same dark colors. No assets are copied from the tools site, and member artwork, badges and media are unchanged.

### Aurora polish

The whole site (except Canyon Clash) has one polish layer, `aurora.css`, loaded last. It only applies while `<html data-theme="aurora">` is set in `index.html`, so removing that attribute turns it all off.

- **Background:** a soft northern-lights glow (lime, teal and violet on HQ; gold, orange and violet in the Planner) with faint grain. It is static, so scrolling costs nothing.
- **Cards:** slightly see-through so the glow shows, a light top edge and a soft shadow. A few key cards get a glowing gradient edge: the gift and code cards, POW Planner, My next upgrades and your own member row.
- **Pop-ups:** the aurora edge, a deeper shadow and a short scale-in. The hero pop-up's portrait gets a one-time shine.
- **Heroes:** the rarity colour (orange, purple, blue) glows inside and under each card.
- **Controls:** sunken inputs with an accent focus ring, a custom dropdown arrow and custom checkboxes. Buttons keep the Control Deck depth below.
- **Headings:** page titles have a soft gradient; section titles have a short accent bar.
- **Rank badges:** R5 gold, R4 silver, R3 bronze, R2 and R1 steel (`data-rank` on `.role` in the member rows).
- **Comfort:** reduced motion turns off the pop-in, the shine and the hero lift; forced colours drops the gradient text and edges. Every rule skips `.pow-canyon`.

### Buttons

Buttons use the depth treatment from the Control Deck stylesheet in the Jolly Roger repo (`public/control-deck/app.css`), in the site's own colours: lime on HQ and Members, gold in the Planner. The shared values (`--b-sheen`, `--b-hi`, `--b-drop`, `--b-press`, `--b-lift`, `--b-lime`, `--b-gold` and their glows) sit in `:root` in `headquarters.css`; the HQ rules close `headquarters.css` and the Planner rules close `planner-v2.css`.

- **Normal:** a see-through sheen over each button's own colour, an inset top highlight and a soft drop shadow.
- **Hover:** a 1px lift and a lit border. **Pressed:** sinks 1px and the shadow moves inside.
- **Main actions** (`.btn.primary`, the submit button, the Planner's gold primary): gradient face with a soft glow. Only main actions glow.
- **Selected** chips, tabs and switches keep their solid fill and gain a highlight and depth.
- **Destructive** (`.planner-danger`: Delete plan, Clear squad, Clear tree): the Deck's dark red, quieter than the main action.
- **Disabled** buttons stay flat. Keyboard focus keeps the site's own outline. Search and name boxes are sunken with a lime focus glow.
- **The HQ POW Planner tile** gets the Deck's turning ring (`@property --deck-ring-angle`, conic border). `headquarters.js` turns it on only where the browser can animate it and pauses it while the tab is hidden.
- Reduced motion stops the ring, lifts and transitions; high-contrast mode drops the ring for a plain border.
- **Canyon Clash keeps its own game buttons**: every rule skips `.pow-canyon`. Parts of the Planner that are buttons in code but not to the eye (tabs, tree tiles, nodes, stars, text links) stay flat.

## Rendering
Artwork images load lazily with dark placeholders. Pages are drawn from data with plain text, so names and guide text can never inject markup.

## Rules
- Approved character art, approved badge art, owner-approved member music and video (AI-made submissions included) in `media/` or as YouTube entries in `media.json`, and the page files only. No source screenshots or personal files.
- Phone-sourced images get their location metadata stripped before upload.
- Members appear under their game names.
- Private while the roster is being built. Goes public when the showcase page launches, so every member can view and download their character.


## Events and server time

Open **Events** in the top bar, the *Today* bar on HQ, **Events** or **Codes and roses** in the menu, or `?view=events`.

- **Server clock**: Last Z's Apocalypse Time. Server 713 is UTC−2, so the daily reset is 02:00 UTC (8 PM in Saskatchewan). Worked out from the Alliance Duel that ended Saturday Dec 12 2026 at about 8 PM Regina time.
- **Alliance Duel**: Monday to Saturday, Sunday is rest. Shows today's theme, what scores, the countdown to the day's end and what to save for tomorrow. The week list names each server day and when it starts in your own time.
- **Full Preparedness**: the current 4-hour round and its countdown. Round start times are worked out from server midnight and are marked unconfirmed until checked in game.
- **Alliance events**: rallies, sieges and meetups posted by R4s, shown in each member's own time zone.

Everything comes from `data/events/schedule.json`. To post an alliance event, add it to `events`:

```json
{ "title": "Zombie siege", "start": "2026-12-19T20:00-06:00", "end": "2026-12-19T20:30-06:00", "note": "Walls up, heal before.", "repeat": "weekly" }
```

Times need a time zone (`-06:00` is Saskatchewan, `Z` is UTC). `repeat` is optional and can only be `weekly`. An event with a mistake is left out and named on the Events page; a mistake in the server offset or duel days stops the calendar with a message saying which line is wrong, so it never shows a wrong clock. Tests: `tests/events-core.test.js` and `tests/events-view.test.js`.

## Gift codes and Lucky Rose

The Events page shows this week's **Lucky Rose** (the lucky number, its buff and how long the buff lasts, plus earlier weeks) and the **gift codes** from the last week, each with a **Copy** button and a link to the official gift center. Codes older than a week sit under *Older codes (may have expired)*. HQ shows both live at the top of the page, always: the rose with its buff and end day, and the newest code with **Copy code**, the gift center and how many more came this week (or that no new code came this week).

Codes come from Discord. The Lucky Rose comes from two places, and either one is enough: a public weekly rose log page, read with its owners' permission, and POW's posts in Discord. Discord is read by a bot that lives in a small server the site owner runs, so nobody has to add a bot to POW's server or to the official one:

- **Codes**: the official Last Z `#all-gift-codes` channel is followed into the owner's server with Discord's own **Follow** button, so every official post is copied there by Discord. Following only needs Manage Webhooks in the server it goes *to*, which the owner has in their own server.
- **Lucky Rose**: the weekly post in POW's `#lucky-roses` channel, in the usual layout (`[Rose Buff for Game Time (GT) 7 Dec- 13 Dec]`, `Lucky Number ~ 4 Yellow Roses`, the buff, `Duration ~ 24 hours`). If `#lucky-roses` is an announcement channel (it shows a **Follow** button and a megaphone icon), it is followed the same way and needs nothing more. If it isn't, the owner forwards the post each week (long-press the post → **Forward** → the owner's channel); forwarded posts read the same as followed ones. A corrected post for the same week replaces the first one.
- **Lucky Rose log page**: a public page with a table of weeks (week start, lucky number, reward, when it was logged). Its address is kept in the `ROSE_PAGE_URL` secret, not in this repo, and the page's owners asked not to be named. It is read politely: once every six hours, and hourly from the start of a new week until that week shows up, with a plain User-Agent and no cookies. A row is only used if its week starts on a Monday, isn't in the future and has a lucky number from 1 to 20. If the page can't be read or its table changes, the run keeps the weeks it already had and shows a warning.

When Discord and the log page both give a week, the one written later wins, so a correction from either side is picked up.

Codes and roses can go to the same channel. `tools/discord_feed.js` reads it (once if both IDs are the same) and saves `data/gifts/codes.json` and `data/gifts/roses.json`; `.github/workflows/discord-feed.yml` runs it every 20 minutes and commits only when something is new. It only reads; it never posts. The rules for reading posts are in `gifts-core.js`. Tests: `tests/gifts-core.test.js`, `tests/discord-feed.test.js` and `tests/gifts-view.test.js`.

**One-time setup (owner):**

1. In Discord, tap **+** (Add a Server) → **Create My Own** → **For me and my friends**. Any name. It's free, and you're its admin.
2. In the official Last Z Discord, open `#all-gift-codes`, tap **Follow** and pick your new server's `#general`.
3. In POW's Discord, open `#lucky-roses`. If it has a **Follow** button, follow it into the same `#general`. If not, skip this; forward each week's post there instead.
4. At https://discord.com/developers/applications make a **New Application** (any name, like POW Site). Under **Bot**, switch on **Message Content Intent** and press **Reset Token**; copy the token.
5. Under **OAuth2 → URL Generator** tick `bot`, then the permissions **View Channels** and **Read Message History**. Open the link it makes and add the bot to your own server.
6. In GitHub: this repo → Settings → Secrets and variables → Actions. Add the **secret** `DISCORD_BOT_TOKEN` (the token). Add the **variables** `DISCORD_CODES_CHANNEL_ID` and `DISCORD_ROSES_CHANNEL_ID`, both set to `#general`'s ID (in Discord: User Settings → Advanced → Developer Mode on, then long-press or right-click `#general` → Copy Channel ID).
7. For the rose log page, add the **secret** `ROSE_PAGE_URL` with the page's full `https://` address (or from a terminal: `gh secret set ROSE_PAGE_URL --repo Conq86/alliance-roster`, then paste it).
8. Actions → *Discord gift codes and Lucky Rose* → **Run workflow** to fill the files straight away. A run started by hand always reads the log page.

Each source works on its own: with only the secret set, the roses still update; with only the Discord settings, so do codes and roses. With neither, the workflow does nothing and the site shows the weeks already in `data/gifts/roses.json`. A run that can't read Discord fails with a message on the run's page saying what to fix (wrong token, missing permission, wrong channel ID, Message Content Intent off), and the saved files stay as they were.

## Canyon Clash plans

Open **Team 1 plan** or **Team 2 plan** on the Events page, or `?view=canyon&team=2`. Each team has its own weekly plan.

- **Members** who linked their player on **My Player** need do nothing: **Canyon** (with no team picked, `?view=canyon`) opens on the team and phase whose plan names them, and their building is marked *You* on the map. The plan finds them by player ID, or by any name they have gone by in the membership log, so a name change doesn't lose their spot. My Player also lists their spots for the week. Members who haven't linked type their game name once (it's remembered on their device, and Canyon then opens on the team that names it); a linked member can still type another name to look someone up. Below the map: each squad's orders (A red, B blue, C yellow, D purple), the timers, who goes where and the notes for everyone.
- **Team leaders** press **Edit plan**, change what moved since last week (buildings per squad, timers, names per building, notes). Names go on each building as chips: pick a member from the list, or type a name and press Enter (commas add several). A name that matches exactly one roster player is saved with their player ID (gold outline); a dashed chip is a name that matched no one, found by name only. Opening the editor matches the plan's existing names the same way, so an older plan picks up IDs on its next save. Then check it with **Preview**, then **Save and post** with their game name and their team's editor key. Unsaved changes stay on their own device. **Download plan file** saves a copy at any time.
- **Map**: drawn for this site in `canyon.js` from the places in `data/canyon/map.json` (percent positions, our base top left). Add or move a building there; plans refer to buildings by their `id`.
- **Saving**: plans are stored by the submissions Apps Script (`apps-script/submissions/Code.gs`, `?action=canyon` to read, `action=canyonSave` to save) in a `Canyon` tab of the submissions Sheet. Every save is a new row, so earlier weeks stay as history. A wrong editor key 10 times in 15 minutes pauses saving for that team. The page cleans and escapes every plan before showing it.
- **One-time setup (owner)**: paste the new `Code.gs` into the Submissions Apps Script project, add the Script Properties `CANYON_KEY_TEAM1` and `CANYON_KEY_TEAM2` (any long random text; give each to that team's leader only), then Deploy → Manage deployments → edit the existing deployment → New version. Editing the existing deployment keeps the same address, so `submit.js` doesn't change.
- **Before setup**, or when the service can't be reached, members see the starting plan from `data/canyon/plans.json` (or the last plan their device saw), with a line saying it may be out of date. Tests: `tests/canyon-core.test.js` and `tests/canyon-view.test.js`.

## SvS plan (war room)

Open Menu → War room → **SvS plan**, or `?view=svs` (`&edit=1` for the editor). Leaders plan the war around the enemy capital on our own tile map; every member sees it.

- **Members** see each alliance's planned HQ spots, painted ground, the turrets and who holds them, missile zones (red) and the notes. A member who linked their player on My Player sees **Your HQ spot** and their square outlined in white. Tap the map for a tile's coordinates. **Export image** saves a PNG with a legend for Discord or the leaders' chat (on phones it opens the share sheet). **Copy link** copies `?view=svs`.
- **Leaders** press **Edit plan**: add the alliances on our side with a colour, then use the tools: **HQ** (pick a member from the list or type a name; a member picked from the list is saved with their player ID), **Move or remove**, **Paint ground** and **Erase ground** (drag, brush 1 to 7 tiles), **Missile** (tap where it lands, radius 1 to 15 tiles; HQs inside get a red outline), **Flag**. Set each turret's alliance and a note, and the notes for everyone. Changes stay on the device until **Save and post** with their game name and the leaders' key. **Download plan file** and **Load plan file** move a plan between devices.
- **Map**: the game's own hex grid (pointy-top hexes, odd rows half a tile right), measured on the state 713 map on Dec 31 2026 (screenshots and notes in `explore/warroom/` on branch `explore/warroom-capture`). `data/svs/map.json` gives the planning area, the capital zone (radius 35 around 500,500), the capital (radius 4, 61 tiles) and the three turrets (492,516, 492,484 and 515,499, radius 2, 19 tiles each). An HQ covers 7 tiles around its centre and two HQs need 3 tiles between centres. Missiles hit every tile within their radius. Distance is the game's hex distance (`dist` in `svs-core.js`), which matches every tile tapped in the game. Rules and checks: `svs-core.js`. Starting plan: `data/svs/plan.json`. Tests: `tests/svs-core.test.js`.
- **Saving** goes through the submissions Apps Script as a war-room board (`board-store.js`; `?action=board&kind=svs&slot=main` to read, `action=boardSave` to save) on an `SvS` tab of the submissions Sheet. Every save is a new row, so earlier plans stay as history. Ten wrong keys in 15 minutes pause saving.
- **One-time setup (owner)**: paste the new `apps-script/submissions/Code.gs` into the Submissions Apps Script project, add the Script Property `WARROOM_KEY` (any long random text; give it to R4s and R5s only), then Deploy → Manage deployments → edit the existing deployment → New version. Until then members see the starting plan and leaders can use Download plan file.

## Participation (war room)

Open Menu → War room → **Participation**, or `?view=attendance` (`&event=<id>` for one event, `&edit=1` for the editor). It answers "who showed up?" for SvS, capital fights, Canyon Clash, duels and rallies.

- **Members** see each event's % per member (seen in how many of the checks), each alliance's average, who is under the leaders' line, and their own % once linked on My Player. **Copy summary for chat** and **Download spreadsheet (CSV)** for leaders' chats and records.
- **Leaders** press **New event**: title, kind, date, the line (60% by default) and which alliances count (POW, POWX). Then add a check for the start, middle and end of the fight, each one of three ways: **Read screenshots** of an in-game list of the players in the fight (read on the device with the planner's screenshot reader; nothing is uploaded), **paste names** (for example text copied from a screenshot with press and hold in Photos), or **tick members**. A line matches a member when it holds their whole name, or is one letter off it (two for long names) and no other member is as close; everything else is listed as unmatched for a tick by hand. Only player IDs are saved, and each event keeps a snapshot of who counted, so later roster changes never rewrite it.
- **Saving** uses the same war-room boards and leaders' key as the SvS plan (`participation` kind; one board per event and an `index` board listing them) on a `Participation` tab. Rules and matching: `participation-core.js`. Tests: `tests/participation-core.test.js`.

## Join POW (recruiting)

Open Menu → Alliance → **Join POW**, or `?view=recruit` (also `?view=join`). Replaces the spreadsheet shuffle for players moving to POW or POWX.

- **What each alliance asks**: power and HQ needed, members and whether it is full, straight from the game's own alliance settings in the daily read (`data/roster/info.json`, `data/alliances/<key>/info.json`), with how old that read is.
- **Apply**: game name, player ID, state, power, migration score, which alliance, an invite code if a leader gave one, and how to reach them. A player ID can apply once a day; at most 80 applications a day in all. The page reminds movers not to raise power before migrating.
- **Leaders** open **Leaders: applications and invite codes** with their game name and the leaders' key (the key is never stored on the device): every application with whether the typed power meets the line, whether the code was a real invite, and, for a player already in POW or POWX, their numbers from the daily read; set **Waiting / Accepted / Declined / Joined**; **Download spreadsheet (CSV)**; make or remove **invite codes** (kept in a private Script Property, `RECRUIT_CODES`, and never sent to members).
- **Where it is kept**: a private `Recruits` tab of the submissions Sheet (`recruitApply`, `recruitList`, `recruitStatus`, `recruitCodes` in `apps-script/submissions/Code.gs`). Nothing about applicants is published on the site. Rules: `recruit-core.js`. Tests: `tests/recruit-core.test.js`.
- **Applicants' game profiles** (`collector/pow_collector/recruit.py`): when switched on, the daily read asks the Apps Script for waiting applicants with no profile from the last 5 days, reads at most `recruit.max_per_run` (5) of them with the member-profile request and the usual random gaps, and sends public fields only (name, power and peak, power split, kills, HQ, home state, migration power, current alliance tag) back to the private Sheet. Leaders then see **From the game** with its age, and the page flags an HQ under the line or a game name that differs from the one typed. Switch on by setting `"recruit": { "enabled": true, "key": "<the leaders' key>" }` in `collector/config.local.json` (never in `config.json`). Until then, power and migration score are as the player typed them, and the page says so. Tests: `collector/tests/test_recruit.py`.

## State 713 (live data)

Open Menu → Alliance → **State 713**, or `?view=state` (also `?view=intel`). Every big alliance on our own server and who is in it: search any player on 713 by name or player ID, open an alliance's member list, download it as a spreadsheet. POW and POWX come from their own daily lists, players in neither from the state power board, and the other alliances from the **state read**.

- **State read** (`collector/pow_collector/intel.py`): one `al.rank [allianceId]` request per alliance in the top `intel.top_alliances` (15) of the server alliance list the run already reads, leaving out POW and POWX. Same random 4 to 12 second gaps as every other request; two failed reads in a row stop it for that run. At most once every `intel.every_hours` (20). Server 713 only, public fields only (name, player ID, rank, power, kills, HQ, home state, join date); no other alliance's profiles are read. Saved to `data/intel/server713.json`.
- **Off by default**: set `"intel": { "enabled": true }` in `collector/config.json` to switch it on. Until then the page shows POW, POWX and the power board and says the rest is waiting. Tests: `collector/tests/test_intel.py`, `tests/intel-view.test.js`.

## Coloured text (`?view=text`)

Type a name or a line and get the game's colour tags to paste into a profile signature, with a live preview: one colour, a fade across the letters (up to five colours), rainbow, or a colour per word, plus bold, italic and size. "Short tags" uses the game's `<#RGB>` form, about half the characters. "Picture to text art" turns a logo into rows of coloured characters, the way some members draw their signatures. Runs on the phone only; nothing is sent. The tags are the TextMeshPro ones the game shows in a signature (checked in the PC client on Dec 31 2026); `textgen-core.js` builds and previews them, and its test previews every real signature in `data/roster/latest.json`.

### State 713 map and shield timers

The State 713 page also draws the map scan (`data/intel/map713.json`, written by `collector/pow_collector/worldscan.py`): every tile read on the game's hex grid, coloured by alliance, with the capital zone outlined, a tag filter, tap-to-see, and a "Shields up" list that counts down. The scan is off by default (`worldscan` in `collector/config.json`). Each run reads at most `max_requests` cells with the usual 4 to 12 second gaps: the capital zone first (`focus`), then the next part of a slow sweep of the whole map. Which record field means what is in `worldscan.fields`, learned from the Dec 31 2026 `discover --map-bytes` recording (`explore/warroom/map-bytes/NOTES.md` on `explore/warroom-capture`): cities are kind 6 (uid, HQ level, alliance, shield end, name, tag) and turrets kind 11 (protection end). `worldscan.kinds` keeps only those, so resource and monster tiles stay out. `data/intel/map713.json` starts with the 222 cities and turrets from that recording, until the daily scan is switched on.

## Duel planner (`?view=duelplan`)

Each Alliance Duel day's theme (from `data/events/schedule.json`) and, once the game's own points table is in `data/duel/points.json`, a score sheet per day and a "Where to spend" list: type what you have saved and each item goes to the day it scores most. `points.json` ships empty on purpose: points are added only from the game's data tables, each with its source row. Plans stay on the phone. `?view=duel` still opens Events, as before.

## Leaders' war kit

- **Members → Download spreadsheet (CSV)**: the whole member list of the alliance on screen from the daily read: name, player ID, rank, power, kills, HQ, peak power, migration power, the five-part power split, likes, flag, home state, join date and when the profile was read. Opens in Excel, Google Sheets and Numbers. Names that start like a formula get a `'` in front so they can never run as one. Built by `export-core.js`.
- **How old every reading is**: every number from the daily read now shows its time and its age, like "read 6 h ago" (`fresh-core.js`), on the member list, the rankings, cities and each member's profile.
- **Events → Copy for game chat**: today's server time, the reset, the duel, the Full Preparedness round and the next alliance events in server time, ready to paste into the alliance chat (`chatText` in `events-core.js`). Where the browser blocks copying, the text is shown to press and hold. Tests: `tests/war-kit.test.js`.

## POW Planner

Open Resources → POW Planner, the HQ shortcut, or `?view=planner`. The planner uses the existing alliance shell and phone PWA, with Resources selected in the five-item navigation. Research, Buildings, Heroes, Squads, Vehicle and Plans & items tabs are inside that shell. No new backend or subscription.

`planner.js`, `planner.css` and `planner-v2.css` implement the independent UI. Data and 167 observed game images load from `data/planner/` when needed. Research opens an illustrated catalogue, then a connected tree with zoom, table view and per-level details. Buildings use grouped artwork and level steppers, including duplicate buildings. Heroes provides a 36-portrait roster, activation, levels, stars, skill levels, equipment enhancement/promotion and exclusive-level tracking. Squads provides four five-slot formations per Field/Arena/Other mode, moves heroes without duplicate assignments, and shows faction composition and base hero troop capacity.

Progress and up to 30 named plans are stored under the existing `pow713.planner.v1` key; schema 2 migrates schema-1 backups while retaining progress, targets, inventory and plan names. Plan edits are separate from progress. Squad changes copy the progress formations on first edit. Applying a plan updates progress and squads but does not subtract inventory. Export/import JSON transfers a backup between desktop and phone; this is device-local storage, not account sync. One-step undo/redo covers changes and imports. Blank inventory means unknown.

Saving and old saves: loading is lenient. An entry that no longer fits the current data (an unknown key, a value above the new maximum, a broken plan) is skipped or clamped, and the rest of the save loads. Before such a repair the original text is copied once to `pow713.planner.v1.backup`; a save that cannot be parsed at all is copied to `pow713.planner.v1.unreadable` and the planner starts empty. Either way a notice offers **Download the old save**. Imports use the same lenient check. Earlier versions rejected the whole save when one entry was invalid and the next change overwrote it; that was the main way this site itself could lose progress. On first save the planner asks the browser for persistent storage (`navigator.storage.persist()`). If saving fails, the message names the likely cause (private mode, in-app browser, full storage) and points to Export or the app.

In the installed app: every change is written to the device the moment it is made. A number typed into a box is also saved if the app is closed or sent to the background before Enter is pressed (`visibilitychange`/`pagehide` flush). WebKit counts days of use separately for home-screen apps and does not expect their data to be deleted, and it grants persistent storage to home-screen apps, so the iPhone 7-day Safari wipe does not apply there. When the installed app opens with no save (the usual first launch on iPhone, because the home-screen app has its own storage), a note offers **Import backup** or **Start fresh**. On iPhone/iPad home-screen apps, Export uses the share sheet (Save to Files), because file downloads are unreliable there.

Keeping your place while editing: every edit redraws the planner from the saved state. Before each redraw the planner notes the page scroll, the scroll boxes (research tree, section tabs, tables), which collapsible sections are open (each `<details>` carries a `data-keep` key) and the focused control, and puts them back straight after. The details drawer (research, buildings, hero editor) is updated in place on an edit, so it stays open and keeps its own scroll. Hero portraits on the first screen load right away, and all 39 portraits (about 170 KB) are fetched once the planner is idle. Tests: `tests/planner-keep-place.test.js` guards these rules.

Max in the hero editor: every hero stepper (level, stars, skills, enhancement, promotion, mythic, exclusive weapon, breakthrough, Hall of Honor) has a Max button. It sets the highest value the limits entered right now allow and never lowers a value. Hero level stops where the HQ entered under Buildings allows (level L needs `heroGates.heroLevelHq[L-1]`), skills stop at the stars' skill cap (hero level only unlocks a skill), enhancement stops at what the promotion allows, mythic stops at the first level whose enhancement and promotion needs are not met, and awakenable heroes stop at 5 stars until marked awakened. When Max stops below the absolute max, a line under the stepper says why.

Limits that need a server to beat: deleting the app or the browser's site data deletes the saves; a new phone or a different browser starts empty; and the iPhone app and Safari cannot share one save. Export/Import covers all three.

Why browser progress can still disappear (outside this site's control): in-app browsers (Facebook, Messenger, Instagram, Discord and others) often throw storage away; iPhone Safari deletes site storage after about 7 days without a visit; private windows; and a different browser or device simply has its own storage. On iPhone the home-screen app has storage separate from Safari, so move progress with Export then Import. On Android, Chrome and the installed app share storage.

## Phone app (install)

The site is an installable web app. `index.html` links `site.webmanifest` (start page `?view=hq`, standalone display, 192/512 icons) and Apple home-screen tags. `sw.js` is a network-first service worker: pages and same-origin scripts, styles, JSON and icons are refreshed from the network and cached for offline use; badge, character, media and guide folders are not cached. `app-install.js` (`window.POWApp`) handles the browser install prompt where one exists and otherwise shows short steps for iPhone/iPad (the Safari button that opens Share for that iOS version, then View More and Add to Home Screen), Android, desktop Chrome/Edge and Firefox. In an in-app browser it explains that the page must be opened in Safari or Chrome first and offers a copy-link button.

**Get the app** buttons: the top bar on tablets and computers, the menu sheet on every screen, a Resources panel, and a reminder strip in the planner (hidden for 7 days after **Not now**, always shown inside in-app browsers, hidden once installed). Everything is hidden when the site is already running as the installed app. iPhone and iPad (Safari's desktop mode on iPad included) get Add to Home Screen steps for their exact browser: Safari on iOS 27 starts at the ≡ page menu left of the address bar (with a picture of the bar), iOS 26 at ⋯, iOS 18 and older at Share in the toolbar, iPad at Share by the address bar, and Chrome on iPhone at Share in its address bar. Safari's version comes from `Version/NN` in the user agent, because iOS 26 and later freeze the iOS number. Each button is shown as a small icon, and the Bottom and Top tab layouts are covered by "if you already see Share, tap it"; Safari on a Mac gets File > Add to Dock. Tests: `tests/app-install.test.js` covers device detection and the steps each browser gets.

Costs: 19 research trees / 379 nodes, 32 building types (including duplicate copies), 300 vehicle modifications, hero EXP through level 175, and equipment enhancement alloy. HQ cost tables end at 35. Building power is cumulative-row subtraction; research arrays are zero-indexed level costs. Research parent budgeting conservatively uses maximum levels because exact prerequisite thresholds are missing. Unlock gates remain reminders. Vehicle full-level blueprint cost is verified only for 0→1 (45); other ranges are explicitly incomplete.

This is not yet complete StressWar parity: Army Expansion/Leader’s Will tables, outfits, decorations, season bonuses, exact hero/squad combat power and complete skill/star/exclusive material costs remain unavailable. Unverified costs are marked incomplete rather than presented as zero. Squad capacity is only the heroes’ base level contribution, not march size or battle power. Source discrepancies include modification wrenches (70,700 versus 71,310) and Chicha/Chinatsu naming; the latter displays Chinatsu to match the visual reference. Confirm costs in-game before spending.

Source snapshot: 2026-12-11. Workflow and observed game imagery: StressWar. Numerical tables: Last Z Tools, which credits Wild Hoggs / in-game sources. `art.json` preserves image URLs and SHA-256 hashes; `heroes.json` preserves numeric provenance/limitations. No application source, branding, WASM or protected computation service was copied. REA static analysis plus live UI observation informed the independent implementation.

Validation: 18 focused checks cover source totals, known HQ/hero EXP/alloy fixtures, old-save migration, plan isolation, squad-only apply, invalid backups, inactive heroes and asset paths. Browser checks cover desktop, 390px and 320px layouts, research detail edits, hero activation, squad reassignment and Progress/Plan separation. Physical-device installation is not covered by viewport testing.

# POW Badge Style (observed)

Written 2026-12-14 from a visual study of the 63 badges in `badges/`. Shawn has not yet confirmed this as a rule set; treat it as a description of what exists. `CHARACTER-RULES.md` covers characters; badges are a separate format.

## Format
- Static PNG, 1254 x 1254, RGB, solid black around the shield (ŁIØN's replacement is 1280 x 1280). No transparency.
- None of the 63 are animated. No GIF, WebP or APNG badge exists in the repo or in the Drive badge folder (README, checked 2026-12-11).
- The site already supports animated badges: `directory.js` prefers `badges/<slug>.gif`, then `.webp`, then `.png`, and the Live Roster shows the animated one automatically. Keep the PNG beside any animated file.
- Thumbnails (`thumbs/badges/*.webp`, 400 x 400) are made by the Artwork thumbnails workflow.

## Composition
- Heraldic shield, filling most of the square, centred, with black around it.
- Thick bevelled gold frame (some members use magenta-gold, steel-blue or dark-iron trims that match their palette), often with laurel or wing flourishes at the bottom corners and a crown, gem or small emblem at the top centre.
- Upper two-thirds: the member's character or animal motif, chest-up or waist-up, facing the viewer, with a painted scene behind them inside the shield (ruined city at sunset, northern lights, castle, honeycomb, throne). Scenery is allowed inside a badge, unlike characters.
- Lower third: the member's name in big, chunky, bevelled 3D gold letters (a few use the member's own colour, e.g. pink for Sugar Bugga), overlapping the frame.
- Under the name: a small dark ribbon reading `POW 713`, then a row of five gold stars.
- Painted, highly rendered, rich saturated colour, strong rim light, glow and sparkle on the metal. Same illustrated family as the characters, but closer and more dramatic.

## What makes a badge "ours"
1. Shield shape with a heavy gold bevelled frame.
2. Big 3D name lettering across the lower shield.
3. `POW 713` ribbon plus five stars.
4. The member's character, animal or emblem as the hero image, in their colours.
5. Black square canvas, 1254 x 1254.

## Small sizes
At roster size (about 28-40 px) only the shield outline, the main colour and the hero silhouette read. The name and ribbon read from about 120 px up. A strong single silhouette and one dominant colour matter more than detail.

## Animation (proposal, not yet approved)
There is no established animation style to copy. The proposed method keeps every approved pixel and only adds light on top:
- A soft diagonal light sweep that travels across the gold frame and name lettering, then a short rest.
- A gentle glow pulse on the brightest highlights.
- About 2.5 s per loop, looping forever.
- Delivered as animated WebP (full colour, about 1 MB at 512 px) or GIF (256 colours, about 3.5 MB at 512 px). WebP keeps the painted colour; GIF bands it.
- Tool: `tools/animate_badge.py` (to be added once Shawn picks the look).

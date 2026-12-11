# Planner reference observations — 2026-12-11

REA 7.1.0 analyzed the public JavaScript catalogue, hero gates, hero thumbnails and simulator cost modules. Evidence: ev_74c70e2d985ebea4299613aa4258d71e350b340c33c42f01e5b38bc09ec3dd8f. This was static source analysis, not execution of the simulator. Live browser observation supplied the layouts and interaction checks below.

- Research: illustrated tree catalogue → connected nodes → per-level cost detail. Shared Progress/Plan selection, table toggle, zoom and clear/complete controls.
- Buildings: compact grouped artwork, a single level stepper under the selected mode, details and duplicate copies.
- Heroes: portrait roster by rarity/faction/season; activation opens level, stars, skills and equipment detail.
- Squads: four formations with five hero slots, shared roster levels, Field/Arena/Other context.
- Reference Sophia: level 1 has base troop capacity 3; level 2 has 5 and requires 50 EXP; levels 1→10 require 3,000 EXP. No exact combat formula was inferred from those examples.

The reference simulator delegates calculations to a WASM worker and a server handshake. Its rules were not recovered or copied. This build uses independently implemented interfaces and the verified numeric fields from Last Z Tools, excluding ambiguous attack/defence, inconsistent rank-cost tables and incomplete skill-cost tables. The planner explicitly identifies unavailable combat power and upgrade costs.

Artwork was bundled from images observed in ordinary page use. `art.json` records source URLs, local paths and hashes. Site logos and application code were excluded.

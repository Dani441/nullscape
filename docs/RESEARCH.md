# Nullscape — research & game design document

This is the design reference for the web recreation. It records what the original Roblox game
**Nullscape [DELUSIONAL DESCENSION]** (by MartWaterimp / the Nullscape group; Patch 5.1 "Dɘlusional
Descens¡on") does, as documented publicly, and how this project implements it.

- Per-item data (every enemy, upgrade, curse, altar, class, progression event — with sources and
  implementation status) lives in code at `packages/shared/src/content/` and is rendered to
  **[CONTENT.md](CONTENT.md)**. That is the content reference database.
- This file covers the systems that tie the content together.
- Research date: **30 November 2026**. The official wiki (nullscape.wiki / nullscape.miraheze.org)
  blocks automated page fetches, so its content was gathered from search-indexed excerpts of its pages
  and `Module:GameData/*.json` data modules, cross-checked against NamuWiki (English translation),
  Gamezebo guides, the Roblox Wiki and TV Tropes. Where sources disagree it is noted below.

Nothing here is copied verbatim from the original; descriptions are paraphrased. All models, textures,
sounds and music in this project are original (procedurally generated).

---

## 1. Core loop

| Step | Original behaviour | Implementation |
|---|---|---|
| Spawn | Players spawn on a platform hosting the beacon, in a void of floating tiles. | Spawn tile + beacon pedestal at origin. |
| Collect | Gifts (dark boxes, colour follows the level theme) are scattered over randomly generated tiles. All must be collected. | `generateLevel` places gifts round-robin across tiles; server owns collection. |
| Collapse ("Rush") | When the last gift is collected the beacon opens and every collected gift becomes a **Golden Gift**; tiles crumble from the furthest inwards until only spawn remains. Gold on fallen tiles is lost. | `startCollapse` on the server; deterministic per-tile fall times (`tileFallDelay`) so every client crumbles the same tile at the same moment. |
| Escape | Enter the beacon (a light column over spawn). **Only one player needs to enter** to clear the level; entering puts you in spectator mode. | Beacon entry validated by position. Level completes when every surviving player is in the beacon, or 8 s after full collapse once anyone has escaped. |
| Revive | If anyone reaches the beacon, everyone moves on and dead players are revived. If everyone dies the run ends. | `completeLevel` revives; `endRun` shows the summary and records the leaderboard. |
| Intermission | Between levels the team picks enemies, curses, greater curses and buys upgrades. | Server-run votes + shared shop (see §3). |

Sources: Roblox Wiki, NamuWiki/Others, official wiki: Beacon, Tiles; Gamezebo how-to.

## 2. Economy

| Item | Documented | Implementation |
|---|---|---|
| Gifts | Required to open the beacon. Each grants 1 XP and 0.15 Tripcoins at level end. | ✅ Same values. |
| Golden Gifts | Collected during collapse; spent on upgrades (and some altars). | ✅ Team-shared pool. |
| Golden Gift value | 1 each × the Golden Gift multiplier (NamuWiki). | **Deviation (owner's choice):** 3 each, because our levels hold fewer gifts than the original. |
| Gift yield | Business License +25 %/stack, LAP 2 +25 %, Greed ×2, Altar of Curses, etc. | `goldYield()` in `rules.ts`. |
| Tripcoins | Lobby currency for classes and cosmetics, paid per level only if someone beaconed. Casual ×0.8, Extreme ×1.5. | ✅ Persisted per guest profile (Postgres or memory). Cosmetics not implemented. |
| Upgrade price scaling | `ceil(base × √players)`, ÷1.125 in Party+, ×1.15 on Extreme. | ✅ plus an owner-chosen ×0.6 on every price (`ECONOMY.priceMult`). Party+ not implemented. |

**Interpretation:** the original shows a single Golden Gift counter and scales prices by √players, which
implies a shared team wallet; this project treats Golden Gifts as shared and upgrades as team-wide.

## 3. Intermission schedule

| Selection | Rule (documented) | Implementation |
|---|---|---|
| Enemy | Level 1 and every even level (every level on Extreme). Pick 1 of 3. Picks are permanent. | ✅ |
| Curse | Even levels, pick 1 of 3. | ✅ (skipped on greater-curse levels) |
| Greater curse | Starts at level 15. **Sources conflict:** Gamezebo says every 10 levels after 15; NamuWiki says every 10 and every 5 after 20. | Level 15, then every 10. |
| Upgrade shop | Levels ending in 0, 3, 5, 8. Multiple purchases allowed. Skipped if nothing left to buy. | ✅ |
| Order | Enemies → curses → shop → greater curses. | ✅ |
| Rerolls | Patch 5: free but limited; +1 enemy reroll every 5 levels, +1 curse reroll every 7 levels; 3 curse rerolls by default. | Start with 3 of each, then the documented accrual. |
| Chaos selection | After an Altar of Chaos: 3 un-rerollable choices from any curse/greater curse/enemy, ignoring requirements. | ✅ |
| Multiplayer choice | Not documented how the original resolves group choice. | Majority vote, ties random, 25 s timer (40 s shop). |
| Enemy caps | Doubled in duo+ lobbies except Operator, Kolóna, Cadence, Scrapmaw. | ✅ |

## 4. Difficulty modes

| | Casual | Standard | Extreme |
|---|---|---|---|
| Tripmines | none | from level 5 | from level 5 |
| Ice tiles | 8 | 8 | 5 |
| Enemy AI | Telefragger lands further away; Kolóna 8–10; Voidbreaker 1 sword; Scrapmaw ~40 s | baseline | Baby double dash; ICBM leads targets; Voidbreaker extra volley; Cadence ticks at 1 instrument & faster rage; Telefragger dashes; Scrapmaw extra laser; 2 Husks per stack |
| Rewards | Tripcoins ×0.8; free Grace Wings | ×1 | Tripcoins ×1.5; upgrades +15 % (multiplayer) |

All rows implemented. Casual's per-item cheaper prices are only partly documented, so Casual uses Standard prices.

## 5. Levels and tiles

- **Generation** — levels are randomly generated *paths* (Roblox Wiki, NamuWiki). Deterministic from a
  server seed: path segments mostly continue straight and sometimes turn, with junction tiles (slab,
  wide path, stairs, stepping stones, cross, ring, pillars, L-shape, terrace, highrise tower). The path
  grows until it holds the level's gift count, so maps get larger with level and player count.
- **Gifts in lines** — gifts sit in evenly spaced rows along each tile's long axis (two rows on wide
  tiles); Tripmines take some slots in those rows. Scattered Gifts shifts gifts ~2 studs sideways
  without changing their spacing (official wiki: Scattered Gifts).
- **Gift Arrow** — a white arrow points at the nearest gift after 80% are collected, or always with Radar. Every tile hangs off a
  parent with a gap sized to a fraction of the computed jump reach that grows with level; elevated routes
  use jump pads. `analyzeReachability` proves every gift, altar and the spawn are mutually reachable
  (tested over 600 generated levels in CI).
- **Tile types** — normal, ice (slippery; Ice Skates reduce, Matrix Tetrahedron removes), highrise towers
  (from level 18: extra jump and lower gravity while climbing), passage tiles (Altar of Passage: pink,
  carry Golden Gifts, collapse after 30 s), golden tiles (Fanny Pack).
- **Seamines** — from level 10 (15 Casual): stationary floating mines, solid to stand on; touch arms them, a short
  fuse later they explode (kill radius + knockback ring) and never respawn. Minefield/Barotrauma/Run modify them.
- **Hazards** — Tripmines (instant death, Charger's charge destroys them at a cooldown cost), jump pads
  (blue), Grapple Points (red, upgrade), Tria Orbs (upgrade), grind rails (from level 10).
- **Themes** — the original recolours gifts/tiles per level; we cycle 8 original palettes.

## 6. Movement & controls

| Action | Original default | Here |
|---|---|---|
| Move | WASD | WASD (rebindable) |
| Jump | Space | Space |
| Sprint | Shift (or walk, if auto-sprint is on) | Shift; auto-sprint setting (default on for touch) |
| Ability | E | E |
| Alt ability | R | R |
| Camera | Roblox third-person (mouse) | Third-person orbit; pointer-lock mouse look; touch drag |
| Altars | Not documented | F / USE button (our choice) |

Exact walk/jump numbers are not public. Ours (in `constants.ts`): walk 5.6, sprint 8.6 u/s, jump ≈2.0 u high
with gravity 50 u/s² (≈0.57 s airtime, close to Roblox's default 196.2 studs/s² feel), near-full air control,
and holding jump re-jumps on landing as in Roblox. Camera: FOV 70 (Roblox default), scroll-wheel zoom.
Movement uses Rapier's kinematic character controller.

## 7. Classes

See CONTENT.md for per-class data. Highlights: Charger (hold to charge, air platform, quick-drop,
destroys Tripmines), Diver (dives, bounce chaining, bonk stun), Spirit (statue + roaming spirit,
meter, fling, pickup range grows with distance), Grappler (hook pads/points/Bell/Springer, reel with
0.75 s cooldown), Glider (toggle glide with meter), Wanted (no mobility, buffed upgrades), Prisoner
(no abilities or upgrades, +25 % earnings, immune to Kolóna). Ninja Belt and Miniature Hourglass apply
their documented class-specific effects.

## 8. Death, shields and revival

- Almost every enemy kills on contact; there is no health bar. Bell kills on the 4th consecutive ring.
- **Shield** absorbs one lethal hit (1.5 s invulnerability). Panic Necklace triggers when the last shield breaks.
- **Void** — falling below the level kills; Drowned Ægis (via Altar of Protection) saves once.
- **Revival** — Altar of Purgatory at 50–90 % gifts revives the dead; everyone revives between levels.
- **Spectating** — dead or escaped players spectate teammates (Q/Space or tap JUMP to cycle).

## 9. Multiplayer interpretation

The original runs on Roblox servers with client-owned character physics and several **client-sided**
enemies (Husk, Operator, Kolóna, Scrapmaw — each player has their own). We reproduce this split:
movement is simulated on the client and validated by the server; per-player enemies are simulated on
the server per target (so spectators see the same thing) and are only drawn for their target.

## 10. Open questions / undocumented

- Golden Gift value, gift counts per level and collapse duration (tuned).
- Exact Altar of Chance outcome table (reconstructed from documented examples).
- Effects of Adrenaline, Defuse Kit, Last Man Standing, Subspacial Barrier, Orb, Blossom, Helmet (planned).
- Delusions (Patch 5.1 mechanic: positive effects with downsides) and the Duality/Perfection altars — planned.
- Chaos Mode, Party/Party+ modes, Duo mode, cosmetics, badges — not yet.

## 11. Sources

Primary: [Official wiki](https://nullscape.wiki/) (Altars, Tiles, Progression Events, Difficulty,
Upgrades, Classes, Patch 5, Patch 5.1, enemy pages and `Module:GameData` JSON),
[NamuWiki](https://en.namu.wiki/w/Nullscape), [Roblox Wiki](https://roblox.fandom.com/wiki/Nullscape_(community)/Nullscape),
[Gamezebo guides](https://www.gamezebo.com/walkthroughs/how-to-play-nullscape/),
[TV Tropes](https://tvtropes.org/pmwiki/pmwiki.php/Characters/Nullscape).
Every content entry links its own sources in CONTENT.md.

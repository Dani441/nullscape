# Known issues & unfinished work

Updated with every change. "Tested" means covered by automated tests or verified in a browser session.

## Verified working (30 Nov 2026)

- Lobby create (private/public), join by code and by invite link, quick play, host start, host migration.
- Two-client browser session (desktop + emulated phone): shared enemy vote, identical generated level,
  synchronized movement, remote interpolation, Husk kill + death feed + spectating, touch controls shown
  only on the touch client, collapse with Golden Gifts and beacon, level 2 intermission (enemy → curse),
  run-over summary.
- Unit tests: generator determinism, reachability of all gifts/altars/spawn over 600 levels, no overlapping
  tiles, tripmine progression gating; room flow, collapse/beacon/level completion, shields, run end,
  altar double-activation guard, Operator stand-still rule, anti-teleport.
- CI smoke test: two WebSocket clients join, vote and receive the same seed and snapshots.

## Not yet verified in a real browser session

- Every class ability on real devices (logic is implemented; feel/tuning needs playtesting).
- Individual enemy AI feel/tuning in real play. (All 18 enemy types were spawned together on a level-26
  map in a browser stress test with no client or server errors, and ICBM/Husk/Operator kills were
  observed — but each enemy still needs dedicated playtesting against the original.)
- Real phones/tablets (only emulated touch tested); performance on low-end devices.
- Reconnection mid-level from a real network drop (code path implemented and exercised by reload).

## Known gaps vs. the original

- **Delusions** (Patch 5.1) and the Altars of Duality and Perfection — not implemented.
- **Sea Mines** and their curses (Minefield, Barotrauma) — not implemented.
- Upgrades with undocumented effects: Adrenaline, Defuse Kit, Last Man Standing, Subspacial Barrier,
  Orb, Blossom, Helmet, Medal — listed in the codex as *planned*.
- Greater curses Hollow Tiles, Ouroboros, Mass Infection, Tantrum, Joined Symphony — planned.
- Cadence's collapse-phase instruments that gate the beacon — not implemented.
- Chaos Mode, Party/Party+ and Duo modes, cosmetics/auras/emotes, badges — not implemented.
- Casual uses Standard upgrade prices (only some Casual prices are documented).
- Numbers the original never published (gift counts, Golden Gift value, collapse speed, movement
  constants, Altar of Chance outcome table) are tuned estimates — see CONTENT.md notes.

## Known bugs / rough edges

- Remote players can briefly overlap each other at spawn (no player-player collision, as in the original).
- Grappler aim uses the camera centre; on touch there's no crosshair yet.
- Fonts load from Google Fonts; if blocked the UI falls back to system fonts.
- Client bundle is a single ~2.9 MB chunk (~1 MB gzipped, Rapier WASM inlined); first load on slow mobile networks takes a few seconds.
- Leaving and rejoining a lobby during an intermission shows the intermission only after the next update.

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

## Changed 10 Dec 2026 (third pass)

- **Movement feels like Roblox:** gravity 24 → 50 with a slightly higher jump (≈2.0 u, 0.57 s airtime
  instead of a floaty 0.8 s), near-full air control, and holding jump re-jumps on landing. All launches
  (jump pads, grapple points, Bell, Springer, Seamines, hooks, orbs) keep their old heights. Level gaps are
  sized for sprinting; reachability tests still pass for every generated level.
- **Camera:** FOV 70 (Roblox default; anyone on the old default 75 is moved to 70), closer default camera,
  scroll-wheel zoom and a camera-distance slider.
- **Diver rework:** dives are ~1.85× sprint speed and hold that speed through the flight (was barely faster
  than sprinting and halved on landing); one dive per airtime, restored on landing/pads/grapple points; jump
  out mid-air for extra height and speed; landing bounce; bonk only on a real wall ahead (false bonks on ledges
  and landings caused most "useless dive" moments), and a bonk lasts until you land, as in the original.
  Measured: a jump + dive covers ~56% more ground than sprinting over the same time.
- **Economy (owner's choice, documented as a deviation):** Golden Gifts worth 3 each; upgrade prices ×0.6.
- **Purple gifts** with light purple ribbons (gold during the collapse).

## Changed 10 Dec 2026 (second pass)

- **Platforms restyled to match the original's look:** black-and-white checkerboard floors on every tile
  (TV Tropes: Nullscape), dark walls and glowing trim tinted by the level **palette**. Palettes now use the
  original's documented palette colours (official wiki: Palettes) — the Early palettes for levels 1–6, then a
  random palette every 3 levels (Mid, Weird later, End1 rarely from 50; grouping and timing tuned). Gifts are
  black with palette-coloured ribbons; Tripmines glow in the palette colour. Ice tiles get an icy checkerboard.
- **Background lightning** from level 15, more frequent at higher levels (official wiki: Palettes).
- Fixes: duplicate curses now show as one chip with ×N; phone/tablet HUD chips are smaller and can no longer
  cover half the screen; Grapplers on touch get a crosshair; players spawn spread around the spawn point
  instead of inside each other; Seamine colliders are cleared between levels; diagnostics no longer report
  "playing" during intermissions; the debug `curse` command respects stack caps.
- Verified: a late joiner during an intermission receives lobby → run → intermission in order (scripted test).
- Production diagnostics (build bf9366f, touch Safari): no client errors or stuck reports, steady 30 fps,
  ~250 ms ping to the Render region.

## Added 10 Dec 2026

- **Seamines** (level 10, 15 on Casual): large floating mines you can stand on. Touching one arms it; after a
  short fuse it explodes, killing players inside the blast and launching those just outside. Mines never
  respawn. Curses **Minefield** (more mines, ×2), **Barotrauma** (+20% size, stronger knockback) and **Run**
  (armed mine chases whoever set it off).
- Greater curses **Hollow Tiles** (ICBM blasts break tiles for 5 s), **Ouroboros** (Hunk joins the back of your
  Husk line with a 25 s timer — touch it or it enrages), **Mass Infection** (Patch 5.1: infected tiles become
  Heavy Flesh, which blocks abilities), **Tantrum** (Baby enrages when far away or when the collapse starts)
  and **Joined Symphony** (Cadence instruments chained to a Bell; ring that Bell to collect).
- **Water Planet** low-gravity aura near Marts; **Unstable rules** (extra curse selection on odd levels from 25).
- Protocol version 3 (enemy types `seamine`, `hunk`; level message carries armed mines and broken tiles).
- Tested: unit tests for all of the above (generation, arming/blast/knockback, tile break + regeneration,
  Tantrum rage, Hunk collect/enrage, chained instrument), CI smoke test, and a headless-browser session at
  level 16 with all five new curses (mines render, arm on touch, flash and explode; no client errors).

## Fixed 3 Dec 2026

- **"Can't move" on slower devices:** each frame's time step was capped at 50 ms, so below ~20 fps the
  game ran in slow motion (at 5 fps the player moved at a quarter speed). Movement now runs in fixed
  1/60 s steps, so speed is real-time at any frame rate. Dynamic point lights on enemies and altars
  (expensive on laptop/phone GPUs) were replaced with glow sprites, and "auto" graphics quality steps
  down when the frame rate stays under 28 fps.
- **The game loop can no longer die from one error** (that freezes the screen); errors are shown as a
  toast and reported.
- **Remote diagnostics:** clients report their movement state every few seconds to `/api/diag`
  (player ids only — no names or tokens); if movement keys are held without moving, the HUD shows
  "Can't move: <reason>".

## Changed 2 Dec 2026

- Platforms are ~2× wider (paths 3.2–4.4 units, stones/pillars larger) and there are 5 new terrain
  pieces: zigzags, split paths with a hole, gap bridges, stepped pyramids and walled platforms.
- Base speed lowered (walk 5.6, sprint 8.6; charge/dive/glide scaled down to match). Gaps between tiles
  scale with jump reach, so levels stay beatable.
- Diver: one extra jump out of a dive in mid-air (keeps most of the dive's speed).
- All enemy models rebuilt with detailed geometry, metal/organic materials, glowing eyes and idle
  animation; scene reflections added for metal.
- New spawn plaza (glowing trim, inlaid rings, floating-island rock spire, orbiting crystals) and beacon
  (stepped dais, floating core with gyroscope rings, light column with rising motes when open).

## Fixed 1 Dec 2026 (second pass)

- **Camera was under the map:** the camera's vertical angle was inverted, so it sat below the player
  looking up through the platforms and got jammed against the floor — the view looked frozen.
- **Movement could never be frozen by the server:** the anti-cheat now resyncs to the client after
  3 rejected updates instead of snapping the player back forever; the start-of-level countdown freeze
  is capped so a bad clock can't lock movement.
- **Levels are paths with gifts in straight lines** (was: scattered gift grid on random blobs).
- Golden Gift = 1 (was 5), Fragile Gifts = +75% yield and 2× collapse speed, Fanny Pack bonus =
  2 × gifts on the tile × yield, Gift Arrow after 80% / with Radar.
- **Build ID ("Fix …") shown bottom-left on the home screen**, with a check that the server runs the
  same build.

## Fixed 1 Dec 2026

- **Players couldn't move / multiplayer broke when two players used the same browser** (two tabs,
  or a reload): both tabs shared one saved id, so they kept kicking each other off the server and the
  server ignored the reloaded tab's movement. Sessions are now per tab (profile still shared), a
  replaced socket no longer auto-reconnects, and the movement sequence resets on reconnect. Covered by
  the CI smoke test.
- **Clicking the game didn't capture the mouse** (HUD layer swallowed clicks), so the camera couldn't
  be controlled on desktop.
- **Slippery movement:** ground acceleration/deceleration raised to Roblox-like snappiness (stop in
  ~0.04 s), stronger air steering, and air braking when no direction is held. Ice tiles stay slippery
  by design.

## Not yet verified in a real browser session

- Every class ability on real devices (logic is implemented; feel/tuning needs playtesting).
- Individual enemy AI feel/tuning in real play. (All 18 enemy types were spawned together on a level-26
  map in a browser stress test with no client or server errors, and ICBM/Husk/Operator kills were
  observed — but each enemy still needs dedicated playtesting against the original.)
- Real phones/tablets (only emulated touch tested); performance on low-end devices.
- Reconnection mid-level from a real network drop (code path implemented and exercised by reload).

## Known gaps vs. the original

- **Delusions** (Patch 5.1) and the Altars of Duality and Perfection — not implemented.
- Upgrades with undocumented effects: Adrenaline, Defuse Kit, Last Man Standing, Subspacial Barrier,
  Orb, Blossom, Helmet, Medal — listed in the codex as *planned*.
- Joined Symphony: collecting a chained instrument doesn't spawn an extra Bell. Tantrum: no feint dashes.
- Ouroboros requires 1 Husk here (the original needs 2 permanent Husks).
- Seamine count/size/fuse/radii, Hunk timing, Hollow Tiles damage model and Heavy Flesh duration are tuned.
- Cadence's collapse-phase instruments that gate the beacon — not implemented.
- Chaos Mode, Party/Party+ and Duo modes, cosmetics/auras/emotes, badges — not implemented.
- Casual uses Standard upgrade prices (only some Casual prices are documented).
- Numbers the original never published (gift counts, Golden Gift value, collapse speed, movement
  constants, Altar of Chance outcome table) are tuned estimates — see CONTENT.md notes.

## Known bugs / rough edges

- Remote players can briefly overlap each other at spawn (no player-player collision, as in the original).
- Grappler aim uses the camera centre (a crosshair is shown on touch too).
- Fonts load from Google Fonts; if blocked the UI falls back to system fonts.
- Client bundle is a single ~2.9 MB chunk (~1 MB gzipped, Rapier WASM inlined); first load on slow mobile networks takes a few seconds.
- High ping (~250 ms from Qatar to the Render region) makes enemy hits feel late: enemies are drawn ~110 ms
  behind the server, plus network delay. A closer Render region would help (see HOSTING.md).

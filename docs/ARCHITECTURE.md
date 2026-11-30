# Architecture

```
packages/
  shared/   TypeScript used by both sides: content database, seeded RNG, level generator,
            run rules, protocol types, collapse timing. Pure, deterministic, unit-tested.
  server/   Node.js authoritative game server (ws). Rooms, intermissions, enemy AI,
            economy, altars, deaths, persistence (PostgreSQL optional).
  client/   Vite + Three.js + Rapier web client. Rendering, local movement physics,
            input (keyboard/mouse + touch), procedural audio, DOM UI.
scripts/    Content doc generator, multiplayer smoke test.
docs/       Research/GDD, generated content database, hosting, known issues.
```

## Stack decisions

| Area | Choice | Why |
|---|---|---|
| Rendering | Three.js r180 | Mature, small, fits procedural geometry. |
| UI | Plain TypeScript + DOM | React was the initial preference; the UI is a handful of screens updated from a single state object, so a framework added build weight without benefit. Easy to migrate later. |
| Physics | Rapier (`@dimforge/rapier3d-compat`) kinematic character controller on the client | Robust capsule-vs-box collision, stepping, ground detection; WASM runs on phones. |
| Networking | `ws` with a small custom room layer | Colyseus was evaluated; its current major (0.18) post-dates our verified API knowledge and its schema-decorator sync would add risk for little gain. Our protocol is ~30 typed JSON messages in `shared/protocol.ts`. |
| Database | PostgreSQL via `pg`, optional | Guest profiles (Tripcoins, unlocks, stats) and leaderboard. Falls back to memory. |
| Build | Vite (client), esbuild (server bundle) | One `npm run build`, one `npm start`. |
| Tests | Vitest + a WebSocket smoke test | Generator reachability over 600 levels, room flow, AI, anti-cheat. |

## Authority model

| Concern | Owner |
|---|---|
| Level seed and parameters | Server (random seed per level, broadcast) |
| Level geometry | Every client regenerates it from the seed (`generateLevel` is deterministic) |
| Player movement | Client predicts with Rapier, sends state at 20 Hz; server rejects impossible displacement and sends a correction |
| Gifts, Golden Gifts, altars, beacon entry | Server validates distance and state; first valid claim wins, so simultaneous claims can't duplicate rewards |
| Enemies | Server simulates every enemy at 20 Hz and broadcasts snapshots; clients interpolate 110 ms behind |
| Deaths | Server decides (void falls are reported by the client and checked) |
| Collapse | Server picks the start time; tile fall times are a pure function of layout + time |
| Votes, shop, curses, upgrades | Server |

## Message flow

```
client                         server
hello ───────────────────────▶ welcome(id, token) + profile
create / join / quickplay ───▶ lobby
start (host) ────────────────▶ intermission(enemy…) ◀── votes
                               level(seed, params, startAt)
state @20Hz ─────────────────▶ snap @20Hz (players + enemies)
collect / gold / altar ──────▶ collected / goldTaken / altarUsed
                               collapse(startAt, speed)
beacon ──────────────────────▶ beacon → levelDone → intermission …
                               over(summary)
```

## Reconnection

Clients store a random token in `localStorage`. On reconnect the server finds the session by token and
re-attaches the socket to the same player in the same room (60 s grace), then sends the full lobby, run,
intermission and level state, so the client rebuilds the identical level and resumes.

## Adding content

1. Add or update the entry in `packages/shared/src/content/*.ts` (with sources and status).
2. Implement behaviour (server AI in `server/src/sim/enemies.ts`, visuals in `client/src/game/enemyView.ts`;
   upgrade/curse effects where they act — client movement, server rules or level generation).
3. `npm run docs:content` and commit the regenerated `docs/CONTENT.md` (CI fails if it's stale).

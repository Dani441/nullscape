# NULLSCAPE — web

A browser-based, real-time multiplayer recreation of the gameplay of the Roblox roguelite platformer
**Nullscape [DELUSIONAL DESCENSION]**: collect every gift across procedurally generated floating
platforms, survive an ever-growing roster of enemies and curses, then grab Golden Gifts while the level
collapses and escape through the beacon — together with friends on PC or phone.

> Fan-made, non-commercial. Mechanics are recreated from public community documentation; every model,
> texture, sound and piece of music is original and generated in code. Not affiliated with the Nullscape
> team or Roblox.

## Features

- **Real online multiplayer** — server-authoritative rooms (up to 8 players), private lobbies with
  5-letter codes and invite links, public lobbies & quick play, host controls, ready states,
  reconnection, spectating, cross-play between desktop and touch devices.
- **Deterministic procedural levels** — the server sends a seed, every client builds the identical level;
  reachability of every gift, altar and the beacon is guaranteed and tested.
- **Original game systems** — the full level loop (gifts → collapse → Golden Gifts → beacon),
  intermissions (enemy / curse / greater curse / shop / chaos votes with rerolls), Casual/Standard/Extreme,
  progression events (Tripmines, ice, grind rails, highrise, enemy growth), revivals and shields.
- **Content** — 18 enemies with individual AI, 7 classes with their abilities, 30 upgrades,
  34 curses and greater curses, 10 altars (more documented and planned). See **[docs/CONTENT.md](docs/CONTENT.md)** for the full list
  with sources and status.
- **Controls** — original defaults (WASD, Space, Shift, E, R) with rebinding; automatic touch layout
  (joystick, camera drag, JUMP/ABILITY/ALT/RUN/USE) based on input capability, with a manual override.
- **Presentation** — neon-edged void worlds with 8 themes, shadows, particles, procedural music/SFX with
  separate music, SFX and ambient volumes, low/medium/high graphics.

## Quick start

```bash
npm install
npm run dev          # server on :8080, client on http://localhost:5173 (proxied)
```

Open two browser windows, create a private lobby in one and join with the code in the other.

Production build:

```bash
npm run build
npm start            # serves the client and the game on http://localhost:8080
```

Debug helpers (development only): start the server with `DEBUG_COMMANDS=1`, open the client with `?debug`,
then in the console `__ns.net.send({t:'debug', cmd:'collectAll'})` (also `peace`, `gold`, `level`, `beacon`).

## Controls

| Action | Keyboard / mouse | Touch |
|---|---|---|
| Move | W A S D | Left joystick |
| Camera | Mouse (click to lock), or hold right button | Drag right half of screen |
| Jump | Space | JUMP |
| Sprint | Shift (inverted when auto-sprint is on) | RUN toggle |
| Ability | E | ABILITY (label shows the class move) |
| Alt ability | R | ALT |
| Use altar | F | USE |
| Spectate next | Q / Space | JUMP |
| Pause | Esc | ☰ |

All keys can be rebound in **Settings**.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Server (tsx watch) + Vite dev client |
| `npm run build` | Build client (Vite) and server bundle (esbuild) |
| `npm start` | Run the production server |
| `npm run typecheck` | TypeScript across all packages |
| `npm test` | Vitest unit tests |
| `npm run docs:content` | Regenerate `docs/CONTENT.md` from the content database |
| `node scripts/smoke.mjs ws://host/ws` | Two-client multiplayer smoke test against a running server |

## Environment variables

See [`.env.example`](.env.example). Nothing is required for local play; `DATABASE_URL` enables
persistent profiles and leaderboards.

## Deployment

Free hosting on Render with GitHub Actions CI/CD — every push to `main` is typechecked, tested, built,
smoke-tested, deployed and verified. Setup steps and the free-tier trade-offs (sleep after 15 minutes
idle, cold start) are in **[docs/HOSTING.md](docs/HOSTING.md)**.

## Documentation

- [docs/RESEARCH.md](docs/RESEARCH.md) — game design document from research of the original
- [docs/CONTENT.md](docs/CONTENT.md) — generated content reference database (every enemy, upgrade, curse, altar, class)
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — stack, authority model, protocol, how to add content
- [docs/HOSTING.md](docs/HOSTING.md) — free hosting evaluation and setup
- [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md) — what's verified, what's missing, known bugs

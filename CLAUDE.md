# Agent guide for this repository

Browser multiplayer recreation of Roblox Nullscape. Read `docs/ARCHITECTURE.md` first.

## Rules
- Faithfulness first: mechanics must follow `docs/RESEARCH.md` and the content database in
  `packages/shared/src/content/`. Don't invent mechanics and present them as original; if a value is
  undocumented, tune it and say so in the entry's `notes`.
- Every content entry carries `sources` and an honest `status` (implemented / partial / planned / removed).
  After changing content run `npm run docs:content` and commit `docs/CONTENT.md` (CI fails if stale).
- Never copy proprietary assets or verbatim wiki text. Visuals and audio are procedural and original.
- The server is authoritative for anything shared (gifts, gold, altars, enemies, deaths, votes).
  Client-only logic is limited to local movement and presentation.
- `packages/shared` must stay deterministic: no `Math.random`, no `Date` — use `Rng` / `deriveSeed`.
- Bump `PROTOCOL_VERSION` in `shared/src/protocol.ts` on breaking message changes.
- Never commit secrets; configuration goes through env vars (`.env.example`).

## Before pushing
`npm run check` (typecheck + tests), `npm run build`, and if you touched networking,
start the server and run `node scripts/smoke.mjs`. Update `docs/KNOWN_ISSUES.md`.

# Free hosting

Researched 30 November 2026. Free tiers change often — check the linked pages before relying on them.

## Recommendation

**Render free web service (game server + client) + Neon free PostgreSQL (optional).**
GitHub Actions runs the checks and then triggers the Render deploy.

| | Render Free web service | Koyeb Free instance | Oracle Cloud Always Free (Ampere A1) |
|---|---|---|---|
| Always on | ❌ sleeps after **15 min** with no HTTP request *or* WebSocket message; ~1 min cold start | ❌ scales to zero after **1 h** without traffic; 1–5 s wake | ✅ a real VM that never sleeps |
| WebSockets | ✅ | ✅ | ✅ (you run everything) |
| Resources | 512 MB RAM, shared CPU, 750 instance-hours/month | 512 MB RAM, 0.1 vCPU, one free instance per org | Docs say 4 OCPU / 24 GB; a June 2026 report says Oracle cut this to 2 OCPU / 12 GB — check the console |
| Card required | No | No | **Yes** (identity check; not charged unless you upgrade) |
| Accidental charges | None on Free plan | None on free instance | Possible only if you upgrade to Pay-As-You-Go |
| Setup effort | Very low (Blueprint in repo) | Low | High (Linux admin, TLS, firewall, updates); capacity errors common |
| Deploy from GitHub | ✅ | ✅ | Manual / self-built |

Why Render: it's the only zero-card, zero-admin option that runs this exact Node server, and you already
use it for your other projects. Koyeb's free instance is smaller (0.1 vCPU) and the platform moved most
hosting behind paid plans in 2026. Oracle is the closest to "always online for free", but needs a card
and server administration — a good upgrade path later.

### Limitations you should know before deploying (Render free)

- **Sleep:** with nobody connected for 15 minutes the server sleeps; the first visitor waits ~1 minute
  while it wakes (the page shows "connecting…" and retries automatically). While anyone is playing, the
  20 Hz game traffic keeps it awake.
- **Restarts end runs:** deploys and restarts drop in-progress runs (players reconnect to the menu).
- **One region** (Frankfurt — the closest free Render region to the Gulf). Expect roughly 80–120 ms ping
  from Qatar; further away for players elsewhere.
- **Capacity:** one small instance. Comfortable for several concurrent lobbies of up to 8 players; not
  for hundreds.
- **750 free hours/month** per workspace — enough for one always-busy service; spread across several of
  your free services, sleeping ones don't count.
- **Render's own free Postgres expires after 30 days**, so use Neon for persistence instead.

## Database: Neon (optional)

Neon Free is permanent, needs no card, gives 1 GB storage and 100 CU-hours/month per project and
scales to zero after 5 minutes (wakes in a few hundred ms). Without `DATABASE_URL` the game works but
profiles/leaderboards reset whenever the server restarts.

## One-time setup

1. **Render** → New → **Blueprint** → pick `Dani441/nullscape`. Render reads `render.yaml` and creates the
   `nullscape` web service on the Free plan. (Or New → Web Service with build `npm ci && npm run build`,
   start `npm start`, health check `/health`, auto-deploy **off**.)
2. Render service → **Settings → Deploy Hook** → copy the URL.
3. GitHub repo → **Settings → Secrets and variables → Actions**:
   - Secret `RENDER_DEPLOY_HOOK_URL` = the deploy hook URL.
   - Variable `PUBLIC_URL` = your service URL, e.g. `https://nullscape.onrender.com` (no trailing slash).
4. *(Optional)* **Neon** → create a project → copy the connection string → Render service →
   **Environment** → add `DATABASE_URL`. Tables are created automatically on boot.
5. Push to `main`. GitHub Actions: typecheck → tests → content-doc check → build → multiplayer smoke test
   → trigger Render deploy → poll `/health` until the new commit is live (fails with an error if it isn't
   live within 15 minutes).

No paid plan is needed or activated by any of this.

## Static-only client (alternative)

The client can be hosted on GitHub Pages and pointed at the server by building with
`VITE_SERVER_URL=https://<your-server>`. Not needed when the server serves the client itself.

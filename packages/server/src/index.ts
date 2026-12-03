/**
 * Nullscape game server: serves the built client, a tiny JSON API and the
 * WebSocket endpoint (/ws). One process hosts many rooms; each room ticks at
 * NET.tickRate. Designed to fit a 512 MB free-tier instance.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomInt } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import { NET } from '@shared/constants';
import { CLASS_BY_ID } from '@shared/content/classes';
import { PROTOCOL_VERSION, type ClientMsg, type Profile, type ServerMsg } from '@shared/protocol';
import type { Difficulty } from '@shared/content/types';
import { Player, Room, now, sanitizeName, validClass, MAX_PLAYERS } from './room';
import { createStore, type Store } from './persistence';

const PORT = Number(process.env.PORT ?? 8080);
const here = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIR = process.env.CLIENT_DIR ?? [path.resolve(here, '../../client/dist'), path.resolve(here, '../client')].find((d) => fs.existsSync(path.join(d, 'index.html'))) ?? '';
declare const __BUILD__: { sha: string; subject: string; builtAt: string } | undefined;
const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : { sha: process.env.RENDER_GIT_COMMIT?.slice(0, 7) ?? 'dev', subject: 'development', builtAt: '' };
const VERSION = BUILD.sha;

const rooms = new Map<string, Room>();
const sessions = new Map<string, { player: Player; room: Room | null }>(); // `${token}:${tab}` -> session
const profiles = new Map<string, Profile>();
/** Recent client diagnostics (no names/tokens), newest last. */
const diags: { at: string; player: string; room: string; d: unknown }[] = [];
let store: Store;

function code(): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c = '';
  do { c = Array.from({ length: 5 }, () => A[randomInt(0, A.length)]).join(''); } while (rooms.has(c));
  return c;
}

async function profileFor(token: string): Promise<Profile> {
  let p = profiles.get(token);
  if (!p) { p = await store.getProfile(token); profiles.set(token, p); }
  return p;
}
async function saveProfile(token: string) { const p = profiles.get(token); if (p) await store.saveProfile(token, p).catch((e) => console.error('[store]', e)); }

function makeRoom(isPrivate: boolean, difficulty: Difficulty): Room {
  const room = new Room(code(), isPrivate, difficulty, {
    onEmpty: (r) => { rooms.delete(r.code); },
    onProfileReward: (token, rw) => {
      void profileFor(token).then((p) => {
        p.tripcoins = Math.round((p.tripcoins + rw.tripcoins) * 100) / 100;
        p.xp += rw.xp; p.stats.gifts += rw.gifts; p.stats.deaths += rw.deaths;
        if (rw.levelDone === 'standard') p.stats.levelsStandard++;
        if (rw.levelDone === 'extreme') p.stats.levelsExtreme++;
        if (rw.runEnded) { p.stats.runs++; p.stats.bestLevel = Math.max(p.stats.bestLevel, rw.runEnded); }
        if (p.stats.levelsStandard >= 25 && !p.unlocked.includes('wanted')) { p.unlocked.push('wanted'); p.achievements.push('Unlocked Wanted'); }
        if (p.stats.levelsExtreme >= 25 && !p.unlocked.includes('prisoner')) { p.unlocked.push('prisoner'); p.achievements.push('Unlocked Prisoner'); }
        for (const s of sessions.values()) if (s.player.token === token) send(s.player.ws, { t: 'profile', profile: p });
        void saveProfile(token);
      });
    },
    onRunOver: (summary, names) => { void store.recordRun(summary, names).catch((e) => console.error('[store]', e)); },
  });
  rooms.set(room.code, room);
  return room;
}

function send(ws: WebSocket | null, m: ServerMsg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }

// ------------------------------------------------------------------ HTTP
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, version: VERSION, subject: BUILD.subject, builtAt: BUILD.builtAt, rooms: rooms.size, players: sessions.size, store: store?.kind })); return; }
  if (url.pathname === '/api/diag') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ version: VERSION, now: new Date().toISOString(), entries: diags.slice(-25).reverse() }, null, 1)); return;
  }
  if (url.pathname === '/api/lobbies') {
    const list = [...rooms.values()].filter((r) => !r.isPrivate && r.isJoinable()).map((r) => ({ code: r.code, players: r.players.size, max: MAX_PLAYERS, phase: r.phase, level: r.run?.level ?? 0, difficulty: r.difficulty }));
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(list)); return;
  }
  if (url.pathname === '/api/leaderboard') {
    const diff = url.searchParams.get('difficulty') ?? 'standard';
    const rows = await store.leaderboard(diff, 20).catch(() => []);
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(rows)); return;
  }
  if (!CLIENT_DIR) { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('Nullscape server running. Client not built — run `npm run build`.'); return; }
  let file = path.join(CLIENT_DIR, path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(CLIENT_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(CLIENT_DIR, 'index.html');
  const ext = path.extname(file);
  res.writeHead(200, { 'content-type': MIME[ext] ?? 'application/octet-stream', 'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable' });
  fs.createReadStream(file).pipe(res);
});

// ------------------------------------------------------------------ WebSocket
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

wss.on('connection', (ws) => {
  let session: { player: Player; room: Room | null } | null = null;
  let token = '';
  let skey = '';
  let msgCount = 0; let windowStart = Date.now();
  let lastDiag = 0;
  (ws as WebSocket & { isAlive?: boolean }).isAlive = true;
  ws.on('pong', () => { (ws as WebSocket & { isAlive?: boolean }).isAlive = true; });

  ws.on('message', async (raw) => {
    // Basic flood protection.
    if (Date.now() - windowStart > 1000) { windowStart = Date.now(); msgCount = 0; }
    if (++msgCount > 120) return;
    let m: ClientMsg;
    try { m = JSON.parse(String(raw)); } catch { return; }
    if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;

    if (m.t === 'ping') { send(ws, { t: 'pong', at: m.at, serverTime: now() }); return; }

    if (m.t === 'hello') {
      if (m.v !== PROTOCOL_VERSION) { send(ws, { t: 'error', message: 'Game updated — please refresh the page.' }); return; }
      token = typeof m.token === 'string' && m.token.length >= 16 && m.token.length <= 64 ? m.token : Room.newToken();
      const profile = await profileFor(token);
      const tab = typeof m.tab === 'string' && /^[a-z0-9]{6,40}$/i.test(m.tab) ? m.tab : `t${randomInt(1e9)}`;
      skey = `${token}:${tab}`;
      const existing = sessions.get(skey);
      if (existing) {
        // Reconnection (or a second tab: the old socket is replaced).
        if (existing.player.ws && existing.player.ws !== ws) try { existing.player.ws.close(4000, 'replaced'); } catch { /* ignore */ }
        session = existing;
        session.player.lastSeq = -1; // a reloaded tab restarts its state sequence
        session.player.lastStateAt = 0;
        session.player.name = sanitizeName(m.name);
        session.player.device = m.device === 'touch' ? 'touch' : 'desktop';
        send(ws, { t: 'welcome', id: session.player.id, token, serverTime: now() });
        send(ws, { t: 'profile', profile });
        if (session.room && session.room.players.has(session.player.id)) session.room.reconnect(session.player, ws);
        else { session.player.ws = ws; session.player.connected = true; session.room = null; }
        return;
      }
      const cls = validClass(m.cls);
      const player = new Player(`p${randomInt(1e6, 1e7)}`, token, sanitizeName(m.name), profile.unlocked.includes(cls) ? cls : 'charger', 0);
      player.ws = ws; player.device = m.device === 'touch' ? 'touch' : 'desktop';
      session = { player, room: null };
      sessions.set(skey, session);
      send(ws, { t: 'welcome', id: player.id, token, serverTime: now() });
      send(ws, { t: 'profile', profile });
      return;
    }
    if (m.t === 'diag') {
      if (Date.now() - lastDiag < 1000) return;
      lastDiag = Date.now();
      const raw = JSON.stringify(m.d ?? {});
      if (raw.length > 4000) return;
      diags.push({ at: new Date().toISOString(), player: session?.player.id ?? 'anon', room: session?.room?.code ?? '', d: JSON.parse(raw) });
      if (diags.length > 200) diags.splice(0, diags.length - 200);
      return;
    }
    if (!session) return;
    const { player } = session;

    switch (m.t) {
      case 'create': {
        leave(session);
        const diff: Difficulty = ['casual', 'standard', 'extreme'].includes(m.difficulty) ? m.difficulty : 'standard';
        const room = makeRoom(!!m.isPrivate, diff);
        session.room = room; room.addPlayer(player);
        return;
      }
      case 'join': {
        const room = rooms.get(String(m.code ?? '').toUpperCase().trim());
        if (!room) { send(ws, { t: 'error', message: 'No lobby with that code.' }); return; }
        if (!room.isJoinable()) { send(ws, { t: 'error', message: 'That lobby is full.' }); return; }
        leave(session);
        session.room = room; room.addPlayer(player);
        return;
      }
      case 'quickplay': {
        leave(session);
        const room = [...rooms.values()].find((r) => !r.isPrivate && r.isJoinable() && r.phase === 'lobby') ?? makeRoom(false, 'standard');
        session.room = room; room.addPlayer(player);
        return;
      }
      case 'leave': leave(session); send(ws, { t: 'left' }); return;
      case 'buyClass': {
        const profile = await profileFor(token);
        const def = CLASS_BY_ID[m.cls];
        if (!def || profile.unlocked.includes(m.cls) || def.unlock.kind !== 'tripcoins') return;
        if (profile.tripcoins < def.unlock.cost) { send(ws, { t: 'toast', text: 'Not enough Tripcoins', tone: 'bad' }); return; }
        profile.tripcoins -= def.unlock.cost; profile.unlocked.push(m.cls);
        send(ws, { t: 'profile', profile }); void saveProfile(token);
        return;
      }
      case 'class': {
        const profile = await profileFor(token);
        if (!profile.unlocked.includes(m.cls)) { send(ws, { t: 'toast', text: 'Class locked', tone: 'bad' }); return; }
        player.cls = m.cls;
        break;
      }
      default: break;
    }
    session.room?.handle(player, m);
  });

  ws.on('close', () => {
    if (!session) return;
    if (session.player.ws !== ws) return; // replaced by a newer socket
    if (session.room) session.room.disconnect(session.player);
    else sessions.delete(skey);
  });
});

function leave(s: { player: Player; room: Room | null }) {
  if (s.room) { s.room.remove(s.player); s.room = null; }
  s.player.ready = false;
}

// Keep-alive pings (also keeps free-tier hosts from idling while players are connected).
setInterval(() => {
  for (const ws of wss.clients) {
    const w = ws as WebSocket & { isAlive?: boolean };
    if (w.isAlive === false) { ws.terminate(); continue; }
    w.isAlive = false; ws.ping();
  }
  // Drop sessions with no room that have been disconnected.
  for (const [key, s] of sessions) if (!s.room && (!s.player.ws || s.player.ws.readyState > 1)) sessions.delete(key);
  for (const [, s] of sessions) if (s.room && !s.room.players.has(s.player.id)) s.room = null;
}, 15000);

// Simulation loop.
let last = now();
setInterval(() => {
  const t = now();
  const dt = Math.min(0.1, t - last); last = t;
  for (const r of rooms.values()) {
    try { r.tick(dt); } catch (err) { console.error(`[room ${r.code}] tick error`, err); }
  }
}, 1000 / NET.tickRate);

createStore().then((s) => {
  store = s;
  server.listen(PORT, () => console.log(`[nullscape] ${VERSION} listening on :${PORT} (store: ${s.kind}, client: ${CLIENT_DIR || 'none'})`));
});

process.on('SIGTERM', () => { for (const ws of wss.clients) ws.close(1012, 'server restarting'); server.close(); process.exit(0); });

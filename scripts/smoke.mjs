// End-to-end smoke test against a running server: two clients join the same
// lobby by code, start a run, vote, and must receive the same level seed.
import WebSocket from 'ws';

const url = process.argv[2] ?? 'ws://localhost:8080/ws';
const fail = (m) => { console.error('SMOKE FAIL:', m); process.exit(1); };
setTimeout(() => fail('timeout'), 20000);

function client(name) {
  const ws = new WebSocket(url);
  const inbox = [];
  const waiters = [];
  ws.on('message', (raw) => {
    const m = JSON.parse(String(raw));
    inbox.push(m);
    for (const w of [...waiters]) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.res(m); }
  });
  const send = (m) => ws.send(JSON.stringify(m));
  const wait = (pred) => new Promise((res) => { const hit = inbox.find(pred); if (hit) return res(hit); waiters.push({ pred, res }); });
  const open = new Promise((r) => ws.on('open', r));
  return { ws, send, wait, open, name };
}

const a = client('A'), b = client('B');
await Promise.all([a.open, b.open]);
// Same saved profile token, different tabs (= two tabs of one browser): must be two separate players.
const token = 'smoke-shared-token-0000';
a.send({ t: 'hello', v: 2, name: 'SmokeA', token, tab: 'tabaaaaaa', cls: 'charger', device: 'desktop' });
b.send({ t: 'hello', v: 2, name: 'SmokeB', token, tab: 'tabbbbbbb', cls: 'diver', device: 'touch' });
const wa = await a.wait((m) => m.t === 'welcome'); const wb = await b.wait((m) => m.t === 'welcome');
if (wa.id === wb.id) fail('two tabs were merged into one player');
await new Promise((r) => setTimeout(r, 300));
if (a.ws.readyState !== 1 || b.ws.readyState !== 1) fail('a tab was kicked by the other');
a.send({ t: 'create', isPrivate: true, difficulty: 'standard' });
const lobby = await a.wait((m) => m.t === 'lobby');
b.send({ t: 'join', code: lobby.lobby.code });
await b.wait((m) => m.t === 'lobby' && m.lobby.players.length === 2);
a.send({ t: 'start' });
await a.wait((m) => m.t === 'intermission' && m.info);
a.send({ t: 'vote', option: 0 }); b.send({ t: 'vote', option: 0 });
const la = await a.wait((m) => m.t === 'level');
const lb = await b.wait((m) => m.t === 'level');
if (la.params.seed !== lb.params.seed) fail('seed mismatch');
const snap = await b.wait((m) => m.t === 'snap');
if (!snap.players.length) fail('no players in snapshot');
// Movement state from B must reach A.
b.send({ t: 'state', seq: 1, p: [lb.params ? 1 : 1, 1, 3], v: [0, 0, 0], yaw: 0, anim: 'run', grounded: true, moving: true, ability: false });
await new Promise((r) => setTimeout(r, 200));
b.send({ t: 'state', seq: 2, p: [1.5, 1, 3], v: [0, 0, 0], yaw: 0, anim: 'run', grounded: true, moving: true, ability: false });
const seen = await a.wait((m) => m.t === 'snap' && m.players.some((p) => p.id === wb.id && Math.abs(p.p[0] - 1.5) < 0.01));
if (!seen) fail('movement not synced');
console.log(`SMOKE OK — lobby ${lobby.lobby.code}, seed ${la.params.seed}, enemies ${snap.enemies.length}`);
a.ws.close(); b.ws.close();
process.exit(0);

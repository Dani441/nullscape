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
a.send({ t: 'hello', v: 1, name: 'SmokeA', cls: 'charger', device: 'desktop' });
b.send({ t: 'hello', v: 1, name: 'SmokeB', cls: 'diver', device: 'touch' });
await a.wait((m) => m.t === 'welcome'); await b.wait((m) => m.t === 'welcome');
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
console.log(`SMOKE OK — lobby ${lobby.lobby.code}, seed ${la.params.seed}, enemies ${snap.enemies.length}`);
a.ws.close(); b.ws.close();
process.exit(0);

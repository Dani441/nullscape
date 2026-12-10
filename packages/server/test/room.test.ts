import { describe, expect, it, vi } from 'vitest';
import type { ServerMsg } from '@shared/protocol';
import { Player, Room } from '../src/room';
import { GIFT } from '@shared/constants';

class FakeWs {
  readyState = 1;
  sent: ServerMsg[] = [];
  send(s: string) { this.sent.push(JSON.parse(s)); }
  close() { this.readyState = 3; }
  last<T extends ServerMsg['t']>(t: T) { return [...this.sent].reverse().find((m) => m.t === t) as Extract<ServerMsg, { t: T }> | undefined; }
}

function setup(n = 2) {
  const hooks = { onEmpty: vi.fn(), onProfileReward: vi.fn(), onRunOver: vi.fn() };
  const room = new Room('ABCDE', true, 'standard', hooks);
  const players = Array.from({ length: n }, (_, i) => {
    const p = new Player(`p${i}`, `token-${i}-xxxxxxxxxxxxxxxx`, `P${i}`, 'charger', 0);
    const ws = new FakeWs();
    p.ws = ws as unknown as Player['ws'];
    room.addPlayer(p);
    return { p, ws };
  });
  return { room, players, hooks };
}

function voteAll(room: Room, players: { p: Player }[]) {
  for (const { p } of players) room.handle(p, { t: 'vote', option: 0 });
}

describe('Room', () => {
  it('runs lobby → enemy selection → level with synchronized seed', () => {
    const { room, players } = setup(2);
    expect(room.hostId).toBe('p0');
    room.handle(players[1]!.p, { t: 'start' }); // non-host cannot start
    expect(room.phase).toBe('lobby');
    room.handle(players[0]!.p, { t: 'start' });
    expect(room.phase).toBe('intermission');
    const inter = players[0]!.ws.last('intermission')!;
    expect(inter.info?.kind).toBe('enemy');
    expect(inter.info?.options.length).toBe(3);
    voteAll(room, players);
    expect(room.phase).toBe('playing');
    const a = players[0]!.ws.last('level')!; const b = players[1]!.ws.last('level')!;
    expect(a.params.seed).toBe(b.params.seed);
    expect(Object.values(room.run!.enemies).reduce((x, y) => x + (y ?? 0), 0)).toBe(1);
    room.dispose();
  });

  it('collecting every gift starts the collapse; beacon completes the level', () => {
    const { room, players } = setup(1);
    room.handle(players[0]!.p, { t: 'start' });
    voteAll(room, players);
    const L = room.lvl!;
    L.startAt = 0; // skip countdown
    L.enemies = []; // isolate economy from AI
    const p = players[0]!.p;
    for (const g of L.layout.gifts) { p.pos = [g.x, g.y - 0.5, g.z]; room.handle(p, { t: 'collect', id: g.id }); }
    // Duplicate collection is ignored.
    room.handle(p, { t: 'collect', id: 0 });
    expect(L.collected.size).toBe(L.layout.gifts.length);
    expect(room.phase).toBe('collapse');
    expect(L.beaconOpen).toBe(true);
    // Golden gifts.
    const g0 = L.layout.gifts[0]!;
    p.pos = [g0.x, g0.y - 0.5, g0.z];
    room.handle(p, { t: 'gold', id: g0.id });
    room.handle(p, { t: 'gold', id: g0.id });
    expect(room.run!.gold).toBe(GIFT.goldValue); // one Golden Gift, counted once
    // Too far away is rejected.
    p.pos = [999, 0, 999];
    room.handle(p, { t: 'gold', id: L.layout.gifts[1]!.id });
    expect(room.run!.gold).toBe(GIFT.goldValue);
    // Enter the beacon.
    const b = L.layout.beacon; p.pos = [b.x, b.y + 0.5, b.z];
    room.handle(p, { t: 'beacon' });
    expect(p.inBeacon).toBe(true);
    room.tick(0.05);
    expect(room.phase).toBe('between');
    expect(room.run!.level).toBe(2);
    expect(players[0]!.ws.last('levelDone')?.tripcoins).toBeGreaterThan(0);
    room.dispose();
  });

  it('shields absorb a lethal hit and the run ends when everyone dies', () => {
    const { room, players, hooks } = setup(1);
    room.handle(players[0]!.p, { t: 'start' });
    voteAll(room, players);
    room.lvl!.startAt = 0;
    const p = players[0]!.p;
    p.shields = 1;
    room.kill(p, 'mart');
    expect(p.alive).toBe(true);
    expect(p.shields).toBe(0);
    p.invulnUntil = 0;
    room.kill(p, 'mart');
    expect(p.alive).toBe(false);
    room.tick(0.05);
    expect(room.phase).toBe('over');
    expect(hooks.onRunOver).toHaveBeenCalled();
    room.dispose();
  });

  it('altars cannot be activated twice even by simultaneous players', () => {
    const { room, players } = setup(2);
    room.handle(players[0]!.p, { t: 'start' });
    const r = room.run!;
    r.level = 12; r.gold = 10000;
    (room as unknown as { inter: null }).inter = null;
    (room as unknown as { startLevel(): void }).startLevel();
    const L = room.lvl!; L.startAt = 0; L.enemies = [];
    const altar = L.layout.altars.find((a) => a.altar !== 'echo' && a.altar !== 'purification' && a.altar !== 'purgatory');
    expect(L.layout.altars.length).toBeGreaterThan(0);
    if (!altar) return;
    for (const { p } of players) p.pos = [altar.x, altar.y, altar.z];
    room.handle(players[0]!.p, { t: 'altar', id: altar.id });
    room.handle(players[1]!.p, { t: 'altar', id: altar.id });
    const used = players[0]!.ws.sent.filter((m) => m.t === 'altarUsed');
    expect(used.length).toBe(1);
    room.dispose();
  });

  it('Operator kills a moving player and spares a still one', () => {
    const { room, players } = setup(2);
    room.handle(players[0]!.p, { t: 'start' });
    room.run!.enemies = { operator: 1 };
    (room as unknown as { inter: null }).inter = null;
    (room as unknown as { startLevel(): void }).startLevel();
    const L = room.lvl!; L.startAt = 0;
    for (const e of L.enemies) e.timer = 0; // appear immediately
    const [a, b] = [players[0]!.p, players[1]!.p];
    a.moving = true; b.moving = false;
    for (let i = 0; i < 100; i++) room.tick(0.05);
    expect(a.alive).toBe(false);
    expect(b.alive).toBe(true);
    room.dispose();
  });

  it('rejects impossible movement (teleport)', () => {
    const { room, players } = setup(1);
    room.handle(players[0]!.p, { t: 'start' });
    voteAll(room, players);
    const p = players[0]!.p;
    room.handle(p, { t: 'state', p: [0, 1, 0], v: [0, 0, 0], yaw: 0, anim: 'idle', grounded: true, moving: false, ability: false, seq: 1 });
    room.handle(p, { t: 'state', p: [500, 1, 500], v: [0, 0, 0], yaw: 0, anim: 'idle', grounded: true, moving: false, ability: false, seq: 2 });
    expect(p.pos[0]).toBe(0);
    expect(players[0]!.ws.last('fx')?.kind).toBe('correct');
    room.dispose();
  });
});

const enter = (e: object, s: string, t: number) => (e as { enter(s: string, t: number): void }).enter(s, t);

describe('Seamines, Hollow Tiles, Tantrum, Ouroboros, Joined Symphony', () => {
  function playing(level: number, curses: string[] = []) {
    const { room, players } = setup(2);
    room.handle(players[0]!.p, { t: 'start' });
    voteAll(room, players);
    room.run!.level = level; room.run!.curses.push(...curses);
    // Rebuild the level at the requested level with the curses applied.
    (room as unknown as { startLevel(): void }).startLevel();
    const L = room.lvl!;
    L.startAt = 0; L.enemies = [];
    for (const { p } of players) { p.alive = true; p.connected = true; p.history = []; p.pos = [0, 50, 0]; }
    return { room, players, L };
  }

  it('touching a Seamine arms it; it explodes after the fuse, killing inside and launching outside', () => {
    const { room, players, L } = playing(12);
    const m = L.layout.seamines[0]!;
    const [a, b] = [players[0]!, players[1]!];
    a.p.pos = [m.x, m.y + m.r - 0.6, m.z]; // standing on top
    b.p.pos = [m.x + 5.5, m.y - 0.9, m.z]; // in the knockback ring
    room.tick(0.05);
    expect(L.seaminesGone.has(m.id)).toBe(true);
    expect(a.ws.sent.some((x) => x.t === 'fx' && x.kind === 'seamineArm')).toBe(true);
    for (let i = 0; i < 30; i++) room.tick(0.05);
    expect(a.p.alive).toBe(false);
    expect(b.p.alive).toBe(true);
    expect(b.ws.sent.some((x) => x.t === 'fx' && x.kind === 'launch' && (x.data as { id: string }).id === b.p.id)).toBe(true);
    // Never re-arms.
    a.p.alive = true; a.p.pos = [m.x, m.y, m.z]; room.tick(0.05);
    expect(L.enemies.filter((e) => e.snap().type === 'seamine').length).toBe(0);
    room.dispose();
  });

  it('Hollow Tiles: an ICBM blast breaks the tile under it, which regenerates', () => {
    const { room, L } = playing(16, ['hollow_tiles']);
    const tile = L.layout.tiles[3]!;
    const box = L.layout.boxes[tile.boxes[0]!]!; // blast centred on one of the tile's boxes
    (room as unknown as { damageTiles(x: number, z: number, r: number): void }).damageTiles(box.x, box.z, 4.5);
    expect(L.broken.has(tile.id)).toBe(true);
    const solid = (room as unknown as { solidBoxes(): { tile: number }[] }).solidBoxes();
    expect(solid.some((b) => b.tile === tile.id)).toBe(false);
    expect(L.broken.has(0)).toBe(false); // spawn never breaks
    L.broken.set(tile.id, 0); room.tick(0.05);
    expect(L.broken.has(tile.id)).toBe(false);
    room.dispose();
  });

  it('Tantrum enrages a far-away Baby, and the collapse enrages it permanently', async () => {
    const { Baby } = await import('../src/sim/enemies');
    const { room, players, L } = playing(16, ['tantrum']);
    for (const { p } of players) p.pos = [0, 2, 0];
    const baby = new Baby(false); baby.pos = [60, 2, 0]; L.enemies.push(baby);
    for (let i = 0; i < 70; i++) room.tick(0.05);
    expect(baby.rage).toBe(1);
    (room as unknown as { startCollapse(): void }).startCollapse();
    room.tick(0.05);
    expect(baby.rage).toBe(2);
    room.dispose();
  });

  it('Ouroboros: touching the Hunk protects you from Husks; ignoring it enrages it', async () => {
    const { Hunk } = await import('../src/sim/enemies');
    const { room, players, L } = playing(12, ['ouroboros']);
    const p = players[0]!.p;
    const h = new Hunk(p.id, () => 0); L.enemies.push(h);
    for (let i = 0; i < 40; i++) p.history.push({ t: Date.now() / 1000 - 4 + i * 0.1, p: [i * 0.2, 2, 0] });
    p.pos = [8, 2, 0];
    enter(h, 'follow', 25); room.tick(0.05);
    p.pos = [h.pos[0], h.pos[1], h.pos[2]]; room.tick(0.05);
    expect(p.huskSafeUntil).toBeGreaterThan(Date.now() / 1000);
    expect(h.state).toBe('away');
    enter(h, 'follow', 0.01); p.pos = [30, 2, 0]; room.tick(0.05);
    expect(h.state).toBe('enraged');
    room.dispose();
  });

  it('Joined Symphony: a chained instrument is collected only by ringing its Bell', async () => {
    const { Bell, Cadence } = await import('../src/sim/enemies');
    const { room, players, L } = playing(21, ['joined_symphony']);
    const p = players[0]!.p;
    const bell = new Bell(); bell.pos = [5, 3, 5]; enter(bell, 'idle', 99);
    const cad = new Cadence(); cad.pos = [0, -50, 0];
    cad.instruments.push({ id: 1, p: [10, 2, 10], bell: bell.id });
    L.enemies.push(bell, cad);
    p.pos = [10, 1.5, 10];
    room.handle(p, { t: 'instrument', id: 1 }); // touching it does nothing
    expect(cad.instruments.length).toBe(1);
    room.tick(0.05);
    expect(bell.chainedTo).not.toBeNull();
    p.pos = [5, 2.2, 5]; room.tick(0.05); // ring the chained Bell
    expect(cad.instruments.length).toBe(0);
    expect(p.alive).toBe(true);
    room.dispose();
  });
});

describe('palettes', () => {
  it('use the Early palettes first, then change every 3 levels', () => {
    const { room, players } = setup(1);
    room.handle(players[0]!.p, { t: 'start' });
    voteAll(room, players);
    const seen: number[] = [];
    for (let lv = 1; lv <= 12; lv++) {
      room.run!.level = lv;
      (room as unknown as { startLevel(): void }).startLevel();
      seen.push(room.lvl!.params.palette!);
    }
    expect(seen.slice(0, 3)).toEqual([0, 0, 0]);
    expect(seen.slice(3, 6)).toEqual([1, 1, 1]);
    expect(seen[6]).toBe(seen[8]);
    expect(seen[6]).toBeGreaterThanOrEqual(3);
    room.dispose();
  });
});

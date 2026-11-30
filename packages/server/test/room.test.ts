import { describe, expect, it, vi } from 'vitest';
import type { ServerMsg } from '@shared/protocol';
import { Player, Room } from '../src/room';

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
    expect(room.run!.gold).toBe(5);
    // Too far away is rejected.
    p.pos = [999, 0, 999];
    room.handle(p, { t: 'gold', id: L.layout.gifts[1]!.id });
    expect(room.run!.gold).toBe(5);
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

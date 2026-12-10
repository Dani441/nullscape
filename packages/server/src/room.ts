/**
 * A Room is one lobby + run. It is the single authority for: lobby state,
 * intermission votes/shop, level seeds, gift and golden-gift ownership, altar
 * activations, enemy simulation, deaths, revivals and progression.
 *
 * Player movement is simulated on each client (with Rapier) for responsiveness,
 * streamed here at 20 Hz and sanity-checked (speed/teleport limits). Everything
 * that changes shared state goes through this class.
 */
import type { WebSocket } from 'ws';
import { randomBytes, randomInt } from 'node:crypto';
import type { AltarId } from '@shared/content/altars';
import { ALTAR_BY_ID } from '@shared/content/altars';
import { CURSES, CURSE_BY_ID } from '@shared/content/curses';
import { ENEMIES } from '@shared/content/enemies';
import { CLASS_BY_ID } from '@shared/content/classes';
import { UPGRADE_BY_ID, upgradePrice } from '@shared/content/upgrades';
import type { ClassId, Difficulty, EnemyId } from '@shared/content/types';
import { GIFT, MOVE, NET, SEAMINE, TRIPMINE } from '@shared/constants';
import { generateLevel, generatePassage, type Box, type LevelLayout, type LevelParams } from '@shared/levelgen';
import { growthSteps } from '@shared/content/progression';
import type { Anim, ClientMsg, IntermissionInfo, LobbyInfo, PlayerPublic, RunInfo, RunSummary, ServerMsg, Vec3 } from '@shared/protocol';
import { Rng } from '@shared/rng';
import { curseOffers, enemyOffers, goldYield, intermissionsBefore, pickAltars, rerollsAt, shopOffers, type IntermissionKind } from '@shared/rules';
import { PALETTE_GROUPS, collapseDuration, collapseSpeed, groundBelow, isTileGone, overVoid } from '@shared/world';
import {
  ArmedSeamine, Baby, Bell, Cadence, Enemy, Flesh, Guardian, Hunk, Husk, ICBM, Implosion, Kolona, Mart, Operator, Scrapmaw, Sigil, Springer, Telefragger, Voidbreaker,
  mergeMarts, placeAt, resetRingState, spawnPosition,
} from './sim/enemies';
import type { SimCtx, SimPlayer } from './sim/types';
import { deathMessage } from './deathMessages';

export const MAX_PLAYERS = 8;
const COUNTDOWN = 3.5;
const COLORS = [0x7b5cff, 0xff6a3d, 0x2ec5ff, 0xff4fd8, 0x3dffb0, 0xffc86b, 0xe8e8e8, 0xd6a03c];

export const now = () => Date.now() / 1000;

export class Player implements SimPlayer {
  ws: WebSocket | null = null;
  connected = true;
  disconnectedAt = 0;
  ready = false;
  alive = true;
  inBeacon = false;
  shields = 0;
  voidShields = 0;
  pos: Vec3 = [0, 2, 0];
  vel: Vec3 = [0, 0, 0];
  yaw = 0;
  anim: Anim = 'idle';
  grounded = true;
  moving = false;
  ability = false;
  lastAbilityAt = -99;
  stillSince = 0;
  history: { t: number; p: Vec3 }[] = [];
  fleshedUntil = 0;
  invulnUntil = 0;
  huskSafeUntil = 0;
  panicUntil = 0;
  overVoidSince = 0;
  airborneSince = 0;
  lastStateAt = 0;
  lastSeq = -1;
  rejects = 0;
  statue: Vec3 | null = null;
  glider = false;
  hook: Vec3 | null = null;
  device: 'desktop' | 'touch' = 'desktop';
  levelGifts = 0;
  totalGifts = 0;
  deaths = 0;
  protectedBy = new Set<number>();
  constructor(public id: string, public token: string, public name: string, public cls: ClassId, public color: number) {}
  pub(): PlayerPublic {
    return { id: this.id, name: this.name, cls: this.cls, ready: this.ready, connected: this.connected, alive: this.alive, inBeacon: this.inBeacon, shields: this.shields, color: this.color, device: this.device };
  }
}

interface RunState {
  level: number;
  gold: number;
  enemies: Partial<Record<EnemyId, number>>;
  tempEnemies: Partial<Record<EnemyId, number>>;
  curses: string[];
  tempCurses: string[];
  tempCursesNext: string[];
  upgrades: string[];
  rerolls: { enemy: number; curse: number };
  wishes: number;
  cooldowns: Partial<Record<AltarId, number>>;
  greed: number;
  temporaryYield: number;
  chaosPending: boolean;
  giftsTotal: number;
  goldTotal: number;
  deaths: Record<string, number>;
  palette: { index: number; until: number };
}

interface LevelState {
  params: LevelParams;
  layout: LevelLayout;
  startAt: number;
  collected: Set<number>;
  goldTaken: Set<number>;
  collapse: { startAt: number; speed: number } | null;
  usedAltars: Set<number>;
  lastEcho: AltarId | null;
  passage: { seed: number; at: number; boxes: Box[]; giftIds: number[]; gifts: { id: number; x: number; y: number; z: number }[] }[];
  enemies: Enemy[];
  beaconOpen: boolean;
  someoneBeaconed: boolean;
  infected: Set<number>;
  destroyedMines: Set<number>;
  bubbles: { id: number; p: Vec3; until: number }[];
  heavyLock: { owner: number | null; until: number };
  enraged: boolean;
  sorrowT: number;
  implosionT: number;
  completedAt: number;
  goldenPaid: Set<number>;
  removedPads: Set<number>;
  /** Seamines that have been armed (and then exploded); they never respawn. */
  seaminesGone: Set<number>;
  /** Hollow Tiles: accumulated damage and temporarily broken tiles (tile → regenerates at). */
  tileDamage: Map<number, number>;
  broken: Map<number, number>;
  /** Mass Infection: when each tile got infected, and tiles turned into Heavy Flesh. */
  infectedAt: Map<number, number>;
  heavy: Set<number>;
}

export interface RoomHooks {
  onEmpty(room: Room): void;
  onProfileReward(token: string, reward: { tripcoins: number; xp: number; levelDone?: Difficulty; gifts: number; deaths: number; runEnded?: number }): void;
  onRunOver(summary: RunSummary, players: string[]): void;
}

export class Room {
  players = new Map<string, Player>();
  hostId = '';
  phase: LobbyInfo['phase'] = 'lobby';
  run: RunState | null = null;
  lvl: LevelState | null = null;
  inter: (IntermissionInfo & { queue: IntermissionKind[] }) | null = null;
  rng = new Rng(randomInt(0, 2 ** 31));
  private lastSnap = 0;
  private interTimer: NodeJS.Timeout | null = null;
  private betweenUntil = 0;

  constructor(public code: string, public isPrivate: boolean, public difficulty: Difficulty, private hooks: RoomHooks) {}

  // ------------------------------------------------------------ membership
  get connectedPlayers() { return [...this.players.values()].filter((p) => p.connected); }

  addPlayer(p: Player) {
    p.color = COLORS[[...this.players.values()].length % COLORS.length]!;
    this.players.set(p.id, p);
    if (!this.hostId || !this.players.get(this.hostId)?.connected) this.hostId = p.id;
    if (this.phase !== 'lobby') {
      // Late joiners spectate until the next level.
      p.alive = false;
    }
    this.sendFullState(p);
    this.broadcastLobby();
    this.toast(`${p.name} joined`);
  }

  reconnect(p: Player, ws: WebSocket) {
    p.ws = ws; p.connected = true; p.disconnectedAt = 0;
    this.sendFullState(p);
    this.broadcastLobby();
    this.toast(`${p.name} reconnected`);
  }

  disconnect(p: Player) {
    p.connected = false; p.ws = null; p.disconnectedAt = now();
    if (this.hostId === p.id) this.migrateHost();
    this.broadcastLobby();
    this.checkIntermissionComplete();
  }

  remove(p: Player) {
    this.players.delete(p.id);
    if (this.hostId === p.id) this.migrateHost();
    if (!this.players.size) { this.dispose(); this.hooks.onEmpty(this); return; }
    this.broadcastLobby();
    this.checkIntermissionComplete();
  }

  private migrateHost() {
    const next = this.connectedPlayers[0] ?? [...this.players.values()][0];
    this.hostId = next?.id ?? '';
  }

  dispose() { if (this.interTimer) clearTimeout(this.interTimer); }

  isJoinable() { return this.players.size < MAX_PLAYERS; }

  // ------------------------------------------------------------ messaging
  send(p: Player, m: ServerMsg) { if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(m)); }
  broadcast(m: ServerMsg, except?: string) {
    const s = JSON.stringify(m);
    for (const p of this.players.values()) if (p.id !== except && p.ws && p.ws.readyState === 1) p.ws.send(s);
  }
  toast(text: string, tone: 'info' | 'good' | 'bad' = 'info') { this.broadcast({ t: 'toast', text, tone }); }

  lobbyInfo(): LobbyInfo {
    return { code: this.code, hostId: this.hostId, isPrivate: this.isPrivate, difficulty: this.difficulty, phase: this.phase, level: this.run?.level ?? 0, players: [...this.players.values()].map((p) => p.pub()) };
  }
  broadcastLobby() { this.broadcast({ t: 'lobby', lobby: this.lobbyInfo() }); }

  runInfo(): RunInfo | null {
    const r = this.run; if (!r) return null;
    return { level: r.level, gold: Math.floor(r.gold), enemies: r.enemies, tempEnemies: r.tempEnemies, curses: r.curses, tempCurses: r.tempCurses, upgrades: r.upgrades, rerolls: r.rerolls, wishes: r.wishes, difficulty: this.difficulty, yield: this.yieldMult() };
  }
  broadcastRun() { const run = this.runInfo(); if (run) this.broadcast({ t: 'run', run }); }

  private levelMsg(): ServerMsg | null {
    const L = this.lvl; if (!L) return null;
    return {
      t: 'level', params: L.params, startAt: L.startAt, collected: [...L.collected], goldTaken: [...L.goldTaken], collapse: L.collapse,
      usedAltars: [...L.usedAltars], passage: L.passage.map((x) => ({ seed: x.seed, at: x.at })), golden: L.layout.tiles.filter((t) => t.golden).map((t) => t.id),
      seaminesGone: [...L.seaminesGone], broken: [...L.broken].map(([tile, until]) => ({ tile, until })),
    };
  }

  sendFullState(p: Player) {
    this.send(p, { t: 'lobby', lobby: this.lobbyInfo() });
    const run = this.runInfo(); if (run) this.send(p, { t: 'run', run });
    if (this.inter) this.send(p, { t: 'intermission', info: this.publicInter() });
    const lm = this.levelMsg(); if (lm && (this.phase === 'playing' || this.phase === 'collapse')) this.send(p, lm);
  }

  // ------------------------------------------------------------ message handling
  handle(p: Player, m: ClientMsg) {
    switch (m.t) {
      case 'ready': if (this.phase === 'lobby') { p.ready = m.ready; this.broadcastLobby(); } break;
      case 'class': if (this.phase === 'lobby' || this.phase === 'intermission') { p.cls = m.cls; this.broadcastLobby(); } break;
      case 'difficulty': if (this.phase === 'lobby' && p.id === this.hostId) { this.difficulty = m.difficulty; this.broadcastLobby(); } break;
      case 'start': if (this.phase === 'lobby' && p.id === this.hostId) this.startRun(); break;
      case 'state': this.onState(p, m); break;
      case 'collect': this.onCollect(p, m.id); break;
      case 'gold': this.onGold(p, m.id); break;
      case 'altar': this.onAltar(p, m.id); break;
      case 'vote': this.onVote(p, m.option); break;
      case 'buy': this.onBuy(p, m.option); break;
      case 'skip': this.onVote(p, -1); break;
      case 'reroll': this.onReroll(p); break;
      case 'beacon': this.onBeacon(p); break;
      case 'died': this.onClientDeath(p, m.cause); break;
      case 'instrument': this.onInstrument(p, m.id); break;
      case 'debug': if (process.env.DEBUG_COMMANDS === '1') this.debug(p, m.cmd, m.arg); break;
      default: break;
    }
  }

  private onState(p: Player, m: Extract<ClientMsg, { t: 'state' }>) {
    if (m.seq <= p.lastSeq) return;
    p.lastSeq = m.seq;
    const t = now();
    if (!p.alive || p.inBeacon || !this.lvl) { p.pos = m.p; return; }
    // Anti-cheat: reject impossible displacement (generous to allow pads/charges/latency).
    const dt = Math.max(0.03, t - (p.lastStateAt || t));
    const d = Math.hypot(m.p[0] - p.pos[0], m.p[2] - p.pos[2]);
    const maxSpeed = 90;
    // Reject impossible jumps, but never more than 3 times in a row: a stale server-side position must
    // never be able to freeze a player in place — after that the server resyncs to the client.
    if (p.lastStateAt && d > maxSpeed * dt + 6 && p.rejects < 3 && !(p.statue && Math.hypot(m.p[0] - p.statue[0], m.p[2] - p.statue[2]) < 3)) {
      p.rejects++;
      this.send(p, { t: 'fx', kind: 'correct', data: { p: p.pos } });
      return;
    }
    p.rejects = 0;
    p.lastStateAt = t;
    p.pos = m.p; p.vel = m.v; p.yaw = m.yaw; p.anim = m.anim; p.grounded = m.grounded;
    if (p.moving && !m.moving) p.stillSince = t;
    p.moving = m.moving;
    if (m.ability) p.lastAbilityAt = t;
    p.ability = m.ability;
    if (p.statue && !m.statue && p.cls === 'spirit') p.invulnUntil = Math.max(p.invulnUntil, t + 1); // brief invulnerability when leaving spirit form
    p.statue = m.statue ?? null; p.glider = !!m.glider; p.hook = m.hook ?? null;
    p.history.push({ t, p: [...m.p] });
    while (p.history.length && p.history[0]!.t < t - 8) p.history.shift();
  }

  private debug(p: Player, cmd: string, arg?: number) {
    const L = this.lvl; const r = this.run;
    if (cmd === 'collectAll' && L && this.phase === 'playing') { for (const g of L.layout.gifts) if (!L.collected.has(g.id)) this.collectGift(p, g.id); }
    if (cmd === 'peace' && L) L.enemies = [];
    if (cmd === 'god') p.invulnUntil = now() + 3600;
    if (cmd === 'gold' && r) { r.gold += arg ?? 1000; this.broadcastRun(); }
    if (cmd === 'level' && r) { r.level = arg ?? 10; this.broadcastRun(); }
    if (cmd === 'beacon' && L && L.collapse) { L.beaconOpen = true; p.inBeacon = true; L.someoneBeaconed = true; this.broadcast({ t: 'beacon', id: p.id }); this.broadcastLobby(); }
    if (cmd === 'enemy' && r && arg !== undefined) { const e = ENEMIES[arg]; if (e) this.addEnemy(e.id, false); this.broadcastRun(); }
    if (cmd === 'curse' && r && arg !== undefined) { const c = CURSES[arg]; if (c && r.curses.filter((x) => x === c.id).length < c.maxStack) this.addCurse(c.id); this.broadcastRun(); }
  }

  // ------------------------------------------------------------ run lifecycle
  startRun() {
    this.run = {
      level: 1, gold: 0, enemies: {}, tempEnemies: {}, curses: [], tempCurses: [], tempCursesNext: [], upgrades: [], rerolls: rerollsAt(1), wishes: 0,
      cooldowns: {}, greed: 0, temporaryYield: 0, chaosPending: false, giftsTotal: 0, goldTotal: 0, deaths: {}, palette: { index: 0, until: 0 },
    };
    if (this.difficulty === 'casual') this.run.upgrades.push('grace_wings');
    for (const p of this.players.values()) { p.alive = true; p.inBeacon = false; p.deaths = 0; p.totalGifts = 0; }
    this.toast(`Run started — ${this.difficulty.toUpperCase()}`, 'good');
    this.beginIntermissions();
  }

  private beginIntermissions() {
    const r = this.run!;
    const queue = intermissionsBefore(r.level, this.difficulty, { chaosPending: r.chaosPending });
    r.chaosPending = false;
    this.inter = { kind: 'enemy', options: [], votes: {}, endsAt: 0, rerollable: false, queue };
    this.phase = 'intermission';
    this.broadcastLobby();
    this.broadcastRun();
    this.nextIntermission();
  }

  private choiceCount() { return this.run!.curses.includes('one_less_choice') ? 2 : 3; }

  private nextIntermission() {
    const r = this.run!; const inter = this.inter!;
    if (this.interTimer) { clearTimeout(this.interTimer); this.interTimer = null; }
    const kind = inter.queue.shift();
    if (!kind) { this.inter = null; this.broadcast({ t: 'intermission', info: null }); this.startLevel(); return; }
    inter.kind = kind; inter.votes = {}; inter.prices = undefined;
    const n = this.choiceCount();
    const pc = Math.max(1, this.players.size);
    if (kind === 'enemy') inter.options = enemyOffers(this.rng, r.level, r, pc, this.difficulty, n);
    else if (kind === 'curse') inter.options = curseOffers(this.rng, r.level, r, this.difficulty, false, n);
    else if (kind === 'greater') inter.options = curseOffers(this.rng, r.level, r, this.difficulty, true, n);
    else if (kind === 'chaos') inter.options = this.chaosOffers();
    else if (kind === 'shop') this.refreshShop();
    inter.rerollable = kind === 'enemy' ? r.rerolls.enemy > 0 : kind === 'curse' || kind === 'greater' ? r.rerolls.curse > 0 : false;
    if (!inter.options.length) { this.nextIntermission(); return; }
    const dur = kind === 'shop' ? 40 : 25;
    inter.endsAt = now() + dur;
    this.interTimer = setTimeout(() => this.resolveIntermission(true), dur * 1000);
    this.broadcast({ t: 'intermission', info: this.publicInter() });
  }

  private refreshShop() {
    const r = this.run!; const inter = this.inter!;
    const pc = Math.max(1, this.players.size);
    const cls = this.connectedPlayers.every((p) => p.cls === 'prisoner') ? 'prisoner' : 'any';
    inter.options = shopOffers(r.level, r, pc, cls);
    const disc = r.curses.includes('nothing') ? 0.85 : 1;
    inter.prices = inter.options.map((id) => Math.ceil(upgradePrice(UPGRADE_BY_ID[id]!, r.upgrades.filter((u) => u === id).length, pc, this.difficulty, pc === 1) * disc));
  }

  private chaosOffers(): string[] {
    const pool = [
      ...CURSES.filter((c) => c.status !== 'planned' && c.status !== 'removed').map((c) => `curse:${c.id}`),
      ...ENEMIES.filter((e) => e.status !== 'planned' && e.status !== 'removed').map((e) => `enemy:${e.id}`),
    ];
    return this.rng.shuffle(pool).slice(0, 3);
  }

  publicInter(): IntermissionInfo | null {
    if (!this.inter) return null;
    const { queue: _q, ...info } = this.inter;
    return info;
  }

  private onVote(p: Player, option: number) {
    const inter = this.inter; if (!inter || this.phase !== 'intermission') return;
    if (option >= inter.options.length) return;
    inter.votes[p.id] = option;
    this.broadcast({ t: 'intermission', info: this.publicInter() });
    this.checkIntermissionComplete();
  }

  private checkIntermissionComplete() {
    const inter = this.inter; if (!inter || this.phase !== 'intermission') return;
    const voters = this.connectedPlayers;
    if (voters.length && voters.every((v) => inter.votes[v.id] !== undefined)) this.resolveIntermission(false);
  }

  private resolveIntermission(timeout: boolean) {
    const inter = this.inter; const r = this.run; if (!inter || !r) return;
    if (inter.kind !== 'shop') {
      const tally = new Map<number, number>();
      for (const v of Object.values(inter.votes)) if (v >= 0) tally.set(v, (tally.get(v) ?? 0) + 1);
      let choice: number;
      if (!tally.size) choice = this.rng.int(0, inter.options.length - 1);
      else {
        const max = Math.max(...tally.values());
        choice = this.rng.pick([...tally.entries()].filter(([, c]) => c === max).map(([o]) => o));
      }
      const picked = inter.options[choice]!;
      this.applyPick(inter.kind, picked);
      if (timeout) this.toast('Time is up — choice made');
    }
    this.broadcastRun();
    this.nextIntermission();
  }

  private applyPick(kind: IntermissionKind, id: string) {
    const r = this.run!;
    if (kind === 'enemy') this.addEnemy(id as EnemyId, false);
    else if (kind === 'curse' || kind === 'greater') this.addCurse(id);
    else if (kind === 'chaos') {
      const [k, v] = id.split(':') as [string, string];
      if (k === 'enemy') this.addEnemy(v as EnemyId, false); else this.addCurse(v);
    }
    void r;
  }

  private addEnemy(id: EnemyId, temporary: boolean) {
    const r = this.run!;
    const bag = temporary ? r.tempEnemies : r.enemies;
    bag[id] = (bag[id] ?? 0) + 1;
    this.toast(`${temporary ? 'Temporary enemy' : 'Enemy'}: ${ENEMIES.find((e) => e.id === id)?.name ?? id}`, 'bad');
  }

  private addCurse(id: string) {
    const r = this.run!;
    r.curses.push(id);
    if (id === 'trap_card') for (let i = 0; i < 3; i++) this.addEnemy('random', false);
    this.toast(`${CURSE_BY_ID[id]?.greater ? 'Greater curse' : 'Curse'}: ${CURSE_BY_ID[id]?.name ?? id}`, 'bad');
  }

  private onBuy(p: Player, option: number) {
    const inter = this.inter; const r = this.run;
    if (!inter || !r || inter.kind !== 'shop') return;
    if (p.cls === 'prisoner') { this.send(p, { t: 'toast', text: 'Prisoners cannot buy upgrades', tone: 'bad' }); return; }
    const id = inter.options[option]; const price = inter.prices?.[option];
    if (!id || price === undefined) return;
    if (r.gold < price) { this.send(p, { t: 'toast', text: 'Not enough Golden Gifts', tone: 'bad' }); return; }
    r.gold -= price;
    r.upgrades.push(id);
    this.toast(`${p.name} bought ${UPGRADE_BY_ID[id]?.name ?? id}`, 'good');
    this.refreshShop();
    this.broadcastRun();
    this.broadcast({ t: 'intermission', info: this.publicInter() });
  }

  private onReroll(p: Player) {
    const inter = this.inter; const r = this.run; if (!inter || !r || !inter.rerollable) return;
    const n = this.choiceCount();
    if (inter.kind === 'enemy' && r.rerolls.enemy > 0) { r.rerolls.enemy--; inter.options = enemyOffers(this.rng, r.level, r, this.players.size, this.difficulty, n); }
    else if ((inter.kind === 'curse' || inter.kind === 'greater') && r.rerolls.curse > 0) { r.rerolls.curse--; inter.options = curseOffers(this.rng, r.level, r, this.difficulty, inter.kind === 'greater', n); }
    else return;
    inter.votes = {};
    inter.rerollable = inter.kind === 'enemy' ? r.rerolls.enemy > 0 : r.rerolls.curse > 0;
    this.toast(`${p.name} rerolled`);
    this.broadcastRun();
    this.broadcast({ t: 'intermission', info: this.publicInter() });
  }

  // ------------------------------------------------------------ level
  private allCurses(): string[] { const r = this.run!; return [...r.curses, ...r.tempCurses]; }
  hasCurse = (id: string) => !!this.run && (this.run.curses.includes(id) || this.run.tempCurses.includes(id));
  hasUpgrade(id: string) { return !!this.run?.upgrades.includes(id); }
  upgradeCount(id: string) { return this.run?.upgrades.filter((u) => u === id).length ?? 0; }

  yieldMult() {
    const r = this.run; if (!r) return 1;
    const cls = this.connectedPlayers.length && this.connectedPlayers.every((p) => p.cls === 'prisoner') ? 'prisoner' : 'any';
    return goldYield({ upgrades: r.upgrades, curses: this.allCurses(), greed: r.greed, temporaryYield: r.temporaryYield, cls });
  }

  private startLevel() {
    const r = this.run!;
    // Palette changes every 3 levels: Early palettes first, then random Mid / Weird ones, End late (tuned).
    if (r.level > r.palette.until) {
      const g = r.level <= 6 ? PALETTE_GROUPS.early : r.level >= 50 && this.rng.chance(0.4) ? PALETTE_GROUPS.end : r.level >= 20 && this.rng.chance(0.35) ? PALETTE_GROUPS.weird : PALETTE_GROUPS.mid;
      const pool = g.length > 1 ? g.filter((x) => x !== r.palette.index) : g;
      r.palette = { index: r.level <= 6 ? PALETTE_GROUPS.early[Math.floor((r.level - 1) / 3) % 3]! : this.rng.pick(pool), until: r.level + 2 };
    }
    const params: LevelParams = {
      seed: randomInt(1, 2 ** 31), level: r.level, difficulty: this.difficulty, playerCount: Math.max(1, this.connectedPlayers.length),
      curses: this.allCurses(), upgrades: r.upgrades, altars: pickAltars(this.rng, r.level, r), palette: r.palette.index,
    };
    const layout = generateLevel(params);
    this.lvl = {
      params, layout, startAt: now() + COUNTDOWN, collected: new Set(), goldTaken: new Set(), collapse: null, usedAltars: new Set(), lastEcho: null,
      passage: [], enemies: [], beaconOpen: false, someoneBeaconed: false, infected: new Set(), destroyedMines: new Set(), bubbles: [],
      heavyLock: { owner: null, until: 0 }, enraged: this.hasCurse('vandalism'), sorrowT: 18, implosionT: 0, completedAt: 0, goldenPaid: new Set(), removedPads: new Set(),
      seaminesGone: new Set(), tileDamage: new Map(), broken: new Map(), infectedAt: new Map(), heavy: new Set(),
    };
    resetRingState();
    const baseShields = this.hasUpgrade('shield') ? 1 : 0;
    for (const p of this.players.values()) {
      p.alive = p.connected; p.inBeacon = false; p.shields = baseShields; p.voidShields = 0; p.levelGifts = 0; p.fleshedUntil = 0; p.panicUntil = 0; p.huskSafeUntil = 0;
      p.pos = [layout.spawn.x, layout.spawn.y, layout.spawn.z]; p.history = []; p.lastStateAt = 0; p.statue = null; p.protectedBy.clear();
    }
    this.spawnEnemies();
    this.phase = 'playing';
    this.broadcastLobby();
    this.broadcastRun();
    this.broadcast(this.levelMsg()!);
  }

  private spawnEnemies() {
    const L = this.lvl!; const r = this.run!;
    const counts: Partial<Record<EnemyId, number>> = {};
    for (const [k, v] of Object.entries(r.enemies)) counts[k as EnemyId] = (counts[k as EnemyId] ?? 0) + (v ?? 0);
    for (const [k, v] of Object.entries(r.tempEnemies)) counts[k as EnemyId] = (counts[k as EnemyId] ?? 0) + (v ?? 0);
    // ??? becomes a random enemy each level.
    const randomPool = ENEMIES.filter((e) => e.status !== 'removed' && e.status !== 'planned' && e.minLevel <= r.level && !['random', 'cadence', 'scrapmaw', 'voidbound_baby', 'voidbound_guardian'].includes(e.id)).map((e) => e.id);
    for (let i = 0; i < (counts.random ?? 0); i++) { const e = this.rng.pick(randomPool); counts[e] = (counts[e] ?? 0) + 1; }
    delete counts.random;
    // Nothing?: an extra enemy every 5 levels.
    if (this.hasCurse('nothing')) for (let i = 0; i < Math.floor(r.level / 5); i++) { const e = this.rng.pick(randomPool); counts[e] = (counts[e] ?? 0) + 1; }
    // Trap Card: 3 random held enemies multiplied by 1.5 for this level.
    if (this.hasCurse('trap_card')) {
      const held = Object.keys(counts).filter((k) => !['cadence', 'scrapmaw'].includes(k)) as EnemyId[];
      for (const e of this.rng.shuffle(held).slice(0, 3)) counts[e] = Math.ceil((counts[e] ?? 0) * 1.5);
    }
    // Voidbound Baby: two Babies after level 10.
    if (r.level >= 10 && (counts.baby ?? 0) >= 2) { counts.voidbound_baby = (counts.voidbound_baby ?? 0) + Math.floor(counts.baby! / 2); counts.baby = counts.baby! % 2; }

    const ctx = this.ctx();
    const add = (e: Enemy, minDist = 14) => { L.enemies.push(placeAt(e, spawnPosition(ctx, minDist))); };
    const players = this.connectedPlayers;
    const extreme = this.difficulty === 'extreme';
    for (const [id, n] of Object.entries(counts) as [EnemyId, number][]) {
      for (let i = 0; i < n; i++) {
        switch (id) {
          case 'mart': for (let k = 0; k <= growthSteps('mart_growth', r.level); k++) add(new Mart(), 18); break;
          case 'baby': add(new Baby(false)); break;
          case 'voidbound_baby': add(new Baby(true)); break;
          case 'bell': add(new Bell(), 6); break;
          case 'springer': add(new Springer()); if (r.level >= 20) add(new Springer()); break;
          case 'icbm': add(new ICBM()); break;
          case 'flesh': add(new Flesh(growthSteps('flesh_growth', r.level)), 20); break;
          case 'guardian': add(new Guardian(r.level >= 20 && i === 0 && (counts.voidbound_guardian ?? 0) > 0)); break;
          case 'voidbound_guardian': if (!(counts.guardian)) add(new Guardian(true)); break;
          case 'telefragger': add(new Telefragger(), 18); break;
          case 'voidbreaker': if (i === 0) add(new Voidbreaker(n)); break;
          case 'cadence': if (i === 0) add(new Cadence(), 10); break;
          case 'sigil': add(new Sigil()); break;
          case 'husk': {
            const per = (extreme ? 2 : 1) * (1 + growthSteps('husk_growth', r.level)) + (r.level >= 25 ? 1 : 0);
            for (const p of players) for (let k = 0; k < per; k++) L.enemies.push(new Husk(p.id, i * per + k));
            // Ouroboros: one Hunk per player, at the back of the whole Husk line.
            if (i === 0 && this.hasCurse('ouroboros')) for (const p of players) L.enemies.push(new Hunk(p.id, () => n * per - 1));
            break;
          }
          case 'operator': if (i === 0) for (const p of players) L.enemies.push(new Operator(p.id, this.hasCurse('malfunction'))); break;
          case 'kolona': if (i === 0) for (const p of players) L.enemies.push(new Kolona(p.id, n)); break;
          case 'scrapmaw': if (i === 0) for (const p of players) L.enemies.push(new Scrapmaw(p.id)); break;
          default: break;
        }
      }
    }
  }

  private solidBoxes = (): Box[] => {
    const L = this.lvl!; const t = now();
    const out = L.layout.boxes.filter((b) => !isTileGone(L.layout, b.tile, L.collapse, t) && !L.broken.has(b.tile));
    for (const ps of L.passage) if (t - ps.at < 30) out.push(...ps.boxes);
    return out;
  };

  private ctx(): SimCtx {
    const L = this.lvl!; const t = now();
    return {
      now: t, levelTime: t - L.startAt, layout: L.layout, solid: this.solidBoxes, players: [...this.players.values()], rng: this.rng,
      difficulty: this.difficulty, level: this.run!.level, hasCurse: this.hasCurse,
      giftFraction: L.collected.size / Math.max(1, L.layout.gifts.length), collapsing: !!L.collapse, heavyLock: L.heavyLock,
      guardiansEnraged: L.enraged,
      kill: (p, cause, opts) => this.kill(p as Player, cause, opts?.bypassShield),
      fx: (kind, data, to) => { const m: ServerMsg = { t: 'fx', kind, data }; if (to) { const pl = this.players.get(to); if (pl) this.send(pl, m); } else this.broadcast(m); },
      infectTile: (id) => { if (!L.infected.has(id)) { L.infected.add(id); L.infectedAt.set(id, t); } },
      infected: L.infected,
      cleanseNear: (x, z, rad) => { for (const id of [...L.infected]) { const tile = L.layout.tiles[id]; if (tile && Math.hypot(tile.cx - x, tile.cz - z) < rad + 4) { L.infected.delete(id); L.heavy.delete(id); L.infectedAt.delete(id); } } },
      damageTiles: (x, z, rad) => this.damageTiles(x, z, rad),
      bells: () => L.enemies.filter((e): e is Bell => e instanceof Bell && !e.dead).map((b) => ({ id: b.id, pos: b.pos })),
      onBellRung: (bellId, by) => {
        for (const e of L.enemies) if (e instanceof Cadence) {
          const id = e.collectChained(bellId);
          if (id !== null) this.broadcast({ t: 'fx', kind: 'instrument', data: { id, by: by.id, chained: true } });
        }
      },
    };
  }

  // ------------------------------------------------------------ gifts & gold
  private pickupRange(p: Player) {
    let r = GIFT.pickupRadius + (p.cls === 'prisoner' ? 0 : 1.3 * this.upgradeCount('gift_magnet'));
    if (p.panicUntil > now()) r += 2;
    if (p.cls === 'spirit' && p.statue) r += Math.min(4, Math.hypot(p.pos[0] - p.statue[0], p.pos[2] - p.statue[2]) * 0.12);
    if (p.cls === 'diver' && p.anim === 'dive') r += 1.2 * (this.hasUpgrade('miniature_hourglass') ? 1.5 : 1);
    return r + 1.6; // latency tolerance
  }

  private onCollect(p: Player, id: number) {
    const L = this.lvl; if (!L || this.phase !== 'playing' || !p.alive || p.inBeacon || now() < L.startAt) return;
    const g = L.layout.gifts[id];
    if (!g || L.collected.has(id)) return;
    if (Math.hypot(g.x - p.pos[0], g.y - (p.pos[1] + 0.5), g.z - p.pos[2]) > this.pickupRange(p) + 1) return;
    this.collectGift(p, id);
    // Gift Idol: 1% per stack to collect all nearby gifts.
    const idol = this.upgradeCount('gift_idol');
    if (idol && this.rng.chance(0.01 * idol)) {
      for (const o of L.layout.gifts) if (!L.collected.has(o.id) && Math.hypot(o.x - g.x, o.z - g.z) < 10) this.collectGift(p, o.id);
      this.toast('Gift Idol!', 'good');
    }
  }

  private collectGift(p: Player, id: number) {
    const L = this.lvl!; const r = this.run!;
    L.collected.add(id); p.levelGifts++; p.totalGifts++; r.giftsTotal++;
    const remaining = L.layout.gifts.length - L.collected.size;
    this.broadcast({ t: 'collected', id, by: p.id, remaining });
    if (remaining === 0) this.startCollapse();
  }

  private startCollapse() {
    const L = this.lvl!;
    L.collapse = { startAt: now(), speed: collapseSpeed(this.allCurses()) };
    L.beaconOpen = !this.hasCurse('lap_2');
    this.phase = 'collapse';
    this.broadcast({ t: 'collapse', startAt: L.collapse.startAt, speed: L.collapse.speed });
    this.broadcastLobby();
  }

  private onGold(p: Player, id: number) {
    const L = this.lvl; const r = this.run; if (!L || !r || !p.alive || p.inBeacon) return;
    if (L.goldTaken.has(id)) return;
    let pos: { x: number; y: number; z: number; tile: number } | undefined;
    if (id >= 10000) {
      const ps = L.passage[Math.floor((id - 10000) / 100)];
      const g = ps?.gifts[(id - 10000) % 100];
      if (ps && g && now() - ps.at < 30) pos = { ...g, tile: -1 };
    } else if (L.collapse) {
      const g = L.layout.gifts[id];
      if (g && !isTileGone(L.layout, g.tile, L.collapse, now())) pos = g;
    }
    if (!pos) return;
    if (Math.hypot(pos.x - p.pos[0], pos.y - (p.pos[1] + 0.5), pos.z - p.pos[2]) > this.pickupRange(p) + 1) return;
    L.goldTaken.add(id);
    const value = GIFT.goldValue * this.yieldMult();
    r.gold += value; r.goldTotal += value; p.levelGifts++;
    this.broadcast({ t: 'goldTaken', id, by: p.id, value: Math.round(value), gold: Math.floor(r.gold) });
    // Fanny Pack golden tiles.
    if (pos.tile >= 0 && L.layout.tiles[pos.tile]?.golden && !L.goldenPaid.has(pos.tile)) {
      const all = L.layout.gifts.filter((g) => g.tile === pos!.tile).every((g) => L.goldTaken.has(g.id));
      if (all) { L.goldenPaid.add(pos.tile); const n = L.layout.gifts.filter((g) => g.tile === pos!.tile).length; const bonus = 2 * n * value; r.gold += bonus; this.toast(`Golden tile cleared +${Math.round(bonus)}`, 'good'); }
    }
    // LAP 2: beacon opens after 40% of Golden Gifts.
    if (!L.beaconOpen && L.goldTaken.size >= Math.ceil(L.layout.gifts.length * 0.4)) { L.beaconOpen = true; this.toast('The beacon opens', 'good'); this.broadcast({ t: 'fx', kind: 'beaconOpen', data: {} }); }
  }

  private onInstrument(p: Player, id: number) {
    const L = this.lvl; if (!L || !p.alive) return;
    for (const e of L.enemies) if (e instanceof Cadence && e.collect(id, p)) { this.broadcast({ t: 'fx', kind: 'instrument', data: { id, by: p.id } }); return; }
  }

  // ------------------------------------------------------------ beacon & death
  private onBeacon(p: Player) {
    const L = this.lvl; if (!L || !p.alive || p.inBeacon || !L.collapse) return;
    const b = L.layout.beacon;
    if (L.layout.mirage && Math.hypot(p.pos[0] - L.layout.mirage.x, p.pos[2] - L.layout.mirage.z) < 2.5) { this.kill(p, 'beacon_mirage', true); return; }
    if (!L.beaconOpen) return;
    if (Math.hypot(p.pos[0] - b.x, p.pos[2] - b.z) > 2.6 || p.pos[1] < b.y - 1.5) return;
    p.inBeacon = true; L.someoneBeaconed = true;
    this.broadcast({ t: 'beacon', id: p.id });
    this.broadcastLobby();
  }

  private onClientDeath(p: Player, cause: string) {
    if (!this.lvl || !p.alive || p.inBeacon) return;
    if (cause !== 'void') return; // other causes are decided server-side
    if (p.voidShields > 0) {
      p.voidShields--;
      const safe = this.solidBoxes().find((b) => b.tile === 0) ?? this.lvl.layout.boxes[0]!;
      this.send(p, { t: 'fx', kind: 'rescue', data: { p: [safe.x, safe.y + safe.hy + 1, safe.z] } });
      this.toast(`${p.name} was saved by Drowned Ægis`, 'good');
      return;
    }
    this.kill(p, 'void', true);
  }

  kill(p: Player, cause: string, bypassShield = false) {
    const L = this.lvl; const r = this.run; if (!L || !r || !p.alive || p.inBeacon) return;
    const t = now();
    if (t < L.startAt) return;
    if (t < p.invulnUntil && !bypassShield) return;
    if (!bypassShield && p.shields > 0) {
      p.shields--; p.invulnUntil = t + 1.5;
      if (p.shields === 0 && this.hasUpgrade('panic_necklace')) { p.panicUntil = t + 40; this.send(p, { t: 'fx', kind: 'panic', data: { until: p.panicUntil } }); }
      this.broadcast({ t: 'shield', id: p.id, shields: p.shields });
      this.broadcastLobby();
      return;
    }
    p.alive = false; p.deaths++; r.deaths[p.name] = (r.deaths[p.name] ?? 0) + 1;
    this.broadcast({ t: 'died', id: p.id, cause, message: deathMessage(cause, p.name, this.rng) });
    this.broadcastLobby();
    if (this.hasCurse('mart_infection')) {
      const b = L.layout.beacon;
      for (let i = 0; i < 2; i++) { const m = new Mart(); m.temporary = true; L.enemies.push(placeAt(m, [b.x + this.rng.range(-6, 6), b.y + 2, b.z + this.rng.range(-6, 6)])); }
    }
  }

  // ------------------------------------------------------------ altars
  private onAltar(p: Player, id: number) {
    const L = this.lvl; const r = this.run; if (!L || !r || !p.alive || p.inBeacon) return;
    const a = L.layout.altars[id];
    if (!a || L.usedAltars.has(id)) return;
    if (Math.hypot(a.x - p.pos[0], a.z - p.pos[2]) > 3.2 || Math.abs(a.y - p.pos[1]) > 2.5) return;
    if (isTileGone(L.layout, a.tile, L.collapse, now())) return;
    const text = this.applyAltar(a.altar, p, a, false);
    if (text === null) return; // refused (e.g. cost, threshold)
    L.usedAltars.add(id);
    if (ALTAR_BY_ID[a.altar].echoable) L.lastEcho = a.altar;
    this.broadcast({ t: 'altarUsed', id, altar: a.altar, by: p.id, text });
    this.broadcastRun();
    this.broadcastLobby();
  }

  /** Returns a description or null if the altar cannot be used right now. */
  private applyAltar(kind: AltarId, p: Player, at: { x: number; y: number; z: number }, echoed: boolean): string | null {
    const L = this.lvl!; const r = this.run!;
    const frac = L.collected.size / Math.max(1, L.layout.gifts.length);
    const useWish = () => { if (r.wishes > 0 && !echoed) { r.wishes--; return true; } return false; };
    switch (kind) {
      case 'chance': return this.altarChance(p);
      case 'echo': {
        if (!L.lastEcho) return null;
        if (L.collapse && L.lastEcho !== 'chance') return null;
        p.shields++; this.broadcast({ t: 'shield', id: p.id, shields: p.shields });
        const inner = this.applyAltar(L.lastEcho, p, at, true);
        return `Echo → ${inner ?? 'nothing'}`;
      }
      case 'purgatory': {
        if (L.collapse) return null;
        if (!echoed && frac >= 0.9) return null;
        const wish = useWish();
        if (!wish) this.addTemporaryEnemies(1 + Math.floor(r.level / 10));
        if (echoed || frac < 0.5) { r.greed++; return `Greed — Golden Gift yield ×${2 ** r.greed}`; }
        const dead = [...this.players.values()].filter((x) => !x.alive && x.connected);
        this.revive(dead);
        r.cooldowns.purgatory = r.level + 4;
        return dead.length ? `Revived ${dead.map((d) => d.name).join(', ')}` : 'Revive (no one was dead)';
      }
      case 'passage': {
        if (L.collapse) return null;
        const seed = randomInt(1, 2 ** 31);
        const gen = generatePassage(seed, L.layout, 4);
        const idx = L.passage.length;
        L.passage.push({ seed, at: now(), boxes: gen.boxes, giftIds: gen.gifts.map((_, i) => 10000 + idx * 100 + i), gifts: gen.gifts });
        if (!echoed) L.enraged = true;
        this.broadcast({ t: 'passage', seed, at: now() });
        return echoed ? 'Golden passage' : 'Golden passage — Guardians enraged';
      }
      case 'protection': {
        const solo = this.players.size === 1;
        const cost = solo ? 12 : Math.ceil(50 * Math.sqrt(this.players.size) * (1 + r.level / 25));
        const free = echoed || useWish();
        if (!free && r.gold < cost) { this.send(p, { t: 'toast', text: `Needs ${cost} Golden Gifts`, tone: 'bad' }); return null; }
        if (!free) r.gold -= cost;
        L.bubbles.push({ id: L.bubbles.length, p: [at.x, at.y + 1.2, at.z], until: now() + 12 });
        this.broadcast({ t: 'fx', kind: 'bubble', data: { p: [at.x, at.y + 1.2, at.z], until: now() + 12 } });
        return free ? 'Protection bubble' : `Protection bubble (−${cost})`;
      }
      case 'purification': {
        const removable = r.curses.filter((c) => !CURSE_BY_ID[c]?.greater);
        if (!removable.length) { this.send(p, { t: 'toast', text: 'No curse to purify', tone: 'bad' }); return null; }
        const cost = Math.ceil((60 + 12 * r.level) * Math.sqrt(this.players.size));
        if (r.gold < cost) { this.send(p, { t: 'toast', text: `Needs ${cost} Golden Gifts`, tone: 'bad' }); return null; }
        r.gold -= cost;
        removable.sort((a, b) => (CURSE_BY_ID[b]?.value ?? 0) - (CURSE_BY_ID[a]?.value ?? 0));
        const target = (CURSE_BY_ID[removable[0]!]?.value ? removable[0] : this.rng.pick(removable))!;
        r.curses.splice(r.curses.indexOf(target), 1);
        const pool = enemyOffers(this.rng, r.level, r, this.players.size, this.difficulty, 1);
        if (pool[0]) this.addEnemy(pool[0] as EnemyId, false);
        r.cooldowns.purification = r.level + 7;
        return `Purified ${CURSE_BY_ID[target]?.name}${pool[0] ? ` — gained ${ENEMIES.find((e) => e.id === pool[0])?.name}` : ''}`;
      }
      case 'chaos': r.chaosPending = true; return 'Chaos awaits after this level';
      case 'wishes': {
        const used = (r.cooldowns.wishes ?? 0) > 0;
        r.wishes += used ? 1 : 3; r.cooldowns.wishes = r.level + 25;
        return `+${used ? 1 : 3} Wishes`;
      }
      case 'curses': {
        const wish = useWish();
        if (!wish) {
          const picks = curseOffers(this.rng, r.level, r, this.difficulty, false, 2);
          for (const c of picks) { r.tempCurses.push(c); r.tempCursesNext.push(c); }
          r.temporaryYield += 0.4 * picks.length;
          return `Temporary curses: ${picks.map((c) => CURSE_BY_ID[c]?.name).join(', ')} — yield +${(0.4 * picks.length).toFixed(1)}`;
        }
        r.temporaryYield += 0.8; return 'Wish: yield +0.8 with no curses';
      }
      case 'reroll': r.rerolls.curse += 2; return '+2 curse rerolls';
      default: return null;
    }
  }

  private altarChance(p: Player): string {
    const L = this.lvl!; const r = this.run!;
    const hr = this.hasCurse('high_roller') ? 2 : 1;
    const good = this.rng.chance(0.5);
    if (good) {
      const roll = this.rng.int(0, 2);
      if (roll === 0) { for (const x of this.players.values()) if (x.alive) { x.shields += hr; this.broadcast({ t: 'shield', id: x.id, shields: x.shields }); } return `+${hr} shield for everyone`; }
      if (roll === 1) { r.temporaryYield += 0.5 * hr; return `Golden Gift yield +${0.5 * hr}`; }
      this.broadcast({ t: 'fx', kind: 'radar', data: { gifts: true, enemies: true, altars: true, duration: 8 * hr } });
      return 'Everything revealed';
    }
    const roll = this.rng.int(0, 2);
    if (roll === 0) {
      const frac = hr > 1 ? 1 : this.rng.range(0.4, 0.6);
      const pads = L.layout.pads.filter((x) => x.kind === 'pad');
      for (const pad of this.rng.shuffle(pads.slice()).slice(0, Math.round(pads.length * frac))) L.removedPads.add(pad.id);
      this.broadcast({ t: 'fx', kind: 'padsRemoved', data: { ids: [...L.removedPads] } });
      return `${Math.round(frac * 100)}% fewer Jump Pads`;
    }
    if (roll === 1) { this.addTemporaryEnemies(hr); return `${hr} uninvited guest${hr > 1 ? 's' : ''}`; }
    r.temporaryYield -= 0.3 * hr; void p; return `Golden Gift yield −${0.3 * hr}`;
  }

  private addTemporaryEnemies(n: number) {
    const L = this.lvl!; const r = this.run!;
    const held = (Object.keys(r.enemies) as EnemyId[]).filter((e) => !['husk', 'operator', 'kolona', 'scrapmaw', 'cadence', 'random'].includes(e));
    const ctx = this.ctx();
    for (let i = 0; i < n; i++) {
      const id = held.length ? this.rng.pick(held) : 'mart';
      const e = id === 'mart' ? new Mart() : id === 'baby' ? new Baby() : id === 'voidbound_baby' ? new Baby(true) : id === 'bell' ? new Bell() : id === 'springer' ? new Springer()
        : id === 'icbm' ? new ICBM() : id === 'flesh' ? new Flesh() : id === 'guardian' ? new Guardian() : id === 'voidbound_guardian' ? new Guardian(true)
        : id === 'telefragger' ? new Telefragger() : id === 'voidbreaker' ? new Voidbreaker(1) : id === 'sigil' ? new Sigil() : new Mart();
      e.temporary = true;
      L.enemies.push(placeAt(e, spawnPosition(ctx, 16)));
    }
  }

  private revive(list: Player[]) {
    const L = this.lvl!;
    const s = L.layout.spawn;
    for (const p of list) { p.alive = true; p.inBeacon = false; p.invulnUntil = now() + 2; p.pos = [s.x, s.y, s.z]; p.history = []; }
    if (list.length) this.broadcast({ t: 'revived', ids: list.map((p) => p.id) });
    this.broadcastLobby();
  }

  // ------------------------------------------------------------ tick
  tick(dt: number) {
    const t = now();
    this.cleanupDisconnected(t);
    const L = this.lvl;
    if (this.phase === 'between' && t >= this.betweenUntil) this.beginIntermissions();
    if (!L || (this.phase !== 'playing' && this.phase !== 'collapse')) return;
    if (t >= L.startAt) {
      const ctx = this.ctx();
      const cadence = L.enemies.find((e): e is Cadence => e instanceof Cadence);
      for (const e of L.enemies) if (e instanceof Bell) e.chainedTo = cadence?.chainedFor(e.id) ?? null;
      for (const e of L.enemies) if (!e.dead) e.update(dt, ctx);
      mergeMarts(L.enemies, ctx);
      L.enemies = L.enemies.filter((e) => !e.dead);
      this.hazards(dt, ctx);
    }
    if (t - this.lastSnap >= 1 / NET.tickRate - 0.002) { this.lastSnap = t; this.snapshot(t); }
    this.checkLevelEnd(t);
  }

  private hazards(dt: number, ctx: SimCtx) {
    const L = this.lvl!; const t = ctx.now;
    const solid = this.solidBoxes();
    const live = [...this.players.values()].filter((p) => p.alive && !p.inBeacon && p.connected);
    const mineR = TRIPMINE.radius * L.layout.tripmineScale;
    for (const p of live) {
      // Tripmines (Charger charging destroys them).
      for (const m of L.layout.tripmines) {
        if (L.destroyedMines.has(m.id) || isTileGone(L.layout, m.tile, L.collapse, t)) continue;
        if (Math.hypot(m.x - p.pos[0], m.z - p.pos[2]) < mineR + 0.35 && Math.abs(m.y - (p.pos[1] + 0.3)) < 0.9) {
          if (p.anim === 'charge') { L.destroyedMines.add(m.id); this.broadcast({ t: 'fx', kind: 'mineDestroyed', data: { id: m.id, by: p.id } }); }
          else { L.destroyedMines.add(m.id); this.broadcast({ t: 'fx', kind: 'mineExplode', data: { id: m.id } }); this.kill(p, 'tripmine'); }
        }
      }
      // Seamines: touching one arms it (they can be stood on, so the top counts as touching).
      for (const m of L.layout.seamines) {
        if (L.seaminesGone.has(m.id)) continue;
        if (Math.hypot(m.x - p.pos[0], m.y - (p.pos[1] + 0.9), m.z - p.pos[2]) < m.r + 1.05) {
          L.seaminesGone.add(m.id);
          L.enemies.push(new ArmedSeamine(m.id, [m.x, m.y, m.z], m.r, p.id));
          this.broadcast({ t: 'fx', kind: 'seamineArm', data: { id: m.id, fuse: SEAMINE.fuse } });
        }
      }
      // Flesh infection (Heavy Flesh with Mass Infection: longer, and blocks abilities).
      const under = p.grounded ? groundBelow(solid, p.pos[0], p.pos[2], p.pos[1]) : null;
      if (under && under.tile > 0) {
        if (L.infected.has(under.tile) && p.panicUntil < t) {
          const heavy = L.heavy.has(under.tile); const dur = heavy ? 6 : 3;
          if (p.fleshedUntil < t + dur - 0.5) this.send(p, { t: 'fx', kind: 'fleshed', data: { until: t + dur, heavy } });
          p.fleshedUntil = Math.max(p.fleshedUntil, t + dur);
        }
        else if (p.fleshedUntil > t) { L.infected.add(under.tile); if (!L.infectedAt.has(under.tile)) L.infectedAt.set(under.tile, t); }
      }
      // Oblivion.
      if (this.hasCurse('oblivion')) {
        if (overVoid(solid, p.pos[0], p.pos[2])) { if (!p.overVoidSince) p.overVoidSince = t; else if (t - p.overVoidSince > 2.5) this.kill(p, 'oblivion'); }
        else p.overVoidSince = 0;
      }
      // Protection bubbles.
      for (const b of L.bubbles) if (b.until > t && !p.protectedBy.has(b.id) && Math.hypot(b.p[0] - p.pos[0], b.p[1] - p.pos[1], b.p[2] - p.pos[2]) < 3.4) {
        p.protectedBy.add(b.id); p.shields++;
        if (this.hasUpgrade('drowned_aegis')) p.voidShields = Math.max(p.voidShields, 1);
        this.broadcast({ t: 'shield', id: p.id, shields: p.shields });
      }
      if (!p.grounded) { if (!p.airborneSince) p.airborneSince = t; } else p.airborneSince = 0;
    }
    // Mass Infection (Patch 5.1): tiles infected for a few seconds become Heavy Flesh.
    if (this.hasCurse('mass_infection')) for (const id of L.infected) if (!L.heavy.has(id) && t - (L.infectedAt.get(id) ?? t) > 4) L.heavy.add(id);
    for (const id of [...L.infectedAt.keys()]) if (!L.infected.has(id)) L.infectedAt.delete(id);
    // Hollow Tiles: broken tiles regenerate.
    for (const [tile, until] of L.broken) if (t >= until) { L.broken.delete(tile); L.tileDamage.delete(tile); this.broadcast({ t: 'fx', kind: 'tileRestored', data: { tile } }); }
    // Sorrow: upward rain kills anyone airborne.
    if (this.hasCurse('sorrow')) {
      L.sorrowT -= dt;
      if (L.sorrowT <= 4 && L.sorrowT + dt > 4) this.broadcast({ t: 'fx', kind: 'sorrowWarn', data: { in: 4 } });
      if (L.sorrowT <= 0) {
        if (L.sorrowT + dt > 0) this.broadcast({ t: 'fx', kind: 'sorrowRain', data: { dur: 3 } });
        for (const p of live) if (p.airborneSince && t - p.airborneSince > 0.5) this.kill(p, 'sorrow');
        if (L.sorrowT < -3) L.sorrowT = 22;
      }
    }
    // Void Implosions after 90% of gifts.
    if (this.hasCurse('void_implosions') && !L.collapse && L.collected.size >= L.layout.gifts.length * 0.9 && live.length) {
      L.implosionT -= dt;
      if (L.implosionT <= 0) {
        const p = this.rng.pick(live);
        L.enemies.push(new Implosion([p.pos[0] + this.rng.range(-5, 5), p.pos[1] + 1, p.pos[2] + this.rng.range(-5, 5)], 2.6));
        L.implosionT = 2.2;
      }
    }
  }

  /** Hollow Tiles: blast centre breaks tiles at once, the outer ring needs two hits. Spawn never breaks. */
  private damageTiles(x: number, z: number, r: number) {
    const L = this.lvl; if (!L) return;
    const t = now(); const broke: number[] = [];
    for (const tile of L.layout.tiles) {
      if (tile.id === 0 || L.broken.has(tile.id) || isTileGone(L.layout, tile.id, L.collapse, t)) continue;
      let best = Infinity;
      for (const bi of tile.boxes) {
        const b = L.layout.boxes[bi]!;
        best = Math.min(best, Math.hypot(Math.max(0, Math.abs(x - b.x) - b.hx), Math.max(0, Math.abs(z - b.z) - b.hz)));
      }
      if (best > r) continue;
      const dmg = (L.tileDamage.get(tile.id) ?? 0) + (best < r * 0.5 ? 1 : 0.5);
      L.tileDamage.set(tile.id, dmg);
      if (dmg >= 1) { L.broken.set(tile.id, t + 5); broke.push(tile.id); }
    }
    if (broke.length) this.broadcast({ t: 'fx', kind: 'tilesBroken', data: { tiles: broke, until: t + 5 } });
  }

  private snapshot(t: number) {
    const L = this.lvl!;
    const players = [...this.players.values()].filter((p) => p.connected).map((p) => ({
      id: p.id, p: p.pos.map((n) => Math.round(n * 100) / 100) as Vec3, yaw: Math.round(p.yaw * 100) / 100, anim: p.anim, alive: p.alive, statue: p.statue, glider: p.glider, hook: p.hook,
    }));
    const enemies = L.enemies.filter((e) => e.state !== 'gone' && !(e.state === 'away' && !e.target)).map((e) => e.snap());
    this.broadcast({ t: 'snap', at: t, players, enemies });
    if (L.infected.size || this.lastInfectedSent) {
      const key = [...L.infected].sort().join(',') + '|' + [...L.heavy].sort().join(',');
      if (key !== this.lastInfectedSent) { this.lastInfectedSent = key; this.broadcast({ t: 'fx', kind: 'infected', data: { tiles: [...L.infected], heavy: [...L.heavy] } }); }
    }
  }
  private lastInfectedSent = '';

  private checkLevelEnd(t: number) {
    const L = this.lvl!; const r = this.run!;
    const present = [...this.players.values()].filter((p) => p.connected);
    const outside = present.filter((p) => p.alive && !p.inBeacon);
    if (!outside.length && t > L.startAt) {
      if (L.someoneBeaconed) this.completeLevel();
      else if (present.length || this.players.size) this.endRun();
      return;
    }
    if (L.collapse) {
      const fullyCollapsed = t - L.collapse.startAt > collapseDuration(L.layout, L.collapse.speed);
      if (fullyCollapsed && !L.beaconOpen) { L.beaconOpen = true; this.toast('The beacon opens', 'good'); this.broadcast({ t: 'fx', kind: 'beaconOpen', data: {} }); }
      if (L.someoneBeaconed && fullyCollapsed) {
        if (!L.completedAt) L.completedAt = t + 8;
        else if (t > L.completedAt) this.completeLevel();
      }
    }
    void r;
  }

  private completeLevel() {
    const L = this.lvl!; const r = this.run!;
    const present = [...this.players.values()].filter((p) => p.connected);
    const survivors = present.filter((p) => p.alive);
    // Paycheck.
    const pay = this.upgradeCount('paycheck');
    if (pay && survivors.length > present.length / 2) { r.gold += 40 * pay; this.toast(`Paycheck +${40 * pay}`, 'good'); }
    const diffMult = this.difficulty === 'casual' ? 0.8 : this.difficulty === 'extreme' ? 1.5 : 1;
    for (const p of present) {
      const tripcoins = Math.round(p.levelGifts * GIFT.tripcoinsPerGift * diffMult * (p.cls === 'prisoner' ? 1.25 : 1) * 100) / 100;
      const xp = p.levelGifts;
      this.send(p, { t: 'levelDone', level: r.level, tripcoins, xp });
      this.hooks.onProfileReward(p.token, { tripcoins, xp, levelDone: this.difficulty, gifts: p.levelGifts, deaths: p.alive ? 0 : 1 });
    }
    // Clear temporary state; temp curses picked this level persist one more level.
    r.tempEnemies = {};
    r.tempCurses = r.tempCursesNext; r.tempCursesNext = [];
    r.greed = 0; r.temporaryYield = 0;
    r.level++;
    const rr = rerollsAt(r.level), prev = rerollsAt(r.level - 1);
    r.rerolls.enemy += rr.enemy - prev.enemy; r.rerolls.curse += rr.curse - prev.curse;
    for (const p of present) { p.alive = true; p.inBeacon = false; }
    this.lvl = null;
    void L;
    this.phase = 'between';
    this.betweenUntil = now() + 2.5;
    this.broadcastLobby();
    this.broadcastRun();
  }

  private endRun() {
    const r = this.run!;
    const summary: RunSummary = { levelReached: r.level, difficulty: this.difficulty, gifts: r.giftsTotal, gold: Math.round(r.goldTotal), deaths: r.deaths, enemies: r.enemies, curses: r.curses, upgrades: r.upgrades };
    this.phase = 'over';
    this.broadcast({ t: 'over', level: r.level, summary });
    const names = [...this.players.values()].map((p) => p.name);
    this.hooks.onRunOver(summary, names);
    for (const p of this.players.values()) this.hooks.onProfileReward(p.token, { tripcoins: 0, xp: 0, gifts: 0, deaths: 0, runEnded: r.level });
    this.lvl = null;
    this.run = null;
    setTimeout(() => {
      this.phase = 'lobby';
      for (const p of this.players.values()) { p.ready = false; p.alive = true; p.inBeacon = false; }
      this.broadcastLobby();
    }, 1500);
  }

  private cleanupDisconnected(t: number) {
    for (const p of [...this.players.values()]) {
      if (!p.connected && t - p.disconnectedAt > NET.reconnectGrace) this.remove(p);
    }
  }

  static newToken() { return randomBytes(18).toString('base64url'); }
}

export function sanitizeName(n: string): string {
  const s = String(n ?? '').replace(/[^\p{L}\p{N} _\-.]/gu, '').trim().slice(0, 16);
  return s || `Player${randomInt(100, 999)}`;
}

export function validClass(c: unknown): ClassId { return (c && typeof c === 'string' && c in CLASS_BY_ID ? c : 'charger') as ClassId; }
export { MOVE };

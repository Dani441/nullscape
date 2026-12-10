/** Wire protocol (JSON over WebSocket). Keep in sync on both ends; bump PROTOCOL_VERSION on breaking changes. */
import type { ClassId, Difficulty, EnemyId } from './content/types';
import type { IntermissionKind } from './rules';
import type { LevelParams } from './levelgen';
import type { AltarId } from './content/altars';

export const PROTOCOL_VERSION = 3;

export type Vec3 = [number, number, number];

export type Anim = 'idle' | 'run' | 'jump' | 'fall' | 'charge' | 'dive' | 'glide' | 'grapple' | 'spirit' | 'rail' | 'dead';

export interface PlayerPublic {
  id: string;
  name: string;
  cls: ClassId;
  ready: boolean;
  connected: boolean;
  alive: boolean;
  inBeacon: boolean;
  shields: number;
  color: number;
  device: 'desktop' | 'touch';
}

export type RunPhase = 'lobby' | 'intermission' | 'playing' | 'collapse' | 'between' | 'over';

export interface LobbyInfo {
  code: string;
  hostId: string;
  isPrivate: boolean;
  difficulty: Difficulty;
  phase: RunPhase;
  level: number;
  players: PlayerPublic[];
}

export interface RunInfo {
  level: number;
  gold: number;
  enemies: Partial<Record<EnemyId, number>>;
  tempEnemies: Partial<Record<EnemyId, number>>;
  curses: string[];
  tempCurses: string[];
  upgrades: string[];
  rerolls: { enemy: number; curse: number };
  wishes: number;
  difficulty: Difficulty;
  yield: number;
}

export interface IntermissionInfo {
  kind: IntermissionKind;
  options: string[];
  /** playerId -> option index */
  votes: Record<string, number>;
  endsAt: number;
  /** Shop: price per offer. */
  prices?: number[];
  rerollable: boolean;
}

export interface PlayerSnap { id: string; p: Vec3; yaw: number; anim: Anim; alive: boolean; statue?: Vec3 | null; glider?: boolean; hook?: Vec3 | null }
export interface EnemySnap { id: number; type: EnemyId | 'implosion' | 'seamine' | 'hunk'; p: Vec3; yaw: number; s: string; x?: number[]; target?: string }

export type ClientMsg =
  /** token = persistent profile id (localStorage); tab = per-tab session id (sessionStorage), so two tabs are two players. */
  | { t: 'hello'; v: number; name: string; token?: string; tab?: string; cls: ClassId; device: 'desktop' | 'touch' }
  | { t: 'create'; isPrivate: boolean; difficulty: Difficulty }
  | { t: 'join'; code: string }
  | { t: 'quickplay' }
  | { t: 'leave' }
  | { t: 'ready'; ready: boolean }
  | { t: 'class'; cls: ClassId }
  | { t: 'difficulty'; difficulty: Difficulty }
  | { t: 'start' }
  | { t: 'state'; p: Vec3; v: Vec3; yaw: number; anim: Anim; grounded: boolean; moving: boolean; ability: boolean; statue?: Vec3 | null; glider?: boolean; hook?: Vec3 | null; seq: number }
  | { t: 'collect'; id: number }
  | { t: 'gold'; id: number }
  | { t: 'altar'; id: number }
  | { t: 'vote'; option: number }
  | { t: 'reroll' }
  | { t: 'buy'; option: number }
  | { t: 'skip' }
  | { t: 'beacon' }
  | { t: 'died'; cause: string }
  | { t: 'ring' }
  | { t: 'instrument'; id: number }
  | { t: 'buyClass'; cls: ClassId }
  /** Client self-report for remote debugging (/api/diag). */
  | { t: 'diag'; d: Record<string, unknown> }
  /** Development only (server env DEBUG_COMMANDS=1). */
  | { t: 'debug'; cmd: string; arg?: number }
  | { t: 'ping'; at: number };

export type ServerMsg =
  | { t: 'welcome'; id: string; token: string; serverTime: number }
  | { t: 'error'; message: string }
  | { t: 'lobby'; lobby: LobbyInfo }
  | { t: 'left' }
  | { t: 'run'; run: RunInfo }
  | { t: 'intermission'; info: IntermissionInfo | null }
  | { t: 'level'; params: LevelParams; startAt: number; collected: number[]; goldTaken: number[]; collapse: { startAt: number; speed: number } | null; usedAltars: number[]; passage: { seed: number; at: number }[]; golden: number[]; seaminesGone?: number[]; broken?: { tile: number; until: number }[] }
  | { t: 'snap'; at: number; players: PlayerSnap[]; enemies: EnemySnap[] }
  | { t: 'collected'; id: number; by: string; remaining: number }
  | { t: 'goldTaken'; id: number; by: string; value: number; gold: number }
  | { t: 'collapse'; startAt: number; speed: number }
  | { t: 'altarUsed'; id: number; altar: AltarId; by: string; text: string }
  | { t: 'passage'; seed: number; at: number }
  | { t: 'died'; id: string; cause: string; message: string }
  | { t: 'shield'; id: string; shields: number }
  | { t: 'revived'; ids: string[] }
  | { t: 'beacon'; id: string }
  | { t: 'levelDone'; level: number; tripcoins: number; xp: number }
  | { t: 'over'; level: number; summary: RunSummary }
  | { t: 'fx'; kind: string; data: Record<string, unknown> }
  | { t: 'toast'; text: string; tone?: 'info' | 'good' | 'bad' }
  | { t: 'profile'; profile: Profile }
  | { t: 'pong'; at: number; serverTime: number };

export interface RunSummary {
  levelReached: number;
  difficulty: Difficulty;
  gifts: number;
  gold: number;
  deaths: Record<string, number>;
  enemies: Partial<Record<EnemyId, number>>;
  curses: string[];
  upgrades: string[];
}

export function encode(m: ClientMsg | ServerMsg): string { return JSON.stringify(m); }

export interface Profile {
  tripcoins: number;
  xp: number;
  unlocked: ClassId[];
  stats: {
    runs: number;
    bestLevel: number;
    levelsStandard: number;
    levelsExtreme: number;
    gifts: number;
    deaths: number;
  };
  achievements: string[];
}

export function defaultProfile(): Profile {
  return { tripcoins: 0, xp: 0, unlocked: ['charger', 'diver'], stats: { runs: 0, bestLevel: 0, levelsStandard: 0, levelsExtreme: 0, gifts: 0, deaths: 0 }, achievements: [] };
}

/**
 * Persistent storage for guest profiles (Tripcoins, unlocks, stats) and the
 * leaderboard. Uses PostgreSQL when DATABASE_URL is set; otherwise an in-memory
 * store (data is lost on restart — fine for local development).
 */
import pg from 'pg';
import { defaultProfile, type Profile, type RunSummary } from '@shared/protocol';

export interface LeaderboardRow { level: number; difficulty: string; players: string[]; at: string }

export interface Store {
  getProfile(token: string): Promise<Profile>;
  saveProfile(token: string, p: Profile): Promise<void>;
  recordRun(summary: RunSummary, players: string[]): Promise<void>;
  leaderboard(difficulty: string, limit: number): Promise<LeaderboardRow[]>;
  kind: string;
}

class MemoryStore implements Store {
  kind = 'memory';
  private profiles = new Map<string, Profile>();
  private runs: LeaderboardRow[] = [];
  async getProfile(token: string) { return structuredClone(this.profiles.get(token) ?? defaultProfile()); }
  async saveProfile(token: string, p: Profile) { this.profiles.set(token, structuredClone(p)); }
  async recordRun(s: RunSummary, players: string[]) {
    this.runs.push({ level: s.levelReached, difficulty: s.difficulty, players, at: new Date().toISOString() });
    this.runs.sort((a, b) => b.level - a.level);
    this.runs.length = Math.min(this.runs.length, 500);
  }
  async leaderboard(difficulty: string, limit: number) { return this.runs.filter((r) => r.difficulty === difficulty).slice(0, limit); }
}

class PgStore implements Store {
  kind = 'postgres';
  constructor(private pool: pg.Pool) {}
  static async create(url: string): Promise<PgStore> {
    const pool = new pg.Pool({ connectionString: url, max: 4, ssl: /localhost|127\.0\.0\.1/.test(url) ? undefined : { rejectUnauthorized: false } });
    await pool.query(`CREATE TABLE IF NOT EXISTS profiles (token TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await pool.query(`CREATE TABLE IF NOT EXISTS runs (id SERIAL PRIMARY KEY, level INT NOT NULL, difficulty TEXT NOT NULL, players JSONB NOT NULL, summary JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await pool.query(`CREATE INDEX IF NOT EXISTS runs_diff_level ON runs (difficulty, level DESC)`);
    return new PgStore(pool);
  }
  async getProfile(token: string) {
    const r = await this.pool.query('SELECT data FROM profiles WHERE token = $1', [token]);
    return { ...defaultProfile(), ...(r.rows[0]?.data ?? {}) } as Profile;
  }
  async saveProfile(token: string, p: Profile) {
    await this.pool.query('INSERT INTO profiles (token, data) VALUES ($1, $2) ON CONFLICT (token) DO UPDATE SET data = EXCLUDED.data, updated_at = now()', [token, p]);
  }
  async recordRun(s: RunSummary, players: string[]) {
    await this.pool.query('INSERT INTO runs (level, difficulty, players, summary) VALUES ($1, $2, $3, $4)', [s.levelReached, s.difficulty, JSON.stringify(players), s]);
  }
  async leaderboard(difficulty: string, limit: number) {
    const r = await this.pool.query('SELECT level, difficulty, players, created_at FROM runs WHERE difficulty = $1 ORDER BY level DESC, created_at ASC LIMIT $2', [difficulty, limit]);
    return r.rows.map((x) => ({ level: x.level, difficulty: x.difficulty, players: x.players, at: x.created_at }));
  }
}

export async function createStore(): Promise<Store> {
  const url = process.env.DATABASE_URL;
  if (!url) return new MemoryStore();
  try {
    return await PgStore.create(url);
  } catch (err) {
    console.error('[store] PostgreSQL unavailable, falling back to memory:', (err as Error).message);
    return new MemoryStore();
  }
}

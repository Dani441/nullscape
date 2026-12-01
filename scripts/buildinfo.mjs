// Build identity shown in-game ("fix id") and on /health. Same value for client and server.
import { execSync } from 'node:child_process';

const git = (cmd) => { try { return execSync(`git ${cmd}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; } };

export function buildInfo() {
  const sha = (process.env.RENDER_GIT_COMMIT || process.env.GITHUB_SHA || git('rev-parse HEAD') || 'dev').slice(0, 7);
  const subject = git(`log -1 --format=%s ${sha === 'dev' ? '' : sha}`).slice(0, 80);
  return { sha, subject, builtAt: new Date().toISOString() };
}

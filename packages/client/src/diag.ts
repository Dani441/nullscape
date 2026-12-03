/**
 * Lightweight diagnostics: captures errors and lets the game report its movement state to the
 * server (/api/diag) so problems on real devices can be inspected remotely.
 */
export const diag = {
  errors: [] as string[],
  add(msg: string) {
    const line = msg.slice(0, 300);
    if (this.errors[this.errors.length - 1] === line) return;
    this.errors.push(line);
    if (this.errors.length > 10) this.errors.shift();
    this.onError(line);
  },
  onError: (_m: string) => {},
};

window.addEventListener('error', (e) => diag.add(`${e.message} @ ${e.filename?.split('/').pop()}:${e.lineno}:${e.colno}`));
window.addEventListener('unhandledrejection', (e) => diag.add(`unhandled: ${String((e.reason as Error)?.stack ?? e.reason).slice(0, 300)}`));

/** Run fn; on error record it (with stack) instead of letting it kill the caller. */
export function guard<T>(label: string, fn: () => T): T | undefined {
  try { return fn(); } catch (err) {
    const e = err as Error;
    diag.add(`${label}: ${e?.message ?? e} | ${(e?.stack ?? '').split('\n').slice(1, 4).join(' / ')}`);
    return undefined;
  }
}

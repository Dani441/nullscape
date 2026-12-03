import { net } from './net';
import { input } from './input';
import { app } from './state';
import { Game } from './game/game';
import { UI } from './ui';
import { audio } from './audio';
import { settings } from './settings';
import { buildEnemy } from './game/enemyModels';
import { diag, guard } from './diag';

async function boot() {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui')!;
  input.init(canvas, uiRoot);
  const game = new Game(canvas);
  await game.init();
  const ui = new UI(uiRoot, game);
  net.device = input.layout;
  input.onLayout((l) => { if (net.device !== l) { net.device = l; if (net.connected) net.rehello(); } });

  net.onStatus = (s) => { app.status = s; if (app.screen === 'main') ui.render(); };
  net.on((m) => {
    switch (m.t) {
      case 'profile': {
        app.profile = m.profile;
        if (!app.profile.unlocked.includes(settings.cls)) settings.cls = 'charger';
        if (app.screen === 'main') ui.render();
        break;
      }
      case 'lobby': {
        const prevPhase = app.lobby?.phase;
        app.lobby = m.lobby;
        if (m.lobby.phase === 'lobby') { if (app.screen !== 'summary') app.screen = 'lobby'; }
        else if (m.lobby.phase !== 'over') app.screen = 'game';
        if (prevPhase !== m.lobby.phase || app.screen === 'lobby') ui.render();
        break;
      }
      case 'run': app.run = m.run; break;
      case 'intermission': app.inter = m.info; ui.render(); break;
      case 'over': app.summary = m.summary; app.screen = 'summary'; app.inter = null; audio.setIntensity(0.1); ui.render(); break;
      case 'left': app.lobby = null; app.screen = 'main'; ui.render(); break;
      case 'error': app.error = m.message; ui.toast(m.message, 'bad'); if (app.screen === 'main') ui.render(); break;
      case 'toast': ui.toast(m.text, m.tone); break;
      case 'levelDone': if (m.tripcoins > 0) ui.toast(`Level ${m.level} cleared · +${m.tripcoins} Tripcoins`, 'good'); break;
      case 'welcome': {
        // Join-by-link: ?join=CODE
        const code = new URLSearchParams(location.search).get('join');
        if (code && !app.lobby) { net.send({ t: 'join', code }); history.replaceState(null, '', location.pathname); }
        break;
      }
      default: break;
    }
  });

  let lockLostAt = 0;
  window.addEventListener('keydown', (e) => {
    if (e.code === settings.keys.menu && app.screen === 'game' && performance.now() - lockLostAt > 300) { app.paused = !app.paused; app.menuTab = 'play'; ui.render(); }
    if (e.code === settings.keys.players) ui.setTabList(true);
  });
  window.addEventListener('keyup', (e) => { if (e.code === settings.keys.players) ui.setTabList(false); });
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && app.screen === 'game' && !app.paused && !app.inter && input.layout === 'desktop') { lockLostAt = performance.now(); app.paused = true; ui.render(); } });
  uiRoot.addEventListener('click', (e) => { if ((e.target as HTMLElement).dataset?.a === 'menu') { app.paused = !app.paused; ui.render(); } });

  if (new URLSearchParams(location.search).has('debug')) (window as unknown as Record<string, unknown>).__ns = { game, net, app, input, buildEnemy };
  net.connect();
  ui.render();
  ui.checkServerBuild();
  net.on((m) => { if (m.t === 'welcome') ui.checkServerBuild(); });

  let last = performance.now();
  let diagT = 3;
  diag.onError = (m) => { ui.toast(`Error: ${m.slice(0, 120)}`, 'bad'); net.send({ t: 'diag', d: { error: m, ...guard('diagState', () => game.diagState()) } }); };
  const loop = (t: number) => {
    const dt = Math.min(0.25, (t - last) / 1000); last = t;
    // Never let one error stop the game loop (a stopped loop looks like "can't move").
    requestAnimationFrame(loop);
    guard('frame', () => game.frame(dt));
    guard('hud', () => ui.updateHud());
    diagT -= dt;
    if (app.screen === 'game' && (diagT <= 0 || game.stuckReport)) {
      diagT = 3; game.stuckReport = false;
      net.send({ t: 'diag', d: { ...game.diagState(), errors: diag.errors.slice(-5), build: (window as unknown as { __build?: string }).__build } });
    }
  };
  requestAnimationFrame(loop);
  // Show the menu scene behind the UI.
  void audio;
}

void boot();

/** DOM user interface: menus, lobby, intermissions, HUD, overlays. */
import { CLASSES, CLASS_BY_ID } from '@shared/content/classes';
import { UPGRADES, UPGRADE_BY_ID } from '@shared/content/upgrades';
import { CURSES, CURSE_BY_ID } from '@shared/content/curses';
import { ENEMIES, ENEMY_BY_ID } from '@shared/content/enemies';
import { ALTARS } from '@shared/content/altars';
import type { ClassId, Difficulty, EnemyId } from '@shared/content/types';
import { intermissionsBefore } from '@shared/rules';
import { app } from './state';
import { net } from './net';
import { input } from './input';
import { audio } from './audio';
import { ACTION_LABEL, DEFAULT_KEYS, keyLabel, saveSettings, settings, type Action } from './settings';
import type { Game } from './game/game';
import { autoQuality } from './game/renderer';

declare const __BUILD__: { sha: string; subject: string; builtAt: string };
export const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : { sha: 'dev', subject: '', builtAt: '' };
let serverBuild: { version: string; subject?: string } | null = null;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

export class UI {
  root: HTMLElement;
  private screenEl: HTMLElement;
  private hudEl: HTMLElement;
  private interEl: HTMLElement;
  private toastEl: HTMLElement;
  private feedEl: HTMLElement;
  private overlayEl: HTMLElement;
  private codexTab: 'upgrades' | 'curses' | 'enemies' | 'altars' = 'upgrades';
  private lbDiff: Difficulty = 'standard';
  private lastHudKey = '';
  private tabListVisible = false;

  constructor(root: HTMLElement, private game: Game) {
    this.root = root;
    root.insertAdjacentHTML('afterbegin', `<div class="hud hidden"></div><div class="vignette"></div><div class="inter hidden"></div><div class="screen"></div><div class="overlay"></div><div class="toasts"></div>`);
    this.hudEl = root.querySelector('.hud')!;
    this.interEl = root.querySelector('.inter')!;
    this.screenEl = root.querySelector('.screen')!;
    this.overlayEl = root.querySelector('.overlay')!;
    this.toastEl = root.querySelector('.toasts')!;
    this.feedEl = document.createElement('div'); this.feedEl.className = 'feed';
    root.addEventListener('click', () => audio.unlock(), { capture: true });
    root.addEventListener('touchstart', () => audio.unlock(), { capture: true, passive: true });
    game.onFeed = (t) => this.feed(t);
  }

  toast(text: string, tone: 'info' | 'good' | 'bad' = 'info') {
    const d = document.createElement('div'); d.className = `toast ${tone}`; d.textContent = text;
    this.toastEl.appendChild(d); setTimeout(() => d.remove(), 4000);
    while (this.toastEl.children.length > 4) this.toastEl.firstChild?.remove();
  }
  feed(text: string) {
    const d = document.createElement('div'); d.textContent = text; this.feedEl.prepend(d);
    setTimeout(() => d.remove(), 6000);
    while (this.feedEl.children.length > 6) this.feedEl.lastChild?.remove();
  }

  // ------------------------------------------------------------------ screens
  render() {
    const inGame = app.screen === 'game';
    this.screenEl.classList.toggle('hidden', inGame && !app.paused);
    this.hudEl.classList.toggle('hidden', !inGame);
    input.setEnabled(inGame && !app.paused && !app.inter);
    if (app.screen === 'main') this.screenEl.innerHTML = this.mainMenu();
    else if (app.screen === 'lobby') this.screenEl.innerHTML = this.lobbyScreen();
    else if (app.screen === 'summary') this.screenEl.innerHTML = this.summaryScreen();
    else if (app.paused) this.screenEl.innerHTML = this.pauseMenu();
    this.bind(this.screenEl);
    this.renderInter();
  }

  private header() {
    return `<div><h1 class="title">NULLSCAPE</h1><div class="subtitle">DELUSIONAL DESCENSION · WEB</div></div>`;
  }

  private mainMenu(): string {
    const tab = app.menuTab;
    const btn = (id: string, label: string, k = '') => `<button class="btn ${tab === id ? 'primary' : ''}" data-tab="${id}">${label}<span class="k">${k}</span></button>`;
    const status = app.status === 'online' ? '<span class="tag good">ONLINE</span>' : app.status === 'connecting' ? '<span class="tag gold">CONNECTING…</span>' : '<span class="tag bad">OFFLINE — retrying</span>';
    return `<div class="menu">
      <div>${this.header()}
        <div class="stack">
          ${btn('play', 'Play')}
          ${btn('join', 'Join lobby')}
          ${btn('classes', 'Classes', CLASS_BY_ID[settings.cls].name)}
          ${btn('codex', 'Upgrades & Codex')}
          ${btn('stats', 'Statistics')}
          ${btn('leaderboard', 'Leaderboards')}
          ${btn('settings', 'Settings')}
        </div>
        <div class="row" style="margin-top:14px">${status}<span class="tag gold">${app.profile.tripcoins.toFixed(2)} TRIPCOINS</span></div>
      </div>
      <div class="panel">${this.menuPanel()}</div>
    </div><div class="footer">Fan-made recreation · original assets · not affiliated with the Nullscape team or Roblox</div>${this.buildBadge()}`;
  }

  private buildBadge(): string {
    const s = serverBuild;
    const match = s && s.version === BUILD.sha;
    const server = !s ? '<span class="dim">server: checking…</span>'
      : match ? '<span class="ok">server ✓ same build</span>'
      : `<span class="warn">server is on ${esc(s.version)} — refresh the page</span>`;
    return `<div class="build"><b>Fix ${esc(BUILD.sha)}</b>${BUILD.subject ? ` · ${esc(BUILD.subject)}` : ''}<br>${server}</div>`;
  }

  checkServerBuild() {
    fetch(`${import.meta.env.VITE_SERVER_URL ?? ''}/health`, { cache: 'no-store' }).then((r) => r.json()).then((h: { version: string; subject?: string }) => {
      serverBuild = h;
      const el = this.screenEl.querySelector('.build'); if (el) el.outerHTML = this.buildBadge();
    }).catch(() => {});
  }

  private menuPanel(): string {
    switch (app.menuTab) {
      case 'play': return `<h2>Play</h2>
        <div class="stack">
          <label class="dim">Display name</label>
          <input type="text" id="name" maxlength="16" value="${esc(settings.name)}" placeholder="Your name" />
          <h3>Create a run</h3>
          <div class="row">
            <select id="diff"><option value="casual">Casual</option><option value="standard" selected>Standard</option><option value="extreme">Extreme</option></select>
            <button class="btn primary" data-act="create-private">Private lobby</button>
            <button class="btn" data-act="create-public">Public lobby</button>
          </div>
          <h3>Or</h3>
          <button class="btn" data-act="quickplay">Quick play (public)</button>
          <p class="dim" style="font-size:13px;line-height:1.5">Collect every gift to open the beacon. When the level collapses, grab Golden Gifts and escape into the beacon. Survive as long as you can — every level adds enemies, curses and chaos.</p>
        </div>`;
      case 'join': return `<h2>Join a lobby</h2><div class="stack">
          <div class="row"><input type="text" id="code" maxlength="5" placeholder="CODE" style="text-transform:uppercase;letter-spacing:.3em;width:160px" /><button class="btn primary" data-act="join">Join</button></div>
          ${app.error ? `<span class="tag bad">${esc(app.error)}</span>` : ''}
          <h3>Public lobbies</h3><div id="lobbies" class="stack dim">Loading…</div></div>`;
      case 'classes': return `<h2>Classes</h2><div class="grid">${CLASSES.map((c) => {
          const owned = app.profile.unlocked.includes(c.id);
          const price = c.unlock.kind === 'tripcoins' ? `${c.unlock.cost} Tripcoins` : c.unlock.kind === 'achievement' ? c.unlock.text : 'Free';
          return `<div class="card ${settings.cls === c.id ? 'sel' : ''} ${owned ? '' : 'locked'}">
            <div class="row between"><span class="name">${c.name}</span>${owned ? '<span class="tag good">OWNED</span>' : `<span class="tag">${esc(price)}</span>`}</div>
            <div class="desc">${esc(c.description)}</div>
            <div class="desc"><b>E</b> ${esc(c.ability)}</div><div class="desc"><b>R</b> ${esc(c.altAbility)}</div>
            ${owned ? `<button class="btn small" data-class="${c.id}">${settings.cls === c.id ? 'Selected' : 'Select'}</button>` : c.unlock.kind === 'tripcoins' ? `<button class="btn small" data-buyclass="${c.id}" ${app.profile.tripcoins < c.unlock.cost ? 'disabled' : ''}>Buy</button>` : ''}
          </div>`; }).join('')}</div>`;
      case 'codex': return this.codex();
      case 'stats': {
        const s = app.profile.stats;
        return `<h2>Statistics</h2><div class="grid">
          ${[['Runs', s.runs], ['Best level', s.bestLevel], ['Standard levels', s.levelsStandard], ['Extreme levels', s.levelsExtreme], ['Gifts', s.gifts], ['Deaths', s.deaths], ['XP', app.profile.xp], ['Tripcoins', app.profile.tripcoins.toFixed(2)]].map(([k, v]) => `<div class="card"><span class="dim">${k}</span><span class="name mono" style="font-size:22px">${v}</span></div>`).join('')}
          </div><h3>Achievements</h3><div class="stack">${app.profile.achievements.length ? app.profile.achievements.map((a) => `<span class="tag good">${esc(a)}</span>`).join('') : '<span class="dim">None yet — complete 25 Standard levels to unlock Wanted, 25 Extreme levels for Prisoner.</span>'}</div>`;
      }
      case 'leaderboard': return `<h2>Leaderboards</h2><div class="tabs">${(['casual', 'standard', 'extreme'] as Difficulty[]).map((d) => `<button class="btn small ${this.lbDiff === d ? 'on' : ''}" data-lb="${d}">${d}</button>`).join('')}</div><div id="lb" class="dim">Loading…</div>`;
      case 'settings': return this.settingsPanel();
    }
  }

  private codex(): string {
    const tabs = (['upgrades', 'curses', 'enemies', 'altars'] as const).map((t) => `<button class="btn small ${this.codexTab === t ? 'on' : ''}" data-codex="${t}">${t}</button>`).join('');
    const status = (s: string) => `<span class="tag ${s === 'implemented' ? 'good' : s === 'partial' ? 'gold' : s === 'removed' ? 'bad' : ''}">${s}</span>`;
    let cards = '';
    if (this.codexTab === 'upgrades') cards = UPGRADES.map((u) => `<div class="card upgrade"><div class="row between"><span class="name">${u.name}</span>${status(u.status)}</div><div class="desc">${esc(u.description)}</div><div class="row"><span class="tag">Lv ${u.minLevel}+</span><span class="tag">max ${u.maxStack}</span><span class="tag gold">${u.basePrice.map((p) => p ?? '?').join(' / ')}</span></div></div>`).join('');
    if (this.codexTab === 'curses') cards = CURSES.map((c) => `<div class="card curse"><div class="row between"><span class="name">${c.name}</span>${status(c.status)}</div><div class="desc">${esc(c.description)}</div><div class="row"><span class="tag">${c.greater ? 'GREATER' : 'Curse'}</span><span class="tag">Lv ${c.minLevel}+</span>${c.requiresEnemy ? `<span class="tag bad">${ENEMY_BY_ID[c.requiresEnemy].name}</span>` : ''}</div></div>`).join('');
    if (this.codexTab === 'enemies') cards = ENEMIES.map((e) => `<div class="card enemy"><div class="row between"><span class="name">${e.name}</span>${status(e.status)}</div><div class="desc">${esc(e.description)}</div><div class="row"><span class="tag">Lv ${e.minLevel}+</span><span class="tag">cap ${e.maxStack}</span></div></div>`).join('');
    if (this.codexTab === 'altars') cards = ALTARS.map((a) => `<div class="card"><div class="row between"><span class="name">${a.name}</span>${status(a.status)}</div><div class="desc">${esc(a.description)}</div><div class="row"><span class="tag">Lv ${a.minLevel}+</span>${a.echoable ? '<span class="tag">echoable</span>' : ''}</div></div>`).join('');
    return `<h2>Codex</h2><div class="tabs">${tabs}</div><div class="scroll"><div class="grid">${cards}</div></div>`;
  }

  private settingsPanel(): string {
    const keys = (Object.keys(DEFAULT_KEYS) as Action[]).map((a) => `<div class="row between"><span>${ACTION_LABEL[a]}</span><button class="btn small kbd" data-bind="${a}">${keyLabel(settings.keys[a])}</button></div>`).join('');
    const slider = (id: keyof typeof settings, label: string, min: number, max: number, step: number) => `<div class="row between"><span>${label}</span><input type="range" data-set="${id}" min="${min}" max="${max}" step="${step}" value="${settings[id] as number}" /></div>`;
    const q = settings.quality ?? 'auto';
    return `<h2>Settings</h2><div class="scroll stack">
      <h3>Audio</h3>${slider('music', 'Music', 0, 1, 0.05)}${slider('sfx', 'Sound effects', 0, 1, 0.05)}${slider('ambient', 'Ambient', 0, 1, 0.05)}
      <h3>Graphics</h3><div class="row between"><span>Quality</span><select data-sel="quality">${['auto', 'low', 'medium', 'high'].map((o) => `<option ${o === q ? 'selected' : ''}>${o}</option>`).join('')}</select></div>
      ${slider('fov', 'Field of view', 60, 100, 1)}
      ${slider('camDist', 'Camera distance (mouse wheel)', 2.5, 14, 0.5)}
      <h3>Controls</h3>
      <div class="row between"><span>Input layout</span><select data-sel="layout">${['auto', 'desktop', 'touch'].map((o) => `<option ${o === settings.layout ? 'selected' : ''}>${o}</option>`).join('')}</select></div>
      <div class="row between"><span>Auto-sprint</span><select data-sel="autosprint">${['device default', 'on', 'off'].map((o) => `<option ${(settings.autosprint === null ? 'device default' : settings.autosprint ? 'on' : 'off') === o ? 'selected' : ''}>${o}</option>`).join('')}</select></div>
      ${slider('sensitivity', 'Camera sensitivity', 0.2, 3, 0.05)}
      <div class="row between"><span>Invert camera Y</span><input type="checkbox" data-check="invertY" ${settings.invertY ? 'checked' : ''}/></div>
      <h3>Key bindings</h3>${keys}
      <button class="btn small" data-act="reset-keys">Reset to original controls</button>
    </div>`;
  }

  private lobbyScreen(): string {
    const L = app.lobby!;
    const host = L.hostId === net.id;
    const me = L.players.find((p) => p.id === net.id);
    const players = L.players.map((p) => `<div class="pl"><span class="dot" style="background:${hex(p.color)}"></span><b>${esc(p.name)}</b><span class="tag">${CLASS_BY_ID[p.cls].name}</span><span class="tag">${p.device === 'touch' ? 'touch' : 'pc'}</span>${p.id === L.hostId ? '<span class="tag gold">HOST</span>' : ''}${p.ready ? '<span class="tag good">READY</span>' : ''}${p.connected ? '' : '<span class="tag bad">reconnecting</span>'}</div>`).join('');
    const owned = CLASSES.filter((c) => app.profile.unlocked.includes(c.id));
    return `<div class="menu"><div>${this.header()}
        <div class="panel"><h2>Lobby code</h2><div class="code">${L.code}</div>
        <div class="row" style="margin-top:10px"><button class="btn small" data-act="copy">Copy invite link</button><span class="tag">${L.isPrivate ? 'PRIVATE' : 'PUBLIC'}</span></div></div>
      </div>
      <div class="panel stack"><h2>Players ${L.players.length}/8</h2><div class="players">${players}</div>
        <h3>Class</h3><div class="row">${owned.map((c) => `<button class="btn small ${me?.cls === c.id ? 'primary' : ''}" data-lclass="${c.id}">${c.name}</button>`).join('')}</div>
        <h3>Difficulty</h3><div class="row">${(['casual', 'standard', 'extreme'] as Difficulty[]).map((d) => `<button class="btn small ${L.difficulty === d ? 'primary' : ''}" data-diff="${d}" ${host ? '' : 'disabled'}>${d}</button>`).join('')}</div>
        <div class="row" style="margin-top:12px">
          <button class="btn" data-act="ready">${me?.ready ? 'Not ready' : 'Ready'}</button>
          ${host ? `<button class="btn primary" data-act="start">Start run</button>` : '<span class="dim">Waiting for the host to start…</span>'}
          <button class="btn" data-act="leave">Leave</button>
        </div>
      </div></div>`;
  }

  private summaryScreen(): string {
    const s = app.summary!;
    const list = (ids: string[], name: (x: string) => string) => ids.map((x) => `<span class="tag">${esc(name(x))}</span>`).join(' ') || '<span class="dim">none</span>';
    return `<div class="panel" style="width:min(720px,100%)"><h2>Run over</h2>
      <div class="row"><span class="code">LEVEL ${s.levelReached}</span><span class="tag">${s.difficulty}</span></div>
      <div class="grid" style="margin-top:12px">${[['Gifts', s.gifts], ['Golden Gifts', s.gold]].map(([k, v]) => `<div class="card"><span class="dim">${k}</span><span class="name mono">${v}</span></div>`).join('')}</div>
      <h3>Enemies</h3><div class="row">${Object.entries(s.enemies).map(([k, v]) => `<span class="tag bad">${ENEMY_BY_ID[k as EnemyId]?.name ?? k} ×${v}</span>`).join(' ')}</div>
      <h3>Curses</h3><div class="row">${list(s.curses, (x) => CURSE_BY_ID[x]?.name ?? x)}</div>
      <h3>Upgrades</h3><div class="row">${list(s.upgrades, (x) => UPGRADE_BY_ID[x]?.name ?? x)}</div>
      <h3>Deaths</h3><div class="row">${Object.entries(s.deaths).map(([k, v]) => `<span class="tag">${esc(k)} ×${v}</span>`).join(' ') || '<span class="dim">—</span>'}</div>
      <div class="row" style="margin-top:16px"><button class="btn primary" data-act="to-lobby">Back to lobby</button><button class="btn" data-act="leave">Main menu</button></div></div>`;
  }

  private pauseMenu(): string {
    return `<div class="panel stack" style="width:min(420px,100%)"><h2>Paused</h2><p class="dim" style="margin:0">The run keeps going — other players are still playing.</p>
      <button class="btn primary" data-act="resume">Resume</button>
      <button class="btn" data-act="pause-settings">Settings</button>
      <button class="btn" data-act="leave">Leave run</button>
      ${app.menuTab === 'settings' ? `<div>${this.settingsPanel()}</div>` : ''}</div>`;
  }

  // ------------------------------------------------------------------ intermission
  renderInter() {
    const I = app.inter;
    const show = !!I && app.screen === 'game';
    this.interEl.classList.toggle('hidden', !show);
    if (!show || !I) return;
    const myVote = I.votes[net.id];
    const voters = (o: number) => Object.entries(I.votes).filter(([, v]) => v === o).map(([id]) => app.lobby?.players.find((p) => p.id === id)).filter(Boolean).map((p) => `<span class="dot" style="background:${hex(p!.color)}" title="${esc(p!.name)}"></span>`).join('');
    const run = app.run;
    let body = '';
    const title = { enemy: 'Choose an enemy', curse: 'Choose a curse', greater: 'Choose a GREATER curse', shop: 'Upgrade shop', chaos: 'CHAOS' }[I.kind];
    if (I.kind === 'shop') {
      const prisoner = app.lobby?.players.find((p) => p.id === net.id)?.cls === 'prisoner';
      body = `<div class="row between"><span class="gold mono">${run?.gold ?? 0} Golden Gifts</span><span class="dim">Purchases apply to the whole team.</span></div>
        <div class="opts" style="margin-top:10px">${I.options.map((id, i) => { const u = UPGRADE_BY_ID[id]!; const price = I.prices?.[i] ?? 0; const owned = run?.upgrades.filter((x) => x === id).length ?? 0;
          return `<div class="card upgrade"><div class="row between"><span class="name">${u.name}</span><span class="tag gold">${price}${u.basePrice.some((p) => p === null) ? '*' : ''}</span></div><div class="desc">${esc(u.description)}</div><div class="row"><span class="tag">${owned}/${u.maxStack}</span>${u.status === 'partial' ? '<span class="tag gold">partial</span>' : ''}</div><button class="btn small" data-buy="${i}" ${(run?.gold ?? 0) < price || prisoner ? 'disabled' : ''}>Buy</button></div>`; }).join('')}</div>
        <div class="row" style="margin-top:12px"><button class="btn primary" data-act="skip">${myVote === -1 ? 'Waiting for others…' : 'Continue'}</button></div>`;
    } else {
      const describe = (id: string) => {
        if (I.kind === 'enemy') { const e = ENEMY_BY_ID[id as EnemyId]; return { name: e?.name ?? id, desc: e?.description ?? '', cls: 'enemy', tags: `<span class="tag">have ${run?.enemies[id as EnemyId] ?? 0}</span>` }; }
        if (I.kind === 'chaos') { const [k, v] = id.split(':') as [string, string]; if (k === 'enemy') { const e = ENEMY_BY_ID[v as EnemyId]; return { name: e?.name ?? v, desc: e?.description ?? '', cls: 'enemy', tags: '<span class="tag bad">enemy</span>' }; } const c = CURSE_BY_ID[v]; return { name: c?.name ?? v, desc: c?.description ?? '', cls: 'curse', tags: `<span class="tag">${c?.greater ? 'greater' : 'curse'}</span>` }; }
        const c = CURSE_BY_ID[id]; return { name: c?.name ?? id, desc: c?.description ?? '', cls: 'curse', tags: c?.requiresEnemy ? `<span class="tag bad">${ENEMY_BY_ID[c.requiresEnemy].name}</span>` : '' };
      };
      body = `<div class="opts">${I.options.map((id, i) => { const d = describe(id); return `<div class="card opt ${d.cls} ${myVote === i ? 'sel' : ''}" data-vote="${i}"><div class="name">${esc(d.name)}</div><div class="desc">${esc(d.desc)}</div><div class="row">${d.tags}</div><div class="votes">${voters(i)}</div></div>`; }).join('')}</div>
        <div class="row" style="margin-top:12px">${I.rerollable ? `<button class="btn small" data-act="reroll">Reroll (${I.kind === 'enemy' ? run?.rerolls.enemy : run?.rerolls.curse} left)</button>` : ''}<span class="dim">Majority vote · ties are random</span></div>`;
    }
    const next = run ? intermissionsBefore(run.level, run.difficulty).join(' → ') : '';
    this.interEl.innerHTML = `<div class="panel"><div class="row between"><h2>${title} · Level ${run?.level ?? ''}</h2><span class="timer" data-endsat="${I.endsAt}"></span></div><div class="dim" style="font-size:12px;margin-bottom:10px">${next}</div>${body}</div>`;
    this.bind(this.interEl);
  }

  // ------------------------------------------------------------------ HUD (per frame)
  updateHud() {
    const timer = this.interEl.querySelector('.timer') as HTMLElement | null;
    if (timer) timer.textContent = `${Math.max(0, Math.ceil(Number(timer.dataset.endsat) - net.serverNow()))}s`;
    if (app.screen !== 'game') return;
    const h = this.game.hud; const run = app.run; const L = app.lobby;
    const ic = (cls: string, text: string, tip = '') => `<span class="ic ${cls}" title="${esc(tip)}">${esc(text)}</span>`;
    const upgrades = Object.entries((run?.upgrades ?? []).reduce<Record<string, number>>((a, u) => ((a[u] = (a[u] ?? 0) + 1), a), {})).map(([u, n]) => ic('u', `${UPGRADE_BY_ID[u]?.name ?? u}${n > 1 ? ` ×${n}` : ''}`)).join('');
    const group = (list: string[]) => Object.entries(list.reduce<Record<string, number>>((a, c) => ((a[c] = (a[c] ?? 0) + 1), a), {}));
    const curses = [...group(run?.curses ?? []).map(([c, n]) => ic('c', `${CURSE_BY_ID[c]?.name ?? c}${n > 1 ? ` ×${n}` : ''}`)), ...group(run?.tempCurses ?? []).map(([c, n]) => ic('c t', `${CURSE_BY_ID[c]?.name ?? c}${n > 1 ? ` ×${n}` : ''}`, 'temporary'))].join('');
    const enemies = Object.entries(run?.enemies ?? {}).map(([e, n]) => ic('e', `${ENEMY_BY_ID[e as EnemyId]?.name ?? e}${(n ?? 0) > 1 ? ` ×${n}` : ''}`)).join('') + Object.entries(run?.tempEnemies ?? {}).map(([e, n]) => ic('e t', `${ENEMY_BY_ID[e as EnemyId]?.name ?? e} ×${n}`, 'temporary')).join('');
    const team = (L?.players ?? []).map((p) => `<div class="pl"><span class="dot" style="background:${hex(p.color)}"></span>${esc(p.name)} ${!p.connected ? '⚠' : p.inBeacon ? '✦' : p.alive ? '' : '✖'}${p.shields ? ` 🛡${p.shields}` : ''}</div>`).join('');
    const meCls = L?.players.find((p) => p.id === net.id)?.cls ?? 'charger';
    const bars = [
      h.spirit >= 0 ? `<div class="dim" style="font-size:11px">SPIRIT</div><div class="bar"><i style="width:${(h.spirit * 100).toFixed(0)}%"></i></div>` : '',
      h.glide >= 0 ? `<div class="dim" style="font-size:11px">GLIDE</div><div class="bar"><i style="width:${(h.glide * 100).toFixed(0)}%"></i></div>` : '',
      h.charge > 0 ? `<div class="dim" style="font-size:11px">CHARGE ${h.charge.toFixed(1)}s</div>` : '',
    ].join('');
    const counter = h.countdown > 0 ? `${Math.ceil(h.countdown)}` : h.collapse ? (h.beaconOpen ? 'ESCAPE' : 'COLLECT GOLD') : `${h.remaining}`;
    const stuck = this.game.stuckReason ? `Can't move: ${this.game.stuckReason}` : '';
    const status = h.dead ? `YOU DIED${h.spectating ? ` — spectating ${esc(h.spectating)} (${input.layout === 'touch' ? 'tap JUMP' : 'Q / Space'} to switch)` : ''}` : h.inBeacon ? `ESCAPED${h.spectating ? ` — spectating ${esc(h.spectating)}` : ''}` : '';
    const key = JSON.stringify([stuck, counter, h.collapse, run?.level, run?.gold, upgrades.length, curses.length, enemies.length, team, bars, h.prompt, status, h.centerMsg, h.operator, h.kolona, h.hunk, h.heavyFlesh, h.fleshed, h.panic, h.shields, h.huskPresence, h.rain, this.tabListVisible]);
    if (key !== this.lastHudKey) {
      this.lastHudKey = key;
      this.hudEl.innerHTML = `
        <div class="tl"><div class="level">LEVEL ${run?.level ?? '-'}</div><div class="gold">◆ ${run?.gold ?? 0} <span class="dim">· yield ×${(run?.yield ?? 1).toFixed(2)}</span></div>
          <div class="dim" style="font-size:12px">${CLASS_BY_ID[meCls].name}${h.shields ? ` · 🛡 ${h.shields}` : ''}${h.fleshed ? ` · <b style="color:#ff4f6d">${h.heavyFlesh ? 'HEAVY FLESH — NO ABILITIES' : 'FLESHED'}</b>` : ''}${h.panic ? ' · <b style="color:#ffcf4d">PANIC</b>' : ''}</div>${bars}
          <div class="team">${team}</div></div>
        <div class="tr"><div class="icons">${enemies}</div><div class="icons">${curses}</div><div class="icons">${upgrades}</div></div>
        <div class="bc">${stuck ? `<div class="prompt" style="border-color:#ff4f6d">${esc(stuck)}</div>` : ''}${h.prompt ? `<div class="prompt">${esc(h.prompt)}</div>` : ''}${status ? `<div class="prompt">${status}</div>` : ''}<div class="counter ${h.collapse ? 'collapse' : ''}">${counter}</div></div>
        ${h.centerMsg ? `<div class="center-msg">${esc(h.centerMsg)}</div>` : ''}
        ${h.operator ? `<div class="face ${h.operator.state}"><div class="lamp"><i></i><i></i></div><div class="mono" style="font-size:11px">${h.operator.state === 'green' ? 'STAND STILL' : 'STOP!'}${h.operator.left > 1 ? ` ×${h.operator.left}` : ''}</div></div>` : ''}
        ${h.kolona ? `<div class="kolona">${h.kolona.show || h.kolona.count}</div>` : ''}
        ${h.hunk ? `<div class="hunk ${h.hunk.rage ? 'rage' : ''}">${h.hunk.rage ? 'RUN' : h.hunk.left}</div>` : ''}
        ${h.rain ? `<div class="center-msg" style="top:40%;color:#6fe3ff">${h.rain === 2 ? 'RAIN — STAY GROUNDED' : 'RAIN INCOMING'}</div>` : ''}
        ${input.layout === 'desktop' && !input.pointerLocked() ? '<div class="center-msg" style="top:auto;bottom:120px;font-size:13px;opacity:.6;font-weight:400">Click the game to control the camera · Esc to pause</div>' : ''}
        ${input.layout === 'desktop' || meCls === 'grappler' ? '<div class="crosshair"></div>' : ''}`;
      this.hudEl.appendChild(this.feedEl);
    }
    const vig = this.root.querySelector('.vignette') as HTMLElement;
    const red = h.fleshed ? 'rgba(140,10,30,0.35)' : 'transparent';
    vig.style.background = h.darken > 0.01 ? `rgba(0,0,0,${Math.min(0.85, h.darken * 0.85)})` : h.huskPresence ? `radial-gradient(circle at 50% 45%, transparent 40%, rgba(58,29,77,0.55) 100%)` : `radial-gradient(circle, transparent 55%, ${red} 100%)`;
    // Touch ability labels per class.
    const ab: Record<ClassId, [string, string]> = { charger: ['CHARGE', 'PLATFORM'], diver: ['DIVE', 'POWER'], spirit: ['SPIRIT', 'FLING'], grappler: ['HOOK', 'REEL'], glider: ['GLIDE', ''], wanted: ['STOP', 'SUPER'], prisoner: ['', ''] };
    const [a1, a2] = ab[meCls];
    input.setTouchLabel('ability', a1, !!a1); input.setTouchLabel('alt', a2, !!a2); input.setTouchLabel('interact', 'USE', !!h.prompt);
  }

  // ------------------------------------------------------------------ events
  private bind(scope: HTMLElement) {
    scope.querySelectorAll<HTMLElement>('[data-tab]').forEach((el) => el.onclick = () => { audio.play('click'); app.menuTab = el.dataset.tab as typeof app.menuTab; app.error = ''; this.render(); this.afterTab(); });
    scope.querySelectorAll<HTMLElement>('[data-codex]').forEach((el) => el.onclick = () => { this.codexTab = el.dataset.codex as typeof this.codexTab; this.render(); });
    scope.querySelectorAll<HTMLElement>('[data-lb]').forEach((el) => el.onclick = () => { this.lbDiff = el.dataset.lb as Difficulty; this.render(); this.afterTab(); });
    scope.querySelectorAll<HTMLElement>('[data-class]').forEach((el) => el.onclick = () => { settings.cls = el.dataset.class as ClassId; saveSettings(); net.send({ t: 'class', cls: settings.cls }); this.render(); });
    scope.querySelectorAll<HTMLElement>('[data-lclass]').forEach((el) => el.onclick = () => { settings.cls = el.dataset.lclass as ClassId; saveSettings(); net.send({ t: 'class', cls: settings.cls }); });
    scope.querySelectorAll<HTMLElement>('[data-buyclass]').forEach((el) => el.onclick = () => net.send({ t: 'buyClass', cls: el.dataset.buyclass as ClassId }));
    scope.querySelectorAll<HTMLElement>('[data-diff]').forEach((el) => el.onclick = () => net.send({ t: 'difficulty', difficulty: el.dataset.diff as Difficulty }));
    scope.querySelectorAll<HTMLElement>('[data-vote]').forEach((el) => el.onclick = () => { audio.play('vote'); net.send({ t: 'vote', option: Number(el.dataset.vote) }); });
    scope.querySelectorAll<HTMLElement>('[data-buy]').forEach((el) => el.onclick = () => { audio.play('buy'); net.send({ t: 'buy', option: Number(el.dataset.buy) }); });
    scope.querySelectorAll<HTMLElement>('[data-bind]').forEach((el) => el.onclick = () => {
      el.textContent = 'press a key…';
      input.rebinding = (code) => { settings.keys[el.dataset.bind as Action] = code; saveSettings(); this.render(); };
    });
    scope.querySelectorAll<HTMLInputElement>('[data-set]').forEach((el) => el.oninput = () => { (settings as unknown as Record<string, number>)[el.dataset.set!] = Number(el.value); saveSettings(); if (el.dataset.set === 'fov') this.game.r.resize(); });
    scope.querySelectorAll<HTMLInputElement>('[data-check]').forEach((el) => el.onchange = () => { (settings as unknown as Record<string, boolean>)[el.dataset.check!] = el.checked; saveSettings(); });
    scope.querySelectorAll<HTMLSelectElement>('[data-sel]').forEach((el) => el.onchange = () => {
      const k = el.dataset.sel!;
      if (k === 'quality') { settings.quality = el.value === 'auto' ? null : (el.value as 'low'); this.game.r.setQuality(settings.quality ?? autoQuality()); }
      if (k === 'layout') { settings.layout = el.value as 'auto'; input.refreshLayout(); net.device = input.layout; }
      if (k === 'autosprint') settings.autosprint = el.value === 'on' ? true : el.value === 'off' ? false : null;
      saveSettings();
    });
    const name = scope.querySelector<HTMLInputElement>('#name');
    if (name) name.onchange = () => { settings.name = name.value.trim().slice(0, 16); saveSettings(); net.rehello(); };
    scope.querySelectorAll<HTMLElement>('[data-act]').forEach((el) => el.onclick = () => { audio.play('click'); this.act(el.dataset.act!); });
  }

  private ensureName() {
    const n = this.screenEl.querySelector<HTMLInputElement>('#name');
    if (n && n.value.trim() && n.value.trim() !== settings.name) { settings.name = n.value.trim().slice(0, 16); saveSettings(); net.rehello(); }
    if (!settings.name) { settings.name = `Player${Math.floor(Math.random() * 900 + 100)}`; saveSettings(); net.rehello(); }
  }

  private act(a: string) {
    const diff = (this.screenEl.querySelector<HTMLSelectElement>('#diff')?.value ?? 'standard') as Difficulty;
    switch (a) {
      case 'create-private': this.ensureName(); net.send({ t: 'create', isPrivate: true, difficulty: diff }); break;
      case 'create-public': this.ensureName(); net.send({ t: 'create', isPrivate: false, difficulty: diff }); break;
      case 'quickplay': this.ensureName(); net.send({ t: 'quickplay' }); break;
      case 'join': { this.ensureName(); const c = this.screenEl.querySelector<HTMLInputElement>('#code')?.value ?? ''; net.send({ t: 'join', code: c.toUpperCase() }); break; }
      case 'ready': net.send({ t: 'ready', ready: !app.lobby?.players.find((p) => p.id === net.id)?.ready }); break;
      case 'start': net.send({ t: 'start' }); break;
      case 'leave': net.send({ t: 'leave' }); app.lobby = null; app.run = null; app.inter = null; app.screen = 'main'; app.paused = false; this.game.unloadLevel(); this.render(); break;
      case 'copy': { const url = `${location.origin}/?join=${app.lobby?.code}`; void navigator.clipboard?.writeText(url); this.toast('Invite link copied', 'good'); break; }
      case 'skip': net.send({ t: 'skip' }); break;
      case 'reroll': net.send({ t: 'reroll' }); break;
      case 'resume': app.paused = false; app.menuTab = 'play'; this.render(); break;
      case 'pause-settings': app.menuTab = app.menuTab === 'settings' ? 'play' : 'settings'; this.render(); break;
      case 'to-lobby': app.screen = app.lobby ? 'lobby' : 'main'; this.render(); break;
      case 'reset-keys': settings.keys = { ...DEFAULT_KEYS }; saveSettings(); this.render(); break;
    }
  }

  afterTab() {
    if (app.screen === 'main' && app.menuTab === 'join') {
      fetch(`${import.meta.env.VITE_SERVER_URL ?? ''}/api/lobbies`).then((r) => r.json()).then((list: { code: string; players: number; max: number; phase: string; level: number; difficulty: string }[]) => {
        const el = this.screenEl.querySelector('#lobbies'); if (!el) return;
        el.innerHTML = list.length ? list.map((l) => `<button class="btn small" data-joincode="${l.code}">${l.code} · ${l.players}/${l.max} · ${l.difficulty} · ${l.phase === 'lobby' ? 'in lobby' : `level ${l.level}`}<span class="k">JOIN</span></button>`).join('') : 'No public lobbies right now — create one!';
        el.querySelectorAll<HTMLElement>('[data-joincode]').forEach((b) => b.onclick = () => { this.ensureName(); net.send({ t: 'join', code: b.dataset.joincode! }); });
      }).catch(() => {});
    }
    if (app.screen === 'main' && app.menuTab === 'leaderboard') {
      fetch(`${import.meta.env.VITE_SERVER_URL ?? ''}/api/leaderboard?difficulty=${this.lbDiff}`).then((r) => r.json()).then((rows: { level: number; players: string[]; at: string }[]) => {
        const el = this.screenEl.querySelector('#lb'); if (!el) return;
        el.innerHTML = rows.length ? `<table class="lb">${rows.map((r, i) => `<tr><td class="mono">#${i + 1}</td><td class="mono">Lv ${r.level}</td><td>${r.players.map(esc).join(', ')}</td><td class="dim">${new Date(r.at).toLocaleDateString()}</td></tr>`).join('')}</table>` : 'No runs recorded yet.';
      }).catch(() => {});
    }
  }

  setTabList(v: boolean) { this.tabListVisible = v; }
}

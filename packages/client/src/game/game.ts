/**
 * Game session: owns the 3D world for the current level and reconciles it with
 * authoritative server messages. One instance lives for the whole app; levels
 * are swapped in and out.
 */
import * as THREE from 'three';
import { generateLevel, type Box, type LevelLayout } from '@shared/levelgen';
import { GIFT, MOVE, NET } from '@shared/constants';
import type { Anim, ServerMsg, Vec3 } from '@shared/protocol';
import { ALTAR_BY_ID } from '@shared/content/altars';
import { isTileGone, overVoid } from '@shared/world';
import { net } from '../net';
import { input } from '../input';
import { audio } from '../audio';
import { app } from '../state';
import { saveSettings, settings } from '../settings';
import { Renderer } from './renderer';
import { Physics, initPhysics, CENTER_OFFSET } from './physics';
import { LocalPlayer } from './localPlayer';
import { LevelView } from './levelView';
import { Avatar } from './avatars';
import { EnemyView } from './enemyView';
import { Fx } from './fx';

export interface HudState {
  remaining: number; total: number; collapse: boolean; beaconOpen: boolean; countdown: number;
  prompt: string; dead: boolean; inBeacon: boolean; spectating: string; spirit: number; glide: number; charge: number;
  fleshed: boolean; panic: boolean; shields: number; centerMsg: string; operator: { state: string; left: number } | null; kolona: { show: number; count: number } | null;
  darken: number; huskPresence: boolean; rain: number; ability: string; hunk: { left: number; rage: boolean } | null; heavyFlesh: boolean;
}

export class Game {
  r: Renderer;
  physics!: Physics;
  me!: LocalPlayer;
  fx: Fx;
  level: LevelView | null = null;
  layout: LevelLayout | null = null;
  enemies: EnemyView;
  private meAvatar: Avatar | null = null;
  private avatars = new Map<string, Avatar>();
  private collapse: { startAt: number; speed: number } | null = null;
  private beaconOpen = false;
  private startAt = 0;
  private loadedAt = 0;
  private remaining = 0;
  private pendingGifts = new Map<number, number>();
  private pendingGold = new Set<number>();
  private sentVoid = false;
  private sendT = 0;
  private seq = 0;
  private spectateIdx = 0;
  private radarUntil = 0;
  private radarPulse = 0;
  private chanceRadarUntil = 0;
  private darken = 0;
  private rainUntil = 0;
  private rainWarnUntil = 0;
  private centerMsg = ''; private centerUntil = 0;
  private passageBoxes: Box[] = [];
  private removedPads = new Set<number>();
  active = false;
  hud: HudState = this.emptyHud();
  onFeed: (text: string) => void = () => {};
  private camTarget = new THREE.Vector3();
  private lastPos = new THREE.Vector3();
  private fakeCountJitter = 0;
  stuckReport = false;
  private stuckT = 0;
  private stuckFrom = new THREE.Vector3();
  stuckReason = '';
  private lastPlaying = false;
  private fps = 60;
  private giftArrow: THREE.Mesh;

  constructor(canvas: HTMLCanvasElement) {
    this.r = new Renderer(canvas);
    this.fx = new Fx(this.r.scene);
    this.enemies = new EnemyView(this.r.scene);
    // Gift Arrow: white arrow pointing at the nearest gift once 80% are collected, or always with Radar.
    const geo = new THREE.ConeGeometry(0.28, 0.9, 12); geo.rotateX(Math.PI / 2);
    this.giftArrow = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.9 }));
    this.giftArrow.renderOrder = 30; this.giftArrow.visible = false;
    this.r.scene.add(this.giftArrow);
  }

  private updateGiftArrow(playing: boolean) {
    const L = this.layout; const lv = this.level;
    this.giftArrow.visible = false;
    if (!L || !lv || !playing || this.collapse) return;
    const total = L.gifts.length; const remaining = this.remaining;
    const radar = (app.run?.upgrades ?? []).includes('radar');
    if (!radar && (total - remaining) / Math.max(1, total) < 0.8) return;
    let best: { x: number; y: number; z: number } | null = null; let bd = Infinity;
    for (const g of L.gifts) {
      if (lv.isGiftHidden(g.id)) continue;
      const d = Math.hypot(g.x - this.me.pos.x, g.y - this.me.pos.y, g.z - this.me.pos.z);
      if (d < bd) { bd = d; best = g; }
    }
    if (!best) return;
    this.giftArrow.visible = true;
    this.giftArrow.position.set(this.me.pos.x, this.me.pos.y + 2.7, this.me.pos.z);
    this.giftArrow.lookAt(best.x, best.y, best.z);
  }

  /** Roblox-style scroll zoom for the third-person camera. */
  private wheelZoom() {
    this.r.renderer.domElement.addEventListener('wheel', (e) => {
      settings.camDist = Math.max(2.5, Math.min(14, (settings.camDist || 6) * (e.deltaY > 0 ? 1.12 : 1 / 1.12)));
      clearTimeout(this.zoomSave); this.zoomSave = window.setTimeout(saveSettings, 400);
    }, { passive: true });
  }
  private zoomSave = 0;

  async init() {
    this.wheelZoom();
    await initPhysics();
    this.physics = new Physics();
    this.me = new LocalPlayer(this.physics);
    net.on((m) => this.onMsg(m));
  }

  private emptyHud(): HudState {
    return { remaining: 0, total: 0, collapse: false, beaconOpen: false, countdown: 0, prompt: '', dead: false, inBeacon: false, spectating: '', spirit: 0, glide: 0, charge: 0, fleshed: false, panic: false, shields: 0, centerMsg: '', operator: null, kolona: null, darken: 0, huskPresence: false, rain: 0, ability: '', hunk: null, heavyFlesh: false };
  }

  get myId() { return net.id; }
  private meInfo() { return app.lobby?.players.find((p) => p.id === net.id); }

  // ------------------------------------------------------------------ server messages
  private onMsg(m: ServerMsg) {
    switch (m.t) {
      case 'level': this.loadLevel(m); break;
      case 'snap': this.onSnap(m); break;
      case 'collected': {
        this.level?.hideGift(m.id); this.pendingGifts.delete(m.id); this.remaining = m.remaining;
        if (m.by === net.id) { audio.play('gift'); const g = this.layout?.gifts[m.id]; if (g) this.fx.burst([g.x, g.y, g.z], 0xffffff, 10, 3, 0.2, 0.5); }
        break;
      }
      case 'collapse': this.startCollapse(m.startAt, m.speed); break;
      case 'goldTaken': {
        this.level?.takeGold(m.id); this.pendingGold.delete(m.id);
        if (m.by === net.id) { audio.play('gold'); const g = this.layout?.gifts[m.id] ?? this.level?.passageGold(net.serverNow()).find((x) => x.id === m.id); if (g) this.fx.burst([g.x, g.y, g.z], 0xffcf4d, 14, 4, 0.25, 0.7); }
        if (app.run) app.run.gold = m.gold;
        break;
      }
      case 'altarUsed': {
        this.level?.setAltarUsed(m.id); audio.play('altar');
        const a = this.layout?.altars[m.id];
        if (a) this.fx.burst([a.x, a.y + 1.5, a.z], 0xffffff, 30, 6, 0.3, 1);
        const who = app.lobby?.players.find((p) => p.id === m.by)?.name ?? '?';
        this.onFeed(`${who} used ${ALTAR_BY_ID[m.altar].name}: ${m.text}`);
        break;
      }
      case 'passage': {
        if (!this.level) break;
        const gen = this.level.addPassage(m.seed, m.at);
        this.passageBoxes.push(...gen.boxes);
        this.physics.addBoxes(gen.boxes);
        break;
      }
      case 'died': {
        this.onFeed(m.message);
        const av = m.id === net.id ? this.meAvatar : this.avatars.get(m.id);
        if (av) this.fx.burst([av.root.position.x, av.root.position.y + 1, av.root.position.z], m.cause === 'scrapmaw' ? 0xff2020 : 0xb48cff, 40, 8, 0.35, 1.2);
        if (m.id === net.id) { this.me.dead = true; audio.play('death'); this.me.resetAbilities(); }
        break;
      }
      case 'shield': if (m.id === net.id) { audio.play('shield'); this.fx.sphere([this.me.pos.x, this.me.pos.y + 1, this.me.pos.z], 1.6, 0x6fe3ff); } break;
      case 'revived': if (m.ids.includes(net.id) && this.layout) { this.me.spawn(this.spawnPoint(this.layout)); this.sentVoid = false; this.flash('REVIVED'); } break;
      case 'beacon': {
        if (m.id === net.id) { this.flash('ESCAPED'); audio.play('beaconOpen'); }
        else { const who = app.lobby?.players.find((p) => p.id === m.id)?.name; this.onFeed(`${who} entered the beacon`); }
        break;
      }
      case 'levelDone': this.unloadLevel(); break;
      case 'over': this.unloadLevel(); break;
      case 'fx': this.onFx(m.kind, m.data); break;
      default: break;
    }
  }

  private loadLevel(m: Extract<ServerMsg, { t: 'level' }>) {
    this.unloadLevel();
    const layout = generateLevel(m.params);
    this.layout = layout;
    this.level = new LevelView(layout, this.r.scene, m.golden, this.r.quality !== 'low');
    this.level.setGolden(m.golden);
    this.r.setTheme(layout.theme);
    this.r.setLightning(m.params.level);
    this.physics.setBoxes(layout.boxes);
    this.physics.setBalls(layout.seamines.filter((s) => !m.seaminesGone?.includes(s.id)));
    for (const id of m.seaminesGone ?? []) this.level.hideSeamine(id);
    for (const b of m.broken ?? []) this.physics.removeBoxes(this.level.breakTile(b.tile, b.until));
    this.startAt = m.startAt;
    this.loadedAt = performance.now();
    this.collapse = null; this.beaconOpen = false; this.passageBoxes = []; this.removedPads.clear();
    for (const id of m.collected) this.level.hideGift(id);
    this.remaining = layout.gifts.length - m.collected.length;
    for (const id of m.usedAltars) this.level.setAltarUsed(id);
    for (const p of m.passage) { const gen = this.level.addPassage(p.seed, p.at); this.passageBoxes.push(...gen.boxes); this.physics.addBoxes(gen.boxes); }
    if (m.collapse) { this.startCollapse(m.collapse.startAt, m.collapse.speed, true); for (const id of m.goldTaken) this.level.takeGold(id); }
    const me = this.meInfo();
    this.me.spawn(this.spawnPoint(layout));
    this.me.dead = !(me?.alive ?? true);
    this.me.camYaw = Math.PI; this.me.camPitch = -0.3;
    this.sentVoid = false;
    this.pendingGifts.clear(); this.pendingGold.clear();
    this.active = true;
    this.fx.scale = this.r.quality === 'low' ? 0.4 : this.r.quality === 'medium' ? 0.7 : 1;
    audio.startMusic(layout.theme); audio.setIntensity(0.25); audio.startAmbient();
    this.flash(`LEVEL ${m.params.level}`);
  }

  /** Players spawn spread around the spawn point instead of all on one spot. */
  private spawnPoint(layout: LevelLayout) {
    const players = app.lobby?.players ?? [];
    const i = Math.max(0, players.findIndex((p) => p.id === net.id));
    if (players.length <= 1) return layout.spawn;
    const a = (i / players.length) * Math.PI * 2;
    return { x: layout.spawn.x + Math.sin(a) * 1.6, y: layout.spawn.y, z: layout.spawn.z + Math.cos(a) * 1.6 };
  }

  unloadLevel() {
    this.physics?.setBalls([]);
    this.level?.dispose(); this.level = null; this.layout = null; this.active = false;
    this.enemies.clear(); this.fx.clear();
    for (const a of this.avatars.values()) a.dispose();
    this.avatars.clear();
    this.meAvatar?.dispose(); this.meAvatar = null;
    this.collapse = null;
  }

  private startCollapse(startAt: number, speed: number, silent = false) {
    this.collapse = { startAt, speed };
    this.level?.startGold([]);
    this.beaconOpen = !app.run?.curses.includes('lap_2') && !app.run?.tempCurses.includes('lap_2');
    if (!silent) { audio.play('collapse'); if (this.beaconOpen) audio.play('beaconOpen'); this.flash('THE BEACON OPENS — ESCAPE'); }
    audio.setIntensity(0.9);
  }

  private onSnap(m: Extract<ServerMsg, { t: 'snap' }>) {
    for (const s of m.players) {
      if (s.id === net.id) continue;
      let av = this.avatars.get(s.id);
      const info = app.lobby?.players.find((p) => p.id === s.id);
      if (!av && info) { av = new Avatar(this.r.scene, info.name, info.color, info.cls, true); this.avatars.set(s.id, av); }
      av?.push(m.at, s);
      if (av) av.setVisible(s.alive);
    }
    for (const [id, av] of this.avatars) if (!m.players.some((p) => p.id === id)) { av.dispose(); this.avatars.delete(id); }
    this.enemies.ingest(m.at, m.enemies);
  }

  private onFx(kind: string, d: Record<string, unknown>) {
    const v = (k: string) => d[k] as Vec3;
    const near = (p: Vec3) => Math.max(0.15, 1 - this.me.pos.distanceTo(new THREE.Vector3(...p)) / 60);
    switch (kind) {
      case 'ring': {
        const p = v('p'); audio.play('ring'); this.fx.ring(p, 3, 0xffcf4d);
        if (d.id === net.id) { this.me.applyImpulse(v('v'), true); this.darken = 1; if ((d.concussion as number) > 0) this.me.concussedUntil = net.serverNow() + (d.concussion as number); if ((d.streak as number) >= 3) this.flash('ONE MORE RING…'); }
        else this.darken = Math.max(this.darken, 0.5);
        this.me.fleshedUntil = 0;
        break;
      }
      case 'launch': if (d.id === net.id) this.me.applyImpulse(v('v')); break;
      case 'correct': this.me.teleport(v('p')); break;
      case 'rescue': this.me.teleport(v('p')); this.sentVoid = false; this.flash('SAVED BY THE ÆGIS'); break;
      case 'fleshed': this.me.fleshedUntil = d.until as number; if (d.heavy) this.me.heavyUntil = d.until as number; audio.play('fleshed'); break;
      case 'panic': this.me.panicUntil = d.until as number; this.flash('PANIC!'); break;
      case 'radar': this.radarUntil = net.serverNow() + (d.duration as number); this.chanceRadarUntil = this.radarUntil; break;
      case 'padsRemoved': this.level?.removePads(d.ids as number[]); for (const id of d.ids as number[]) this.removedPads.add(id); break;
      case 'bubble': this.level?.addBubble(v('p'), d.until as number); break;
      case 'shockwave': this.fx.ring(v('p'), d.r as number, d.ring ? 0xffcf4d : 0xff6a3d, 0.5); audio.play('shockwave', near(v('p'))); break;
      case 'explosion': this.fx.sphere(v('p'), d.r as number, 0xff7030, 0.6); this.fx.burst(v('p'), 0xffa040, 40, 12, 0.5, 1); audio.play('explosion', near(v('p'))); break;
      case 'laser': this.fx.beam(v('a'), v('b'), (d.color as number) ?? 0xff4fd8, 0.12, 0.3); audio.play('laser', near(v('a'))); break;
      case 'mineExplode': { const mm = this.layout?.tripmines[d.id as number]; this.level?.destroyMine(d.id as number); if (mm) { this.fx.sphere([mm.x, mm.y, mm.z], 2, 0xff4020); audio.play('explosion', near([mm.x, mm.y, mm.z])); } break; }
      case 'mineDestroyed': { this.level?.destroyMine(d.id as number); if (d.by === net.id) this.me.addChargePenalty(); const mm = this.layout?.tripmines[d.id as number]; if (mm) this.fx.burst([mm.x, mm.y, mm.z], 0xff4020, 16, 5); break; }
      case 'infected': this.level?.setInfected(d.tiles as number[], (d.heavy as number[]) ?? []); break;
      case 'seamineArm': this.level?.hideSeamine(d.id as number); this.physics.removeBall(d.id as number); audio.play('icbmLock', 0.7); break;
      case 'seamineBoom': this.fx.sphere(v('p'), d.r as number, 0xff5a1a, 0.6); this.fx.burst(v('p'), 0xffa040, 50, 14, 0.6, 1.2); audio.play('explosion', near(v('p'))); break;
      case 'tilesBroken': for (const t of d.tiles as number[]) { const tile = this.layout?.tiles[t]; this.physics.removeBoxes(this.level?.breakTile(t, d.until as number) ?? []); if (tile) this.fx.burst([tile.cx, tile.top, tile.cz], 0xc9c3b8, 24, 6); } audio.play('crumble', 0.8); break;
      case 'tileRestored': { const ids = this.level?.restoreTile(d.tile as number) ?? []; if (this.layout) this.physics.addBoxes(ids.map((i) => this.layout!.boxes[i]!)); break; }
      case 'babyRage': audio.play('babyScream', 1); if (d.p) this.fx.ring(v('p'), 3, 0xff1010, 0.6); break;
      case 'babyCalm': break;
      case 'hunkAppear': audio.play('kolonaShow'); this.flash('THE HUNK JOINS THE LINE — TOUCH IT'); break;
      case 'hunkCollected': this.fx.burst(v('p'), 0xffb347, 30, 6); audio.play('instrument'); this.flash('HUSKS CAN\'T TOUCH YOU'); break;
      case 'hunkRage': audio.play('cadenceRage'); this.flash('THE HUNK IS ENRAGED — RUN'); break;
      case 'beaconOpen': this.beaconOpen = true; audio.play('beaconOpen'); this.flash('THE BEACON OPENS'); break;
      case 'operatorDing': audio.play('operator'); break;
      case 'kolonaShow': audio.play('kolonaShow'); break;
      case 'kolonaTick': audio.play('kolona'); break;
      case 'scrapHorn': audio.play('scrapHorn'); break;
      case 'sorrowWarn': this.rainWarnUntil = net.serverNow() + 4; this.flash('THE RAIN IS COMING — GET ON SOMETHING'); break;
      case 'sorrowRain': this.rainUntil = net.serverNow() + (d.dur as number); audio.play('rain'); break;
      case 'implosion': this.fx.sphere(v('p'), d.r as number, 0x7b2cff, 0.5); audio.play('implosion', near(v('p'))); break;
      case 'teleCue': audio.play('teleCue'); break;
      case 'teleport': this.fx.burst(v('p'), 0x000000, 20, 5); audio.play('teleport', near(v('p'))); break;
      case 'babyAim': audio.play('babyAim', 0.6); break;
      case 'babyScream': audio.play('babyScream', 0.8); break;
      case 'bellPortal': this.fx.ring(v('p'), 1.2, 0xffffff, 0.8); break;
      case 'guardianGear': audio.play('gear', 0.8); break;
      case 'guardianFire': audio.play('guardianFire', 0.8); break;
      case 'icbmLock': audio.play('icbmLock'); this.flash('ICBM LOCKED'); break;
      case 'icbmFall': audio.play('icbmFall'); break;
      case 'voidbreakerSummon': audio.play('swords'); break;
      case 'sigilLock': audio.play('sigil'); break;
      case 'cadenceRage': audio.play('cadenceRage'); this.flash('CADENCE IS ENRAGED'); break;
      case 'instrument': audio.play('instrument'); break;
      case 'martMerge': this.fx.burst(v('p'), 0x3a7bff, 20, 4); break;
      case 'fleshShot': this.fx.beam(v('a'), v('b'), 0xa0182e, 0.1, 0.4); break;
      case 'huskAim': this.flash('HUSKS TAKE AIM'); break;
      default: break;
    }
  }

  flash(msg: string) { this.centerMsg = msg; this.centerUntil = performance.now() / 1000 + 2.2; }

  // ------------------------------------------------------------------ frame
  frame(dt: number) {
    const now = net.serverNow();
    const renderT = now - NET.interpDelayMs / 1000;
    const L = this.layout;
    const meInfo = this.meInfo();
    if (L && this.level) {
      const fell = this.level.update(dt, now, this.collapse, this.beaconOpen);
      if (fell.length) {
        const ids: number[] = [];
        for (const t of fell) { for (const b of L.tiles[t]!.boxes) ids.push(b); }
        this.physics.removeBoxes(ids);
        audio.play('crumble', 0.6);
      }
      // Passage boxes expire.
      const expired = this.passageBoxes.filter((b) => !this.level!.activePassageBoxes(now).some((x) => x.x === b.x && x.z === b.z));
      if (expired.length) { this.physics.removeBoxes(expired.map((b) => b.id)); this.passageBoxes = this.passageBoxes.filter((b) => !expired.includes(b)); }

      const inBeacon = !!meInfo?.inBeacon;
      // Countdown freeze; capped so a bad clock offset can never lock movement.
      this.me.frozen = now < this.startAt && this.startAt - now < 6 && performance.now() - this.loadedAt < 6000;
      const playing = !this.me.frozen && !this.me.dead && !inBeacon && app.lobby?.phase !== 'intermission';
      if (playing || this.me.frozen) {
        const env = {
          cls: meInfo?.cls ?? 'charger', upgrades: meInfo?.cls === 'prisoner' ? [] : app.run?.upgrades ?? [], curses: [...(app.run?.curses ?? []), ...(app.run?.tempCurses ?? [])], layout: L,
          pads: () => this.level!.pads().filter((p) => !this.removedPads.has(p.id)), grappleTargets: () => this.enemies.grappleTargets(),
          fallen: (t: number) => this.level!.isFallen(t), serverNow: now, camera: this.r.camera,
          lowGravity: this.enemies.nearWaterPlanet(this.me.pos, [...(app.run?.curses ?? []), ...(app.run?.tempCurses ?? [])].includes('water_planet')),
        };
        // Fixed 1/60 s steps: movement runs at real-time speed even when the frame rate is low.
        const steps = Math.min(15, Math.max(1, Math.ceil(dt / (1 / 60) - 0.01)));
        for (let i = 0; i < steps; i++) {
          this.me.update(dt / steps, env);
          input.lookDX = 0; input.lookDY = 0; // camera input applies once per frame
          if (playing && i < steps - 1) this.checkPickups(now);
        }
      }
      this.lastPlaying = playing;
      this.detectStuck(dt, playing, inBeacon);
      if (!playing) this.hud.prompt = '';
      this.updateGiftArrow(playing);
      if (playing) {
        this.checkPickups(now);
        this.checkBeacon(L);
        if (this.me.pos.y < MOVE.voidY && !this.sentVoid) { this.sentVoid = true; net.send({ t: 'died', cause: 'void' }); }
        if (this.me.statue && this.me.statue.y < MOVE.voidY && !this.me.spirit) { /* statue lost */ }
      }
      // Send state at the network tick rate.
      this.sendT -= dt;
      if (this.sendT <= 0 && (playing || this.me.frozen)) {
        this.sendT = 1 / NET.tickRate;
        const moving = Math.hypot(input.move.x, input.move.y) > 0.1 || this.me.abilityActive;
        net.send({ t: 'state', seq: ++this.seq, p: v3(this.me.pos), v: v3(this.me.vel), yaw: round(this.me.facing), anim: this.me.anim, grounded: this.me.grounded, moving, ability: this.me.abilityActive, statue: this.me.statue ? v3(this.me.statue) : null, glider: this.me.gliding, hook: this.me.hook ? v3(this.me.hook) : null });
      }
      // Local avatar.
      if (!this.meAvatar && meInfo) this.meAvatar = new Avatar(this.r.scene, meInfo.name, meInfo.color, meInfo.cls, false);
      if (this.meAvatar) {
        const sp = this.lastPos.distanceTo(this.me.pos) / Math.max(dt, 1e-3);
        this.meAvatar.setPose(this.me.pos, this.me.facing, this.me.anim as Anim, dt, Math.min(sp, 25));
        this.meAvatar.setVisible(!this.me.dead && !inBeacon);
        this.meAvatar.setPlatform(this.me.onPlatform);
        this.meAvatar.setStatue(this.me.statue);
        this.meAvatar.setRope(this.me.hook);
        this.meAvatar.shieldMesh.visible = (meInfo?.shields ?? 0) > 0;
      }
      this.lastPos.copy(this.me.pos);
      for (const [id, av] of this.avatars) {
        av.interpolate(renderT, dt);
        const info = app.lobby?.players.find((p) => p.id === id);
        av.shieldMesh.visible = (info?.shields ?? 0) > 0;
        av.setXray(now < this.radarUntil && (app.run?.upgrades ?? []).includes('radar_players'));
      }
      // Cadence instruments.
      const cad = this.enemies.cadence();
      this.level.setInstruments(cad?.instruments ?? []);
      if (cad && playing) for (const i of cad.instruments) if (!i.bell && this.me.pos.distanceTo(new THREE.Vector3(...i.p)) < 1.8) net.send({ t: 'instrument', id: i.id });
      this.enemies.viewTarget = this.spectateTarget();
      const radarOn = now < this.radarUntil; const up = app.run?.upgrades ?? []; const chanceRadar = now < this.chanceRadarUntil;
      this.enemies.update(renderT, dt, radarOn && (up.includes('radar_enemies') || chanceRadar));
      this.level.setRadar({ gifts: chanceRadar, altars: radarOn && (up.includes('radar_altars') || chanceRadar), mines: radarOn && (up.includes('radar_tripmines') || chanceRadar) });
      this.updateCamera(dt, inBeacon);
      this.updateRadar(dt, now);
    }
    if (!L || !this.level) this.lastPlaying = false; // diagnostics: not playing between levels
    this.fx.update(dt);
    this.darken = Math.max(0, this.darken - dt * 0.8);
    this.r.render(dt);
    this.buildHud(now, meInfo);
    input.endFrame();
  }

  /** If the player holds a movement key for 1.5 s and doesn't move, record why and report it. */
  private detectStuck(dt: number, playing: boolean, inBeacon: boolean) {
    this.fps = this.fps * 0.95 + (1 / Math.max(dt, 1e-3)) * 0.05;
    this.autoQuality(dt);
    if (!input.movementHeld()) { this.stuckT = 0; this.stuckReason = ''; return; }
    if (this.stuckT === 0) this.stuckFrom.copy(this.me.pos);
    this.stuckT += dt;
    if (this.stuckT < 1.5) return;
    if (this.me.pos.distanceTo(this.stuckFrom) > 0.15) { this.stuckT = 0; this.stuckReason = ''; return; }
    const why = this.me.dead ? 'you are dead (spectating)' : inBeacon ? 'you are in the beacon' : this.me.frozen ? 'level countdown' : app.lobby?.phase === 'intermission' ? 'intermission' : !playing ? 'not playing' : !input.enabled ? 'input disabled' : 'physics blocked';
    if (why !== this.stuckReason) { this.stuckReason = why; this.stuckReport = true; }
  }

  private lowFpsT = 0;
  /** On "auto" graphics, step quality down if the frame rate stays below 28 fps. */
  private autoQuality(dt: number) {
    if (settings.quality !== null || this.r.quality === 'low') { this.lowFpsT = 0; return; }
    this.lowFpsT = this.fps < 28 ? this.lowFpsT + dt : 0;
    if (this.lowFpsT > 4) {
      this.lowFpsT = 0; this.fps = 60;
      this.r.setQuality(this.r.quality === 'high' ? 'medium' : 'low');
      this.fx.scale = (this.r.quality as string) === 'low' ? 0.4 : 0.7;
      this.onFeed(`Low frame rate — graphics set to ${this.r.quality}`);
    }
  }

  diagState() {
    const meInfo = this.meInfo();
    return {
      screen: app.screen, phase: app.lobby?.phase, paused: app.paused, inter: !!app.inter, level: app.run?.level, active: this.active, hasLevel: !!this.level,
      playing: this.lastPlaying, frozen: this.me.frozen, dead: this.me.dead, alive: meInfo?.alive, inBeacon: meInfo?.inBeacon, cls: meInfo?.cls,
      countdown: +(this.startAt - net.serverNow()).toFixed(2), pos: v3(this.me.pos), vel: v3(this.me.vel), grounded: this.me.grounded, anim: this.me.anim,
      stuck: this.stuckReason, fps: Math.round(this.fps), ping: net.ping, input: input.debugState(), ua: navigator.userAgent.slice(0, 140),
    };
  }

  private spectateTarget(): string {
    const meInfo = this.meInfo();
    if (meInfo && !this.me.dead && !meInfo.inBeacon) return net.id;
    const alive = (app.lobby?.players ?? []).filter((p) => p.alive && !p.inBeacon && p.id !== net.id && p.connected);
    if (!alive.length) return net.id;
    if (input.pressed('spectateNext') || input.pressed('jump')) this.spectateIdx++;
    return alive[this.spectateIdx % alive.length]!.id;
  }

  private updateCamera(dt: number, inBeacon: boolean) {
    const cam = this.r.camera;
    const target = this.spectateTarget();
    let focus: THREE.Vector3;
    if (target === net.id) focus = this.me.pos.clone();
    else focus = this.avatars.get(target)?.root.position.clone() ?? this.me.pos.clone();
    if (target !== net.id || this.me.dead || inBeacon) {
      // Spectators can still orbit the camera.
      this.me.camYaw -= input.lookDX * 0.0025; this.me.camPitch = Math.max(-1.35, Math.min(0.9, this.me.camPitch - input.lookDY * 0.0025));
    }
    focus.y += 1.6;
    this.camTarget.lerp(focus, Math.min(1, dt * 18));
    if (this.camTarget.distanceTo(focus) > 6) this.camTarget.copy(focus);
    const dist = Math.max(2.5, Math.min(14, settings.camDist || 6));
    const dir = new THREE.Vector3(Math.sin(this.me.camYaw) * Math.cos(this.me.camPitch), Math.sin(this.me.camPitch), Math.cos(this.me.camYaw) * Math.cos(this.me.camPitch));
    let d = dist;
    const hit = this.physics.raycast(this.camTarget, dir.clone().multiplyScalar(-1), dist);
    if (hit) d = Math.max(1.2, hit.toi - 0.3);
    cam.position.copy(this.camTarget).addScaledVector(dir, -d);
    cam.lookAt(this.camTarget);
    this.r.sun.position.copy(this.camTarget).add(new THREE.Vector3(30, 60, 20));
    this.r.sun.target.position.copy(this.camTarget);
  }

  private updateRadar(dt: number, now: number) {
    const up = app.run?.upgrades ?? [];
    if (up.includes('radar')) { this.radarPulse -= dt; if (this.radarPulse <= 0) { this.radarPulse = 12; this.radarUntil = Math.max(this.radarUntil, now + 2.5); } }
  }

  private pickupRange(): number {
    const up = app.run?.upgrades ?? [];
    let r = GIFT.pickupRadius + 1.3 * up.filter((u) => u === 'gift_magnet').length;
    if (this.me.panicUntil > net.serverNow()) r += 2;
    if (this.me.statue) r += Math.min(4, Math.hypot(this.me.pos.x - this.me.statue.x, this.me.pos.z - this.me.statue.z) * 0.12);
    if (this.me.diving) r += 1.2 * (up.includes('miniature_hourglass') ? 1.5 : 1);
    return r;
  }

  private checkPickups(now: number) {
    const L = this.layout!; const lv = this.level!;
    const c = this.me.pos.clone(); c.y += 0.6;
    const r = this.pickupRange();
    const magnet = (app.run?.upgrades ?? []).includes('gift_magnet');
    if (!this.collapse) {
      for (const g of L.gifts) {
        if (lv.isGiftHidden(g.id)) continue;
        const d = Math.hypot(g.x - c.x, g.y - c.y, g.z - c.z);
        if (d < r) {
          lv.hideGift(g.id); this.pendingGifts.set(g.id, now);
          net.send({ t: 'collect', id: g.id });
        }
      }
      for (const [id, t] of this.pendingGifts) if (now - t > 2) { this.pendingGifts.delete(id); lv.showGift(id); }
    } else {
      const golds = [...L.gifts.filter((g) => !lv.isGoldTaken(g.id) && !isTileGone(L, g.tile, this.collapse, now)), ...lv.passageGold(now)];
      for (const g of golds) {
        if (this.pendingGold.has(g.id)) continue;
        if (Math.hypot(g.x - c.x, g.y - c.y, g.z - c.z) < r) { this.pendingGold.add(g.id); net.send({ t: 'gold', id: g.id }); setTimeout(() => this.pendingGold.delete(g.id), 1500); }
      }
    }
    void magnet;
    // Passage gold before collapse as well.
    if (!this.collapse) for (const g of lv.passageGold(now)) {
      if (this.pendingGold.has(g.id)) continue;
      if (Math.hypot(g.x - c.x, g.y - c.y, g.z - c.z) < r) { this.pendingGold.add(g.id); net.send({ t: 'gold', id: g.id }); setTimeout(() => this.pendingGold.delete(g.id), 1500); }
    }
    // Altars.
    let prompt = '';
    for (const a of L.altars) {
      const obj = lv.altarObjects()[a.id];
      if (!obj || obj.userData.used || !obj.visible) continue;
      if (Math.hypot(a.x - this.me.pos.x, a.z - this.me.pos.z) < 2.8 && Math.abs(a.y - this.me.pos.y) < 2.2) {
        const def = ALTAR_BY_ID[a.altar];
        prompt = `${input.layout === 'touch' ? 'Tap USE' : 'Press F'} — ${def.name}: ${def.description}`;
        if (input.pressed('interact')) net.send({ t: 'altar', id: a.id });
      }
    }
    this.hud.prompt = prompt;
  }

  private checkBeacon(L: LevelLayout) {
    if (!this.collapse) return;
    const b = L.beacon;
    if (this.beaconOpen && Math.hypot(this.me.pos.x - b.x, this.me.pos.z - b.z) < 2 && this.me.pos.y > b.y - 1) net.send({ t: 'beacon' });
    const m = L.mirage;
    if (m && Math.hypot(this.me.pos.x - m.x, this.me.pos.z - m.z) < 2 && this.me.pos.y > m.y - 1) net.send({ t: 'beacon' });
  }

  private buildHud(now: number, meInfo: ReturnType<Game['meInfo']>) {
    const h = this.hud;
    const curses = [...(app.run?.curses ?? []), ...(app.run?.tempCurses ?? [])];
    h.total = this.layout?.gifts.length ?? 0;
    let rem = this.remaining;
    if (curses.includes('fake_count') && rem > 3) { this.fakeCountJitter += 1; rem = Math.max(1, rem + Math.round(Math.sin(this.fakeCountJitter * 0.013) * 3)); }
    h.remaining = rem;
    h.collapse = !!this.collapse; h.beaconOpen = this.beaconOpen;
    h.countdown = Math.max(0, this.startAt - now);
    h.dead = this.me.dead; h.inBeacon = !!meInfo?.inBeacon;
    const st = this.spectateTarget();
    h.spectating = st !== net.id ? app.lobby?.players.find((p) => p.id === st)?.name ?? '' : '';
    h.spirit = this.me.statue || meInfo?.cls === 'spirit' ? this.me.spiritMeter / this.me.spiritMax : -1;
    h.glide = meInfo?.cls === 'glider' ? this.me.glideMeter / this.me.glideMax : -1;
    h.charge = meInfo?.cls === 'charger' ? Math.max(0, this.me.chargeCd) : -1;
    h.fleshed = this.me.fleshedUntil > now; h.panic = this.me.panicUntil > now;
    h.shields = meInfo?.shields ?? 0;
    h.centerMsg = performance.now() / 1000 < this.centerUntil ? this.centerMsg : '';
    const hud = this.enemies.hudFor(net.id);
    h.operator = hud.operator && hud.operator.s !== 'away' ? { state: hud.operator.s, left: hud.operator.x?.[0] ?? 1 } : null;
    h.kolona = hud.kolona && (hud.kolona.s === 'show' || hud.kolona.s === 'count' || hud.kolona.s === 'strike') ? { show: hud.kolona.x?.[0] ?? 0, count: hud.kolona.x?.[1] ?? 0 } : null;
    h.hunk = hud.hunk && (hud.hunk.s === 'follow' || hud.hunk.s === 'enraged') ? { left: Math.ceil(hud.hunk.x?.[0] ?? 0), rage: hud.hunk.s === 'enraged' } : null;
    h.heavyFlesh = this.me.heavyUntil > now;
    h.darken = this.darken;
    h.huskPresence = curses.includes('husk_presence');
    h.rain = now < this.rainUntil ? 2 : now < this.rainWarnUntil ? 1 : 0;
    if (this.layout) {
      const solid = this.layout.boxes.filter((b) => !this.level?.isFallen(b.tile));
      void solid; void overVoid;
    }
    h.ability = '';
  }
}

const round = (n: number) => Math.round(n * 100) / 100;
const v3 = (v: THREE.Vector3): Vec3 => [round(v.x), round(v.y), round(v.z)];
export { CENTER_OFFSET };

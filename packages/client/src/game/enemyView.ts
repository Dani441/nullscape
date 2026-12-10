/** Procedural, original visual designs for every enemy plus their telegraphs. */
import * as THREE from 'three';
import type { EnemySnap } from '@shared/protocol';
import { disposeObj } from './fx';
import { buildEnemy } from './enemyModels';

const M = (color: number, emissive = 0, ei = 0.6, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: ei, roughness: 0.5, ...extra });
const basic = (color: number, opacity = 0.6) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });

function eyes(g: THREE.Group, y: number, z: number, spread = 0.18, size = 0.08, color = 0xffffff) {
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(size, 10, 8), new THREE.MeshBasicMaterial({ color })); e.position.set(spread * s, y, z); g.add(e); }
}

const build = (type: EnemySnap['type']) => buildEnemy(type);

interface View { g: THREE.Group; a: EnemySnap; b: EnemySnap; ta: number; tb: number; extras: THREE.Object3D[] }

export class EnemyView {
  private views = new Map<number, View>();
  private indicator = new Map<number, THREE.Object3D>();
  private bullets: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  viewTarget = '';

  constructor(private scene: THREE.Scene) {
    this.bullets = new THREE.InstancedMesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff3050 }), 400);
    this.bullets.count = 0; this.bullets.frustumCulled = false;
    scene.add(this.bullets);
  }

  ingest(t: number, enemies: EnemySnap[]) {
    const seen = new Set<number>();
    for (const e of enemies) {
      seen.add(e.id);
      let v = this.views.get(e.id);
      if (!v) { const g = build(e.type); this.scene.add(g); v = { g, a: e, b: e, ta: t, tb: t, extras: [] }; this.views.set(e.id, v); }
      const jump = Math.hypot(e.p[0] - v.b.p[0], e.p[1] - v.b.p[1], e.p[2] - v.b.p[2]) > 8;
      v.a = jump ? e : v.b; v.ta = jump ? t : v.tb; v.b = e; v.tb = t;
    }
    for (const [id, v] of this.views) if (!seen.has(id)) { this.remove(id, v); }
  }

  private remove(id: number, v: View) {
    this.scene.remove(v.g); disposeObj(v.g);
    for (const x of v.extras) { this.scene.remove(x); disposeObj(x); }
    const ind = this.indicator.get(id); if (ind) { this.scene.remove(ind); disposeObj(ind); this.indicator.delete(id); }
    this.views.delete(id);
  }

  /** Positions usable as grapple targets (Bell, Springer). */
  grappleTargets(): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    for (const v of this.views.values()) if (v.b.type === 'bell' || v.b.type === 'springer') out.push(v.g.position.clone());
    return out;
  }

  cadence(): { meter: number; instruments: { id: number; p: [number, number, number]; bell: number }[] } | null {
    for (const v of this.views.values()) if (v.b.type === 'cadence') {
      const x = v.b.x ?? []; const inst: { id: number; p: [number, number, number]; bell: number }[] = [];
      for (let i = 1; i + 4 < x.length + 1; i += 5) inst.push({ id: x[i]!, p: [x[i + 1]!, x[i + 2]!, x[i + 3]!], bell: x[i + 4]! });
      return { meter: x[0] ?? 20, instruments: inst };
    }
    return null;
  }

  /** Water Planet: true when `p` is within 2.5× the radius of any Mart. */
  nearWaterPlanet(p: THREE.Vector3, active: boolean): boolean {
    if (!active) return false;
    for (const v of this.views.values()) if (v.b.type === 'mart') { const r = (v.b.x ?? [])[0] ?? 0.55; if (v.g.position.distanceTo(p) < r * 2.5 + 1) return true; }
    return false;
  }

  /** Per-player HUD enemies targeting the viewed player. */
  hudFor(id: string): { operator: EnemySnap | null; kolona: EnemySnap | null; hunk: EnemySnap | null } {
    let operator: EnemySnap | null = null, kolona: EnemySnap | null = null, hunk: EnemySnap | null = null;
    for (const v of this.views.values()) {
      if (v.b.target !== id) continue;
      if (v.b.type === 'operator') operator = v.b;
      if (v.b.type === 'kolona') kolona = v.b;
      if (v.b.type === 'hunk') hunk = v.b;
    }
    return { operator, kolona, hunk };
  }

  update(renderT: number, dt: number, radar: boolean) {
    let nb = 0;
    for (const [id, v] of this.views) {
      const { a, b } = v;
      const k = v.tb === v.ta ? 1 : Math.max(0, Math.min(1.25, (renderT - v.ta) / (v.tb - v.ta)));
      v.g.position.set(a.p[0] + (b.p[0] - a.p[0]) * k, a.p[1] + (b.p[1] - a.p[1]) * k, a.p[2] + (b.p[2] - a.p[2]) * k);
      v.g.rotation.y = b.yaw;
      (v.g.userData.animate as ((t: number, dt: number, s: string) => void) | undefined)?.(renderT + id * 0.37, dt, b.s);
      const perPlayer = b.type === 'husk' || b.type === 'scrapmaw' || b.type === 'hunk';
      const hidden = b.type === 'operator' || b.type === 'kolona' || (perPlayer && b.target !== this.viewTarget) || b.p[1] < -400 || b.s === 'wait';
      v.g.visible = !hidden;
      const x = b.x ?? [];
      const scal = v.g.getObjectByName('scaleable');
      if (scal && (b.type === 'mart' || b.type === 'flesh' || b.type === 'baby' || b.type === 'voidbound_baby')) scal.scale.setScalar(x[x.length - 1] ?? 0.6);
      if (b.type === 'seamine') scal?.scale.setScalar(x[0] ?? 1.35);
      if (b.type === 'baby' || b.type === 'voidbound_baby') this.tint(v, x.length === 2 || x.length === 5 ? x[x.length - 2] === 1 : false);
      if (b.type === 'bell') this.chain(v, x.length === 4 ? new THREE.Vector3(x[1], x[2], x[3]) : null);
      if (b.type === 'bell') { scal?.scale.setScalar(x.length === 1 || x.length === 4 ? x[0]! : 1); const portal = v.g.getObjectByName('portal')!; portal.visible = b.s === 'portal'; if (b.s === 'portal') { portal.position.set(x[0]! - v.g.position.x, x[1]! - v.g.position.y, x[2]! - v.g.position.z); portal.rotation.y += dt * 4; } v.g.rotation.z = Math.sin(renderT * 3) * 0.1; }
      if (b.type === 'baby' || b.type === 'voidbound_baby') {
        const aim = v.g.getObjectByName('aim') as THREE.Mesh;
        aim.visible = b.s === 'aim';
        if (aim.visible) {
          const to = new THREE.Vector3(x[0]!, x[1]!, x[2]!); const from = v.g.position.clone();
          const len = to.distanceTo(from);
          v.g.rotation.y = 0;
          aim.scale.set(1, len, 1); aim.position.copy(to.clone().sub(from).multiplyScalar(0.5));
          aim.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.sub(from).normalize());
          (aim.material as THREE.MeshBasicMaterial).opacity = 0.4 + 0.4 * Math.sin(renderT * 20);
        }
      }
      if (b.type === 'springer' || b.type === 'icbm') this.circle(id, b.s === 'target' || b.s === 'track' || b.s === 'fall' ? [x[0]!, x[1]!, x[2]!, b.type === 'springer' ? 1.3 : x[3]!] : null, b.type === 'icbm' && b.s === 'fall' ? 0xff2020 : 0xff4040);
      if (b.type === 'guardian' || b.type === 'voidbound_guardian') {
        (v.g.getObjectByName('ring') as THREE.Mesh).rotation.x += dt * (b.s === 'aim' ? 8 : 1.5);
        (v.g.getObjectByName('eye') as THREE.Mesh).scale.setScalar(b.s === 'aim' ? 1.6 + Math.sin(renderT * 30) * 0.3 : 1);
        for (let i = 1; i + 2 < x.length; i += 3) { if (nb >= 400) break; this.dummy.position.set(x[i]!, x[i + 1]!, x[i + 2]!); this.dummy.updateMatrix(); this.bullets.setMatrixAt(nb++, this.dummy.matrix); }
      }
      if (b.type === 'telefragger') v.g.visible = v.g.visible && !(b.s === 'cue' && Math.sin(renderT * 40) > 0.3);
      if (b.type === 'voidbreaker') this.swords(v, x);
      if (b.type === 'cadence') { const enr = b.s === 'enraged'; ((v.g.getObjectByName('robe') as THREE.Mesh).material as THREE.MeshStandardMaterial).emissive.set(enr ? 0xff1030 : b.s === 'ticking' ? 0xffa030 : 0x6a3dff); (v.g.getObjectByName('baton') as THREE.Mesh).rotation.z = -0.8 + Math.sin(renderT * (enr ? 14 : 4)) * 0.5; }
      if (b.type === 'sigil') {
        v.g.rotation.z += dt * 0.8;
        const beam = v.g.getObjectByName('beam') as THREE.Mesh;
        const show = b.s === 'beam' || b.s === 'lock';
        (beam.material as THREE.MeshBasicMaterial).opacity = b.s === 'beam' ? 0.75 : b.s === 'lock' ? 0.12 + 0.1 * Math.sin(renderT * 25) : 0;
        beam.visible = show;
        if (show) {
          const d = new THREE.Vector3(x[0]!, x[1]!, x[2]!);
          v.g.rotation.set(0, 0, 0);
          beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
          beam.position.copy(d.multiplyScalar(35));
          beam.scale.set(b.s === 'lock' ? 0.3 : 1, 1, b.s === 'lock' ? 0.3 : 1);
        }
      }
      if (b.type === 'scrapmaw') this.scrap(v, x, b.s);
      if (b.type === 'implosion') { const r = x[0] ?? 2.6; const tt = x[1] ?? 0; scal?.scale.setScalar(r * (1 - tt / 1.5) * 0.9 + 0.1); const ring = v.g.getObjectByName('ring'); ring?.scale.setScalar(r); }
      if (radar && !hidden) v.g.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m && 'depthTest' in m) m.depthTest = false; });
    }
    this.bullets.count = nb; this.bullets.instanceMatrix.needsUpdate = true;
  }

  /** Tantrum: enraged Babies glow red. */
  private tint(v: View, rage: boolean) {
    if (v.g.userData.rage === rage) return;
    v.g.userData.rage = rage;
    v.g.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (!m || !('emissive' in m) || !m.emissive) return;
      if (m.userData.baseEmissive === undefined) { m.userData.baseEmissive = m.emissive.getHex(); m.userData.baseEI = m.emissiveIntensity; }
      m.emissive.setHex(rage ? 0xff1010 : m.userData.baseEmissive); m.emissiveIntensity = rage ? 1.2 : m.userData.baseEI;
    });
  }

  /** Joined Symphony: a glowing chain from the Bell to its instrument. */
  private chain(v: View, to: THREE.Vector3 | null) {
    let c = v.extras[0] as THREE.Mesh | undefined;
    if (!to) { if (c) c.visible = false; return; }
    if (!c) { c = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 6, 1, true), basic(0xffd36a, 0.8)); this.scene.add(c); v.extras.push(c); }
    const a = v.g.position;
    c.visible = true; c.position.copy(a).add(to).multiplyScalar(0.5); c.scale.set(1, a.distanceTo(to), 1);
    c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(a).normalize());
  }

  private circle(id: number, c: [number, number, number, number] | null, color: number) {
    let m = this.indicator.get(id);
    if (!c) { if (m) m.visible = false; return; }
    if (!m) { m = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 40), basic(color, 0.8)); m.rotation.x = -Math.PI / 2; this.scene.add(m); this.indicator.set(id, m); }
    m.visible = true; m.position.set(c[0], c[1] + 0.08, c[2]); m.scale.setScalar(c[3]);
    ((m as THREE.Mesh).material as THREE.MeshBasicMaterial).color.setHex(color);
  }

  private swords(v: View, x: number[]) {
    const n = Math.floor(x.length / 6);
    while (v.extras.length < n) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.3, 2.6), new THREE.MeshStandardMaterial({ color: 0xd9c2ff, emissive: 0xb000ff, emissiveIntensity: 1 })); this.scene.add(s); v.extras.push(s); }
    v.extras.forEach((s, i) => {
      s.visible = i < n; if (i >= n) return;
      const tip = new THREE.Vector3(x[i * 6]!, x[i * 6 + 1]!, x[i * 6 + 2]!); const dir = new THREE.Vector3(x[i * 6 + 3]!, x[i * 6 + 4]!, x[i * 6 + 5]!);
      s.position.copy(tip).addScaledVector(dir, -1.3);
      s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    });
  }

  private scrap(v: View, x: number[], s: string) {
    const need = s === 'warn' ? 1 : s === 'lasers' ? Math.floor((x.length - 1) / 6) : 0;
    while (v.extras.length < Math.max(need, 1)) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 1, 8, 1, true), basic(0xff7a1a, 0.7)); m.visible = false; this.scene.add(m); v.extras.push(m); }
    v.extras.forEach((m) => (m.visible = false));
    const place = (m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, w: number, op: number) => {
      m.visible = true; m.position.copy(a).add(b).multiplyScalar(0.5); m.scale.set(w, a.distanceTo(b), w);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      (((m as THREE.Mesh).material) as THREE.MeshBasicMaterial).opacity = op;
    };
    if (s === 'warn') place(v.extras[0]!, new THREE.Vector3(x[0], x[1], x[2]), new THREE.Vector3(x[3], x[4], x[5]), 3, 0.35 + 0.25 * Math.sin(performance.now() / 50));
    if (s === 'lasers') {
      const live = x[0] === 1;
      for (let i = 0; i < need; i++) place(v.extras[i]!, new THREE.Vector3(x[1 + i * 6], x[2 + i * 6], x[3 + i * 6]), new THREE.Vector3(x[4 + i * 6], x[5 + i * 6], x[6 + i * 6]), live ? 1.6 : 0.4, live ? 0.9 : 0.4);
    }
  }

  clear() { for (const [id, v] of this.views) this.remove(id, v); this.bullets.count = 0; }
}

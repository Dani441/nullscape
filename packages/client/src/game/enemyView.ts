/** Procedural, original visual designs for every enemy plus their telegraphs. */
import * as THREE from 'three';
import type { EnemySnap } from '@shared/protocol';
import { disposeObj } from './fx';

const M = (color: number, emissive = 0, ei = 0.6, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: ei, roughness: 0.5, ...extra });
const basic = (color: number, opacity = 0.6) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });

function eyes(g: THREE.Group, y: number, z: number, spread = 0.18, size = 0.08, color = 0xffffff) {
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(size, 10, 8), new THREE.MeshBasicMaterial({ color })); e.position.set(spread * s, y, z); g.add(e); }
}

function build(type: EnemySnap['type']): THREE.Group {
  const g = new THREE.Group();
  switch (type) {
    case 'mart': {
      const b = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), M(0x3a7bff, 0x2050ff, 0.8, { transparent: true, opacity: 0.85, roughness: 0.1 }));
      b.name = 'scaleable'; g.add(b); eyes(b as unknown as THREE.Group, 0.25, 0.85, 0.3, 0.12, 0x001133);
      g.add(new THREE.PointLight(0x3a7bff, 3, 8));
      break;
    }
    case 'baby': case 'voidbound_baby': {
      const vb = type === 'voidbound_baby';
      const head = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18), M(vb ? 0x2a0f3a : 0xf2d9c4, vb ? 0x7b2cff : 0x000000, 0.4));
      head.name = 'scaleable'; g.add(head);
      const mouth = new THREE.Mesh(new THREE.CircleGeometry(0.28, 16), new THREE.MeshBasicMaterial({ color: 0x220000 })); mouth.position.set(0, -0.25, 0.97); head.add(mouth);
      for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.CircleGeometry(0.17, 16), new THREE.MeshBasicMaterial({ color: vb ? 0xff4fd8 : 0x000000 })); e.position.set(0.33 * s, 0.22, 0.95); head.add(e); }
      const line = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1, 8, 1, true), basic(0xff2030, 0.7)); line.name = 'aim'; line.visible = false; g.add(line);
      break;
    }
    case 'bell': {
      const pts = [0, 0.15, 0.35, 0.55, 0.75, 0.95].map((y, i) => new THREE.Vector2(0.25 + i * 0.12 + (i > 3 ? (i - 3) * 0.12 : 0), -y));
      pts.unshift(new THREE.Vector2(0.01, 0.1));
      const bell = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), M(0xffcf4d, 0x553300, 0.4, { metalness: 0.9, roughness: 0.25, side: THREE.DoubleSide }));
      bell.position.y = 0.45; bell.name = 'scaleable'; g.add(bell);
      eyes(g, 0.1, 0.62, 0.15, 0.07, 0x111111);
      const portal = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.08, 8, 32), basic(0xffffff, 0.9)); portal.name = 'portal'; portal.visible = false; g.add(portal);
      break;
    }
    case 'springer': {
      for (let i = 0; i < 4; i++) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.07, 8, 20), M(0xbfc6d6, 0, 0, { metalness: 0.9, roughness: 0.3 })); t.rotation.x = Math.PI / 2; t.position.y = 0.15 + i * 0.22; g.add(t); }
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.6, 0.5, 16), M(0xff6a3d, 0xff3d1d, 0.5)); top.position.y = 1.2; g.add(top);
      eyes(g, 1.25, 0.6, 0.2, 0.09, 0x111111);
      break;
    }
    case 'husk': {
      const mat = M(0x3a1d4d, 0x1a0026, 0.4);
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.9, 4, 10), mat); body.position.y = 0.85; g.add(body);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.9, 0.45), mat); head.position.y = 1.75; g.add(head);
      const teeth = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.5, 0.04), new THREE.MeshBasicMaterial({ color: 0xf7f3e8 })); teeth.position.set(0, 1.55, 0.23); g.add(teeth);
      eyes(g, 2.05, 0.23, 0.11, 0.05, 0xffffff);
      g.name = 'husk';
      break;
    }
    case 'icbm': {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 2.4, 16), M(0xdddddd, 0, 0, { metalness: 0.7 })); g.add(body);
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.9, 16), M(0xff3030, 0xff0000, 0.6)); nose.position.y = -1.65; nose.rotation.x = Math.PI; g.add(nose);
      for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.6, 0.6), M(0x3a7bff)); f.position.y = 1.0; f.rotation.y = (i * Math.PI) / 2; f.position.x = Math.cos((i * Math.PI) / 2) * 0.4; f.position.z = Math.sin((i * Math.PI) / 2) * 0.4; g.add(f); }
      eyes(g, 0.4, 0.4, 0.16, 0.07, 0x111111);
      break;
    }
    case 'flesh': {
      const geo = new THREE.IcosahedronGeometry(1, 2);
      const pos = geo.attributes.position!;
      for (let i = 0; i < pos.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(pos, i); v.multiplyScalar(0.8 + Math.sin(v.x * 5) * 0.12 + Math.cos(v.y * 7) * 0.1); pos.setXYZ(i, v.x, v.y, v.z); }
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, M(0xa0182e, 0x500010, 0.5, { roughness: 0.9 })); m.name = 'scaleable'; g.add(m);
      break;
    }
    case 'guardian': case 'voidbound_guardian': {
      const vb = type === 'voidbound_guardian';
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.8), M(vb ? 0x2b0f40 : 0x8c96b0, vb ? 0xb000ff : 0x2ec5ff, 0.5, { metalness: 0.8 })); g.add(core);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.08, 8, 32), M(0xffffff, vb ? 0xff00ef : 0x2ec5ff, 1.0)); ring.name = 'ring'; g.add(ring);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff2030 })); eye.position.z = 0.7; eye.name = 'eye'; g.add(eye);
      break;
    }
    case 'telefragger': {
      const mat = new THREE.MeshBasicMaterial({ color: 0x050505 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.2, 0.12), mat); body.position.y = 0.2; g.add(body);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.12), mat); head.position.y = 1.15; head.rotation.z = 0.2; g.add(head);
      for (const s of [-1, 1]) { const a = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.1, 0.1), mat); a.position.set(0.5 * s, 0.25, 0); a.rotation.z = 0.35 * s; g.add(a); const l = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.9, 0.1), mat); l.position.set(0.2 * s, -0.75, 0); g.add(l); }
      eyes(g, 1.2, 0.08, 0.12, 0.05, 0xffffff);
      break;
    }
    case 'voidbreaker': {
      const mat = M(0x3b1a66, 0x7b2cff, 0.4, { metalness: 0.6 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.6, 0.5), mat); body.position.y = 1.0; g.add(body);
      const helm = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.8, 4), mat); helm.position.y = 2.2; g.add(helm);
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.06, 0.05), new THREE.MeshBasicMaterial({ color: 0xff4fd8 })); visor.position.set(0, 2.05, 0.28); g.add(visor);
      const cape = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.8), M(0x1a0a2e, 0, 0, { side: THREE.DoubleSide })); cape.position.set(0, 1.0, -0.3); g.add(cape);
      g.add(new THREE.PointLight(0x7b2cff, 3, 9));
      break;
    }
    case 'cadence': {
      const robe = new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.2, 6), M(0x1d1430, 0x6a3dff, 0.3)); robe.position.y = 1.1; robe.name = 'robe'; g.add(robe);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 12), M(0xf2e6ff, 0x000000)); head.position.y = 2.5; g.add(head);
      eyes(g, 2.55, 0.36, 0.12, 0.06, 0x000000);
      const baton = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.9), M(0xffffff, 0xffffff, 1)); baton.position.set(0.6, 2.0, 0.2); baton.rotation.z = -0.8; baton.name = 'baton'; g.add(baton);
      break;
    }
    case 'sigil': {
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.5), M(0xffc83d, 0xff8a00, 0.9)); g.add(core);
      for (let i = 0; i < 4; i++) { const arm = new THREE.Mesh(new THREE.ConeGeometry(0.18, 1.4, 6), M(0xff9a2a, 0xff6a00, 0.7)); const a = (i * Math.PI) / 2; arm.position.set(Math.cos(a) * 0.9, Math.sin(a) * 0.9, 0); arm.rotation.z = a - Math.PI / 2; g.add(arm); }
      const eye = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), new THREE.MeshBasicMaterial({ color: 0x111111 })); eye.position.z = 0.45; eye.scale.y = 1.6; g.add(eye);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 70, 12, 1, true), basic(0xffa040, 0.0)); beam.name = 'beam'; g.add(beam);
      break;
    }
    case 'scrapmaw': {
      const mat = M(0x6b6f78, 0x331100, 0.3, { metalness: 0.9, roughness: 0.35 });
      for (let i = 0; i < 7; i++) { const s = new THREE.Mesh(new THREE.BoxGeometry(1.4 - i * 0.08, 1.2 - i * 0.07, 1.4), mat); s.position.z = -i * 1.3; g.add(s); }
      const jaw = new THREE.Mesh(new THREE.ConeGeometry(0.8, 1.4, 4), M(0x8a8f98, 0xff5a00, 0.5, { metalness: 0.9 })); jaw.rotation.x = Math.PI / 2; jaw.position.z = 1.2; g.add(jaw);
      eyes(g, 0.35, 0.75, 0.4, 0.12, 0xff6a00);
      break;
    }
    case 'implosion': {
      const s = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.85 })); s.name = 'scaleable'; g.add(s);
      const r = new THREE.Mesh(new THREE.RingGeometry(0.95, 1, 48), basic(0xb48cff, 0.9)); r.name = 'ring'; r.rotation.x = -Math.PI / 2; g.add(r);
      break;
    }
    default: {
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.6), M(0xffffff)));
    }
  }
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh && !(((o as THREE.Mesh).material as THREE.Material).transparent)) (o as THREE.Mesh).castShadow = true; });
  return g;
}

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

  cadence(): { meter: number; instruments: { id: number; p: [number, number, number] }[] } | null {
    for (const v of this.views.values()) if (v.b.type === 'cadence') {
      const x = v.b.x ?? []; const inst: { id: number; p: [number, number, number] }[] = [];
      for (let i = 1; i + 3 < x.length + 1; i += 4) inst.push({ id: x[i]!, p: [x[i + 1]!, x[i + 2]!, x[i + 3]!] });
      return { meter: x[0] ?? 20, instruments: inst };
    }
    return null;
  }

  /** Per-player HUD enemies targeting the viewed player. */
  hudFor(id: string): { operator: EnemySnap | null; kolona: EnemySnap | null } {
    let operator: EnemySnap | null = null, kolona: EnemySnap | null = null;
    for (const v of this.views.values()) {
      if (v.b.target !== id) continue;
      if (v.b.type === 'operator') operator = v.b;
      if (v.b.type === 'kolona') kolona = v.b;
    }
    return { operator, kolona };
  }

  update(renderT: number, dt: number, radar: boolean) {
    let nb = 0;
    for (const [id, v] of this.views) {
      const { a, b } = v;
      const k = v.tb === v.ta ? 1 : Math.max(0, Math.min(1.25, (renderT - v.ta) / (v.tb - v.ta)));
      v.g.position.set(a.p[0] + (b.p[0] - a.p[0]) * k, a.p[1] + (b.p[1] - a.p[1]) * k, a.p[2] + (b.p[2] - a.p[2]) * k);
      v.g.rotation.y = b.yaw;
      const perPlayer = b.type === 'husk' || b.type === 'scrapmaw';
      const hidden = b.type === 'operator' || b.type === 'kolona' || (perPlayer && b.target !== this.viewTarget) || b.p[1] < -400 || b.s === 'wait';
      v.g.visible = !hidden;
      const x = b.x ?? [];
      const scal = v.g.getObjectByName('scaleable');
      if (scal && (b.type === 'mart' || b.type === 'flesh' || b.type === 'baby' || b.type === 'voidbound_baby')) scal.scale.setScalar(x[x.length - 1] ?? 0.6);
      if (b.type === 'bell') { scal?.scale.setScalar(x.length === 1 ? x[0]! : 1); const portal = v.g.getObjectByName('portal')!; portal.visible = b.s === 'portal'; if (b.s === 'portal') { portal.position.set(x[0]! - v.g.position.x, x[1]! - v.g.position.y, x[2]! - v.g.position.z); portal.rotation.y += dt * 4; } v.g.rotation.z = Math.sin(renderT * 3) * 0.1; }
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

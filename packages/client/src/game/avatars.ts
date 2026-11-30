/** Original low-poly character models with procedural animation and interpolation. */
import * as THREE from 'three';
import type { ClassId } from '@shared/content/types';
import type { Anim, PlayerSnap, Vec3 } from '@shared/protocol';
import { disposeObj } from './fx';

export class Avatar {
  root = new THREE.Group();
  private body = new THREE.Group();
  private legs: THREE.Mesh[] = [];
  private arms: THREE.Mesh[] = [];
  private wings: THREE.Mesh;
  private platform: THREE.Mesh;
  statue: THREE.Group | null = null;
  private rope: THREE.Line;
  private tag: THREE.Sprite;
  private phase = 0;
  anim: Anim = 'idle';
  private buffer: { t: number; p: Vec3; yaw: number; anim: Anim; snap: PlayerSnap }[] = [];
  shieldMesh: THREE.Mesh;

  constructor(private scene: THREE.Scene, public name: string, color: number, public cls: ClassId, showTag: boolean) {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.1, emissive: color, emissiveIntensity: 0.12 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x15121f, roughness: 0.7 });
    const visor = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1.2 });
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.7, 0.36), mat); torso.position.y = 1.05;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.48, 0.48), dark); head.position.y = 1.66;
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 0.02), visor); eye.position.set(0, 1.68, 0.25);
    this.body.add(torso, head, eye);
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.7, 0.26), dark); leg.geometry.translate(0, -0.35, 0); leg.position.set(0.17 * s, 0.7, 0);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.62, 0.22), mat); arm.geometry.translate(0, -0.3, 0); arm.position.set(0.43 * s, 1.38, 0);
      this.legs.push(leg); this.arms.push(arm); this.body.add(leg, arm);
    }
    // Class accessory.
    const acc = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: color, emissiveIntensity: 0.6, roughness: 0.3 });
    if (cls === 'charger') { const h = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.35, 8), acc); h.rotation.x = Math.PI / 2; h.position.set(0, 1.75, 0.35); this.body.add(h); }
    if (cls === 'diver') { const f = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.35, 0.4), acc); f.position.set(0, 1.95, -0.05); this.body.add(f); }
    if (cls === 'spirit') { const r = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.035, 8, 24), acc); r.rotation.x = Math.PI / 2; r.position.y = 2.05; this.body.add(r); }
    if (cls === 'grappler') { const g = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.04, 6, 12, Math.PI * 1.4), acc); g.position.set(0.45, 0.72, 0.1); this.body.add(g); }
    if (cls === 'glider') { const pack = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.5, 0.18), acc); pack.position.set(0, 1.08, -0.27); this.body.add(pack); }
    if (cls === 'wanted') { const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 20), dark); hat.position.y = 1.92; const top = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.25, 16), dark); top.position.y = 2.05; this.body.add(hat, top); }
    if (cls === 'prisoner') { for (let i = 0; i < 3; i++) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.06, 0.38), new THREE.MeshStandardMaterial({ color: 0x111111 })); s.position.y = 0.85 + i * 0.18; this.body.add(s); } }
    this.wings = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.05, 0.9), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.5, transparent: true, opacity: 0.85 }));
    this.wings.position.set(0, 1.55, -0.2); this.wings.visible = false;
    this.platform = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.12, 1.4), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.6, transparent: true, opacity: 0.8 }));
    this.platform.position.y = -0.06; this.platform.visible = false;
    this.body.add(this.wings);
    this.root.add(this.body, this.platform);
    this.body.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
    this.rope = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0xffffff }));
    this.rope.visible = false; this.rope.frustumCulled = false;
    scene.add(this.rope);
    this.tag = nameTag(name, color);
    this.tag.position.y = 2.5; this.tag.visible = showTag;
    this.root.add(this.tag);
    this.shieldMesh = new THREE.Mesh(new THREE.SphereGeometry(1.15, 18, 12), new THREE.MeshBasicMaterial({ color: 0x6fe3ff, transparent: true, opacity: 0.12, depthWrite: false }));
    this.shieldMesh.position.y = 0.95; this.shieldMesh.visible = false;
    this.root.add(this.shieldMesh);
    scene.add(this.root);
  }

  setPose(p: THREE.Vector3 | Vec3, yaw: number, anim: Anim, dt: number, speed: number) {
    if (Array.isArray(p)) this.root.position.set(p[0], p[1], p[2]); else this.root.position.copy(p);
    this.root.rotation.y = yaw;
    this.anim = anim;
    this.phase += dt * (4 + speed * 0.9);
    const swing = anim === 'run' ? Math.sin(this.phase) * Math.min(1, speed / 8) * 0.9 : anim === 'idle' ? 0 : 0.3;
    this.legs[0]!.rotation.x = swing; this.legs[1]!.rotation.x = -swing;
    this.arms[0]!.rotation.x = -swing * 0.8; this.arms[1]!.rotation.x = swing * 0.8;
    const air = anim === 'jump' || anim === 'fall';
    if (air) { this.arms[0]!.rotation.z = 0.5; this.arms[1]!.rotation.z = -0.5; } else { this.arms[0]!.rotation.z = 0; this.arms[1]!.rotation.z = 0; }
    this.body.rotation.x = anim === 'dive' ? 1.2 : anim === 'charge' ? 0.35 : anim === 'glide' ? 0.9 : 0;
    this.body.position.y = anim === 'dive' ? 0.5 : anim === 'glide' ? 0.6 : anim === 'idle' ? Math.sin(this.phase * 0.5) * 0.02 : 0;
    this.wings.visible = anim === 'glide';
    const spirit = anim === 'spirit';
    this.body.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m && 'opacity' in m && o !== this.wings) { m.transparent = spirit; m.opacity = spirit ? 0.45 : 1; } });
  }

  setPlatform(on: boolean) { this.platform.visible = on; }

  setStatue(p: Vec3 | THREE.Vector3 | null) {
    if (!p) { if (this.statue) { this.scene.remove(this.statue); disposeObj(this.statue); this.statue = null; } return; }
    if (!this.statue) {
      this.statue = new THREE.Group();
      const stone = new THREE.MeshStandardMaterial({ color: 0x8a8794, roughness: 0.95 });
      const a = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.4, 0.4), stone); a.position.y = 0.7;
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.48, 0.48), stone); h.position.y = 1.66;
      this.statue.add(a, h);
      this.statue.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
      this.scene.add(this.statue);
    }
    if (Array.isArray(p)) this.statue.position.set(p[0], p[1], p[2]); else this.statue.position.copy(p);
  }

  setRope(hook: Vec3 | THREE.Vector3 | null) {
    if (!hook) { this.rope.visible = false; return; }
    const a = this.root.position.clone(); a.y += 1.3;
    const b = Array.isArray(hook) ? new THREE.Vector3(...hook) : hook;
    (this.rope.geometry as THREE.BufferGeometry).setFromPoints([a, b]);
    this.rope.visible = true;
  }

  setXray(on: boolean) { this.root.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m && m.depthTest === on) { m.depthTest = !on; m.needsUpdate = true; } }); }

  setVisible(v: boolean) { this.root.visible = v; if (!v) this.rope.visible = false; }

  // ---------------- remote interpolation
  push(t: number, s: PlayerSnap) {
    this.buffer.push({ t, p: s.p, yaw: s.yaw, anim: s.anim, snap: s });
    if (this.buffer.length > 30) this.buffer.shift();
  }
  interpolate(renderT: number, dt: number) {
    const b = this.buffer;
    if (!b.length) return null;
    let i = b.length - 1;
    while (i > 0 && b[i - 1]!.t > renderT) i--;
    const B = b[i]!; const A = b[i - 1] ?? B;
    const k = B.t === A.t ? 1 : Math.max(0, Math.min(1.2, (renderT - A.t) / (B.t - A.t)));
    const p: Vec3 = [A.p[0] + (B.p[0] - A.p[0]) * k, A.p[1] + (B.p[1] - A.p[1]) * k, A.p[2] + (B.p[2] - A.p[2]) * k];
    let dy = B.yaw - A.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
    const speed = Math.hypot(B.p[0] - A.p[0], B.p[2] - A.p[2]) / Math.max(0.01, B.t - A.t);
    this.setPose(p, A.yaw + dy * k, B.anim, dt, speed);
    this.setStatue(B.snap.statue ?? null);
    this.setRope(B.snap.hook ?? null);
    return B.snap;
  }

  dispose() { this.scene.remove(this.root); this.scene.remove(this.rope); disposeObj(this.root); disposeObj(this.rope); this.setStatue(null); }
}

function nameTag(text: string, color: number): THREE.Sprite {
  const c = document.createElement('canvas'); const g = c.getContext('2d')!;
  g.font = '600 30px Chakra Petch, sans-serif';
  const w = Math.ceil(g.measureText(text).width) + 24; c.width = w; c.height = 44;
  g.font = '600 30px Chakra Petch, sans-serif';
  g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(0, 0, w, 44);
  g.fillStyle = `#${new THREE.Color(color).getHexString()}`; g.fillRect(0, 40, w, 4);
  g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(text, 12, 21);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(w / 90, 44 / 90, 1); s.renderOrder = 20;
  return s;
}

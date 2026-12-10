/**
 * Original, procedurally built enemy models with idle animation.
 * Designs follow each enemy's documented description (e.g. Mart = blue blob, Bell = bell with
 * eyes, Scrapmaw = mechanical serpent) but are our own; no Roblox assets are used.
 *
 * Named nodes read by EnemyView: 'scaleable', 'portal', 'aim', 'ring', 'eye', 'robe', 'baton', 'beam'.
 */
import * as THREE from 'three';

// ------------------------------------------------------------------ shared helpers
const std = (color: number, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05, ...o });
const phys = (color: number, o: THREE.MeshPhysicalMaterialParameters = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, ...o });
const glowMat = (color: number, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, toneMapped: false });
const additive = (color: number, opacity = 0.6) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });

let glowTex: THREE.Texture | null = null;
function glowTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,255,255,0.55)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}
/** Soft additive halo sprite. */
export function glow(color: number, size: number, opacity = 0.9): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  s.scale.setScalar(size);
  return s;
}
function at<T extends THREE.Object3D>(o: T, x: number, y: number, z: number): T { o.position.set(x, y, z); return o; }
function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m;
}
/** Eye: sclera + iris + highlight, facing +z. */
function eye(r: number, sclera: number, iris: number, irisScale = 0.55, glowing = false): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.SphereGeometry(r, 18, 12), glowing ? glowMat(sclera) : std(sclera, { roughness: 0.2 })));
  const ir = mesh(new THREE.SphereGeometry(r * irisScale, 14, 10), glowing ? glowMat(iris) : std(iris, { roughness: 0.15 }), 0, 0, r * 0.62);
  ir.scale.z = 0.5; g.add(ir);
  if (!glowing) g.add(mesh(new THREE.SphereGeometry(r * 0.14, 8, 6), glowMat(0xffffff), r * 0.22, r * 0.25, r * 0.92));
  return g;
}
/** Row of teeth (cones pointing down) along x. */
function teeth(n: number, width: number, h: number, color = 0xf3ead8, down = true): THREE.Group {
  const g = new THREE.Group();
  const mat = std(color, { roughness: 0.35 });
  for (let i = 0; i < n; i++) {
    const t = mesh(new THREE.ConeGeometry(width / n * 0.45, h, 6), mat, (i - (n - 1) / 2) * (width / n), 0, 0);
    if (down) t.rotation.x = Math.PI;
    g.add(t);
  }
  return g;
}
/** Wobbly blob geometry (deterministic noise). */
function blobGeometry(radius: number, detail: number, amount: number, seed = 1): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const pos = geo.attributes.position!;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = Math.sin(v.x * 3.1 + seed) * Math.cos(v.y * 2.7 - seed) * 0.5 + Math.sin(v.z * 4.3 + v.x * 1.7 + seed * 2) * 0.5;
    v.multiplyScalar(1 + n * amount);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  geo.userData.base = Float32Array.from(pos.array as Float32Array);
  return geo;
}

export type Animator = (t: number, dt: number, state: string) => void;

// ------------------------------------------------------------------ models
function mart(g: THREE.Group): Animator {
  const body = new THREE.Group(); body.name = 'scaleable';
  const shell = mesh(blobGeometry(1, 4, 0.05, 2), phys(0x2f6dff, { transparent: true, opacity: 0.72, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.1, emissive: 0x0b2a9a, emissiveIntensity: 0.6 }));
  const core = mesh(new THREE.SphereGeometry(0.45, 20, 14), glowMat(0x9fd0ff));
  core.position.y = -0.15;
  body.add(shell, core, glow(0x4a8cff, 3.2, 0.55));
  for (const s of [-1, 1]) {
    const e = mesh(new THREE.SphereGeometry(0.17, 14, 10), glowMat(0x020a24), 0.3 * s, 0.22, 0.98);
    e.scale.set(0.75, 1.4, 0.35); body.add(e);
    body.add(mesh(new THREE.SphereGeometry(0.04, 8, 6), glowMat(0xdff0ff), 0.3 * s + 0.04, 0.32, 1.04));
  }
  // Drips under the blob.
  const drips: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const d = mesh(new THREE.SphereGeometry(0.12, 10, 8), shell.material as THREE.Material, Math.cos(i * 1.7) * 0.45, -0.95, Math.sin(i * 1.7) * 0.45);
    d.scale.y = 1.6; drips.push(d); body.add(d);
  }
  g.add(body);
  return (t) => {
    shell.scale.set(1 + Math.sin(t * 3) * 0.04, 1 - Math.sin(t * 3) * 0.05, 1 + Math.cos(t * 3) * 0.04);
    drips.forEach((d, i) => (d.position.y = -0.95 - ((t * 0.4 + i * 0.25) % 1) * 0.5));
    core.scale.setScalar(1 + Math.sin(t * 5) * 0.08);
  };
}

function baby(g: THREE.Group, voidbound: boolean): Animator {
  const head = new THREE.Group(); head.name = 'scaleable';
  const skin = voidbound ? std(0x24102f, { roughness: 0.6, emissive: 0x3a0a5a, emissiveIntensity: 0.35 }) : phys(0xf1d3bd, { roughness: 0.55, sheen: 1, sheenColor: new THREE.Color(0xffc8b0) });
  const skull = mesh(new THREE.SphereGeometry(1, 40, 28), skin); skull.scale.set(1, 1.08, 0.96); head.add(skull);
  // Sunken eye sockets with pinprick pupils.
  for (const s of [-1, 1]) {
    const socket = mesh(new THREE.SphereGeometry(0.26, 20, 14), std(voidbound ? 0x05000a : 0x1a0a08, { roughness: 0.9 }), 0.34 * s, 0.2, 0.84);
    socket.scale.set(1.05, 0.8, 0.45); head.add(socket);
    const pupil = mesh(new THREE.SphereGeometry(0.05, 10, 8), glowMat(voidbound ? 0xff3df0 : 0xffffff), 0.34 * s, 0.2, 0.96);
    head.add(pupil);
    if (voidbound) head.add(at(glow(0xff3df0, 0.6, 0.8), 0.34 * s, 0.2, 1.0));
    // Cheeks / brow.
    const brow = mesh(new THREE.SphereGeometry(0.3, 16, 10), skin, 0.34 * s, 0.43, 0.78); brow.scale.set(1.2, 0.35, 0.5); head.add(brow);
  }
  // Gaping mouth.
  const mouth = new THREE.Group(); mouth.position.set(0, -0.36, 0.86); mouth.name = 'mouth';
  const hole = mesh(new THREE.SphereGeometry(0.3, 20, 14), std(0x1a0204, { roughness: 1 })); hole.scale.set(1.1, 0.8, 0.4); mouth.add(hole);
  const top = teeth(6, 0.42, 0.09); top.position.set(0, 0.17, 0.06); mouth.add(top);
  const bot = teeth(5, 0.36, 0.08, 0xf3ead8, false); bot.position.set(0, -0.17, 0.06); mouth.add(bot);
  head.add(mouth);
  // Little ears.
  for (const s of [-1, 1]) { const ear = mesh(new THREE.SphereGeometry(0.18, 12, 10), skin, 0.97 * s, 0.05, 0); ear.scale.set(0.5, 1, 0.8); head.add(ear); }
  if (voidbound) {
    const halo = mesh(new THREE.TorusGeometry(0.75, 0.035, 8, 48), additive(0xd04dff, 0.9), 0, 1.35, 0); halo.rotation.x = Math.PI / 2; halo.name = 'halo'; head.add(halo);
    for (let i = 0; i < 5; i++) { const crack = mesh(new THREE.TorusGeometry(1.005, 0.012, 4, 24, 0.6), glowMat(0xb000ff), 0, 0, 0); crack.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3); head.add(crack); }
  }
  const aim = mesh(new THREE.CylinderGeometry(0.12, 0.12, 1, 8, 1, true), additive(0xff2030, 0.7)); aim.name = 'aim'; aim.visible = false;
  g.add(head, aim);
  return (t, _dt, s) => {
    const scream = s === 'dash' || s === 'aim';
    mouth.scale.setScalar(scream ? 1.35 + Math.sin(t * 40) * 0.08 : 1 + Math.sin(t * 2) * 0.05);
    skull.position.y = Math.sin(t * 1.6) * 0.05;
    head.rotation.z = scream ? Math.sin(t * 50) * 0.05 : Math.sin(t * 0.8) * 0.06;
    const halo = head.getObjectByName('halo'); if (halo) halo.rotation.z = t;
  };
}

function bell(g: THREE.Group): Animator {
  const body = new THREE.Group(); body.name = 'scaleable';
  const bronze = std(0xc8912f, { metalness: 1, roughness: 0.28 });
  const dark = std(0x5a3a12, { metalness: 1, roughness: 0.45 });
  // Classic bell profile: crown, shoulder, waist, sound bow, lip.
  const prof = [[0.0, 0.62], [0.22, 0.62], [0.32, 0.58], [0.36, 0.5], [0.37, 0.3], [0.4, 0.1], [0.48, -0.12], [0.62, -0.32], [0.7, -0.42], [0.68, -0.46], [0.6, -0.44]].map(([x, y]) => new THREE.Vector2(x!, y!));
  const shell = mesh(new THREE.LatheGeometry(prof, 48), new THREE.MeshStandardMaterial({ color: 0xc8912f, metalness: 1, roughness: 0.28, side: THREE.DoubleSide }));
  body.add(shell);
  for (const [y, r] of [[0.42, 0.37], [-0.26, 0.57], [-0.38, 0.66]] as const) { const band = mesh(new THREE.TorusGeometry(r, 0.018, 6, 48), dark, 0, y, 0); band.rotation.x = Math.PI / 2; body.add(band); }
  const loop = mesh(new THREE.TorusGeometry(0.12, 0.035, 8, 20), dark, 0, 0.72, 0); body.add(loop);
  const clapperRope = mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.6), dark, 0, 0.1, 0); body.add(clapperRope);
  const clapper = mesh(new THREE.SphereGeometry(0.11, 14, 10), bronze, 0, -0.25, 0); clapper.name = 'clapper'; body.add(clapper);
  // Engraved, slightly sleepy eyes.
  for (const s of [-1, 1]) {
    const e = eye(0.085, 0xfffbe8, 0x1a1006, 0.6); e.position.set(0.16 * s, 0.1, 0.4); e.rotation.y = 0.35 * s; e.scale.y = 0.75; body.add(e);
    const lid = mesh(new THREE.SphereGeometry(0.095, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), bronze, 0.16 * s, 0.11, 0.4); lid.rotation.y = 0.35 * s; lid.rotation.x = 0.4; body.add(lid);
  }
  body.position.y = 0.6; body.scale.setScalar(1.45);
  body.add(glow(0xffcf4d, 1.6, 0.25));
  g.add(body);
  const portal = new THREE.Group(); portal.name = 'portal'; portal.visible = false;
  portal.add(mesh(new THREE.TorusGeometry(0.9, 0.06, 8, 48), additive(0xffffff, 0.95)));
  portal.add(mesh(new THREE.CircleGeometry(0.88, 40), additive(0x9a7bff, 0.35)));
  g.add(portal);
  return (t) => {
    body.rotation.z = Math.sin(t * 2.2) * 0.12;
    clapper.position.x = Math.sin(t * 2.2 + 0.6) * 0.12;
  };
}

function springer(g: THREE.Group): Animator {
  const steel = std(0xc9cfdb, { metalness: 1, roughness: 0.25 });
  const helix = new THREE.CatmullRomCurve3(Array.from({ length: 121 }, (_, i) => { const u = i / 120; const a = u * Math.PI * 2 * 5; return new THREE.Vector3(Math.cos(a) * 0.42, u, Math.sin(a) * 0.42); }));
  const coil = mesh(new THREE.TubeGeometry(helix, 240, 0.06, 8, false), steel); coil.name = 'coil';
  const base = mesh(new THREE.CylinderGeometry(0.62, 0.7, 0.18, 28), std(0x2b2f3a, { metalness: 0.7, roughness: 0.4 }), 0, 0.09, 0);
  const shell = mesh(new THREE.CylinderGeometry(0.72, 0.62, 0.62, 28), std(0xff6a3d, { roughness: 0.4, metalness: 0.2 }), 0, 1.35, 0);
  const cap = mesh(new THREE.SphereGeometry(0.72, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), std(0xff7d55, { roughness: 0.35 }), 0, 1.66, 0);
  const visor = mesh(new THREE.BoxGeometry(0.85, 0.2, 0.1), glowMat(0x18120f), 0, 1.45, 0.64);
  const top = new THREE.Group(); top.add(shell, cap, visor);
  for (const s of [-1, 1]) top.add(mesh(new THREE.SphereGeometry(0.07, 10, 8), glowMat(0xffe39a), 0.2 * s, 1.46, 0.7));
  top.add(at(glow(0xffa060, 1.2, 0.35), 0, 1.46, 0.75));
  g.add(base, coil, top);
  return (t, _dt, s) => {
    const k = s === 'target' ? 0.55 + Math.sin(t * 30) * 0.03 : s === 'jump' ? 1.25 : 0.9 + Math.sin(t * 3) * 0.06;
    coil.scale.y = k; coil.position.y = 0.18; top.position.y = (k - 1) * 1.0;
  };
}

function husk(g: THREE.Group): Animator {
  const skin = std(0x2a1736, { roughness: 0.8, emissive: 0x12001c, emissiveIntensity: 0.5 });
  const body = new THREE.Group();
  const torso = mesh(new THREE.CapsuleGeometry(0.26, 0.85, 6, 14), skin, 0, 1.1, 0); torso.rotation.x = 0.18; body.add(torso);
  const ribs = new THREE.Group();
  for (let i = 0; i < 4; i++) { const r = mesh(new THREE.TorusGeometry(0.25, 0.025, 6, 20, Math.PI), std(0x4a2a5a), 0, 1.3 - i * 0.14, 0.03); r.rotation.y = Math.PI / 2; r.rotation.z = Math.PI / 2; ribs.add(r); }
  body.add(ribs);
  // Long head with a vertical maw.
  const head = new THREE.Group(); head.position.set(0, 1.92, 0.1);
  const skull = mesh(new THREE.CapsuleGeometry(0.22, 0.5, 6, 14), skin); head.add(skull);
  const maw = mesh(new THREE.BoxGeometry(0.2, 0.5, 0.1), glowMat(0x0a0006), 0, -0.1, 0.18); head.add(maw);
  const t1 = teeth(4, 0.18, 0.07, 0xeae2cf); t1.position.set(0, 0.15, 0.23); head.add(t1);
  const t2 = teeth(4, 0.18, 0.07, 0xeae2cf, false); t2.position.set(0, -0.35, 0.23); head.add(t2);
  for (const s of [-1, 1]) { head.add(mesh(new THREE.SphereGeometry(0.055, 10, 8), glowMat(0xffffff), 0.1 * s, 0.25, 0.19)); }
  head.add(at(glow(0xffffff, 0.5, 0.5), 0, 0.25, 0.22));
  body.add(head);
  // Long dangling arms.
  const arms: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const arm = new THREE.Group(); arm.position.set(0.33 * s, 1.5, 0);
    arm.add(mesh(new THREE.CapsuleGeometry(0.07, 0.75, 4, 8), skin, 0, -0.45, 0));
    arm.add(mesh(new THREE.CapsuleGeometry(0.06, 0.6, 4, 8), skin, 0, -1.1, 0.05));
    for (let f = 0; f < 3; f++) { const fin = mesh(new THREE.ConeGeometry(0.025, 0.22, 5), std(0xd9cfc0), (f - 1) * 0.04, -1.52, 0.05); fin.rotation.x = Math.PI; arm.add(fin); }
    arms.push(arm); body.add(arm);
  }
  for (const s of [-1, 1]) body.add(mesh(new THREE.CapsuleGeometry(0.09, 0.55, 4, 8), skin, 0.14 * s, 0.38, 0));
  g.add(body);
  return (t) => {
    arms.forEach((a, i) => (a.rotation.x = Math.sin(t * 6 + i * Math.PI) * 0.35));
    head.rotation.z = Math.sin(t * 9) * 0.06;
  };
}

function icbm(g: THREE.Group): Animator {
  const white = std(0xe9ecf2, { metalness: 0.4, roughness: 0.35 });
  const red = std(0xd8202a, { metalness: 0.3, roughness: 0.35 });
  const m = new THREE.Group();
  m.add(mesh(new THREE.CylinderGeometry(0.42, 0.42, 2.6, 28), white));
  const nose = mesh(new THREE.LatheGeometry([[0, 0], [0.42, 0], [0.4, 0.3], [0.32, 0.6], [0.18, 0.85], [0, 1.0]].map(([x, y]) => new THREE.Vector2(x!, y!)), 28), red, 0, -1.3, 0); nose.rotation.x = Math.PI; m.add(nose);
  for (const y of [0.55, 0.85]) { const band = mesh(new THREE.CylinderGeometry(0.43, 0.43, 0.12, 28), red, 0, y, 0); m.add(band); }
  const finShape = new THREE.Shape(); finShape.moveTo(0, 0); finShape.lineTo(0.55, -0.1); finShape.lineTo(0.55, 0.35); finShape.lineTo(0, 0.75); finShape.lineTo(0, 0);
  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.04, bevelEnabled: false });
  for (let i = 0; i < 4; i++) { const f = mesh(finGeo, red); f.position.y = 0.75; const holder = new THREE.Group(); f.position.x = 0.38; holder.add(f); holder.rotation.y = (i * Math.PI) / 2; m.add(holder); }
  const nozzle = mesh(new THREE.CylinderGeometry(0.28, 0.36, 0.3, 20), std(0x2a2a30, { metalness: 0.9, roughness: 0.3 }), 0, 1.45, 0); m.add(nozzle);
  const flame = mesh(new THREE.ConeGeometry(0.28, 1.2, 16, 1, true), additive(0xffa040, 0.85), 0, 2.15, 0); m.add(flame);
  m.add(at(glow(0xff8030, 2.2, 0.8), 0, 1.8, 0));
  // Painted angry face.
  for (const s of [-1, 1]) { const e = eye(0.09, 0xffffff, 0x111111, 0.6); e.position.set(0.14 * s, -0.25, 0.37); m.add(e); const brow = mesh(new THREE.BoxGeometry(0.16, 0.035, 0.03), std(0x111111), 0.14 * s, -0.14, 0.41); brow.rotation.z = -0.4 * s; m.add(brow); }
  g.add(m);
  return (t) => { flame.scale.set(1 + Math.sin(t * 40) * 0.1, 1 + Math.sin(t * 33) * 0.2, 1); m.rotation.y = t * 0.6; };
}

function flesh(g: THREE.Group): Animator {
  const body = new THREE.Group(); body.name = 'scaleable';
  const geo = blobGeometry(1, 4, 0.2, 5);
  const meat = mesh(geo, std(0x8d0f25, { roughness: 0.45, emissive: 0x3a0008, emissiveIntensity: 0.6, metalness: 0.1 }));
  body.add(meat);
  // Veins.
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9;
    const pts = Array.from({ length: 6 }, (_, k) => new THREE.Vector3(Math.cos(a + k * 0.25), 0.8 - k * 0.3, Math.sin(a + k * 0.25)).normalize().multiplyScalar(1.02));
    body.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.025, 5), std(0xd03048, { emissive: 0x700010, emissiveIntensity: 0.8 })));
  }
  // Too many eyes.
  for (let i = 0; i < 5; i++) {
    const dir = new THREE.Vector3(Math.cos(i * 2.3) * 0.7, Math.sin(i * 1.7) * 0.5, 0.75).normalize();
    const e = eye(0.11 + (i % 2) * 0.05, 0xf8e8d0, 0x5a0010, 0.5); e.position.copy(dir.multiplyScalar(0.98)); e.lookAt(e.position.clone().multiplyScalar(2)); body.add(e);
  }
  body.add(glow(0xff2040, 3, 0.25));
  g.add(body);
  const base = (geo.userData.base as Float32Array);
  const pos = geo.attributes.position!;
  return (t) => {
    const k = 1 + Math.sin(t * 2.5) * 0.04;
    for (let i = 0; i < pos.count; i++) {
      const bx = base[i * 3]!, by = base[i * 3 + 1]!, bz = base[i * 3 + 2]!;
      const w = 1 + Math.sin(t * 3 + bx * 4 + by * 3) * 0.035;
      pos.setXYZ(i, bx * k * w, by * w, bz * k * w);
    }
    pos.needsUpdate = true;
  };
}

function guardian(g: THREE.Group, voidbound: boolean): Animator {
  const plate = std(voidbound ? 0x26113a : 0x9aa4bb, { metalness: 0.9, roughness: 0.25 });
  const trim = voidbound ? 0xff3df0 : 0x2ec5ff;
  const core = new THREE.Group();
  core.add(mesh(new THREE.OctahedronGeometry(0.62, 0), plate));
  // Four armour shields around the core.
  for (let i = 0; i < 4; i++) {
    const s = mesh(new THREE.BoxGeometry(0.55, 0.9, 0.08), plate);
    const holder = new THREE.Group(); s.position.z = 0.72; s.rotation.x = 0.1; holder.add(s);
    holder.add(mesh(new THREE.BoxGeometry(0.42, 0.04, 0.02), glowMat(trim), 0, 0.3, 0.77));
    holder.rotation.y = (i * Math.PI) / 2 + Math.PI / 4; core.add(holder);
  }
  const eyeG = new THREE.Group(); eyeG.name = 'eye'; eyeG.position.z = 0.55;
  eyeG.add(mesh(new THREE.SphereGeometry(0.22, 18, 12), std(0x0a0a10, { roughness: 0.1, metalness: 0.5 })));
  eyeG.add(mesh(new THREE.SphereGeometry(0.11, 14, 10), glowMat(0xff2a3a), 0, 0, 0.16));
  eyeG.add(at(glow(0xff2a3a, 0.8, 0.9), 0, 0, 0.22));
  core.add(eyeG);
  // Gun barrels.
  for (const s of [-1, 1]) { const b = mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.6, 10), std(0x22252c, { metalness: 1, roughness: 0.3 }), 0.32 * s, -0.25, 0.65); b.rotation.x = Math.PI / 2; core.add(b); }
  const ring = new THREE.Group(); ring.name = 'ring';
  ring.add(mesh(new THREE.TorusGeometry(1.25, 0.05, 8, 64), std(0xdfe6f5, { metalness: 1, roughness: 0.2 })));
  ring.add(mesh(new THREE.TorusGeometry(1.25, 0.015, 6, 64), glowMat(trim)));
  const ring2 = mesh(new THREE.TorusGeometry(1.05, 0.04, 8, 64), std(0xdfe6f5, { metalness: 1, roughness: 0.2 })); ring2.rotation.y = Math.PI / 2;
  g.add(core, ring, ring2, glow(trim, 3.2, 0.3));
  return (t) => { core.position.y = Math.sin(t * 2) * 0.12; ring2.rotation.x = t * 1.3; };
}

function telefragger(g: THREE.Group): Animator {
  const ink = new THREE.MeshBasicMaterial({ color: 0x020203, side: THREE.DoubleSide });
  const fig = new THREE.Group();
  const torsoShape = new THREE.Shape(); torsoShape.moveTo(-0.35, 0.6); torsoShape.lineTo(0.35, 0.6); torsoShape.lineTo(0.22, -0.5); torsoShape.lineTo(-0.22, -0.5);
  fig.add(mesh(new THREE.ExtrudeGeometry(torsoShape, { depth: 0.12, bevelEnabled: false }), ink, 0, 0.3, -0.06));
  const head = mesh(new THREE.SphereGeometry(0.3, 16, 12), ink, 0, 1.25, 0); head.scale.set(1, 1.25, 0.6); fig.add(head);
  // Jagged, too-wide grin and narrow slit eyes.
  const grinShape = new THREE.Shape(); grinShape.moveTo(-0.22, 0.02);
  for (let i = 0; i <= 10; i++) { const x = -0.22 + i * 0.044; grinShape.lineTo(x, i % 2 ? -0.05 - Math.sin((i / 10) * Math.PI) * 0.04 : 0.0 - Math.sin((i / 10) * Math.PI) * 0.03); }
  grinShape.lineTo(0.22, 0.02); grinShape.lineTo(-0.22, 0.02);
  fig.add(mesh(new THREE.ShapeGeometry(grinShape), glowMat(0xf2f2f2), 0, 1.12, 0.185));
  for (const s of [-1, 1]) { const e = mesh(new THREE.CircleGeometry(0.05, 12), glowMat(0xffffff), 0.1 * s, 1.33, 0.19); e.scale.set(0.45, 1.6, 1); e.rotation.z = 0.35 * s; fig.add(e); }
  const limbs: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const arm = mesh(new THREE.BoxGeometry(0.09, 1.25, 0.06), ink, 0.48 * s, 0.25, 0); arm.rotation.z = 0.25 * s; limbs.push(arm); fig.add(arm);
    fig.add(mesh(new THREE.BoxGeometry(0.11, 1.0, 0.06), ink, 0.16 * s, -0.7, 0));
  }
  // Static "afterimages".
  const ghost = fig.clone(); ghost.traverse((o) => { const mm = o as THREE.Mesh; if (mm.isMesh) mm.material = additive(0xff1a3a, 0.25); });
  g.add(ghost, fig);
  return (t, _dt, s) => {
    const j = s === 'cue' ? 0.12 : 0.03;
    fig.position.set((Math.random() - 0.5) * j, (Math.random() - 0.5) * j, 0);
    ghost.position.set(Math.sin(t * 17) * 0.12, 0, -0.1);
    ghost.visible = Math.sin(t * 23) > 0.2;
    limbs.forEach((l, i) => (l.rotation.x = Math.sin(t * 8 + i) * 0.25));
  };
}

function voidbreaker(g: THREE.Group): Animator {
  const armor = std(0x2c1650, { metalness: 0.85, roughness: 0.3 });
  const trimM = glowMat(0xc04dff);
  const k = new THREE.Group();
  k.add(mesh(new THREE.CylinderGeometry(0.5, 0.36, 1.1, 8), armor, 0, 1.25, 0)); // chest
  k.add(mesh(new THREE.CylinderGeometry(0.38, 0.46, 0.5, 8), armor, 0, 0.5, 0)); // waist / tasset
  const belt = mesh(new THREE.TorusGeometry(0.42, 0.03, 6, 24), trimM, 0, 0.72, 0); belt.rotation.x = Math.PI / 2; k.add(belt);
  for (const s of [-1, 1]) {
    const pauldron = mesh(new THREE.SphereGeometry(0.3, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), armor, 0.58 * s, 1.68, 0); k.add(pauldron);
    k.add(mesh(new THREE.TorusGeometry(0.29, 0.02, 6, 20), trimM, 0.58 * s, 1.68, 0));
    k.add(mesh(new THREE.CapsuleGeometry(0.12, 0.7, 4, 8), armor, 0.62 * s, 1.15, 0));
    k.add(mesh(new THREE.CapsuleGeometry(0.14, 0.55, 4, 8), armor, 0.2 * s, -0.05, 0));
  }
  // Helm with a glowing visor slit and a crest.
  const helm = new THREE.Group(); helm.position.y = 2.05;
  helm.add(mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.5, 8), armor));
  helm.add(mesh(new THREE.ConeGeometry(0.24, 0.3, 8), armor, 0, 0.4, 0));
  helm.add(mesh(new THREE.BoxGeometry(0.34, 0.05, 0.05), trimM, 0, 0.02, 0.26));
  helm.add(at(glow(0xff4fd8, 0.7, 0.9), 0, 0.02, 0.3));
  const crest = mesh(new THREE.BoxGeometry(0.04, 0.35, 0.6), trimM, 0, 0.45, -0.05); helm.add(crest);
  k.add(helm);
  // Tattered cape.
  const capeGeo = new THREE.PlaneGeometry(1.1, 1.9, 6, 10);
  const cape = mesh(capeGeo, std(0x14081f, { side: THREE.DoubleSide, roughness: 0.9 }), 0, 0.95, -0.33);
  k.add(cape);
  const capeBase = Float32Array.from(capeGeo.attributes.position!.array as Float32Array);
  // Greatsword on the back.
  const sword = new THREE.Group(); sword.position.set(0.2, 1.3, -0.45); sword.rotation.z = 0.5;
  sword.add(mesh(new THREE.BoxGeometry(0.16, 1.7, 0.03), std(0xd9c2ff, { metalness: 1, roughness: 0.15, emissive: 0x6a00b0, emissiveIntensity: 0.5 }), 0, 0.5, 0));
  sword.add(mesh(new THREE.BoxGeometry(0.5, 0.06, 0.08), armor, 0, -0.38, 0));
  sword.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.35), armor, 0, -0.58, 0));
  k.add(sword);
  g.add(k, at(glow(0x7b2cff, 4, 0.2), 0, 1.2, 0));
  const p = capeGeo.attributes.position!;
  return (t) => {
    for (let i = 0; i < p.count; i++) { const y = capeBase[i * 3 + 1]!; p.setZ(i, capeBase[i * 3 + 2]! - (0.95 - y) * 0.15 * (1 + Math.sin(t * 3 + y * 3) * 0.5)); }
    p.needsUpdate = true;
    k.position.y = Math.sin(t * 1.5) * 0.08;
  };
}

function cadence(g: THREE.Group): Animator {
  const robeM = std(0x1d1430, { roughness: 0.5, emissive: 0x6a3dff, emissiveIntensity: 0.15 });
  const prof = [[0.05, 2.0], [0.28, 1.95], [0.32, 1.6], [0.36, 1.2], [0.6, 0.6], [0.95, 0.05], [0.9, 0]].map(([x, y]) => new THREE.Vector2(x!, y!));
  const robe = mesh(new THREE.LatheGeometry(prof, 40), robeM); robe.name = 'robe'; g.add(robe);
  for (const y of [0.1, 0.65]) { const t = mesh(new THREE.TorusGeometry(y < 0.3 ? 0.9 : 0.58, 0.02, 6, 48), glowMat(0xffd36a), 0, y, 0); t.rotation.x = Math.PI / 2; g.add(t); }
  // Porcelain mask face.
  const head = new THREE.Group(); head.position.y = 2.35;
  head.add(mesh(new THREE.SphereGeometry(0.32, 24, 18), std(0xf4ecff, { roughness: 0.2 })));
  for (const s of [-1, 1]) { const e = mesh(new THREE.SphereGeometry(0.06, 12, 8), glowMat(0x1a0a33), 0.11 * s, 0.05, 0.28); e.scale.set(1.4, 0.6, 0.5); head.add(e); }
  const smile = mesh(new THREE.TorusGeometry(0.09, 0.012, 4, 16, Math.PI), glowMat(0x1a0a33), 0, -0.1, 0.3); smile.rotation.z = Math.PI; head.add(smile);
  const hat = new THREE.Group(); hat.position.y = 0.3;
  hat.add(mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 28), std(0x0c0812)));
  hat.add(mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.45, 24), std(0x0c0812), 0, 0.24, 0));
  hat.add(mesh(new THREE.CylinderGeometry(0.265, 0.265, 0.07, 24), glowMat(0xffd36a), 0, 0.06, 0));
  head.add(hat); g.add(head);
  // Arms and baton.
  const arm = new THREE.Group(); arm.position.set(0.32, 1.85, 0.05);
  arm.add(mesh(new THREE.CapsuleGeometry(0.06, 0.6, 4, 8), robeM, 0.2, -0.15, 0.1));
  const baton = mesh(new THREE.CylinderGeometry(0.012, 0.02, 0.8), glowMat(0xffffff), 0.45, 0.15, 0.25); baton.name = 'baton'; arm.add(baton);
  g.add(arm);
  // Orbiting notes.
  const notes = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const n = new THREE.Group();
    n.add(mesh(new THREE.SphereGeometry(0.09, 10, 8), glowMat(0xffd36a)));
    n.add(mesh(new THREE.BoxGeometry(0.02, 0.32, 0.02), glowMat(0xffd36a), 0.08, 0.16, 0));
    const a = (i / 5) * Math.PI * 2; n.position.set(Math.cos(a) * 1.3, 1.2 + (i % 2) * 0.5, Math.sin(a) * 1.3);
    notes.add(n);
  }
  g.add(notes, glow(0x8a5cff, 3.5, 0.2));
  return (t) => { notes.rotation.y = t * 0.6; arm.rotation.z = Math.sin(t * 3) * 0.25; head.rotation.z = Math.sin(t * 1.5) * 0.08; };
}

function sigil(g: THREE.Group): Animator {
  const gold = std(0xffb43d, { metalness: 0.8, roughness: 0.25, emissive: 0xff7a00, emissiveIntensity: 0.45 });
  const star = new THREE.Group();
  star.add(mesh(new THREE.IcosahedronGeometry(0.55, 1), gold));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const len = i % 2 ? 0.9 : 1.5;
    const spike = mesh(new THREE.ConeGeometry(0.16, len, 6), gold);
    spike.position.set(Math.cos(a) * (0.5 + len / 2), Math.sin(a) * (0.5 + len / 2), 0);
    spike.rotation.z = a - Math.PI / 2; star.add(spike);
  }
  const eyeG = new THREE.Group(); eyeG.position.z = 0.5;
  eyeG.add(mesh(new THREE.SphereGeometry(0.3, 18, 12), std(0x120800, { roughness: 0.2 })));
  const pupil = mesh(new THREE.SphereGeometry(0.11, 12, 10), glowMat(0xfff1c0), 0, 0, 0.22); pupil.scale.set(0.5, 1.4, 0.5); eyeG.add(pupil);
  star.add(eyeG);
  // Rotating ring of glyph segments.
  const glyphs = new THREE.Group();
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; const seg = mesh(new THREE.BoxGeometry(0.28, 0.06 + (i % 3) * 0.05, 0.02), glowMat(0xffe0a0), Math.cos(a) * 2.1, Math.sin(a) * 2.1, 0); seg.rotation.z = a; glyphs.add(seg); }
  const beam = mesh(new THREE.CylinderGeometry(0.55, 0.55, 70, 16, 1, true), additive(0xffa040, 0)); beam.name = 'beam';
  g.add(star, glyphs, glow(0xffa040, 4, 0.45), beam);
  return (t) => { star.rotation.z = t * 0.5; glyphs.rotation.z = -t * 0.8; eyeG.rotation.z = -t * 0.5; };
}

function scrapmaw(g: THREE.Group): Animator {
  const metal = std(0x6c717c, { metalness: 0.95, roughness: 0.35 });
  const rust = std(0x7a4a2a, { metalness: 0.6, roughness: 0.7 });
  const segs: THREE.Group[] = [];
  for (let i = 0; i < 9; i++) {
    const s = new THREE.Group();
    const w = 1.5 - i * 0.09;
    s.add(mesh(new THREE.BoxGeometry(w, w * 0.8, 1.25), i % 3 === 2 ? rust : metal));
    s.add(mesh(new THREE.BoxGeometry(w * 1.06, 0.1, 1.3), std(0x2a2c31, { metalness: 1 }), 0, w * 0.4, 0));
    const spike = mesh(new THREE.ConeGeometry(0.16, 0.5, 5), metal, 0, w * 0.6, 0); s.add(spike);
    for (const sx of [-1, 1]) s.add(mesh(new THREE.BoxGeometry(0.05, 0.25, 0.5), glowMat(0xff6a00), sx * (w / 2 + 0.01), 0, 0));
    s.position.z = -i * 1.3;
    segs.push(s); g.add(s);
  }
  // Head with an open jaw.
  const head = new THREE.Group(); head.position.z = 1.1;
  head.add(mesh(new THREE.BoxGeometry(1.6, 0.6, 1.4), metal, 0, 0.25, 0));
  const jaw = new THREE.Group(); jaw.position.set(0, -0.1, -0.5); jaw.name = 'jaw';
  jaw.add(mesh(new THREE.BoxGeometry(1.5, 0.3, 1.4), metal, 0, -0.15, 0.6));
  const lower = teeth(6, 1.3, 0.3, 0xd9dde4, false); lower.position.set(0, 0.05, 1.2); jaw.add(lower);
  head.add(jaw);
  const upper = teeth(6, 1.4, 0.32, 0xd9dde4); upper.position.set(0, -0.08, 0.6); head.add(upper);
  for (const s of [-1, 1]) { head.add(mesh(new THREE.SphereGeometry(0.13, 12, 10), glowMat(0xffa21a), 0.45 * s, 0.38, 0.71)); head.add(at(glow(0xff7a00, 0.9, 0.9), 0.45 * s, 0.38, 0.8)); }
  g.add(head, at(glow(0xff7a00, 3, 0.35), 0, 0.3, 0.8));
  return (t, _dt, s) => {
    segs.forEach((sg, i) => { sg.position.x = Math.sin(t * 5 - i * 0.6) * 0.25 * (i / 9); sg.position.y = Math.cos(t * 4 - i * 0.5) * 0.1; });
    jaw.rotation.x = s === 'linger' || s === 'dash' ? 0.6 + Math.sin(t * 20) * 0.1 : 0.15;
  };
}

function implosion(g: THREE.Group): Animator {
  const s = mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.88 })); s.name = 'scaleable'; g.add(s);
  const r = mesh(new THREE.RingGeometry(0.95, 1, 64), additive(0xb48cff, 0.9)); r.name = 'ring'; r.rotation.x = -Math.PI / 2; g.add(r);
  return (t) => { r.rotation.z = t * 2; };
}

/** Armed Seamine: generic studded sphere that flashes red then orange before detonating. */
function seamine(g: THREE.Group): Animator {
  const shell = std(0x23262e, { metalness: 0.75, roughness: 0.45, emissive: 0xff1a00, emissiveIntensity: 0 });
  const body = mesh(new THREE.SphereGeometry(1, 28, 20), shell); body.name = 'scaleable'; g.add(body);
  for (let i = 0; i < 14; i++) {
    const v = new THREE.Vector3(Math.sin(i * 2.4) * Math.cos(i * 1.3), Math.cos(i * 2.4), Math.sin(i * 2.4) * Math.sin(i * 1.3)).normalize();
    const h = mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.32, 8), std(0x6b6f78, { metalness: 0.9 }));
    h.position.copy(v.clone().multiplyScalar(1.08)); h.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v); body.add(h);
  }
  const halo = glow(0xff3010, 4, 0.0); g.add(halo);
  return (t, _dt, s) => {
    const k = s === 'armed' ? (Math.sin(t * 28) > 0 ? 1 : 0.2) : 0;
    shell.emissiveIntensity = 1.6 * k; halo.material.opacity = 0.7 * k;
  };
}

/** Ouroboros' Hunk: our own design — a hunched brute of dark stone slabs with a glowing visor seam. */
function hunk(g: THREE.Group): Animator {
  const stone = std(0x2b2a30, { roughness: 0.9, emissive: 0x1a0606, emissiveIntensity: 0.4 });
  const seam = glowMat(0xffb347);
  const body = new THREE.Group(); body.name = 'body';
  body.add(mesh(new THREE.BoxGeometry(1.5, 1.2, 1.0), stone, 0, 1.55, 0));
  body.add(mesh(new THREE.BoxGeometry(1.1, 0.7, 0.8), stone, 0, 0.75, 0));
  const head = new THREE.Group(); head.position.set(0, 2.35, 0.25);
  head.add(mesh(new THREE.BoxGeometry(0.75, 0.55, 0.65), stone));
  head.add(mesh(new THREE.BoxGeometry(0.62, 0.07, 0.04), seam, 0, 0.02, 0.33));
  body.add(head);
  const arms: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const arm = new THREE.Group(); arm.position.set(0.95 * s, 2.0, 0);
    arm.add(mesh(new THREE.BoxGeometry(0.42, 1.2, 0.42), stone, 0, -0.6, 0));
    arm.add(mesh(new THREE.BoxGeometry(0.62, 0.6, 0.62), stone, 0, -1.45, 0.05));
    arm.add(mesh(new THREE.BoxGeometry(0.05, 0.9, 0.05), seam, 0.22 * s, -0.6, 0.22));
    arms.push(arm); body.add(arm);
  }
  for (const s of [-1, 1]) body.add(mesh(new THREE.BoxGeometry(0.4, 0.6, 0.45), stone, 0.3 * s, 0.3, 0));
  body.add(mesh(new THREE.BoxGeometry(0.05, 1.0, 0.05), seam, 0, 1.55, 0.51));
  g.add(body, at(glow(0xffb347, 2.2, 0.35), 0, 2.35, 0.6));
  const zone = mesh(new THREE.SphereGeometry(1.9, 24, 16), additive(0xff3040, 0.12)); zone.name = 'ring'; zone.position.y = 1.1; g.add(zone);
  return (t, _dt, s) => {
    const rage = s === 'enraged';
    seam.color.set(rage ? 0xff2020 : 0xffb347);
    zone.visible = s === 'follow';
    arms.forEach((a, i) => (a.rotation.x = Math.sin(t * (rage ? 12 : 4) + i * Math.PI) * (rage ? 0.7 : 0.25)));
    body.position.y = Math.abs(Math.sin(t * (rage ? 12 : 4))) * 0.08;
  };
}

/** Build an enemy model; returns the root group with an animator in `userData.animate`. */
export function buildEnemy(type: string): THREE.Group {
  const g = new THREE.Group();
  let anim: Animator = () => {};
  switch (type) {
    case 'mart': anim = mart(g); break;
    case 'baby': anim = baby(g, false); break;
    case 'voidbound_baby': anim = baby(g, true); break;
    case 'bell': anim = bell(g); break;
    case 'springer': anim = springer(g); break;
    case 'husk': anim = husk(g); break;
    case 'icbm': anim = icbm(g); break;
    case 'flesh': anim = flesh(g); break;
    case 'guardian': anim = guardian(g, false); break;
    case 'voidbound_guardian': anim = guardian(g, true); break;
    case 'telefragger': anim = telefragger(g); break;
    case 'voidbreaker': anim = voidbreaker(g); break;
    case 'cadence': anim = cadence(g); break;
    case 'sigil': anim = sigil(g); break;
    case 'scrapmaw': anim = scrapmaw(g); break;
    case 'implosion': anim = implosion(g); break;
    case 'seamine': anim = seamine(g); break;
    case 'hunk': anim = hunk(g); break;
    default: g.add(mesh(new THREE.SphereGeometry(0.6), std(0xffffff)));
  }
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m.material as THREE.Material).transparent) m.castShadow = true;
  });
  g.userData.animate = anim;
  return g;
}

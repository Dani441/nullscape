/** Lightweight particle bursts, rings and beams. */
import * as THREE from 'three';

interface Particle { pos: THREE.Vector3; vel: THREE.Vector3; life: number; max: number; color: THREE.Color; size: number }

export class Fx {
  private particles: Particle[] = [];
  private points: THREE.Points;
  private geo = new THREE.BufferGeometry();
  private max = 1500;
  private transient: { obj: THREE.Object3D; life: number; max: number; update?: (k: number, o: THREE.Object3D) => void }[] = [];
  scale = 1;

  constructor(private scene: THREE.Scene) {
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.max * 3), 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.max * 3), 3));
    this.geo.setAttribute('size', new THREE.BufferAttribute(new Float32Array(this.max), 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
      vertexShader: 'attribute float size; varying vec3 vc; void main(){ vc = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * 300.0 / -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec3 vc; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(vc, (0.5 - d) * 2.0); }',
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  burst(p: THREE.Vector3 | [number, number, number], color: number, n = 18, speed = 5, size = 0.25, life = 0.8) {
    const pos = Array.isArray(p) ? new THREE.Vector3(...p) : p;
    n = Math.round(n * this.scale);
    for (let i = 0; i < n; i++) {
      if (this.particles.length >= this.max) this.particles.shift();
      this.particles.push({ pos: pos.clone(), vel: new THREE.Vector3().randomDirection().multiplyScalar(speed * (0.3 + Math.random())), life, max: life, color: new THREE.Color(color), size: size * (0.6 + Math.random() * 0.8) });
    }
  }

  ring(p: [number, number, number], r: number, color: number, dur = 0.6) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.rotation.x = -Math.PI / 2; m.position.set(p[0], p[1] + 0.1, p[2]);
    this.scene.add(m);
    this.transient.push({ obj: m, life: dur, max: dur, update: (k, o) => { o.scale.setScalar(0.2 + r * k); ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 1 - k; } });
  }

  sphere(p: [number, number, number], r: number, color: number, dur = 0.5) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.position.set(...p);
    this.scene.add(m);
    this.transient.push({ obj: m, life: dur, max: dur, update: (k, o) => { o.scale.setScalar(r * (0.3 + 0.7 * k)); ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - k); } });
  }

  beam(a: [number, number, number], b: [number, number, number], color: number, width = 0.15, dur = 0.35) {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const len = va.distanceTo(vb);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(width, width, len, 8, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.position.copy(va).add(vb).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
    this.scene.add(m);
    this.transient.push({ obj: m, life: dur, max: dur, update: (k, o) => { ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 1 - k; } });
  }

  update(dt: number) {
    const pos = this.geo.attributes.position!.array as Float32Array;
    const col = this.geo.attributes.color!.array as Float32Array;
    const siz = this.geo.attributes.size!.array as Float32Array;
    let n = 0;
    for (const p of this.particles) {
      p.life -= dt;
      p.vel.y -= 6 * dt; p.vel.multiplyScalar(1 - 1.5 * dt);
      p.pos.addScaledVector(p.vel, dt);
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const p of this.particles) {
      const k = p.life / p.max;
      pos[n * 3] = p.pos.x; pos[n * 3 + 1] = p.pos.y; pos[n * 3 + 2] = p.pos.z;
      col[n * 3] = p.color.r * k; col[n * 3 + 1] = p.color.g * k; col[n * 3 + 2] = p.color.b * k;
      siz[n] = p.size;
      n++;
    }
    this.geo.setDrawRange(0, n);
    this.geo.attributes.position!.needsUpdate = true; this.geo.attributes.color!.needsUpdate = true; this.geo.attributes.size!.needsUpdate = true;
    for (const t of this.transient) { t.life -= dt; t.update?.(1 - Math.max(0, t.life) / t.max, t.obj); if (t.life <= 0) { this.scene.remove(t.obj); disposeObj(t.obj); } }
    this.transient = this.transient.filter((t) => t.life > 0);
  }

  clear() {
    this.particles = [];
    for (const t of this.transient) { this.scene.remove(t.obj); disposeObj(t.obj); }
    this.transient = [];
  }
}

export function disposeObj(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    m.geometry?.dispose?.();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose?.();
  });
}

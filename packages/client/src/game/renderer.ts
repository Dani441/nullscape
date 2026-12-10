import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { settings, type Quality } from '../settings';
import { THEMES } from '@shared/world';

export function autoQuality(): Quality {
  const touch = matchMedia('(pointer: coarse)').matches;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  if (touch && mem <= 4) return 'low';
  if (touch) return 'medium';
  return 'high';
}

export class Renderer {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  sky: THREE.Mesh;
  stars: THREE.Points;
  quality: Quality = 'high';
  private skyMat: THREE.ShaderMaterial;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.camera = new THREE.PerspectiveCamera(settings.fov, 1, 0.1, 900);
    this.scene.fog = new THREE.FogExp2(0x120c26, 0.012);
    // Soft studio reflections so metal and glossy materials read properly.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.18;
    this.hemi = new THREE.HemisphereLight(0x9a88ff, 0x1a1030, 1.6);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.35));
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.2);
    this.sun.position.set(30, 60, 20);
    this.sun.shadow.camera.left = -60; this.sun.shadow.camera.right = 60; this.sun.shadow.camera.top = 60; this.sun.shadow.camera.bottom = -60;
    this.sun.shadow.camera.far = 220; this.sun.shadow.bias = -0.0008;
    this.scene.add(this.sun, this.sun.target);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(0x120c26) }, bottom: { value: new THREE.Color(0x000000) }, glow: { value: new THREE.Color(0x7b5cff) }, time: { value: 0 } },
      vertexShader: 'varying vec3 vp; void main(){ vp = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 bottom; uniform vec3 glow; uniform float time; varying vec3 vp;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
        void main(){ float y = vp.y; vec3 c = mix(bottom, top, smoothstep(-0.6, 0.6, y));
          float band = exp(-abs(y + 0.15) * 7.0) * (0.55 + 0.45 * sin(vp.x * 3.0 + time * 0.05));
          c += glow * band * 0.35;
          float swirl = sin(atan(vp.z, vp.x) * 5.0 + y * 8.0 + time * 0.03) * 0.5 + 0.5;
          c += glow * swirl * 0.05 * (1.0 - abs(y));
          c += vec3(h(floor(vp.xz * 400.0))) * 0.0;
          gl_FragColor = vec4(c, 1.0); }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 16), this.skyMat);
    this.scene.add(this.sky);
    const starGeo = new THREE.BufferGeometry();
    const pts: number[] = [];
    for (let i = 0; i < 1600; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(420 + Math.random() * 120);
      pts.push(v.x, v.y, v.z);
    }
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ size: 1.4, color: 0xffffff, fog: false, transparent: true, opacity: 0.7, sizeAttenuation: false }));
    this.scene.add(this.stars);
    this.setQuality(settings.quality ?? autoQuality());
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  setQuality(q: Quality) {
    this.quality = q;
    const dpr = Math.min(window.devicePixelRatio, q === 'high' ? 2 : q === 'medium' ? 1.5 : 1);
    this.renderer.setPixelRatio(dpr);
    this.renderer.shadowMap.enabled = q !== 'low';
    this.renderer.shadowMap.type = q === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    this.sun.castShadow = q !== 'low';
    const size = q === 'high' ? 2048 : 1024;
    this.sun.shadow.mapSize.set(size, size);
    this.sun.shadow.map?.dispose(); (this.sun.shadow as { map: THREE.WebGLRenderTarget | null }).map = null;
    this.resize();
  }

  // Background lightning from level 15, more frequent at higher levels (official wiki: Palettes).
  private lightningLevel = 0;
  private nextBolt = 0;
  private flash = 0;
  private bolt: THREE.Line | null = null;
  private themeColor = new THREE.Color(0x7b5cff);
  setLightning(level: number) { this.lightningLevel = level; this.nextBolt = 3 + Math.random() * 6; }
  private updateLightning(dt: number) {
    if (this.lightningLevel < 15) { this.flash = 0; if (this.bolt) this.bolt.visible = false; return; }
    this.nextBolt -= dt;
    if (this.nextBolt <= 0) {
      const gap = Math.max(1.5, 14 - (this.lightningLevel - 15) * 0.25);
      this.nextBolt = gap * (0.5 + Math.random());
      this.flash = 1;
      if (!this.bolt) {
        this.bolt = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, fog: false, toneMapped: false }));
        this.bolt.frustumCulled = false; this.scene.add(this.bolt);
      }
      const a = Math.random() * Math.PI * 2; const pts: number[] = [];
      let x = Math.cos(a) * 380, y = 180 + Math.random() * 60, z = Math.sin(a) * 380;
      for (let i = 0; i < 14; i++) { pts.push(x, y, z); x += (Math.random() - 0.5) * 40; y -= 18 + Math.random() * 14; z += (Math.random() - 0.5) * 40; }
      this.bolt.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      (this.bolt.material as THREE.LineBasicMaterial).color.copy(this.themeColor).lerp(new THREE.Color(0xffffff), 0.6);
    }
    this.flash = Math.max(0, this.flash - dt * 3.5);
    if (this.bolt) { this.bolt.visible = this.flash > 0.05; this.bolt.position.copy(this.camera.position); (this.bolt.material as THREE.LineBasicMaterial).opacity = this.flash; }
  }

  setTheme(i: number) {
    const t = THEMES[i % THEMES.length]!;
    (this.scene.fog as THREE.FogExp2).color.setHex(t.fog);
    this.skyMat.uniforms.top!.value.setHex(t.fog);
    this.skyMat.uniforms.bottom!.value.setHex(t.sky);
    this.skyMat.uniforms.glow!.value.setHex(t.edge);
    this.themeColor.setHex(t.edge);
    this.hemi.color.setHex(t.accent);
    this.renderer.setClearColor(t.sky);
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = settings.fov;
    this.camera.updateProjectionMatrix();
  }

  render(dt: number) {
    this.skyMat.uniforms.time!.value += dt;
    this.updateLightning(dt);
    this.renderer.toneMappingExposure = 1.15 + this.flash * 0.9;
    this.sky.position.copy(this.camera.position);
    this.stars.position.copy(this.camera.position);
    this.renderer.render(this.scene, this.camera);
  }
}

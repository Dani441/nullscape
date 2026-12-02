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

  setTheme(i: number) {
    const t = THEMES[i % THEMES.length]!;
    (this.scene.fog as THREE.FogExp2).color.setHex(t.fog);
    this.skyMat.uniforms.top!.value.setHex(t.fog);
    this.skyMat.uniforms.bottom!.value.setHex(t.sky);
    this.skyMat.uniforms.glow!.value.setHex(t.edge);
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
    this.sky.position.copy(this.camera.position);
    this.stars.position.copy(this.camera.position);
    this.renderer.render(this.scene, this.camera);
  }
}

/** Builds and animates the 3D representation of a generated level. */
import * as THREE from 'three';
import type { Box, LevelLayout, Point } from '@shared/levelgen';
import { generatePassage } from '@shared/levelgen';
import { ALTAR_BY_ID, type AltarId } from '@shared/content/altars';
import { COLLAPSE, THEMES, tileFallDelay } from '@shared/world';
import { TRIPMINE } from '@shared/constants';
import { disposeObj } from './fx';

const ALTAR_COLORS: Record<AltarId, number> = {
  chance: 0x3dffb0, echo: 0x9a88ff, purgatory: 0xff4f6d, passage: 0xff6ad5, protection: 0x6fe3ff, purification: 0xffffff,
  chaos: 0xff00ef, wishes: 0xffcf4d, curses: 0xc04fff, reroll: 0xffa14d, duality: 0x888888, perfection: 0xeeeeee, revival: 0x3dff6a,
};

function patternTexture(base: number, line: number, kind: 'grid' | 'ice' | 'tower' | 'spawn'): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const b = new THREE.Color(base), l = new THREE.Color(line);
  g.fillStyle = `#${b.getHexString()}`; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = `#${l.getHexString()}`;
  if (kind === 'grid' || kind === 'spawn') {
    g.globalAlpha = 0.22; g.lineWidth = 2; g.strokeRect(1, 1, 126, 126);
    g.globalAlpha = 0.09; g.beginPath(); g.moveTo(64, 0); g.lineTo(64, 128); g.moveTo(0, 64); g.lineTo(128, 64); g.stroke();
    if (kind === 'spawn') { g.globalAlpha = 0.25; g.beginPath(); g.arc(64, 64, 30, 0, Math.PI * 2); g.stroke(); }
  } else if (kind === 'ice') {
    g.globalAlpha = 0.25; g.lineWidth = 1.5;
    for (let i = 0; i < 9; i++) { g.beginPath(); const x = (i * 37) % 128, y = (i * 53) % 128; g.moveTo(x, y); g.lineTo(x + 30, y + 18); g.lineTo(x + 12, y + 44); g.stroke(); }
  } else {
    g.globalAlpha = 0.18; g.lineWidth = 2;
    for (let y = 8; y < 128; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(128, y); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function boxGeometry(b: Box): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(b.hx * 2, b.hy * 2, b.hz * 2);
  // Scale UVs to world size so the pattern tiles at a constant density (1 tile = 2 units).
  const uv = g.attributes.uv!; const n = g.attributes.normal!;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    const [w, h] = ny > 0.5 ? [b.hx, b.hz] : nx > 0.5 ? [b.hz, b.hy] : [b.hx, b.hy];
    uv.setXY(i, uv.getX(i) * w, uv.getY(i) * h);
  }
  return g;
}

function label(text: string, color = '#ffffff', size = 28): THREE.Sprite {
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  g.font = `600 ${size}px Chakra Petch, sans-serif`;
  const w = Math.ceil(g.measureText(text).width) + 20;
  c.width = w; c.height = size + 16;
  g.font = `600 ${size}px Chakra Petch, sans-serif`;
  g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, 0, w, c.height);
  g.fillStyle = color; g.textBaseline = 'middle'; g.fillText(text, 10, c.height / 2);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(w / 70, c.height / 70, 1);
  s.renderOrder = 10;
  return s;
}

export class LevelView {
  root = new THREE.Group();
  tileGroups: THREE.Group[] = [];
  private fallen = new Set<number>();
  private giftBody!: THREE.InstancedMesh;
  private giftRibbon!: THREE.InstancedMesh;
  private mines!: THREE.InstancedMesh;
  private hiddenGifts = new Set<number>();
  goldMode = false;
  private goldTaken = new Set<number>();
  private passageGroups: { group: THREE.Group; at: number; boxes: Box[]; gifts: { id: number; mesh: THREE.Mesh }[] }[] = [];
  private altarGroups: THREE.Group[] = [];
  private beacon = new THREE.Group();
  private beaconBeam!: THREE.Mesh;
  private mirage: THREE.Group | null = null;
  private padMeshes: THREE.Object3D[] = [];
  private orbMeshes: THREE.Mesh[] = [];
  private infectedOverlays = new Map<number, THREE.Object3D[]>();
  private destroyedMines = new Set<number>();
  private dummy = new THREE.Object3D();
  private theme;
  bubbles: { mesh: THREE.Mesh; until: number }[] = [];
  instruments = new Map<number, THREE.Object3D>();

  constructor(public layout: LevelLayout, private scene: THREE.Scene, golden: number[], private shadows: boolean) {
    this.theme = THEMES[layout.theme % THEMES.length]!;
    const T = this.theme;
    const mats = {
      normal: new THREE.MeshStandardMaterial({ map: patternTexture(new THREE.Color(T.tile).multiplyScalar(1.9).getHex(), T.edge, 'grid'), roughness: 0.85, metalness: 0.05, emissive: new THREE.Color(T.edge), emissiveIntensity: 0.04 }),
      spawn: new THREE.MeshStandardMaterial({ map: patternTexture(T.tile, T.accent, 'spawn'), roughness: 0.7, emissive: new THREE.Color(T.edge), emissiveIntensity: 0.05 }),
      ice: new THREE.MeshStandardMaterial({ map: patternTexture(0x9fdcff, 0xffffff, 'ice'), roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.92 }),
      highrise: new THREE.MeshStandardMaterial({ map: patternTexture(0x2a2d3a, 0xffc86b, 'tower'), roughness: 0.6, metalness: 0.3 }),
      golden: new THREE.MeshStandardMaterial({ color: 0xffcf4d, roughness: 0.3, metalness: 0.8, emissive: 0x553300, emissiveIntensity: 0.3 }),
      passage: new THREE.MeshStandardMaterial({ color: 0xff6ad5, roughness: 0.4, emissive: 0xff2fb0, emissiveIntensity: 0.35, transparent: true, opacity: 0.9 }),
    };
    const edgeMat = new THREE.LineBasicMaterial({ color: T.edge, transparent: true, opacity: 0.85 });
    this.goldenTiles = new Set(golden);
    for (const tile of layout.tiles) {
      const g = new THREE.Group();
      for (const bi of tile.boxes) {
        const b = layout.boxes[bi]!;
        const geo = boxGeometry(b);
        const mesh = new THREE.Mesh(geo, mats[b.kind === 'passage' ? 'passage' : b.kind]);
        mesh.position.set(b.x, b.y, b.z);
        mesh.castShadow = shadows; mesh.receiveShadow = shadows;
        mesh.userData.box = b;
        g.add(mesh);
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat);
        edges.position.copy(mesh.position);
        g.add(edges);
      }
      g.userData.mats = mats;
      this.tileGroups.push(g);
      this.root.add(g);
    }

    // Gifts (instanced): black boxes with accent ribbons; become gold during collapse.
    const n = layout.gifts.length;
    this.giftBody = new THREE.InstancedMesh(new THREE.BoxGeometry(0.62, 0.62, 0.62), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.3 }), Math.max(1, n));
    this.giftRibbon = new THREE.InstancedMesh(new THREE.BoxGeometry(0.66, 0.66, 0.16), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.6 }), Math.max(1, n * 2));
    this.giftBody.castShadow = shadows;
    this.setGiftColors(false);
    this.root.add(this.giftBody, this.giftRibbon);

    // Tripmines.
    this.mines = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 0.18, 16), new THREE.MeshStandardMaterial({ color: 0x2a0a0a, emissive: 0xff2020, emissiveIntensity: 0.7, roughness: 0.3 }), Math.max(1, layout.tripmines.length));
    layout.tripmines.forEach((m, i) => {
      const r = TRIPMINE.radius * layout.tripmineScale;
      this.dummy.position.set(m.x, m.y, m.z); this.dummy.scale.set(r, 1, r); this.dummy.rotation.set(0, 0, 0); this.dummy.updateMatrix();
      this.mines.setMatrixAt(i, this.dummy.matrix);
    });
    this.mines.count = layout.tripmines.length;
    this.root.add(this.mines);

    // Jump pads / grapple points.
    for (const p of layout.pads) {
      let m: THREE.Mesh;
      if (p.kind === 'pad') {
        m = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 0.22, 24), new THREE.MeshStandardMaterial({ color: 0x2ec5ff, emissive: 0x2ec5ff, emissiveIntensity: 0.9, roughness: 0.2 }));
        m.position.set(p.x, p.y + 0.11, p.z);
      } else {
        m = new THREE.Mesh(new THREE.SphereGeometry(layout.params.upgrades.includes('larger_grapple_points') ? 0.9 : 0.55, 20, 14), new THREE.MeshStandardMaterial({ color: 0xff3d3d, emissive: 0xff2020, emissiveIntensity: 0.9 }));
        m.position.set(p.x, p.y, p.z);
      }
      m.userData.pad = p;
      this.padMeshes.push(m);
      this.root.add(m);
    }
    for (const o of layout.orbs) {
      const m = new THREE.Mesh(new THREE.TetrahedronGeometry(0.7), new THREE.MeshStandardMaterial({ color: 0x3dffb0, emissive: 0x3dffb0, emissiveIntensity: 0.8, transparent: true, opacity: 0.85 }));
      m.position.set(o.x, o.y, o.z);
      this.orbMeshes.push(m);
      this.root.add(m);
    }

    // Altars.
    for (const a of layout.altars) {
      const g = new THREE.Group();
      const col = ALTAR_COLORS[a.altar];
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.75, 1.0, 6), new THREE.MeshStandardMaterial({ color: 0x1a1626, roughness: 0.6 }));
      ped.position.y = 0.5; ped.castShadow = shadows;
      const icon = new THREE.Mesh(new THREE.OctahedronGeometry(0.42), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.1 }));
      icon.position.y = 1.55; icon.name = 'icon';
      const light = new THREE.PointLight(col, 4, 7, 2); light.position.y = 1.6;
      const lbl = label(ALTAR_BY_ID[a.altar].name, `#${new THREE.Color(col).getHexString()}`, 24); lbl.position.y = 2.5;
      g.add(ped, icon, light, lbl);
      g.position.set(a.x, a.y, a.z);
      g.userData.altar = a;
      this.altarGroups.push(g);
      this.root.add(g);
    }

    // Beacon at spawn.
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.7, 0.5, 32), new THREE.MeshStandardMaterial({ color: 0x0f0c1a, emissive: T.edge, emissiveIntensity: 0.25 }));
    ped.position.y = 0.25;
    this.beaconBeam = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 400, 32, 1, true), new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.beaconBeam.position.y = 200;
    this.beacon.add(ped, this.beaconBeam);
    this.beacon.position.set(layout.beacon.x, layout.beacon.y, layout.beacon.z);
    this.root.add(this.beacon);
    if (layout.mirage) {
      this.mirage = new THREE.Group();
      const mb = this.beaconBeam.clone(); mb.material = (this.beaconBeam.material as THREE.Material).clone();
      this.mirage.add(mb);
      this.mirage.position.set(layout.mirage.x, layout.mirage.y, layout.mirage.z);
      this.root.add(this.mirage);
    }

    // Grind rails.
    for (const r of layout.rails) {
      const curve = new THREE.CatmullRomCurve3(r.points.map((p) => new THREE.Vector3(...p)));
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 80, 0.12, 8, false), new THREE.MeshStandardMaterial({ color: 0xcfd6e6, metalness: 0.9, roughness: 0.25, emissive: 0x334455, emissiveIntensity: 0.3 }));
      this.root.add(tube);
    }

    scene.add(this.root);
  }

  private goldenTiles: Set<number>;

  setGolden(ids: number[]) {
    this.goldenTiles = new Set(ids);
    for (const id of ids) {
      const g = this.tileGroups[id]; if (!g) continue;
      g.children.forEach((c) => { if ((c as THREE.Mesh).isMesh) (c as THREE.Mesh).material = g.userData.mats.golden; });
    }
  }

  private setGiftColors(gold: boolean) {
    const T = this.theme;
    const body = new THREE.Color(gold ? 0xffcf4d : T.gift);
    const rib = new THREE.Color(gold ? 0xffffff : T.accent);
    for (let i = 0; i < this.layout.gifts.length; i++) { this.giftBody.setColorAt(i, body); this.giftRibbon.setColorAt(i * 2, rib); this.giftRibbon.setColorAt(i * 2 + 1, rib); }
    if (this.giftBody.instanceColor) this.giftBody.instanceColor.needsUpdate = true;
    if (this.giftRibbon.instanceColor) this.giftRibbon.instanceColor.needsUpdate = true;
    (this.giftBody.material as THREE.MeshStandardMaterial).emissive.set(gold ? 0x664400 : 0x000000);
  }

  hideGift(id: number) { this.hiddenGifts.add(id); }
  showGift(id: number) { this.hiddenGifts.delete(id); }
  isGiftHidden(id: number) { return this.hiddenGifts.has(id); }

  startGold(taken: number[]) {
    this.goldMode = true;
    this.hiddenGifts.clear();
    for (const id of taken) this.goldTaken.add(id);
    this.setGiftColors(true);
  }
  takeGold(id: number) {
    this.goldTaken.add(id);
    for (const p of this.passageGroups) { const g = p.gifts.find((x) => x.id === id); if (g) g.mesh.visible = false; }
  }
  isGoldTaken(id: number) { return this.goldTaken.has(id); }

  setAltarUsed(id: number) {
    const g = this.altarGroups[id]; if (!g) return;
    const icon = g.getObjectByName('icon') as THREE.Mesh;
    (icon.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.05;
    (icon.material as THREE.MeshStandardMaterial).color.set(0x333333);
    g.children.forEach((c) => { if ((c as THREE.PointLight).isLight) c.visible = false; });
    g.userData.used = true;
  }

  /** Radar pulse: draw gifts / altars / mines through walls. */
  setRadar(on: { gifts: boolean; altars: boolean; mines: boolean }) {
    const set = (m: THREE.Material, v: boolean) => { if (m.depthTest === !v) return; m.depthTest = !v; m.needsUpdate = true; };
    set(this.giftBody.material as THREE.Material, on.gifts); set(this.giftRibbon.material as THREE.Material, on.gifts);
    this.giftBody.renderOrder = on.gifts ? 5 : 0; this.giftRibbon.renderOrder = on.gifts ? 5 : 0;
    set(this.mines.material as THREE.Material, on.mines); this.mines.renderOrder = on.mines ? 5 : 0;
    for (const a of this.altarGroups) { const icon = a.getObjectByName('icon') as THREE.Mesh; set(icon.material as THREE.Material, on.altars); icon.renderOrder = on.altars ? 5 : 0; }
  }

  removePads(ids: number[]) { for (const m of this.padMeshes) if (ids.includes(m.userData.pad.id)) m.visible = false; }
  destroyMine(id: number) {
    this.destroyedMines.add(id);
    this.dummy.position.set(0, -999, 0); this.dummy.scale.setScalar(0.001); this.dummy.updateMatrix();
    this.mines.setMatrixAt(id, this.dummy.matrix); this.mines.instanceMatrix.needsUpdate = true;
  }

  setInfected(tiles: number[]) {
    const want = new Set(tiles);
    for (const [id, objs] of this.infectedOverlays) if (!want.has(id)) { objs.forEach((o) => { this.root.remove(o); disposeObj(o); }); this.infectedOverlays.delete(id); }
    for (const id of want) {
      if (this.infectedOverlays.has(id)) continue;
      const tile = this.layout.tiles[id]; if (!tile) continue;
      const objs: THREE.Object3D[] = [];
      for (const bi of tile.boxes) {
        const b = this.layout.boxes[bi]!;
        const m = new THREE.Mesh(new THREE.BoxGeometry(b.hx * 2 + 0.04, 0.08, b.hz * 2 + 0.04), new THREE.MeshStandardMaterial({ color: 0x8a0f2a, emissive: 0x5a0010, emissiveIntensity: 0.6, roughness: 0.9 }));
        m.position.set(b.x, b.y + b.hy + 0.02, b.z);
        this.tileGroups[id]!.add(m); objs.push(m);
      }
      this.infectedOverlays.set(id, objs);
    }
  }

  addPassage(seed: number, at: number) {
    const gen = generatePassage(seed, this.layout, 4);
    const idx = this.passageGroups.length;
    const group = new THREE.Group();
    const mat = (this.tileGroups[0]!.userData.mats as Record<string, THREE.Material>).passage!;
    for (const b of gen.boxes) { const m = new THREE.Mesh(boxGeometry(b), mat); m.position.set(b.x, b.y, b.z); m.receiveShadow = true; group.add(m); }
    const gifts = gen.gifts.map((g, i) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), new THREE.MeshStandardMaterial({ color: 0xffcf4d, emissive: 0x664400, metalness: 0.8, roughness: 0.3 }));
      m.position.set(g.x, g.y, g.z); group.add(m);
      return { id: 10000 + idx * 100 + i, mesh: m };
    });
    this.root.add(group);
    this.passageGroups.push({ group, at, gifts, boxes: gen.boxes });
    return { boxes: gen.boxes, gifts: gen.gifts.map((g, i) => ({ ...g, id: 10000 + idx * 100 + i })) };
  }

  addBubble(p: [number, number, number], until: number) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(3.4, 32, 20), new THREE.MeshStandardMaterial({ color: 0x6fe3ff, transparent: true, opacity: 0.18, emissive: 0x2ec5ff, emissiveIntensity: 0.5, depthWrite: false }));
    m.position.set(...p); this.root.add(m);
    this.bubbles.push({ mesh: m, until });
  }

  setInstruments(list: { id: number; p: [number, number, number] }[]) {
    const seen = new Set<number>();
    for (const i of list) {
      seen.add(i.id);
      if (!this.instruments.has(i.id)) {
        const g = new THREE.Group();
        const m = new THREE.Mesh(new THREE.TorusKnotGeometry(0.25, 0.08, 48, 8), new THREE.MeshStandardMaterial({ color: 0xffd36a, emissive: 0xff9a2a, emissiveIntensity: 0.8, metalness: 0.6 }));
        g.add(m); g.position.set(...i.p); this.root.add(g); this.instruments.set(i.id, g);
      }
    }
    for (const [id, o] of this.instruments) if (!seen.has(id)) { this.root.remove(o); disposeObj(o); this.instruments.delete(id); }
  }

  /** Returns tiles that fell this frame. */
  update(dt: number, serverNow: number, collapse: { startAt: number; speed: number } | null, beaconOpen: boolean): number[] {
    const fell: number[] = [];
    const t = serverNow;
    // Gifts animate (spin + bob).
    let gi = 0;
    const gifts = this.layout.gifts;
    for (let i = 0; i < gifts.length; i++) {
      const g = gifts[i]!;
      const hidden = this.goldMode ? this.goldTaken.has(g.id) || this.fallen.has(g.tile) : this.hiddenGifts.has(g.id);
      const s = hidden ? 0.0001 : 1;
      this.dummy.position.set(g.x, g.y + Math.sin(t * 2 + i) * 0.08, g.z);
      this.dummy.rotation.set(0, t * 1.2 + i, 0);
      this.dummy.scale.setScalar(s);
      this.dummy.updateMatrix();
      this.giftBody.setMatrixAt(i, this.dummy.matrix);
      this.giftRibbon.setMatrixAt(gi++, this.dummy.matrix);
      this.dummy.rotation.y += Math.PI / 2; this.dummy.updateMatrix();
      this.giftRibbon.setMatrixAt(gi++, this.dummy.matrix);
    }
    this.giftBody.count = gifts.length; this.giftRibbon.count = gifts.length * 2;
    this.giftBody.instanceMatrix.needsUpdate = true; this.giftRibbon.instanceMatrix.needsUpdate = true;
    (this.mines.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.4 + 0.5 * (Math.sin(t * 6) > 0 ? 1 : 0);

    // Collapse.
    if (collapse) {
      const el = t - collapse.startAt;
      for (const tile of this.layout.tiles) {
        if (tile.id === 0 || this.fallen.has(tile.id) && !this.tileGroups[tile.id]!.visible) continue;
        const d = tileFallDelay(this.layout, tile.id, collapse.speed);
        const g = this.tileGroups[tile.id]!;
        if (el >= d) {
          if (!this.fallen.has(tile.id)) { this.fallen.add(tile.id); fell.push(tile.id); g.userData.vy = 0; }
          g.userData.vy = (g.userData.vy ?? 0) - 30 * dt;
          g.position.y += g.userData.vy * dt;
          g.rotation.x += dt * 0.3; g.rotation.z += dt * 0.2;
          if (g.position.y < -120) g.visible = false;
        } else if (el >= d - COLLAPSE.warn) {
          const k = (el - (d - COLLAPSE.warn)) / COLLAPSE.warn;
          g.position.set((Math.random() - 0.5) * 0.12 * k, (Math.random() - 0.5) * 0.08 * k, (Math.random() - 0.5) * 0.12 * k);
        }
      }
      for (const a of this.altarGroups) if (this.fallen.has(a.userData.altar.tile)) a.visible = false;
      for (const p of this.padMeshes) if (this.fallen.has(p.userData.pad.tile) && p.userData.pad.kind === 'pad') p.visible = false;
    }
    // Beacon.
    const bm = this.beaconBeam.material as THREE.MeshBasicMaterial;
    bm.opacity += ((beaconOpen ? 0.28 + 0.07 * Math.sin(t * 4) : 0) - bm.opacity) * Math.min(1, dt * 3);
    if (this.mirage) ((this.mirage.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = bm.opacity;
    // Altars bob.
    for (const a of this.altarGroups) { const icon = a.getObjectByName('icon'); if (icon) { icon.rotation.y += dt * 1.5; icon.position.y = 1.55 + Math.sin(t * 2) * 0.1; } }
    for (const o of this.orbMeshes) o.rotation.y += dt * 2;
    for (const [, o] of this.instruments) o.rotation.y += dt * 2;
    // Passage tiles expire after 30 s.
    for (const p of this.passageGroups) {
      const age = t - p.at;
      p.group.visible = age < 30;
      if (age > 27) p.group.position.y = (Math.random() - 0.5) * 0.1;
    }
    for (const b of this.bubbles) { b.mesh.visible = t < b.until; b.mesh.rotation.y += dt * 0.4; }
    return fell;
  }

  isFallen(tile: number) { return this.fallen.has(tile); }
  activePassageBoxes(t: number): Box[] {
    const out: Box[] = [];
    for (const p of this.passageGroups) if (t - p.at < 30) out.push(...p.boxes);
    return out;
  }
  passageGold(t: number): { id: number; x: number; y: number; z: number }[] {
    return this.passageGroups.filter((p) => t - p.at < 30).flatMap((p) => p.gifts.filter((g) => !this.goldTaken.has(g.id)).map((g) => ({ id: g.id, x: g.mesh.position.x, y: g.mesh.position.y, z: g.mesh.position.z })));
  }
  altarObjects() { return this.altarGroups; }
  pads() { return this.padMeshes.filter((m) => m.visible).map((m) => m.userData.pad as Point & { kind: 'pad' | 'grapple'; power: number }); }

  dispose() {
    this.scene.remove(this.root);
    disposeObj(this.root);
  }
}


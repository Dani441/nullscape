/**
 * Rapier physics for the local player: static box colliders for the level and a
 * kinematic character controller (capsule) that handles collision, stepping,
 * ground detection and sliding along walls.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Box } from '@shared/levelgen';
import { MOVE } from '@shared/constants';

let ready: Promise<void> | null = null;
export function initPhysics() { return (ready ??= RAPIER.init()); }

const HALF = (MOVE.playerHeight - 2 * MOVE.playerRadius) / 2;
export const CENTER_OFFSET = MOVE.playerHeight / 2;

export class Physics {
  world: RAPIER.World;
  private cc: RAPIER.KinematicCharacterController;
  private body: RAPIER.RigidBody;
  private collider: RAPIER.Collider;
  private boxes = new Map<number, RAPIER.Collider>();
  grounded = false;
  blockedUp = false;
  blockedSide = false;

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    this.body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 5, 0));
    this.collider = this.world.createCollider(RAPIER.ColliderDesc.capsule(HALF, MOVE.playerRadius), this.body);
    this.cc = this.world.createCharacterController(0.02);
    this.cc.enableAutostep(0.35, 0.2, false);
    this.cc.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    this.cc.setMinSlopeSlideAngle((60 * Math.PI) / 180);
    this.cc.setApplyImpulsesToDynamicBodies(false);
  }

  setBoxes(boxes: Box[]) {
    for (const c of this.boxes.values()) this.world.removeCollider(c, false);
    this.boxes.clear();
    this.addBoxes(boxes);
  }

  addBoxes(boxes: Box[]) {
    for (const b of boxes) {
      if (this.boxes.has(b.id)) continue;
      const c = this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
      this.boxes.set(b.id, c);
    }
  }

  removeBoxes(ids: number[]) {
    for (const id of ids) { const c = this.boxes.get(id); if (c) { this.world.removeCollider(c, false); this.boxes.delete(id); } }
  }

  hasBox(id: number) { return this.boxes.has(id); }

  private balls = new Map<number, RAPIER.Collider>();
  /** Seamines are solid spheres the player can stand on. */
  setBalls(list: { id: number; x: number; y: number; z: number; r: number }[]) {
    for (const c of this.balls.values()) this.world.removeCollider(c, false);
    this.balls.clear();
    for (const b of list) this.balls.set(b.id, this.world.createCollider(RAPIER.ColliderDesc.ball(b.r).setTranslation(b.x, b.y, b.z)));
  }
  removeBall(id: number) { const c = this.balls.get(id); if (c) { this.world.removeCollider(c, false); this.balls.delete(id); } }

  teleport(feet: THREE.Vector3) {
    this.body.setTranslation({ x: feet.x, y: feet.y + CENTER_OFFSET, z: feet.z }, true);
    this.body.setNextKinematicTranslation({ x: feet.x, y: feet.y + CENTER_OFFSET, z: feet.z });
    this.world.step();
  }

  /** Moves the capsule by `delta`, returns the new feet position. */
  move(delta: THREE.Vector3, snap: boolean): THREE.Vector3 {
    if (snap) this.cc.enableSnapToGround(0.25); else this.cc.disableSnapToGround();
    this.cc.computeColliderMovement(this.collider, { x: delta.x, y: delta.y, z: delta.z }, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
    const m = this.cc.computedMovement();
    this.grounded = this.cc.computedGrounded();
    this.blockedUp = delta.y > 0.0005 && m.y < delta.y * 0.5;
    const want = Math.hypot(delta.x, delta.z), got = Math.hypot(m.x, m.z);
    this.blockedSide = want > 0.02 && got < want * 0.35;
    const p = this.body.translation();
    const next = { x: p.x + m.x, y: p.y + m.y, z: p.z + m.z };
    this.body.setNextKinematicTranslation(next);
    this.world.step();
    return new THREE.Vector3(next.x, next.y - CENTER_OFFSET, next.z);
  }

  raycast(origin: THREE.Vector3, dir: THREE.Vector3, max: number): { point: THREE.Vector3; toi: number } | null {
    const ray = new RAPIER.Ray({ x: origin.x, y: origin.y, z: origin.z }, { x: dir.x, y: dir.y, z: dir.z });
    const hit = this.world.castRay(ray, max, true, undefined, undefined, this.collider);
    if (!hit) return null;
    const p = ray.pointAt(hit.timeOfImpact);
    return { point: new THREE.Vector3(p.x, p.y, p.z), toi: hit.timeOfImpact };
  }

  dispose() { this.world.free(); }
}

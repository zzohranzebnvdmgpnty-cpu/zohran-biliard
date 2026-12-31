import * as THREE from 'three';
import { BALL_DIAMETER, BALL_RADIUS } from '../core/constants';
import type { Vec2 } from '../core/tableGeometry';
import type { AimResult } from '../physics/aimSolver';
import type { BallSnapshot } from '../physics/PhysicsWorld';

export type GuideLevel = 'full' | 'short' | 'off';

/** Predicted cue ball path, ghost ball and departure lines. */
export class AimGuide {
  readonly group = new THREE.Group();
  private readonly main: THREE.Mesh;
  private readonly object: THREE.Mesh;
  private readonly cue: THREE.Mesh;
  private readonly ghost: THREE.Group;
  private readonly ringMaterial: THREE.MeshBasicMaterial;

  constructor() {
    const strip = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5);
    const line = (color: string, opacity: number) => {
      const m = new THREE.Mesh(
        strip,
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false }),
      );
      m.renderOrder = 2;
      this.group.add(m);
      return m;
    };
    this.main = line('#ffffff', 0.8);
    this.object = line('#ffd34d', 0.95);
    this.cue = line('#9fe8ff', 0.75);

    this.ghost = new THREE.Group();
    this.ringMaterial = new THREE.MeshBasicMaterial({
      color: '#ffffff', transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(BALL_RADIUS * 0.93, BALL_RADIUS * 1.02, 48).rotateX(-Math.PI / 2),
      this.ringMaterial,
    );
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_RADIUS, 32, 20),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.16, depthWrite: false, toneMapped: false }),
    );
    ring.renderOrder = ball.renderOrder = 2;
    this.ghost.add(ring, ball);
    this.group.add(this.ghost);
  }

  update(layout: readonly BallSnapshot[], dir: Vec2, aim: AimResult, level: GuideLevel, legal: boolean): void {
    const cue = layout[0];
    const width = 0.0036;
    this.place(this.main, cue, dir, BALL_RADIUS, aim.distance - BALL_RADIUS, width);
    this.main.visible = level !== 'off' ? aim.distance > BALL_DIAMETER : false;
    if (level === 'off') {
      // Even without a guide a short pointer shows where the cue is aimed.
      this.place(this.main, cue, dir, BALL_RADIUS * 1.3, 0.16, width);
      this.main.visible = true;
    }
    this.ghost.visible = level !== 'off';
    this.ghost.position.set(aim.ghost.x, BALL_RADIUS, aim.ghost.z);
    this.ringMaterial.color.set(legal ? '#ffffff' : '#ff5648');

    const long = level === 'full' ? 0.55 : 0.2;
    const share = aim.objectShare;
    this.object.visible = level !== 'off' && aim.target !== null && legal;
    if (aim.target !== null && aim.objectDir)
      this.place(this.object, layout[aim.target], aim.objectDir, BALL_RADIUS, 0.05 + long * share, width);
    const cueLen = Math.hypot(aim.cueDir.x, aim.cueDir.z);
    this.cue.visible = level !== 'off' && cueLen > 0.05 && (aim.target === null || legal);
    if (this.cue.visible) {
      const d = { x: aim.cueDir.x / cueLen, z: aim.cueDir.z / cueLen };
      this.place(this.cue, aim.ghost, d, BALL_RADIUS, 0.04 + long * (aim.target === null ? 0.5 : cueLen * 0.6), width);
    }
  }

  private place(mesh: THREE.Mesh, from: Vec2, dir: Vec2, start: number, end: number, width: number): void {
    mesh.position.set(from.x + dir.x * start, BALL_RADIUS, from.z + dir.z * start);
    mesh.rotation.y = Math.atan2(dir.x, dir.z);
    mesh.scale.set(width, 1, Math.max(0.0001, end - start));
  }
}

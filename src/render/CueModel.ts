import * as THREE from 'three';
import { BALL_RADIUS, HALF_LENGTH, HALF_WIDTH } from '../core/constants';
import type { Vec2 } from '../core/tableGeometry';
import type { BallSnapshot } from '../physics/PhysicsWorld';
import { canvas, toTexture } from './textures';

const LENGTH = 1.46;

/** The cue stick. Its tip points along +z of the group's local frame. */
export class CueModel {
  readonly group = new THREE.Group();

  constructor(roomEnv: THREE.Texture) {
    const env = { envMap: roomEnv };
    const taper = (r1: number, r2: number, from: number, to: number, m: THREE.Material) => {
      const h = to - from;
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, 24, 1), m);
      mesh.rotation.x = Math.PI / 2;
      mesh.position.z = -(from + h / 2);
      mesh.castShadow = true;
      this.group.add(mesh);
    };
    const gloss = { roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.1, ...env };
    taper(0.0059, 0.0062, 0, 0.006, new THREE.MeshStandardMaterial({ color: '#2f6f9e', roughness: 1 }));
    taper(0.0062, 0.0064, 0.006, 0.03, new THREE.MeshPhysicalMaterial({ color: '#f3ecdc', ...gloss }));
    taper(0.0064, 0.0105, 0.03, 0.74, new THREE.MeshPhysicalMaterial({ map: shaftTexture(), ...gloss }));
    taper(0.0107, 0.0109, 0.74, 0.765, new THREE.MeshStandardMaterial({ color: '#d8b06a', metalness: 1, roughness: 0.25, ...env }));
    taper(0.0109, 0.0146, 0.765, LENGTH - 0.02, new THREE.MeshPhysicalMaterial({ map: buttTexture(), ...gloss }));
    taper(0.0146, 0.0138, LENGTH - 0.02, LENGTH, new THREE.MeshStandardMaterial({ color: '#0d0d0d', roughness: 0.9 }));
  }

  /**
   * Places the cue behind the cue ball.
   * @param pull distance between tip and ball surface in metres.
   */
  update(ball: { x: number; y: number; z: number }, dir: Vec2, side: number, top: number, pull: number, layout: readonly BallSnapshot[]): void {
    const elevation = this.clearance(ball, dir, layout);
    const right = { x: -dir.z, z: dir.x };
    const depth = Math.sqrt(Math.max(0, 1 - side * side - top * top)) * BALL_RADIUS;
    const back = depth + 0.002 + pull;
    const c = Math.cos(elevation);
    const s = Math.sin(elevation);
    this.group.position.set(
      ball.x + right.x * side * BALL_RADIUS - dir.x * back * c,
      ball.y + top * BALL_RADIUS + pull * s,
      ball.z + right.z * side * BALL_RADIUS - dir.z * back * c,
    );
    this.group.rotation.set(elevation, Math.atan2(dir.x, dir.z), 0, 'YXZ');
  }

  /** Raises the butt just enough to clear the rail and balls behind the cue ball. */
  private clearance(ball: Vec2, dir: Vec2, layout: readonly BallSnapshot[]): number {
    const tx = dir.x > 0 ? (ball.x + HALF_LENGTH) / dir.x : dir.x < 0 ? (ball.x - HALF_LENGTH) / dir.x : Infinity;
    const tz = dir.z > 0 ? (ball.z + HALF_WIDTH) / dir.z : dir.z < 0 ? (ball.z - HALF_WIDTH) / dir.z : Infinity;
    const rail = Math.max(0.045, Math.min(tx, tz));
    let angle = Math.max(0.06, Math.atan(0.042 / rail));
    layout.forEach((b, i) => {
      if (i === 0 || !b.onTable) return;
      const dx = b.x - ball.x;
      const dz = b.z - ball.z;
      const behind = -(dx * dir.x + dz * dir.z);
      const off = Math.abs(dx * dir.z - dz * dir.x);
      if (behind > 0 && behind < LENGTH && off < BALL_RADIUS + 0.014)
        angle = Math.max(angle, Math.atan((BALL_RADIUS + 0.016) / Math.max(0.03, behind - 0.01)));
    });
    return Math.min(angle, 1.05);
  }
}

function shaftTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 512);
  g.fillStyle = '#e2bf86';
  g.fillRect(0, 0, 64, 512);
  for (let i = 0; i < 70; i++) {
    g.fillStyle = `rgba(150,100,50,${0.04 + ((i * 37) % 10) / 120})`;
    g.fillRect((i * 29) % 64, 0, 1 + (i % 2), 512);
  }
  return toTexture(c);
}

function buttTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 1024);
  g.fillStyle = '#1b0d08';
  g.fillRect(0, 0, 256, 1024);
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(120,55,25,${0.05 + ((i * 53) % 10) / 80})`;
    g.fillRect((i * 47) % 256, 0, 2, 1024);
  }
  // Inlaid points: maple outside, emerald inside.
  for (let k = 0; k < 4; k++) {
    const x = 32 + k * 64;
    for (const [w, h, color] of [[26, 400, '#e2bf86'], [19, 350, '#0c5a35'], [9, 270, '#d8b06a']] as const) {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(x - w, 0);
      g.lineTo(x + w, 0);
      g.lineTo(x, h);
      g.fill();
    }
  }
  // Linen wrap.
  g.fillStyle = '#12151a';
  g.fillRect(0, 470, 256, 330);
  for (let y = 470; y < 800; y += 5) {
    g.fillStyle = 'rgba(210,225,215,.16)';
    g.fillRect(0, y, 256, 2);
  }
  g.fillStyle = '#d8b06a';
  for (const y of [460, 800, 940]) g.fillRect(0, y, 256, 10);
  const t = toTexture(c);
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

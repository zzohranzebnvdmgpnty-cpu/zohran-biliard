import * as THREE from 'three';
import { BALL_RADIUS, HALF_LENGTH, HALF_WIDTH, RAIL_WIDTH } from '../core/constants';
import type { Vec2 } from '../core/tableGeometry';

export type CameraMode = 'menu' | 'aim' | 'follow' | 'top';

interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  distance: number;
}

const damp = (a: number, b: number, k: number, dt: number) => b + (a - b) * Math.exp(-k * dt);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Orbit camera defined by a focus point, yaw, pitch and distance. Every mode
 * only sets a goal pose; the camera always glides there, so all changes of
 * mode, turn and shot are smooth.
 */
export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.03, 30);
  mode: CameraMode = 'menu';
  private readonly pose: Pose = { x: 0, y: 0, z: 0, yaw: 0.6, pitch: 0.42, distance: 3.2 };
  private readonly goal: Pose = { ...this.pose };
  private readonly focus: Vec2 = { x: 0, z: 0 };
  private aimYaw = Math.PI / 2;
  private aimPitch = 0.36;
  private aimZoom = 1;
  private topZoom = 1;
  private topPan: Vec2 = { x: 0, z: 0 };
  private time = 0;
  private portrait = false;
  private speed = 6;
  /** Fraction of the view covered by the interface at the top and right. */
  private inset = { top: 0, right: 0, bottom: 0 };

  resize(width: number, height: number, inset: { top: number; right: number; bottom: number }): void {
    const aspect = width / height;
    this.portrait = aspect < 1;
    this.camera.aspect = aspect;
    this.camera.fov = this.portrait ? 58 : aspect > 1.9 ? 34 : 38;
    this.inset = { top: inset.top / height, right: inset.right / width, bottom: inset.bottom / height };
    this.camera.updateProjectionMatrix();
  }

  get isPortrait(): boolean {
    return this.portrait;
  }

  setMode(mode: CameraMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    // Large moves start gently and then settle at the normal speed.
    this.speed = 1.6;
    if (mode === 'top') {
      this.topZoom = 1;
      this.topPan = { x: 0, z: 0 };
    }
  }

  /** Jump to the goal without a transition. */
  snap(): void {
    this.computeGoal();
    Object.assign(this.pose, this.goal);
  }

  setFocus(p: Vec2): void {
    this.focus.x = p.x;
    this.focus.z = p.z;
  }

  setAim(dir: Vec2): void {
    this.aimYaw = Math.atan2(dir.x, dir.z);
  }

  tilt(delta: number): void {
    this.aimPitch = Math.min(1.3, Math.max(0.13, this.aimPitch + delta));
  }

  zoom(factor: number): void {
    if (this.mode === 'top') this.topZoom = Math.min(1.15, Math.max(0.35, this.topZoom * factor));
    else this.aimZoom = Math.min(2.6, Math.max(0.45, this.aimZoom * factor));
  }

  update(dt: number): void {
    this.time += dt;
    this.computeGoal();
    this.speed = damp(this.speed, 7, 1.6, dt);
    const { pose, goal } = this;
    const k = this.speed;
    pose.x = damp(pose.x, goal.x, k, dt);
    pose.y = damp(pose.y, goal.y, k, dt);
    pose.z = damp(pose.z, goal.z, k, dt);
    pose.yaw += wrap(goal.yaw - pose.yaw) * (1 - Math.exp(-k * 1.4 * dt));
    pose.pitch = damp(pose.pitch, goal.pitch, k, dt);
    pose.distance = damp(pose.distance, goal.distance, k, dt);

    const cp = Math.cos(pose.pitch);
    const cam = this.camera;
    cam.position.set(
      pose.x - Math.sin(pose.yaw) * cp * pose.distance,
      pose.y + Math.sin(pose.pitch) * pose.distance,
      pose.z - Math.cos(pose.yaw) * cp * pose.distance,
    );
    // Stay inside the room.
    cam.position.x = Math.min(4.4, Math.max(-4.4, cam.position.x));
    cam.position.z = Math.min(3.5, Math.max(-3.5, cam.position.z));
    // Deriving "up" from the yaw keeps the straight-down view well defined.
    cam.up.set(
      Math.sin(pose.yaw) * Math.sin(pose.pitch),
      cp,
      Math.cos(pose.yaw) * Math.sin(pose.pitch),
    );
    cam.lookAt(pose.x, pose.y, pose.z);
  }

  private computeGoal(): void {
    const g = this.goal;
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    if (this.mode === 'menu') {
      g.x = this.portrait ? 0 : 0.15;
      g.y = this.portrait ? -0.12 : 0;
      g.z = 0;
      g.yaw = this.time * 0.07 + 0.9;
      g.pitch = 0.4 + Math.sin(this.time * 0.13) * 0.09;
      g.distance = this.portrait ? 3.4 : 2.7;
      return;
    }
    if (this.mode === 'top') {
      // Fit the whole table, long side along the longer screen axis.
      const length = (HALF_LENGTH + RAIL_WIDTH + 0.03) * 2;
      const width = (HALF_WIDTH + RAIL_WIDTH + 0.03) * 2;
      const [across, up] = this.portrait ? [width, length] : [length, width];
      const freeW = 1 - this.inset.right;
      const freeH = 1 - this.inset.top - this.inset.bottom;
      const viewH = Math.max(up / freeH, across / freeW / this.camera.aspect);
      g.distance = (viewH / 2 / half) * this.topZoom;
      g.pitch = Math.PI / 2;
      // Landscape: head of the table on the left. Portrait: head at the bottom.
      g.yaw = this.portrait ? Math.PI / 2 : Math.PI;
      // Shift so the table is centred in the area not covered by the interface.
      const h = viewH * this.topZoom;
      const shiftUp = ((this.inset.top - this.inset.bottom) / 2) * h;
      const shiftRight = (this.inset.right / 2) * h * this.camera.aspect;
      const f = { x: Math.sin(g.yaw), z: Math.cos(g.yaw) };
      const r = { x: -f.z, z: f.x };
      const follow = 1 - Math.min(1, this.topZoom);
      this.topPan.x = this.focus.x * follow;
      this.topPan.z = this.focus.z * follow;
      g.x = this.topPan.x + f.x * shiftUp + r.x * shiftRight;
      g.z = this.topPan.z + f.z * shiftUp + r.z * shiftRight;
      g.y = 0;
      return;
    }
    const forward = { x: Math.sin(this.aimYaw), z: Math.cos(this.aimYaw) };
    if (this.mode === 'aim') {
      const lead = 0.34;
      g.x = this.focus.x + forward.x * lead;
      g.z = this.focus.z + forward.z * lead;
      g.y = BALL_RADIUS;
      g.yaw = this.aimYaw;
      g.pitch = this.aimPitch;
      g.distance = (this.portrait ? 1.35 : 1.25) * this.aimZoom;
      return;
    }
    // Follow: higher and further back, tracking the cue ball but keeping the table in view.
    g.x = this.focus.x * 0.6 + forward.x * 0.2;
    g.z = this.focus.z * 0.55 + forward.z * 0.12;
    g.y = 0;
    g.yaw = this.aimYaw;
    g.pitch = Math.max(0.62, this.aimPitch);
    g.distance = (this.portrait ? 2.35 : 2.05) * Math.max(0.85, Math.min(1.3, this.aimZoom));
  }
}

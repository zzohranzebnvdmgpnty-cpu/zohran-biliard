import { BALL_DIAMETER } from '../core/constants';
import { sweepCircle, sweepCushions, type Vec2 } from '../core/tableGeometry';
import type { BallSnapshot } from './PhysicsWorld';

export interface AimResult {
  /** Cue ball centre at the moment of first contact. */
  ghost: Vec2;
  distance: number;
  /** Ball that will be struck first, or null when a cushion comes first. */
  target: number | null;
  /** Direction the struck ball leaves in and its share of the speed (0..1). */
  objectDir: Vec2 | null;
  objectShare: number;
  /** Direction the cue ball leaves in (stun line or cushion rebound). */
  cueDir: Vec2;
}

/** Predicts the first contact of the cue ball for a given aiming direction. */
export function solveAim(layout: readonly BallSnapshot[], dir: Vec2): AimResult {
  const cue = layout[0];
  let best = 6;
  let target: number | null = null;
  for (let i = 1; i < layout.length; i++) {
    if (!layout[i].onTable) continue;
    const t = sweepCircle(cue, dir, layout[i], BALL_DIAMETER);
    if (t !== null && t < best) {
      best = t;
      target = i;
    }
  }
  const cushion = sweepCushions(cue, dir, best);
  if (cushion) {
    const vn = dir.x * cushion.n.x + dir.z * cushion.n.z;
    return {
      ghost: { x: cue.x + dir.x * cushion.t, z: cue.z + dir.z * cushion.t },
      distance: cushion.t,
      target: null,
      objectDir: null,
      objectShare: 0,
      cueDir: { x: dir.x - 2 * vn * cushion.n.x, z: dir.z - 2 * vn * cushion.n.z },
    };
  }
  const ghost = { x: cue.x + dir.x * best, z: cue.z + dir.z * best };
  if (target === null) return { ghost, distance: best, target, objectDir: null, objectShare: 0, cueDir: dir };
  const n = { x: (layout[target].x - ghost.x) / BALL_DIAMETER, z: (layout[target].z - ghost.z) / BALL_DIAMETER };
  const along = dir.x * n.x + dir.z * n.z;
  return {
    ghost,
    distance: best,
    target,
    objectDir: n,
    objectShare: along,
    cueDir: { x: dir.x - along * n.x, z: dir.z - along * n.z },
  };
}

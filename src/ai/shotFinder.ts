import { BALL_DIAMETER, BALL_RADIUS, HALF_LENGTH, HALF_WIDTH } from '../core/constants';
import { POCKETS, sweepCushions, type Pocket, type Vec2 } from '../core/tableGeometry';
import type { BallSnapshot } from '../physics/PhysicsWorld';

export interface Candidate {
  /** Unit direction of the cue ball. */
  dir: Vec2;
  /** Ball struck first and pocket aimed at (null for escapes). */
  target: number;
  potted: number;
  pocket: number | null;
  cut: number;
  cueDistance: number;
  objectDistance: number;
  /** Largest aiming error (radians) that should still pocket the ball. */
  tolerance: number;
}

const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, z: a.z - b.z });
const len = (a: Vec2) => Math.hypot(a.x, a.z);
const unit = (a: Vec2): Vec2 => {
  const l = len(a) || 1;
  return { x: a.x / l, z: a.z / l };
};
const dot = (a: Vec2, b: Vec2) => a.x * b.x + a.z * b.z;

/** Can a ball roll from a to b without touching another ball? */
export function pathClear(layout: readonly BallSnapshot[], a: Vec2, b: Vec2, ignore: readonly number[]): boolean {
  const d = sub(b, a);
  const l2 = dot(d, d);
  for (let i = 0; i < layout.length; i++) {
    const o = layout[i];
    if (!o.onTable || ignore.includes(i)) continue;
    const t = l2 > 0 ? Math.min(1, Math.max(0, dot(sub(o, a), d) / l2)) : 0;
    if (Math.hypot(o.x - a.x - d.x * t, o.z - a.z - d.z * t) < BALL_DIAMETER - 0.0005) return false;
  }
  return true;
}

const onBed = (p: Vec2) =>
  Math.abs(p.x) <= HALF_LENGTH - BALL_RADIUS + 0.001 && Math.abs(p.z) <= HALF_WIDTH - BALL_RADIUS + 0.001;

interface PotLine {
  /** Where the striking ball has to be at the moment of contact. */
  ghost: Vec2;
  dir: Vec2;
  distance: number;
  /** Angular tolerance of the object ball's direction. */
  tolerance: number;
}

/** Straight line from a ball into a pocket, or null when it is blocked. */
export function potLine(layout: readonly BallSnapshot[], ball: number, pocket: Pocket, ignore: readonly number[]): PotLine | null {
  const b = layout[ball];
  const aim = { x: pocket.mouth.x + pocket.dir.x * 0.012, z: pocket.mouth.z + pocket.dir.z * 0.012 };
  const to = sub(aim, b);
  const distance = len(to);
  const dir = unit(to);
  const facing = dot(dir, pocket.dir);
  if (facing < (pocket.kind === 'side' ? 0.5 : 0.55)) return null;
  const window = (pocket.mouthWidth * facing) / 2 - BALL_RADIUS;
  if (window <= 0.002) return null;
  if (!pathClear(layout, b, aim, [ball, ...ignore])) return null;
  // The ball must not brush a cushion before it reaches the mouth.
  const hit = sweepCushions(b, dir, Math.max(0, distance - 0.02), BALL_RADIUS - 0.0015);
  if (hit) return null;
  const ghost = { x: b.x - dir.x * BALL_DIAMETER, z: b.z - dir.z * BALL_DIAMETER };
  if (!onBed(ghost)) return null;
  return { ghost, dir, distance, tolerance: Math.atan2(window, Math.max(0.05, distance)) };
}

/** All direct pots (and optionally combinations) available from the cue ball position. */
export function findPots(
  layout: readonly BallSnapshot[],
  targets: readonly number[],
  combos: readonly number[] = [],
  cue: Vec2 = layout[0],
): Candidate[] {
  const found: Candidate[] = [];
  const add = (target: number, potted: number, pocket: Pocket, line: PotLine, extra = 1) => {
    const to = sub(line.ghost, cue);
    const cueDistance = len(to);
    if (cueDistance < 0.002) return;
    const dir = unit(to);
    const cos = dot(dir, line.dir);
    if (cos < 0.17) return; // thinner than an 80 degree cut
    if (!pathClear(layout, cue, line.ghost, [0, target])) return;
    const hit = sweepCushions(cue, dir, cueDistance, BALL_RADIUS - 0.0015);
    if (hit) return;
    found.push({
      dir,
      target,
      potted,
      pocket: pocket.index,
      cut: Math.acos(Math.min(1, cos)),
      cueDistance,
      objectDistance: line.distance,
      tolerance: ((line.tolerance * BALL_DIAMETER * cos) / Math.max(0.06, cueDistance)) * extra,
    });
  };
  for (const target of targets) {
    if (!layout[target].onTable) continue;
    for (const pocket of POCKETS) {
      const line = potLine(layout, target, pocket, [0]);
      if (line) add(target, target, pocket, line);
    }
    // Combination: target ball drives another ball into a pocket.
    for (const second of combos) {
      if (second === target || !layout[second].onTable) continue;
      for (const pocket of POCKETS) {
        const line = potLine(layout, second, pocket, [0, target]);
        if (!line) continue;
        const t = layout[target];
        const to = sub(line.ghost, t);
        const distance = len(to);
        const dir = unit(to);
        const cos = dot(dir, line.dir);
        if (cos < 0.5 || !pathClear(layout, t, line.ghost, [0, target, second])) continue;
        const ghost = { x: t.x - dir.x * BALL_DIAMETER, z: t.z - dir.z * BALL_DIAMETER };
        if (!onBed(ghost)) continue;
        const tolerance = (line.tolerance * BALL_DIAMETER * cos) / Math.max(0.06, distance);
        add(target, second, pocket, { ghost, dir, distance: distance + line.distance, tolerance });
      }
    }
  }
  return found.sort((a, b) => b.tolerance - a.tolerance);
}

/** Probability-like quality (0..1) of a pot for a player with angular error sigma. */
export const potChance = (c: Candidate, sigma: number) => {
  const x = c.tolerance / (sigma * Math.SQRT2);
  return 1 - Math.exp(-x * (1.13 + 0.64 * x)); // close approximation of erf(x)
};

/** Directions that reach a target directly (any contact) or off one cushion. */
export function findEscapes(layout: readonly BallSnapshot[], targets: readonly number[]): Candidate[] {
  const cue = layout[0];
  const out: Candidate[] = [];
  const L = HALF_LENGTH - BALL_RADIUS;
  const W = HALF_WIDTH - BALL_RADIUS;
  const push = (target: number, dir: Vec2, cueDistance: number) =>
    out.push({ dir, target, potted: target, pocket: null, cut: 0, cueDistance, objectDistance: 0.6, tolerance: 0 });
  for (const target of targets) {
    const b = layout[target];
    if (!b.onTable) continue;
    const to = sub(b, cue);
    const d = len(to);
    for (const off of [0, -0.6, 0.6, -0.9, 0.9]) {
      const a = Math.atan2(to.z, to.x) + Math.asin(Math.min(1, (off * BALL_DIAMETER) / Math.max(d, BALL_DIAMETER)));
      const dir = { x: Math.cos(a), z: Math.sin(a) };
      const end = { x: cue.x + dir.x * (d - BALL_DIAMETER), z: cue.z + dir.z * (d - BALL_DIAMETER) };
      if (pathClear(layout, cue, end, [0, target])) push(target, dir, d);
    }
    // Kicks: aim at the target mirrored in each cushion.
    for (const m of [
      { x: 2 * L - b.x, z: b.z },
      { x: -2 * L - b.x, z: b.z },
      { x: b.x, z: 2 * W - b.z },
      { x: b.x, z: -2 * W - b.z },
    ]) {
      const v = sub(m, cue);
      const t =
        m.x !== b.x ? (Math.sign(m.x) * L - cue.x) / v.x : (Math.sign(m.z) * W - cue.z) / v.z;
      const bounce = { x: cue.x + v.x * t, z: cue.z + v.z * t };
      if (!onBed(bounce)) continue;
      if (pathClear(layout, cue, bounce, [0]) && pathClear(layout, bounce, b, [0, target]))
        push(target, unit(v), len(v));
    }
  }
  return out;
}

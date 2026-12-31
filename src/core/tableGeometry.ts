import {
  BALL_RADIUS,
  CUSHION_DEPTH,
  HALF_LENGTH,
  HALF_WIDTH,
} from './constants';

/** A 2D point on the cloth plane (x along the table, z across it). */
export interface Vec2 {
  x: number;
  z: number;
}

export interface Pocket {
  index: number;
  kind: 'corner' | 'side';
  /** Centre and radius of the hole cut in the slate. */
  x: number;
  z: number;
  radius: number;
  /** Unit direction pointing from the table into the pocket. */
  dir: Vec2;
  /** Middle of the mouth, between the two cushion points. */
  mouth: Vec2;
  /** Distance between the two cushion points. */
  mouthWidth: number;
}

/** One cushion: a convex outline whose first edge (a -> b) is the nose. */
export interface Cushion {
  /** nose start, nose end, back end, back start */
  outline: [Vec2, Vec2, Vec2, Vec2];
  /** Unit normal of the nose, pointing at the playing area. */
  normal: Vec2;
}

const CORNER_MOUTH = 0.124;
const SIDE_MOUTH = 0.136;
const CORNER_FACING_ANGLE = (38 * Math.PI) / 180;
const SIDE_FACING_ANGLE = (76 * Math.PI) / 180;

const cornerCut = CORNER_MOUTH / Math.SQRT2;
const sideCut = SIDE_MOUTH / 2;
const cornerFacingRun = CUSHION_DEPTH / Math.tan(CORNER_FACING_ANGLE);
const sideFacingRun = CUSHION_DEPTH / Math.tan(SIDE_FACING_ANGLE);

function buildPockets(): Pocket[] {
  const pockets: Pocket[] = [];
  const cornerRadius = 0.062;
  const cornerOffset = 0.018; // per axis, beyond the nose-line corner
  const sideRadius = 0.062;
  const sideOffset = 0.066;
  const add = (p: Omit<Pocket, 'index'>) => pockets.push({ index: pockets.length, ...p });
  const s = Math.SQRT1_2;
  for (const sz of [-1, 1]) {
    for (const sx of [-1, 0, 1]) {
      if (sx === 0) {
        add({
          kind: 'side',
          x: 0,
          z: sz * (HALF_WIDTH + sideOffset),
          radius: sideRadius,
          dir: { x: 0, z: sz },
          mouth: { x: 0, z: sz * HALF_WIDTH },
          mouthWidth: SIDE_MOUTH,
        });
      } else {
        add({
          kind: 'corner',
          x: sx * (HALF_LENGTH + cornerOffset),
          z: sz * (HALF_WIDTH + cornerOffset),
          radius: cornerRadius,
          dir: { x: sx * s, z: sz * s },
          mouth: {
            x: sx * (HALF_LENGTH - cornerCut / 2),
            z: sz * (HALF_WIDTH - cornerCut / 2),
          },
          mouthWidth: CORNER_MOUTH,
        });
      }
    }
  }
  return pockets;
}

function buildCushions(): Cushion[] {
  const out: Cushion[] = [];
  const L = HALF_LENGTH;
  const W = HALF_WIDTH;
  const D = CUSHION_DEPTH;
  // Four long-rail cushions (between a side pocket and a corner pocket).
  for (const sz of [-1, 1]) {
    for (const sx of [-1, 1]) {
      out.push({
        outline: [
          { x: sx * sideCut, z: sz * W },
          { x: sx * (L - cornerCut), z: sz * W },
          { x: sx * (L - cornerCut + cornerFacingRun), z: sz * (W + D) },
          { x: sx * (sideCut - sideFacingRun), z: sz * (W + D) },
        ],
        normal: { x: 0, z: -sz },
      });
    }
  }
  // Two short-rail cushions (between corner pockets).
  for (const sx of [-1, 1]) {
    const e = W - cornerCut;
    out.push({
      outline: [
        { x: sx * L, z: -e },
        { x: sx * L, z: e },
        { x: sx * (L + D), z: e + cornerFacingRun },
        { x: sx * (L + D), z: -(e + cornerFacingRun) },
      ],
      normal: { x: -sx, z: 0 },
    });
  }
  return out;
}

export const POCKETS: readonly Pocket[] = buildPockets();
export const CUSHIONS: readonly Cushion[] = buildCushions();

/** Cushion faces a ball can touch: the nose plus the two pocket facings. */
export interface CushionEdge {
  a: Vec2;
  b: Vec2;
  /** Unit normal pointing away from the cushion. */
  n: Vec2;
  cushion: number;
}

function edge(a: Vec2, b: Vec2, inside: Vec2, cushion: number): CushionEdge {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  let n = { x: dz / len, z: -dx / len };
  if ((inside.x - a.x) * n.x + (inside.z - a.z) * n.z > 0) n = { x: -n.x, z: -n.z };
  return { a, b, n, cushion };
}

export const CUSHION_EDGES: readonly CushionEdge[] = CUSHIONS.flatMap((c, i) => {
  const [a, b, bb, ba] = c.outline;
  const mid = { x: (a.x + bb.x) / 2, z: (a.z + bb.z) / 2 };
  return [edge(a, b, mid, i), edge(b, bb, mid, i), edge(ba, a, mid, i)];
});

/** The nose corners at the pocket mouths. */
export const CUSHION_POINTS: readonly (Vec2 & { cushion: number })[] = CUSHIONS.flatMap(
  (c, i) => [
    { ...c.outline[0], cushion: i },
    { ...c.outline[1], cushion: i },
  ],
);

export interface SweepHit {
  t: number;
  /** Contact normal pointing from the obstacle towards the ball. */
  n: Vec2;
}

/**
 * Time at which a ball moving from p with velocity v first touches a cushion.
 * Returns null when nothing is touched before tMax.
 */
export function sweepCushions(p: Vec2, v: Vec2, tMax: number, radius = BALL_RADIUS): SweepHit | null {
  // Balls that stay well inside the playing area cannot reach a cushion.
  const ex = Math.max(Math.abs(p.x), Math.abs(p.x + v.x * tMax));
  const ez = Math.max(Math.abs(p.z), Math.abs(p.z + v.z * tMax));
  if (ex < HALF_LENGTH - radius && ez < HALF_WIDTH - radius) return null;

  let best = tMax;
  let normal: Vec2 | null = null;
  for (const e of CUSHION_EDGES) {
    const vn = v.x * e.n.x + v.z * e.n.z;
    if (vn >= -1e-9) continue;
    const dist = (p.x - e.a.x) * e.n.x + (p.z - e.a.z) * e.n.z - radius;
    if (dist < -radius) continue;
    const t = Math.max(0, dist / -vn);
    if (t >= best) continue;
    const cx = p.x + v.x * t - e.a.x;
    const cz = p.z + v.z * t - e.a.z;
    const dx = e.b.x - e.a.x;
    const dz = e.b.z - e.a.z;
    const u = (cx * dx + cz * dz) / (dx * dx + dz * dz);
    if (u < 0 || u > 1) continue;
    best = t;
    normal = e.n;
  }
  for (const c of CUSHION_POINTS) {
    const t = sweepCircle(p, v, c, radius);
    if (t !== null && t < best) {
      best = t;
      const nx = p.x + v.x * t - c.x;
      const nz = p.z + v.z * t - c.z;
      const l = Math.hypot(nx, nz) || 1;
      normal = { x: nx / l, z: nz / l };
    }
  }
  return normal ? { t: best, n: normal } : null;
}

/**
 * Time at which a point moving from p with (relative) velocity v comes within
 * `radius` of c; null if it never does or is moving away.
 */
export function sweepCircle(p: Vec2, v: Vec2, c: Vec2, radius: number): number | null {
  const dx = p.x - c.x;
  const dz = p.z - c.z;
  const b = dx * v.x + dz * v.z;
  if (b >= 0) return null;
  const a = v.x * v.x + v.z * v.z;
  const q = dx * dx + dz * dz - radius * radius;
  if (q <= 0) return 0;
  const disc = b * b - a * q;
  if (disc < 0) return null;
  return (-b - Math.sqrt(disc)) / a;
}

/** Clamp a cue ball position so it is fully on the bed (optionally behind the head string). */
export function clampToTable(p: Vec2, maxX = HALF_LENGTH - BALL_RADIUS): Vec2 {
  const m = BALL_RADIUS + 0.001;
  return {
    x: Math.min(Math.min(maxX, HALF_LENGTH - m), Math.max(-HALF_LENGTH + m, p.x)),
    z: Math.min(HALF_WIDTH - m, Math.max(-HALF_WIDTH + m, p.z)),
  };
}

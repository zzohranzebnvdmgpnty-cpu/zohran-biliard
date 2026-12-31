import RAPIER from '@dimforge/rapier3d-compat';
import {
  BALL_COUNT,
  BALL_DIAMETER,
  BALL_MASS,
  BALL_RADIUS,
  GRAVITY,
  PHYSICS,
} from '../core/constants';
import { CUSHIONS, POCKETS, sweepCircle, sweepCushions, type Vec2 } from '../core/tableGeometry';

let ready: Promise<void> | null = null;
/** Loads the Rapier WebAssembly module (once). */
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

export type PhysicsEvent =
  | { type: 'ball'; a: number; b: number; speed: number; x: number; z: number }
  | { type: 'cushion'; ball: number; speed: number; x: number; z: number }
  | { type: 'pocket'; ball: number; pocket: number; speed: number }
  | { type: 'drop'; ball: number; pocket: number; speed: number };

export const enum BallState {
  OnTable,
  /** Past the slate edge: gravity acts and the pocket walls contain it. */
  Falling,
  Pocketed,
}

export interface BallSnapshot {
  x: number;
  z: number;
  onTable: boolean;
}

const GROUP_BALL = 0x0001;
const GROUP_CUSHION = 0x0002;
const GROUP_POCKET = 0x0004;
const groups = (member: number, filter: number) => (member << 16) | filter;
const TABLE_GROUPS = groups(GROUP_BALL, GROUP_BALL | GROUP_CUSHION);
const FALLING_GROUPS = groups(GROUP_BALL, GROUP_BALL | GROUP_CUSHION | GROUP_POCKET);

const POCKET_DEPTH = 0.16;
const POTTED_Y = -0.075;
/** Touching tolerance in metres. */
const SKIN = 2e-6;

interface Ball {
  id: number;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  state: BallState;
  pocket: number;
  fallTime: number;
  // Cached kinematic state, refreshed after every solver step.
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  wx: number;
  wy: number;
  wz: number;
  moving: boolean;
}

/**
 * The billiard table simulated with the Rapier rigid body engine.
 *
 * Rapier integrates the balls and resolves every ball/ball, ball/cushion and
 * ball/pocket contact. Two things are layered on top of it:
 *  - cloth resistance (sliding, rolling, spinning friction), which general
 *    purpose engines do not model, applied as velocity changes each step;
 *  - time-of-impact stepping: each step is cut short at the exact moment two
 *    bodies touch, so contact normals - and therefore cut angles - are exact
 *    even on a full power break.
 */
export class PhysicsWorld {
  readonly balls: Ball[] = [];
  readonly events: PhysicsEvent[] = [];
  private readonly world: RAPIER.World;
  private readonly cushionColliders: RAPIER.Collider[] = [];
  private touching = false;

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    const params = this.world.integrationParameters;
    params.lengthUnit = 0.1;
    params.normalizedPredictionDistance = 0.0002;
    this.buildCushions();
    this.buildPocketWalls();
    for (let i = 0; i < BALL_COUNT; i++) this.balls.push(this.createBall(i));
  }

  dispose(): void {
    this.world.free();
  }

  // ---------------------------------------------------------------- set-up

  private buildCushions(): void {
    for (const c of CUSHIONS) {
      const pts: number[] = [];
      for (const p of c.outline) {
        pts.push(p.x, -0.01, p.z, p.x, 0.09, p.z);
      }
      const desc = RAPIER.ColliderDesc.convexHull(new Float32Array(pts));
      if (!desc) throw new Error('Invalid cushion geometry');
      desc
        .setRestitution(PHYSICS.cushionRestitutionBase)
        .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setFriction(PHYSICS.cushionFriction)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Max)
        .setCollisionGroups(groups(GROUP_CUSHION, GROUP_BALL));
      this.cushionColliders.push(this.world.createCollider(desc));
    }
  }

  /** Slate lip (full circle, below the cloth) and rubber liner (behind the hole). */
  private buildPocketWalls(): void {
    const segments = 28;
    for (const p of POCKETS) {
      const half = 0.02;
      const width = (p.radius + 2 * half) * Math.tan(Math.PI / segments);
      for (let i = 0; i < segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        const cx = Math.cos(a);
        const cz = Math.sin(a);
        const rot = { x: 0, y: Math.sin(-a / 2), z: 0, w: Math.cos(-a / 2) };
        const behind = cx * p.dir.x + cz * p.dir.z > -0.15;
        // Taller than the visible rail, so a ball can never climb out over the back.
        const top = behind ? 0.4 : 0;
        const halfH = (POCKET_DEPTH + top) / 2;
        const r = p.radius + half;
        this.world.createCollider(
          RAPIER.ColliderDesc.cuboid(half, halfH, width)
            .setTranslation(p.x + cx * r, top - halfH, p.z + cz * r)
            .setRotation(rot)
            .setRestitution(0.06)
            .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min)
            .setFriction(0.35)
            .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Max)
            .setCollisionGroups(groups(GROUP_POCKET, GROUP_BALL)),
        );
      }
    }
  }

  private createBall(id: number): Ball {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(id * 0.1 - 0.8, BALL_RADIUS, 0)
        .setGravityScale(0)
        .enabledTranslations(true, false, true)
        .setCcdEnabled(true)
        .setCanSleep(false),
    );
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.ball(BALL_RADIUS)
        .setMass(BALL_MASS)
        .setRestitution(PHYSICS.ballRestitution)
        .setFriction(PHYSICS.ballFriction)
        .setCollisionGroups(TABLE_GROUPS),
      body,
    );
    return {
      id,
      body,
      collider,
      state: BallState.OnTable,
      pocket: -1,
      fallTime: 0,
      x: 0,
      y: BALL_RADIUS,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      wx: 0,
      wy: 0,
      wz: 0,
      moving: false,
    };
  }

  // ----------------------------------------------------------- positioning

  /** Puts a ball at rest on the cloth, optionally with a new orientation. */
  placeBall(id: number, x: number, z: number, rotation?: { x: number; y: number; z: number; w: number }): void {
    const b = this.balls[id];
    b.state = BallState.OnTable;
    b.pocket = -1;
    b.fallTime = 0;
    b.body.setEnabled(true);
    b.body.setGravityScale(0, false);
    b.body.setEnabledTranslations(true, false, true, false);
    b.collider.setCollisionGroups(TABLE_GROUPS);
    b.body.setTranslation({ x, y: BALL_RADIUS, z }, true);
    if (rotation) b.body.setRotation(rotation, true);
    b.x = x;
    b.y = BALL_RADIUS;
    b.z = z;
    this.stopBall(b);
  }

  removeBall(id: number): void {
    const b = this.balls[id];
    b.state = BallState.Pocketed;
    b.pocket = -1;
    this.stopBall(b);
    b.body.setEnabled(false);
  }

  isOnTable(id: number): boolean {
    return this.balls[id].state === BallState.OnTable;
  }

  snapshot(): BallSnapshot[] {
    return this.balls.map((b) => ({ x: b.x, z: b.z, onTable: b.state === BallState.OnTable }));
  }

  restore(snapshot: readonly BallSnapshot[]): void {
    this.events.length = 0;
    this.touching = false;
    snapshot.forEach((s, id) => (s.onTable ? this.placeBall(id, s.x, s.z) : this.removeBall(id)));
  }

  /** True when a ball could be placed at this position without overlapping another. */
  isFree(x: number, z: number, ignore: number): boolean {
    const min = BALL_DIAMETER + 0.0004;
    return this.balls.every(
      (b) => b.id === ignore || b.state !== BallState.OnTable || Math.hypot(b.x - x, b.z - z) >= min,
    );
  }

  // --------------------------------------------------------------- playing

  /**
   * Strikes the cue ball. The impulse is applied at the contact point of the
   * tip, so all spin (follow, draw, English) results from the off-centre hit.
   * @param side tip offset to the right, @param top tip offset upwards; both in ball radii.
   */
  strike(dir: Vec2, speed: number, side: number, top: number): void {
    this.separateFrozenBalls();
    const cue = this.balls[0];
    const len = Math.hypot(dir.x, dir.z);
    const fx = dir.x / len;
    const fz = dir.z / len;
    // Right-hand vector when looking along the shot (y up): f x up.
    const rx = -fz;
    const rz = fx;
    const o = Math.min(0.95, Math.hypot(side, top));
    const depth = Math.sqrt(1 - o * o);
    const point = {
      x: cue.x + (rx * side - fx * depth) * BALL_RADIUS,
      y: BALL_RADIUS + top * BALL_RADIUS,
      z: cue.z + (rz * side - fz * depth) * BALL_RADIUS,
    };
    const j = BALL_MASS * speed;
    cue.body.applyImpulseAtPoint({ x: fx * j, y: 0, z: fz * j }, point, true);
    this.refresh(cue);
    cue.moving = true;
  }

  get moving(): boolean {
    return this.balls.some((b) => b.moving || b.state === BallState.Falling);
  }

  /** Advances the simulation by `seconds`. */
  advance(seconds: number): void {
    let left = seconds;
    let guard = 20000;
    while (left > 1e-7 && this.moving && guard-- > 0) left -= this.step(left);
  }

  /** Performs one solver step no longer than `limit`; returns the time simulated. */
  step(limit: number): number {
    let dt = Math.min(limit, PHYSICS.maxStep);
    let vmax = 0;
    for (const b of this.balls) {
      if (b.state === BallState.Pocketed) continue;
      vmax = Math.max(vmax, Math.hypot(b.vx, b.vy, b.vz));
    }
    if (vmax * dt > PHYSICS.maxTravel) dt = PHYSICS.maxTravel / vmax;

    if (this.touching) dt = Math.min(dt, PHYSICS.contactStep);
    dt = this.findImpact(dt);

    for (const b of this.balls) {
      if (b.state === BallState.OnTable && b.moving) this.applyCloth(b, dt);
    }
    this.world.timestep = dt;
    this.world.step();

    for (const b of this.balls) {
      if (b.state === BallState.Pocketed) continue;
      this.refresh(b);
      if (b.state === BallState.Falling) this.updateFalling(b, dt);
      else this.checkPockets(b);
    }
    return dt;
  }

  // ------------------------------------------------------------- internals

  /**
   * Shortens dt so the step ends exactly at the first impact, and records the
   * impacts that happen. Pairs already touching are left to the solver.
   */
  private findImpact(limit: number): number {
    let dt = limit;
    let pressing = false;
    const impacts: { t: number; event: PhysicsEvent }[] = [];
    const balls = this.balls;
    for (let i = 0; i < BALL_COUNT; i++) {
      const a = balls[i];
      if (a.state === BallState.Pocketed) continue;
      for (let k = i + 1; k < BALL_COUNT; k++) {
        const b = balls[k];
        if (b.state === BallState.Pocketed || (!a.moving && !b.moving)) continue;
        if (Math.abs(a.y - b.y) > BALL_RADIUS) continue;
        const dx = a.x - b.x;
        const dz = a.z - b.z;
        const rel = { x: a.vx - b.vx, z: a.vz - b.vz };
        const reach = BALL_DIAMETER + Math.hypot(rel.x, rel.z) * dt;
        const d2 = dx * dx + dz * dz;
        if (d2 > reach * reach) continue;
        const dist = Math.sqrt(d2);
        const approach = -(dx * rel.x + dz * rel.z) / dist;
        if (approach < 1e-5) continue;
        if (dist <= BALL_DIAMETER + SKIN) {
          // Already in contact: the solver resolves it now, in a short step.
          if (approach > 0.002) pressing = true;
          continue;
        }
        const t = sweepCircle(a, rel, b, BALL_DIAMETER);
        if (t === null || t > dt) continue;
        dt = Math.min(dt, t);
        impacts.push({
          t,
          event: {
            type: 'ball',
            a: i,
            b: k,
            speed: approach,
            x: (a.x + b.x) / 2,
            z: (a.z + b.z) / 2,
          },
        });
      }
      if (a.moving && a.state === BallState.OnTable) {
        const v = { x: a.vx, z: a.vz };
        const hit = sweepCushions(a, v, dt);
        if (hit && hit.t * -(v.x * hit.n.x + v.z * hit.n.z) > SKIN) {
          dt = Math.min(dt, hit.t);
          impacts.push({
            t: hit.t,
            event: {
              type: 'cushion',
              ball: i,
              speed: -(v.x * hit.n.x + v.z * hit.n.z),
              x: a.x,
              z: a.z,
            },
          });
        }
      }
    }
    if (pressing) {
      dt = Math.min(dt, PHYSICS.contactStep);
    }
    this.touching = false;
    for (const imp of impacts) {
      if (imp.t > dt + 1e-9) continue;
      this.touching = true;
      this.events.push(imp.event);
      if (imp.event.type === 'cushion') this.setCushionRestitution(imp.event.speed);
    }
    // Overshoot by a hair so the bodies are in contact when the solver runs.
    return this.touching ? dt + 1e-8 : dt;
  }

  /** Rubber returns less energy the harder it is hit. */
  private setCushionRestitution(speed: number): void {
    const e = Math.max(
      PHYSICS.cushionRestitutionMin,
      PHYSICS.cushionRestitutionBase - PHYSICS.cushionRestitutionSlope * speed,
    );
    for (const c of this.cushionColliders) c.setRestitution(e);
  }

  /** Coulomb friction between the ball and the cloth. */
  private applyCloth(b: Ball, dt: number): void {
    const R = BALL_RADIUS;
    // Velocity of the contact point: v + w x (0,-R,0).
    const ux = b.vx + b.wz * R;
    const uz = b.vz - b.wx * R;
    const slip = Math.hypot(ux, uz);
    const dv = PHYSICS.slidingFriction * GRAVITY * dt;

    if (slip > 3.5 * dv) {
      // Sliding: friction opposes the slip and also torques the ball.
      const ax = (-ux / slip) * dv;
      const az = (-uz / slip) * dv;
      b.vx += ax;
      b.vz += az;
      const k = 2.5 / R;
      b.wz += k * ax;
      b.wx -= k * az;
    } else {
      // The slip vanishes within this step: pure rolling.
      b.vx -= (2 / 7) * ux;
      b.vz -= (2 / 7) * uz;
      const v = Math.hypot(b.vx, b.vz);
      const loss = (PHYSICS.rollingFriction * GRAVITY + 0.03 * v) * dt;
      const f = v > loss ? (v - loss) / v : 0;
      b.vx *= f;
      b.vz *= f;
      b.wz = -b.vx / R;
      b.wx = b.vz / R;
    }

    const v = Math.hypot(b.vx, b.vz);
    const spinLoss = PHYSICS.spinDeceleration * (v < 0.05 ? 5 : 1) * dt;
    b.wy = Math.abs(b.wy) > spinLoss ? b.wy - Math.sign(b.wy) * spinLoss : 0;

    if (v < PHYSICS.restSpeed && slip < 0.02 && Math.abs(b.wy) < PHYSICS.restSpin) {
      this.stopBall(b);
      return;
    }
    b.body.setLinvel({ x: b.vx, y: 0, z: b.vz }, true);
    b.body.setAngvel({ x: b.wx, y: b.wy, z: b.wz }, true);
  }

  private stopBall(b: Ball): void {
    b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = 0;
    b.moving = false;
    b.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    b.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
  }

  private refresh(b: Ball): void {
    const p = b.body.translation();
    const v = b.body.linvel();
    const w = b.body.angvel();
    b.x = p.x;
    b.y = p.y;
    b.z = p.z;
    b.vx = v.x;
    b.vy = v.y;
    b.vz = v.z;
    b.wx = w.x;
    b.wy = w.y;
    b.wz = w.z;
    b.moving =
      Math.abs(v.x) + Math.abs(v.z) > 1e-4 || Math.abs(w.x) + Math.abs(w.y) + Math.abs(w.z) > 1e-2;
  }

  /** The slate ends where the hole starts: from there on gravity takes over. */
  private checkPockets(b: Ball): void {
    if (!b.moving) return;
    for (const p of POCKETS) {
      if (Math.hypot(b.x - p.x, b.z - p.z) < p.radius) {
        b.state = BallState.Falling;
        b.pocket = p.index;
        b.fallTime = 0;
        b.body.setEnabledTranslations(true, true, true, true);
        b.body.setGravityScale(1, true);
        b.collider.setCollisionGroups(FALLING_GROUPS);
        this.events.push({
          type: 'drop',
          ball: b.id,
          pocket: p.index,
          speed: Math.hypot(b.vx, b.vz),
        });
        return;
      }
    }
  }

  private updateFalling(b: Ball, dt: number): void {
    b.fallTime += dt;
    const p = POCKETS[b.pocket];
    const out = Math.hypot(b.x - p.x, b.z - p.z);
    const towardsTable = (b.x - p.x) * p.dir.x + (b.z - p.z) * p.dir.z < 0;
    if (b.y < POTTED_Y || b.fallTime > 2.5) {
      this.events.push({
        type: 'pocket',
        ball: b.id,
        pocket: b.pocket,
        speed: Math.hypot(b.vx, b.vy, b.vz),
      });
      const pocket = b.pocket;
      this.removeBall(b.id);
      b.pocket = pocket;
    } else if (towardsTable && out > p.radius + 0.001 && b.y > BALL_RADIUS - 0.003) {
      // Rattled in the jaws and came back onto the slate.
      b.state = BallState.OnTable;
      b.pocket = -1;
      b.body.setGravityScale(0, true);
      b.body.setEnabledTranslations(true, false, true, true);
      b.collider.setCollisionGroups(TABLE_GROUPS);
      b.body.setTranslation({ x: b.x, y: BALL_RADIUS, z: b.z }, true);
      b.body.setLinvel({ x: b.vx, y: 0, z: b.vz }, true);
      b.y = BALL_RADIUS;
      b.vy = 0;
    }
  }

  /**
   * Balls that came to rest in contact are eased apart by a few hundredths of a millimetre so the
   * next impact travels through them as a sequence of real collisions.
   */
  private separateFrozenBalls(): void {
    const min = BALL_DIAMETER + 4e-5;
    for (let pass = 0; pass < 4; pass++) {
      for (const a of this.balls) {
        if (a.state !== BallState.OnTable) continue;
        for (const b of this.balls) {
          if (b.id <= a.id || b.state !== BallState.OnTable) continue;
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const d = Math.hypot(dx, dz);
          if (d >= min || d === 0) continue;
          const push = (min - d) / 2 / d;
          a.x -= dx * push;
          a.z -= dz * push;
          b.x += dx * push;
          b.z += dz * push;
          a.body.setTranslation({ x: a.x, y: BALL_RADIUS, z: a.z }, true);
          b.body.setTranslation({ x: b.x, y: BALL_RADIUS, z: b.z }, true);
        }
      }
    }
  }
}

import { beforeAll, describe, expect, it } from 'vitest';
import { BALL_DIAMETER, BALL_RADIUS, HALF_LENGTH, HALF_WIDTH } from '../src/core/constants';
import { POCKETS } from '../src/core/tableGeometry';
import { initPhysics, PhysicsWorld } from '../src/physics/PhysicsWorld';
import { createRack } from '../src/rules/racks';

beforeAll(() => initPhysics());

function table(...positions: [number, number, number][]): PhysicsWorld {
  const w = new PhysicsWorld();
  for (let i = 0; i < 16; i++) w.removeBall(i);
  for (const [id, x, z] of positions) w.placeBall(id, x, z);
  return w;
}
const deg = (r: number) => (r * 180) / Math.PI;

describe('cloth', () => {
  it('turns a centre-ball hit from sliding into rolling at 5/7 of the speed', () => {
    const w = table([0, -1, 0]);
    w.strike({ x: 1, z: 0 }, 2, 0, 0);
    let t = 0;
    while (Math.abs(w.balls[0].vx + w.balls[0].wz * BALL_RADIUS) > 1e-4) t += w.step(1 / 240);
    expect(w.balls[0].vx).toBeCloseTo((2 * 5) / 7, 1);
    expect(t).toBeGreaterThan(0.2);
  });

  it('brings every ball to a complete stop', () => {
    const w = table([0, -1, 0]);
    w.strike({ x: 1, z: 0.3 }, 3, 0.3, 0.2);
    w.advance(60);
    expect(w.moving).toBe(false);
  });
});

describe('ball collisions', () => {
  it.each([0.5, 2, 7])('sends the object ball along the line of centres at %s m/s', (speed) => {
    for (const cut of [0, 15, 30, 45, 60, 75]) {
      const c = (cut * Math.PI) / 180;
      const x = 0.3;
      // Ghost ball sits at (0,0); object ball at angle `cut` from the shot line.
      const w = table([0, -x, 0], [1, Math.cos(c) * BALL_DIAMETER, Math.sin(c) * BALL_DIAMETER]);
      w.strike({ x: 1, z: 0 }, speed, 0, 0);
      while (!w.events.some((e) => e.type === 'ball')) w.step(1 / 240);
      w.step(1 / 240);
      const angle = deg(Math.atan2(w.balls[1].vz, w.balls[1].vx));
      expect(Math.abs(angle - cut)).toBeLessThan(1.8); // includes friction throw
    }
  });

  it('never has more energy than the cue put in, and settles steadily', () => {
    for (let n = 0; n < 6; n++) {
      const w = new PhysicsWorld();
      w.restore(createRack('8ball'));
      w.strike({ x: 1, z: 0.004 * n }, 8, 0, 0);
      const energy = () =>
        w.balls
          .filter((b) => w.isOnTable(b.id))
          .reduce(
            (e, b) =>
              e +
              0.5 * (b.vx ** 2 + b.vz ** 2) +
              0.2 * BALL_RADIUS ** 2 * (b.wx ** 2 + b.wy ** 2 + b.wz ** 2),
            0,
          );
      let quarterSecondAgo = 32;
      for (let t = 0; t < 3; t += 0.25) {
        for (let k = 0; k < 60; k++) {
          w.advance(1 / 240);
          expect(energy()).toBeLessThanOrEqual(32.001);
        }
        expect(energy()).toBeLessThan(quarterSecondAgo);
        quarterSecondAgo = energy();
      }
      w.dispose();
    }
  });

  it('spreads the rack and stops without overlaps', () => {
    for (let n = 0; n < 4; n++) {
      const w = new PhysicsWorld();
      w.restore(createRack('8ball'));
      w.placeBall(0, -0.7, 0.03 * n);
      w.strike({ x: 0.635 + 0.7, z: -0.03 * n }, 8, 0, 0);
      // Tick like the live game does.
      for (let t = 0; t < 40 && w.moving; t += 1 / 240) w.advance(1 / 240);
      expect(w.moving).toBe(false);
      const on = w.balls.filter((b) => w.isOnTable(b.id));
      let far = 0;
      for (const a of on) {
        expect(Math.abs(a.x)).toBeLessThan(HALF_LENGTH + 0.05);
        expect(Math.abs(a.z)).toBeLessThan(HALF_WIDTH + 0.05);
        if (Math.hypot(a.x - 0.75, a.z) > 0.3) far++;
        for (const b of on)
          if (b.id > a.id)
            expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(BALL_DIAMETER - 1e-4);
      }
      expect(far + 16 - on.length).toBeGreaterThan(8);
    }
  });

  it('passes the impact through frozen balls', () => {
    const w = table([0, -0.5, 0], [1, 0, 0], [2, BALL_DIAMETER, 0], [3, BALL_DIAMETER * 2, 0]);
    w.strike({ x: 1, z: 0 }, 2, 0, 0);
    w.advance(0.45);
    expect(w.balls[3].vx).toBeGreaterThan(1);
    expect(Math.abs(w.balls[1].vx)).toBeLessThan(0.3);
  });
});

describe('spin', () => {
  const after = (top: number) => {
    const w = table([0, -0.4, 0], [1, 0, 0]);
    w.strike({ x: 1, z: 0 }, 2.5, 0, top);
    w.advance(1.2);
    return w.balls[0].x;
  };
  it('follow goes forward, draw comes back, stun stays', () => {
    expect(after(0.45)).toBeGreaterThan(0.1);
    expect(after(-0.45)).toBeLessThan(-0.15);
    expect(Math.abs(after(-0.05) + BALL_DIAMETER)).toBeLessThan(0.12);
  });

  it('English changes the rebound angle off a cushion', () => {
    const bounce = (side: number) => {
      const w = table([0, -0.4, 0]);
      w.strike({ x: 0, z: 1 }, 2, side, 0);
      w.advance(0.8);
      return w.balls[0].x + 0.4;
    };
    expect(Math.abs(bounce(0))).toBeLessThan(0.002);
    expect(bounce(0.45) * bounce(-0.45)).toBeLessThan(0);
    expect(Math.abs(bounce(0.45))).toBeGreaterThan(0.05);
  });
});

describe('cushions and pockets', () => {
  it('rebounds with a realistic loss of speed', () => {
    const w = table([0, -0.4, 0]);
    w.strike({ x: 0, z: 1 }, 2, 0, 0);
    while (!w.events.some((e) => e.type === 'cushion')) w.step(1 / 240);
    const before = w.balls[0].vz;
    w.step(1 / 240);
    const ratio = -w.balls[0].vz / before;
    expect(ratio).toBeGreaterThan(0.7);
    expect(ratio).toBeLessThan(0.9);
  });

  it.each([0.6, 1.5, 4, 8])('pockets straight shots into all six pockets at %s m/s', (speed) => {
    for (const p of POCKETS) {
      const w = table([0, p.mouth.x - p.dir.x * 0.4, p.mouth.z - p.dir.z * 0.4]);
      w.strike(p.dir, speed, 0, 0);
      w.advance(30);
      const potted = w.events.find((e) => e.type === 'pocket');
      expect(potted, `pocket ${p.index}`).toBeTruthy();
      expect(potted && 'pocket' in potted && potted.pocket).toBe(p.index);
    }
  });

  it('rejects balls that hit the pocket jaws', () => {
    const w = table([0, 0.7, HALF_WIDTH - BALL_RADIUS - 0.03]);
    w.strike({ x: 1, z: 0.35 }, 5, 0, 0);
    w.advance(30);
    expect(w.moving).toBe(false);
  });

  it('never leaks a ball off the table on random hard shots', () => {
    for (let n = 0; n < 25; n++) {
      const w = new PhysicsWorld();
      w.restore(createRack('9ball'));
      const a = Math.random() * Math.PI * 2;
      w.placeBall(0, -0.9 + Math.random() * 0.8, Math.random() - 0.5);
      w.strike({ x: Math.cos(a), z: Math.sin(a) }, 8.2, Math.random() - 0.5, Math.random() - 0.5);
      w.advance(60);
      expect(w.moving).toBe(false);
      for (const b of w.balls) {
        if (!w.isOnTable(b.id)) continue;
        expect(Math.abs(b.x)).toBeLessThan(HALF_LENGTH + 0.06);
        expect(Math.abs(b.z)).toBeLessThan(HALF_WIDTH + 0.06);
      }
      w.dispose();
    }
  }, 60000);

  it('simulates much faster than real time', () => {
    const w = new PhysicsWorld();
    w.restore(createRack('8ball'));
    w.strike({ x: 1, z: 0.01 }, 8, 0, 0);
    const t0 = performance.now();
    let sim = 0;
    let steps = 0;
    while (w.moving) {
      sim += w.step(1 / 240);
      steps++;
    }
    const ms = performance.now() - t0;
    console.log(`break: ${sim.toFixed(1)}s simulated in ${ms.toFixed(0)}ms, ${steps} steps, potted ${w.events.filter((e) => e.type === 'pocket').length}, collisions ${w.events.filter((e) => e.type === 'ball').length}`);
    expect(ms / 1000).toBeLessThan(sim / 4);
  });
});

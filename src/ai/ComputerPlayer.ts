import {
  BALL_DIAMETER,
  BALL_RADIUS,
  FOOT_SPOT_X,
  HALF_LENGTH,
  HALF_WIDTH,
  HEAD_STRING_X,
  MAX_SHOT_SPEED,
  MIN_SHOT_SPEED,
  PHYSICS,
} from '../core/constants';
import { POCKETS, type Vec2 } from '../core/tableGeometry';
import { PhysicsWorld, type BallSnapshot } from '../physics/PhysicsWorld';
import {
  groupOf,
  isOnEight,
  legalTargets,
  reportShot,
  resolveShot,
  type BallInHand,
  type RuleState,
} from '../rules';
import { findEscapes, findPots, potChance, potLine, type Candidate } from './shotFinder';

export type Difficulty = 'easy' | 'medium' | 'hard';

export interface PlannedShot {
  dir: Vec2;
  speed: number;
  side: number;
  top: number;
  calledPocket: number | null;
}

interface Skill {
  /** Standard deviation of the aiming error (radians) and relative speed error. */
  aim: number;
  speed: number;
  /** Maximum number of simulated shots and thinking time. */
  simulations: number;
  thinkMs: number;
  /** Tip positions (follow/draw) the player knows how to use. */
  tips: number[];
  /** Weight given to leaving a good next shot. */
  position: number;
  combos: boolean;
}

const deg = Math.PI / 180;
export const SKILLS: Record<Difficulty, Skill> = {
  easy: { aim: 1.5 * deg, speed: 0.15, simulations: 3, thinkMs: 500, tips: [0], position: 0, combos: false },
  medium: { aim: 0.5 * deg, speed: 0.07, simulations: 14, thinkMs: 1200, tips: [0, 0.3], position: 0.35, combos: false },
  hard: { aim: 0.07 * deg, speed: 0.02, simulations: 48, thinkMs: 2400, tips: [0, 0.35, -0.35], position: 0.8, combos: true },
};

const gauss = () => {
  const u = 1 - Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
};
const rotate = (d: Vec2, a: number): Vec2 => ({
  x: d.x * Math.cos(a) - d.z * Math.sin(a),
  z: d.x * Math.sin(a) + d.z * Math.cos(a),
});
const nextTask = () => new Promise<void>((r) => setTimeout(r, 0));

/**
 * Computer opponent. It finds candidate shots geometrically, plays the most
 * promising ones out in its own copy of the physics world, scores the results
 * with the real rules and finally executes the best one with a human error.
 */
export class ComputerPlayer {
  private readonly sim = new PhysicsWorld();
  private readonly skill: Skill;
  private sliceStart = 0;
  private cancelled = false;

  get cancelledFlag(): boolean {
    return this.cancelled;
  }

  constructor(readonly difficulty: Difficulty) {
    this.skill = SKILLS[difficulty];
  }

  dispose(): void {
    this.cancelled = true;
  }

  /** Decides whether to take the table after an opponent's push-out. */
  acceptsPushOut(layout: readonly BallSnapshot[], state: RuleState): boolean {
    const best = findPots(layout, legalTargets(state, balls(layout)))[0];
    return !!best && potChance(best, Math.max(this.skill.aim, 0.3 * deg)) > 0.4;
  }

  async plan(layout: readonly BallSnapshot[], state: RuleState): Promise<PlannedShot> {
    this.sliceStart = performance.now();
    const shot =
      state.phase === 'break' ? this.planBreak(layout, state) : await this.planPot(layout, state);
    return this.withError(shot, state.phase === 'break');
  }

  /** Chooses where to put the cue ball when the player has ball in hand. */
  placeCueBall(layout: readonly BallSnapshot[], state: RuleState, zone: BallInHand): Vec2 {
    if (state.phase === 'break') {
      const z = (Math.random() < 0.5 ? -1 : 1) * (0.12 + Math.random() * 0.2);
      return { x: HEAD_STRING_X - 0.02, z };
    }
    const maxX = zone === 'kitchen' ? HEAD_STRING_X : HALF_LENGTH;
    const targets = legalTargets(state, balls(layout));
    const sigma = Math.max(this.skill.aim, 0.25 * deg);
    let best: { p: Vec2; score: number } | null = null;
    const consider = (p: Vec2) => {
      if (p.x > maxX || Math.abs(p.x) > HALF_LENGTH - 0.05 || Math.abs(p.z) > HALF_WIDTH - 0.05) return;
      if (!isFree(layout, p)) return;
      const pot = findPots(layout, targets, [], p)[0];
      const score = pot ? potChance(pot, sigma) + Math.random() * (this.skill.position ? 0.02 : 0.5) : 0;
      if (!best || score > best.score) best = { p, score };
    };
    for (const target of targets) {
      for (const pocket of POCKETS) {
        const line = potLine(layout, target, pocket, [0]);
        if (!line) continue;
        for (const d of [0.18, 0.3, 0.45]) {
          for (const a of [-0.45, -0.2, 0, 0.2, 0.45]) {
            const back = rotate(line.dir, a);
            consider({ x: line.ghost.x - back.x * d, z: line.ghost.z - back.z * d });
          }
        }
      }
    }
    for (let i = 0; i < 40; i++) {
      consider({
        x: -HALF_LENGTH + Math.random() * (maxX + HALF_LENGTH),
        z: (Math.random() * 2 - 1) * HALF_WIDTH,
      });
    }
    return (best as { p: Vec2 } | null)?.p ?? { x: HEAD_STRING_X, z: 0 };
  }

  // ------------------------------------------------------------- planning

  private planBreak(layout: readonly BallSnapshot[], state: RuleState): PlannedShot {
    const cue = layout[0];
    const apex =
      state.discipline === '9ball'
        ? layout[1]
        : balls(layout).map((b) => layout[b]).reduce((a, b) => (b.x < a.x ? b : a));
    const d = { x: (apex?.x ?? FOOT_SPOT_X) - cue.x, z: (apex?.z ?? 0) - cue.z };
    const l = Math.hypot(d.x, d.z);
    return {
      dir: { x: d.x / l, z: d.z / l },
      speed: MAX_SHOT_SPEED * (this.difficulty === 'easy' ? 0.75 : 0.96),
      side: 0,
      top: 0.05,
      calledPocket: null,
    };
  }

  private async planPot(layout: readonly BallSnapshot[], state: RuleState): Promise<PlannedShot> {
    const { skill } = this;
    const onTable = balls(layout);
    const targets = legalTargets(state, onTable);
    const combos = skill.combos
      ? onTable.filter((b) => state.discipline === '9ball' || (b !== 8 && targets.includes(b)))
      : [];
    const pots = findPots(layout, targets, combos);
    const deadline = performance.now() + skill.thinkMs;

    let best: { shot: PlannedShot; value: number } | null = null;
    let budget = skill.simulations;
    const trial = async (c: Candidate, shot: PlannedShot, chance: number) => {
      budget--;
      const value = await this.evaluate(layout, state, shot, chance, c);
      if (!best || value > best.value) best = { shot, value };
    };

    // An easy opponent often overlooks the simplest shot.
    const list = this.difficulty === 'easy' ? pots.slice(0, 3).sort(() => Math.random() - 0.5) : pots;
    for (const pass of [1, 1.45, 2.1]) {
      for (const c of list.slice(0, this.difficulty === 'hard' ? 7 : 5)) {
        for (const top of skill.tips) {
          if (budget <= 0 || performance.now() > deadline || this.cancelled) break;
          await trial(c, this.shotFor(c, state, onTable, pass, top), potChance(c, Math.max(skill.aim, 0.1 * deg)));
        }
      }
    }
    const good = best as { shot: PlannedShot; value: number } | null;
    if (good && good.value > 0) return good.shot;

    // Nothing worth pocketing: look for a legal contact that leaves the least.
    budget = Math.max(6, Math.round(skill.simulations * 0.8));
    const until = performance.now() + skill.thinkMs;
    const escapes = findEscapes(layout, targets).sort(() => Math.random() - 0.5);
    for (const c of escapes) {
      if (budget <= 0 || performance.now() > until || this.cancelled) break;
      const speed = 1.1 + Math.random() * 1.6;
      await trial(c, { dir: c.dir, speed, side: 0, top: 0, calledPocket: this.eightPocket(state, onTable, c) }, 1);
      const b = best as { value: number } | null;
      if (this.difficulty !== 'hard' && b && b.value > -30) break;
    }
    const b = best as { shot: PlannedShot; value: number } | null;
    if (b && (b.value > -90 || pots.length || escapes.length)) return b.shot;

    // Fully snookered: search all directions for anything legal.
    budget = 30;
    const start = Math.random() * Math.PI * 2;
    const limit = performance.now() + 1500;
    for (let i = 0; i < 30 && performance.now() < limit && !this.cancelled; i++) {
      const a = start + (i * Math.PI * 2 * 7) / 30;
      const c: Candidate = {
        dir: { x: Math.cos(a), z: Math.sin(a) },
        target: targets[0] ?? 1,
        potted: targets[0] ?? 1,
        pocket: null,
        cut: 0,
        cueDistance: 1,
        objectDistance: 1,
        tolerance: 0,
      };
      await trial(c, { dir: c.dir, speed: 3, side: 0, top: 0, calledPocket: this.eightPocket(state, onTable, c) }, 1);
      if ((best as { value: number } | null)!.value > -60) break;
    }
    return (best as { shot: PlannedShot } | null)!.shot;
  }

  private eightPocket(state: RuleState, onTable: number[], c: Candidate): number | null {
    if (state.discipline !== '8ball' || !isOnEight(state, onTable)) return null;
    return c.pocket ?? 0;
  }

  /** Speed needed to carry the object ball to the pocket with some pace left. */
  private shotFor(c: Candidate, state: RuleState, onTable: number[], pace: number, top: number): PlannedShot {
    const decel = 0.3;
    const objectSpeed = Math.sqrt(0.7 * 0.7 + 2 * decel * c.objectDistance) * 1.35;
    const cueSpeed = objectSpeed / Math.max(0.2, Math.cos(c.cut));
    const speed = Math.sqrt(cueSpeed * cueSpeed + 2 * decel * c.cueDistance) * 1.15 * pace;
    return {
      dir: c.dir,
      speed: Math.min(MAX_SHOT_SPEED * 0.9, Math.max(MIN_SHOT_SPEED, speed)),
      side: 0,
      top,
      calledPocket: this.eightPocket(state, onTable, c),
    };
  }

  /** Plays the shot in the simulation and scores the resulting position. */
  private async evaluate(
    layout: readonly BallSnapshot[],
    state: RuleState,
    shot: PlannedShot,
    chance: number,
    candidate: Candidate,
  ): Promise<number> {
    const { sim } = this;
    sim.restore(layout);
    sim.strike(shot.dir, shot.speed, shot.side, shot.top);
    for (let t = 0; t < 25 && sim.moving; t += 0.1) {
      // Same tick length as the live game, so the outcome is reproduced exactly.
      for (let i = 0; i < 24; i++) sim.advance(PHYSICS.maxStep);
      if (performance.now() - this.sliceStart > 7) {
        await nextTask();
        this.sliceStart = performance.now();
        if (this.cancelled) return -1e6;
      }
    }
    const report = reportShot(sim.events);
    const before = balls(layout);
    const outcome = resolveShot(state, report, { calledPocket: shot.calledPocket, pushOut: false }, before);
    if (outcome.winner !== null) return outcome.winner === state.turn ? 1000 * chance : -1000;
    if (outcome.foul) return -100;

    const after = sim.snapshot();
    const targets = legalTargets(outcome.state, balls(after));
    const next = findPots(after, targets)[0];
    const nextChance = next ? potChance(next, 0.35 * deg) : 0;
    if (outcome.continues) {
      const meant = report.potted.some((p) => p.ball === candidate.potted && p.pocket === candidate.pocket);
      const own = state.groups[state.turn];
      const gift = own ? report.potted.filter((p) => groupOf(p.ball) !== own).length : 0;
      return (meant ? 100 : 45) * (0.25 + 0.75 * chance) + 60 * this.skill.position * nextChance - gift * 15;
    }
    return -15 - 40 * nextChance;
  }

  private withError(shot: PlannedShot, isBreak: boolean): PlannedShot {
    const k = isBreak ? 0.4 : 1;
    return {
      ...shot,
      dir: rotate(shot.dir, gauss() * this.skill.aim * k),
      speed: Math.min(MAX_SHOT_SPEED, Math.max(MIN_SHOT_SPEED, shot.speed * (1 + gauss() * this.skill.speed * k))),
    };
  }
}

/** Numbers of the object balls on the table. */
function balls(layout: readonly BallSnapshot[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < layout.length; i++) if (layout[i].onTable) out.push(i);
  return out;
}

function isFree(layout: readonly BallSnapshot[], p: Vec2): boolean {
  return (
    layout.every((b, i) => i === 0 || !b.onTable || Math.hypot(b.x - p.x, b.z - p.z) > BALL_DIAMETER + 0.004) &&
    POCKETS.every((k) => Math.hypot(k.x - p.x, k.z - p.z) > k.radius + BALL_RADIUS)
  );
}

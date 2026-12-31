import type { PhysicsEvent } from '../physics/PhysicsWorld';
import type { Discipline } from './racks';

export type { Discipline } from './racks';
export type Player = 0 | 1;
export type Group = 'solids' | 'stripes';
export type BallInHand = 'none' | 'anywhere' | 'kitchen';

/** Plain-data match state, so the AI can evaluate hypothetical shots with the real rules. */
export interface RuleState {
  discipline: Discipline;
  practice: boolean;
  turn: Player;
  phase: 'break' | 'afterBreak' | 'play';
  /** 8-ball only. */
  groups: [Group | null, Group | null];
  /** Consecutive fouls (9-ball three-foul rule). */
  fouls: [number, number];
}

export interface ShotInput {
  /** Pocket nominated for the 8-ball, if any. */
  calledPocket: number | null;
  pushOut: boolean;
}

export interface ShotReport {
  firstHit: number | null;
  potted: { ball: number; pocket: number }[];
  scratch: boolean;
  /** Any ball reached a cushion after the first ball contact. */
  railAfterContact: boolean;
  /** Number of different object balls that reached a cushion. */
  railedBalls: number;
}

export interface ShotOutcome {
  state: RuleState;
  foul: string | null;
  /** Same player shoots again. */
  continues: boolean;
  ballInHand: BallInHand;
  respot: number[];
  winner: Player | null;
  /** Text for the on-screen banner. */
  message: string;
  detail: string;
  /** The incoming player may hand the shot back (9-ball push-out). */
  offerPass: boolean;
  /** Practice mode: every object ball has been pocketed. */
  cleared: boolean;
}

export function newRuleState(discipline: Discipline, practice: boolean, breaker: Player): RuleState {
  return {
    discipline,
    practice,
    turn: breaker,
    phase: 'break',
    groups: [null, null],
    fouls: [0, 0],
  };
}

/** Condenses the raw physics events of a shot into what the rules care about. */
export function reportShot(events: readonly PhysicsEvent[]): ShotReport {
  const report: ShotReport = {
    firstHit: null,
    potted: [],
    scratch: false,
    railAfterContact: false,
    railedBalls: 0,
  };
  const railed = new Set<number>();
  for (const e of events) {
    if (e.type === 'ball') {
      if (report.firstHit === null && (e.a === 0 || e.b === 0)) report.firstHit = e.a === 0 ? e.b : e.a;
    } else if (e.type === 'cushion') {
      if (report.firstHit !== null) report.railAfterContact = true;
      if (e.ball !== 0) railed.add(e.ball);
    } else if (e.type === 'pocket') {
      if (e.ball === 0) report.scratch = true;
      else report.potted.push({ ball: e.ball, pocket: e.pocket });
    }
  }
  report.railedBalls = railed.size;
  return report;
}

export const other = (p: Player): Player => (p === 0 ? 1 : 0);
export const groupOf = (ball: number): Group | null =>
  ball >= 1 && ball <= 7 ? 'solids' : ball >= 9 ? 'stripes' : null;

export function emptyOutcome(state: RuleState): ShotOutcome {
  return {
    state: { ...state, groups: [...state.groups], fouls: [...state.fouls] },
    foul: null,
    continues: false,
    ballInHand: 'none',
    respot: [],
    winner: null,
    message: '',
    detail: '',
    offerPass: false,
    cleared: false,
  };
}

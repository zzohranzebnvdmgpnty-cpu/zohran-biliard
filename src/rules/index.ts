import { eightBallTargets, resolveEightBall } from './eightBall';
import { nineBallTargets, resolveNineBall } from './nineBall';
import {
  emptyOutcome,
  type RuleState,
  type ShotInput,
  type ShotOutcome,
  type ShotReport,
} from './types';

export * from './types';
export { isOnEight } from './eightBall';
export { createRack } from './racks';

/** Balls the shooter may legally strike first. */
export function legalTargets(state: RuleState, onTable: readonly number[]): number[] {
  if (state.practice) return [...onTable];
  return state.discipline === '8ball' ? eightBallTargets(state, onTable) : nineBallTargets(onTable);
}

/** Applies the rules to a finished shot. `before` lists the object balls that were on the table. */
export function resolveShot(
  state: RuleState,
  shot: ShotReport,
  input: ShotInput,
  before: readonly number[],
): ShotOutcome {
  if (state.practice) return resolvePractice(state, shot, before);
  return state.discipline === '8ball'
    ? resolveEightBall(state, shot, input, before)
    : resolveNineBall(state, shot, input, before);
}

/** Practice: shoot anything, the only consequence is re-placing a pocketed cue ball. */
function resolvePractice(state: RuleState, shot: ShotReport, before: readonly number[]): ShotOutcome {
  const out = emptyOutcome(state);
  out.state.phase = 'play';
  out.continues = true;
  out.cleared = before.length > 0 && shot.potted.length === before.length;
  if (shot.scratch) {
    out.ballInHand = 'anywhere';
    out.message = 'Scratch';
    out.detail = 'Place the cue ball anywhere';
  }
  return out;
}

import {
  emptyOutcome,
  groupOf,
  other,
  type RuleState,
  type ShotInput,
  type ShotOutcome,
  type ShotReport,
} from './types';

/** Balls the shooter may legally strike first. `onTable` lists object balls. */
export function eightBallTargets(state: RuleState, onTable: readonly number[]): number[] {
  if (state.phase === 'break') return [...onTable];
  const group = state.groups[state.turn];
  if (!group) return onTable.filter((b) => b !== 8);
  const own = onTable.filter((b) => groupOf(b) === group);
  return own.length ? own : onTable.filter((b) => b === 8);
}

/** The 8-ball is the shooter's current target, so a pocket has to be called. */
export function isOnEight(state: RuleState, onTable: readonly number[]): boolean {
  const t = eightBallTargets(state, onTable);
  return state.phase !== 'break' && t.length === 1 && t[0] === 8;
}

/** @param before object balls on the table before the shot. */
export function resolveEightBall(
  state: RuleState,
  shot: ShotReport,
  input: ShotInput,
  before: readonly number[],
): ShotOutcome {
  const out = emptyOutcome(state);
  const me = state.turn;
  const foe = other(me);
  const potted = shot.potted.map((p) => p.ball);
  const eight = shot.potted.find((p) => p.ball === 8);

  if (state.phase === 'break') {
    out.state.phase = 'play';
    if (eight) out.respot.push(8);
    const others = potted.filter((b) => b !== 8);
    if (shot.scratch) {
      out.foul = 'Cue ball pocketed on the break';
    } else if (shot.firstHit === null) {
      out.foul = 'The rack was not hit';
    } else if (potted.length === 0 && shot.railedBalls < 4) {
      out.foul = 'Illegal break: four balls must reach a cushion';
    }
    if (out.foul) {
      out.state.turn = foe;
      out.ballInHand = 'kitchen';
      out.message = 'Foul';
      out.detail = out.foul;
      return out;
    }
    out.continues = potted.length > 0;
    if (!out.continues) out.state.turn = foe;
    out.message = others.length || eight ? 'Nice break' : 'Table is open';
    out.detail = eight ? 'The 8-ball is re-spotted' : 'The table is open: pocket any solid or stripe';
    return out;
  }

  const targets = eightBallTargets(state, before);
  const onEight = isOnEight(state, before);

  if (shot.scratch) out.foul = 'Cue ball pocketed';
  else if (shot.firstHit === null) out.foul = 'No ball was hit';
  else if (!targets.includes(shot.firstHit))
    out.foul = shot.firstHit === 8 ? 'The 8-ball was hit first' : 'Wrong ball hit first';
  else if (!shot.railAfterContact && potted.length === 0) out.foul = 'No ball reached a cushion';

  if (eight) {
    const legal = onEight && !out.foul && eight.pocket === input.calledPocket;
    out.winner = legal ? me : foe;
    out.message = legal ? '8-ball pocketed' : 'Game over';
    out.detail = legal
      ? 'A clean finish on the 8-ball'
      : !onEight
        ? 'The 8-ball was pocketed too early'
        : out.foul
          ? `Foul on the 8-ball: ${out.foul.toLowerCase()}`
          : 'The 8-ball went into the wrong pocket';
    return out;
  }

  if (out.foul) {
    out.state.turn = foe;
    out.ballInHand = 'anywhere';
    out.message = 'Foul';
    out.detail = out.foul;
    return out;
  }

  let group = state.groups[me];
  if (!group && potted.length) {
    group = groupOf(potted[0])!;
    out.state.groups[me] = group;
    out.state.groups[foe] = group === 'solids' ? 'stripes' : 'solids';
    out.message = group === 'solids' ? 'Solids' : 'Stripes';
    out.detail = group === 'solids' ? 'Pocket balls 1 to 7, then the 8' : 'Pocket balls 9 to 15, then the 8';
  }
  out.continues = potted.some((b) => groupOf(b) === group);
  if (!out.continues) out.state.turn = foe;
  return out;
}

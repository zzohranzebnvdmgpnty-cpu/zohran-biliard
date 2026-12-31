import {
  emptyOutcome,
  other,
  type RuleState,
  type ShotInput,
  type ShotOutcome,
  type ShotReport,
} from './types';

/** In 9-ball the lowest numbered ball must always be struck first. */
export function nineBallTargets(onTable: readonly number[]): number[] {
  return onTable.length ? [Math.min(...onTable)] : [];
}

export function resolveNineBall(
  state: RuleState,
  shot: ShotReport,
  input: ShotInput,
  before: readonly number[],
): ShotOutcome {
  const out = emptyOutcome(state);
  const me = state.turn;
  const foe = other(me);
  const isBreak = state.phase === 'break';
  const pushOut = input.pushOut && state.phase === 'afterBreak';
  const potted = shot.potted.map((p) => p.ball);
  const nine = potted.includes(9);
  const lowest = Math.min(...before);

  if (shot.scratch) out.foul = 'Cue ball pocketed';
  else if (!pushOut) {
    if (shot.firstHit === null) out.foul = 'No ball was hit';
    else if (shot.firstHit !== lowest) out.foul = `The ${lowest}-ball had to be hit first`;
    else if (isBreak && potted.length === 0 && shot.railedBalls < 4)
      out.foul = 'Illegal break: four balls must reach a cushion';
    else if (!isBreak && !shot.railAfterContact && potted.length === 0)
      out.foul = 'No ball reached a cushion';
  }

  // The push-out option only exists on the shot right after a legal break.
  out.state.phase = isBreak && !out.foul ? 'afterBreak' : 'play';

  if (out.foul) {
    out.state.fouls[me]++;
    if (out.state.fouls[me] >= 3) {
      out.winner = foe;
      out.message = 'Three fouls';
      out.detail = 'Three consecutive fouls lose the rack';
      return out;
    }
    if (nine) out.respot.push(9);
    out.state.turn = foe;
    out.ballInHand = 'anywhere';
    out.message = out.state.fouls[me] === 2 ? 'Foul (2 in a row)' : 'Foul';
    out.detail =
      out.state.fouls[me] === 2 ? `${out.foul}. One more consecutive foul loses the rack` : out.foul;
    return out;
  }

  if (pushOut) {
    if (nine) out.respot.push(9);
    out.state.turn = foe;
    out.offerPass = true;
    out.message = 'Push out';
    out.detail = 'The incoming player may shoot or pass';
    return out;
  }

  out.state.fouls[me] = 0;
  if (nine) {
    out.winner = me;
    out.message = isBreak ? 'Golden break' : '9-ball pocketed';
    out.detail = isBreak ? 'The 9-ball dropped on the break' : 'A legal 9-ball wins the rack';
    return out;
  }
  out.continues = potted.length > 0;
  if (!out.continues) out.state.turn = foe;
  if (isBreak) {
    out.message = out.continues ? 'Nice break' : 'Legal break';
    out.detail = 'Push out is available on this shot';
  }
  return out;
}

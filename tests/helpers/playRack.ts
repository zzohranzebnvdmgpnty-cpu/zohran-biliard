import { expect } from 'vitest';
import { ComputerPlayer, type Difficulty } from '../../src/ai/ComputerPlayer';
import { PhysicsWorld } from '../../src/physics/PhysicsWorld';
import { createRack, newRuleState, reportShot, resolveShot, type Discipline } from '../../src/rules';

/** Plays one full computer-vs-computer rack using the game's own rules. */
export async function playRack(discipline: Discipline, players: [Difficulty, Difficulty]) {
  const world = new PhysicsWorld();
  const cpu = players.map((d) => new ComputerPlayer(d));
  let state = newRuleState(discipline, false, 0);
  world.restore(createRack(discipline));
  const stats = [0, 1].map(() => ({ shots: 0, pots: 0, fouls: 0 }));
  let inHand: 'none' | 'anywhere' | 'kitchen' = 'kitchen';
  for (let n = 0; n < 250; n++) {
    const me = state.turn;
    if (inHand !== 'none') {
      world.removeBall(0);
      const p = cpu[me].placeCueBall(world.snapshot(), state, inHand);
      world.placeBall(0, p.x, p.z);
    }
    const before = world.balls.filter((b) => b.id && world.isOnTable(b.id)).map((b) => b.id);
    const shot = await cpu[me].plan(world.snapshot(), state);
    const wasBreak = state.phase === 'break';
    world.events.length = 0;
    world.strike(shot.dir, shot.speed, shot.side, shot.top);
    world.advance(60);
    const out = resolveShot(state, reportShot(world.events), { calledPocket: shot.calledPocket, pushOut: false }, before);
    if (!wasBreak) {
      stats[me].shots++;
      if (out.continues || out.winner === me) stats[me].pots++;
      if (out.foul) stats[me].fouls++;
    }
    if (out.winner !== null) return { winner: out.winner, turns: n + 1, stats };
    out.respot.forEach((b) => world.placeBall(b, 0.635, 0));
    state = out.state;
    inHand = out.ballInHand;
  }
  return { winner: null, turns: 250, stats };
}

/** Plays racks of both games and returns the share of shots that pocketed a ball. */
export async function potRate(d: Difficulty): Promise<number> {
  let shots = 0;
  let pots = 0;
  for (const game of ['8ball', '9ball'] as const) {
    const r = await playRack(game, [d, d]);
    expect(r.winner).not.toBeNull();
    for (const p of r.stats) (shots += p.shots), (pots += p.pots);
  }
  console.log(`${d}: ${pots}/${shots} shots pocketed`);
  return pots / shots;
}

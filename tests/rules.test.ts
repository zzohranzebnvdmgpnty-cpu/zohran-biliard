import { describe, expect, it } from 'vitest';
import {
  createRack,
  isOnEight,
  legalTargets,
  newRuleState,
  resolveShot,
  type RuleState,
  type ShotReport,
} from '../src/rules';
import { rackOrder } from '../src/rules/racks';

const all = Array.from({ length: 15 }, (_, i) => i + 1);
const shot = (o: Partial<ShotReport> & { pots?: [number, number][] }): ShotReport => ({
  firstHit: 1,
  scratch: false,
  railAfterContact: true,
  railedBalls: 6,
  ...o,
  potted: (o.pots ?? []).map(([ball, pocket]) => ({ ball, pocket })),
});
const none = { calledPocket: null, pushOut: false };
const eight = (o: Partial<RuleState> = {}): RuleState => ({ ...newRuleState('8ball', false, 0), phase: 'play', ...o });
const nine = (o: Partial<RuleState> = {}): RuleState => ({ ...newRuleState('9ball', false, 0), phase: 'play', ...o });

describe('racks', () => {
  it('8-ball: 8 in the centre, mixed back corners, 15 balls', () => {
    for (let i = 0; i < 50; i++) {
      const r = rackOrder('8ball');
      expect(r[2][1]).toBe(8);
      expect(r[4][0] > 8).not.toBe(r[4][4] > 8);
      expect(r.flat().sort((a, b) => a - b)).toEqual(all);
    }
  });
  it('9-ball: 1 on the apex, 9 in the middle, 9 balls', () => {
    const r = rackOrder('9ball');
    expect(r[0]).toEqual([1]);
    expect(r[2][1]).toBe(9);
    expect(createRack('9ball').filter((b) => b.onTable)).toHaveLength(10);
  });
});

describe('8-ball', () => {
  it('break: pot keeps the turn, table stays open', () => {
    const o = resolveShot(newRuleState('8ball', false, 0), shot({ pots: [[3, 0]] }), none, all);
    expect(o).toMatchObject({ continues: true, foul: null, state: { turn: 0, groups: [null, null] } });
  });
  it('break: 8-ball is re-spotted, scratch gives ball in hand in the kitchen', () => {
    const o = resolveShot(newRuleState('8ball', false, 0), shot({ pots: [[8, 0]], scratch: true }), none, all);
    expect(o).toMatchObject({ respot: [8], winner: null, ballInHand: 'kitchen', state: { turn: 1 } });
  });
  it('break: fewer than four cushions is illegal', () => {
    expect(resolveShot(newRuleState('8ball', false, 0), shot({ railedBalls: 3 }), none, all).foul).toBeTruthy();
  });
  it('assigns groups on the first legal pot', () => {
    const o = resolveShot(eight(), shot({ firstHit: 10, pots: [[10, 1]] }), none, all);
    expect(o.state.groups).toEqual(['stripes', 'solids']);
    expect(o.continues).toBe(true);
  });
  it('does not assign groups on a foul', () => {
    const o = resolveShot(eight(), shot({ firstHit: 10, pots: [[10, 1]], scratch: true }), none, all);
    expect(o.state.groups).toEqual([null, null]);
    expect(o.ballInHand).toBe('anywhere');
  });
  it.each([
    ['no contact', { firstHit: null }],
    ['wrong group', { firstHit: 12 }],
    ['8 first', { firstHit: 8 }],
    ['no rail', { railAfterContact: false }],
    ['scratch', { scratch: true }],
  ])('foul: %s', (_n, o) => {
    const r = resolveShot(eight({ groups: ['solids', 'stripes'] }), shot(o), none, all);
    expect(r.foul).toBeTruthy();
    expect(r.state.turn).toBe(1);
    expect(r.ballInHand).toBe('anywhere');
  });
  it('potting only the opponent’s ball ends the turn', () => {
    const r = resolveShot(eight({ groups: ['solids', 'stripes'] }), shot({ pots: [[12, 0]] }), none, all);
    expect(r).toMatchObject({ foul: null, continues: false, state: { turn: 1 } });
  });
  describe('finishing', () => {
    const s = eight({ groups: ['solids', 'stripes'] });
    const left = [8, 12];
    it('targets the 8 once the group is cleared', () => {
      expect(legalTargets(s, left)).toEqual([8]);
      expect(isOnEight(s, left)).toBe(true);
      expect(isOnEight(s, [1, 8])).toBe(false);
    });
    it('wins in the called pocket', () => {
      const r = resolveShot(s, shot({ firstHit: 8, pots: [[8, 2]] }), { calledPocket: 2, pushOut: false }, left);
      expect(r.winner).toBe(0);
    });
    it('loses in another pocket, on a scratch, or too early', () => {
      const call = { calledPocket: 2, pushOut: false };
      expect(resolveShot(s, shot({ firstHit: 8, pots: [[8, 3]] }), call, left).winner).toBe(1);
      expect(resolveShot(s, shot({ firstHit: 8, pots: [[8, 2]], scratch: true }), call, left).winner).toBe(1);
      expect(resolveShot(s, shot({ firstHit: 1, pots: [[8, 2]] }), call, [1, 8]).winner).toBe(1);
    });
  });
});

describe('9-ball', () => {
  const nineBalls = all.slice(0, 9);
  it('requires the lowest ball first', () => {
    expect(legalTargets(nine(), [4, 6, 9])).toEqual([4]);
    expect(resolveShot(nine(), shot({ firstHit: 6 }), none, [4, 6, 9]).foul).toBeTruthy();
  });
  it('wins with a legal combination on the 9, also on the break', () => {
    expect(resolveShot(nine(), shot({ firstHit: 4, pots: [[9, 0]] }), none, [4, 6, 9]).winner).toBe(0);
    expect(resolveShot(newRuleState('9ball', false, 1), shot({ pots: [[9, 0]] }), none, nineBalls).winner).toBe(1);
  });
  it('re-spots the 9 on a foul', () => {
    const r = resolveShot(nine(), shot({ firstHit: 4, pots: [[9, 0]], scratch: true }), none, [4, 9]);
    expect(r).toMatchObject({ winner: null, respot: [9], ballInHand: 'anywhere' });
  });
  it('three consecutive fouls lose', () => {
    expect(resolveShot(nine({ fouls: [2, 0] }), shot({ firstHit: null }), none, nineBalls).winner).toBe(1);
    expect(resolveShot(nine({ fouls: [2, 0] }), shot({}), none, nineBalls).state.fouls[0]).toBe(0);
  });
  it('push-out is only available right after the break', () => {
    const push = { calledPocket: null, pushOut: true };
    const miss = shot({ firstHit: null, railAfterContact: false });
    expect(resolveShot(nine({ phase: 'afterBreak' }), miss, push, nineBalls)).toMatchObject({ foul: null, offerPass: true });
    expect(resolveShot(nine(), miss, push, nineBalls).foul).toBeTruthy();
  });
});

describe('practice', () => {
  it('never changes turn and reports a cleared table', () => {
    const s = newRuleState('8ball', true, 0);
    expect(resolveShot(s, shot({ scratch: true }), none, all)).toMatchObject({ continues: true, ballInHand: 'anywhere' });
    expect(resolveShot(s, shot({ pots: [[1, 0]] }), none, [1]).cleared).toBe(true);
  });
});

import { BALL_DIAMETER, FOOT_SPOT_X, HEAD_STRING_X } from '../core/constants';
import type { BallSnapshot } from '../physics/PhysicsWorld';

export type Discipline = '8ball' | '9ball';

function shuffle<T>(items: T[], random: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const k = Math.floor(random() * (i + 1));
    [items[i], items[k]] = [items[k], items[i]];
  }
  return items;
}

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Rows of ball numbers, apex first, following WPA racking rules. */
export function rackOrder(discipline: Discipline, random: () => number = Math.random): number[][] {
  if (discipline === '9ball') {
    // Diamond: 1 on the apex, 9 in the middle, others random.
    const rest = shuffle(range(2, 8), random);
    return [[1], [rest[0], rest[1]], [rest[2], 9, rest[3]], [rest[4], rest[5]], [rest[6]]];
  }
  // Triangle: 8 in the middle of the third row, one solid and one stripe in the back corners.
  const solids = shuffle(range(1, 7), random);
  const stripes = shuffle(range(9, 15), random);
  const corners = shuffle([solids.pop()!, stripes.pop()!], random);
  const rest = shuffle([...solids, ...stripes], random);
  const take = () => rest.pop()!;
  return [
    [take()],
    [take(), take()],
    [take(), 8, take()],
    [take(), take(), take(), take()],
    [corners[0], take(), take(), take(), corners[1]],
  ];
}

/** Ball layout for a new rack with the cue ball on the head string. */
export function createRack(discipline: Discipline, random: () => number = Math.random): BallSnapshot[] {
  const layout: BallSnapshot[] = Array.from({ length: 16 }, () => ({ x: 0, z: 0, onTable: false }));
  layout[0] = { x: HEAD_STRING_X, z: 0, onTable: true };
  // Real racks are never perfectly frozen; leave a few hundredths of a millimetre.
  const pitch = BALL_DIAMETER + 0.00004;
  const rowStep = pitch * Math.sin(Math.PI / 3);
  rackOrder(discipline, random).forEach((row, r) => {
    row.forEach((id, i) => {
      const jitter = () => (random() - 0.5) * 0.00002;
      layout[id] = {
        x: FOOT_SPOT_X + r * rowStep + jitter(),
        z: (i - (row.length - 1) / 2) * pitch + jitter(),
        onTable: true,
      };
    });
  });
  return layout;
}

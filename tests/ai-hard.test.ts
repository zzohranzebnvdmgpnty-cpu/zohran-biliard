import { beforeAll, expect, it } from 'vitest';
import { initPhysics } from '../src/physics/PhysicsWorld';
import { potRate } from './helpers/playRack';

beforeAll(() => initPhysics());

it('hard computer finishes full racks of 8-ball and 9-ball', async () => {
  expect(await potRate('hard')).toBeGreaterThan(0.5);
}, 120000);

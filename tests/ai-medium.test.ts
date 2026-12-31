import { beforeAll, expect, it } from 'vitest';
import { initPhysics } from '../src/physics/PhysicsWorld';
import { potRate } from './helpers/playRack';

beforeAll(() => initPhysics());

it('medium computer finishes full racks of 8-ball and 9-ball', async () => {
  expect(await potRate('medium')).toBeGreaterThan(0.2);
}, 120000);

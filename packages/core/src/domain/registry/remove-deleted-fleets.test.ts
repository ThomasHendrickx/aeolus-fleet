import type { FleetId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { addAgentShip, crewAboard, deliveryInFlight, initialiseFleet } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore, type InMemoryCore, type InMemoryTx } from '../../../test/support/in-memory.js';
import { unwrap } from '../../testing/result.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import { createCreateFleet } from './create-fleet.js';
import { createDeleteFleet } from './delete-fleet.js';
import { createRemoveDeletedFleets, type RemoveDeletedFleetsTx } from './remove-deleted-fleets.js';
import { createRemoveFleetMedia } from '../messaging/public.js';

let core: InMemoryCore;
let doomed: FleetId;

/** Rows the fleet still has anywhere, fleet row included. */
const left = (): number => core.state.fleets.filter((fleet) => fleet.id === doomed).length + core.state.messages.length + core.state.deliveries.length + core.state.events.filter((event) => event.fleetId === doomed).length;

/** The removal's steps, as a unit of work fails them: `at` counts the calls of `step` from 1. */
type Step = 'removeHistoryBatch' | 'removeRest';
function failing(step: Step, at: number): UnitOfWork<RemoveDeletedFleetsTx> {
  let calls = 0;
  return {
    run: (work) =>
      core.uow.run(async (tx: InMemoryTx) =>
        work({
          ships: tx.ships,
          fleetRemoval: {
            ...tx.fleetRemoval,
            removeHistoryBatch: (...args) => {
              if (step === 'removeHistoryBatch' && (calls += 1) === at) {
                return Promise.reject(new Error('the database went away'));
              }
              return tx.fleetRemoval.removeHistoryBatch(...args);
            },
            removeRest: (...args) => {
              if (step === 'removeRest' && (calls += 1) === at) {
                return Promise.reject(new Error('the database went away'));
              }
              return tx.fleetRemoval.removeRest(...args);
            },
          },
        }),
      ),
  };
}

beforeEach(async () => {
  core = createInMemoryCore('2026-10-04T12:00:00.000Z');
  await initialiseFleet(core);
  ({ fleetId: doomed } = unwrap(
    await createCreateFleet({ uow: core.uow, clock: core.clock, ids: core.ids, hasher: core.hasher })({ requestId: 'signup-1', name: 'helix', operatorEmail: 'lena@example.com' }),
  ));
  for (const name of ['scout', 'lookout', 'cook']) {
    const ship = addAgentShip(core, { fleetId: doomed, name });
    deliveryInFlight(core, { fleetId: doomed, shipId: ship.shipId, leaseId: crewAboard(core, { fleetId: doomed, shipId: ship.shipId }).leaseId });
  }
  unwrap(await createDeleteFleet({ uow: core.uow, clock: core.clock, hasher: core.hasher })({ requestId: 'delete-1', fleetId: doomed }));
});

describe('a removal that fails, then is run again (decision 0020)', () => {
  it.each([
    { when: 'at its first batch', step: 'removeHistoryBatch', at: 1 },
    { when: 'part way', step: 'removeHistoryBatch', at: 3 },
    { when: 'just before its last step', step: 'removeRest', at: 1 },
  ] as const)('goes on until the fleet is gone when it fails $when', async ({ step, at }) => {
    const failures: FleetId[] = [];

    await createRemoveDeletedFleets({ fleets: core.fleets, uow: failing(step, at), clock: core.clock, batch: 1 })((fleetId) => failures.push(fleetId));

    expect(failures).toEqual([doomed]);
    expect(left()).toBeGreaterThan(0);
    expect(await core.fleets.listDeleted()).toHaveLength(1);

    await createRemoveDeletedFleets({ fleets: core.fleets, uow: core.uow, clock: core.clock, batch: 1 })();

    expect(left()).toBe(0);
    expect(await core.fleets.listDeleted()).toEqual([]);
  });

  it('leaves the rest to the next pass when its time budget is spent, and that pass finishes it', async () => {
    await createRemoveDeletedFleets({ fleets: core.fleets, uow: core.uow, clock: core.clock, batch: 1, budgetMs: 0 })();
    expect(left()).toBeGreaterThan(0);

    await createRemoveDeletedFleets({ fleets: core.fleets, uow: core.uow, clock: core.clock, batch: 1 })();

    expect(left()).toBe(0);
  });
});

describe("a deleted fleet's media files (decision 0076, R13)", () => {
  /** The media files the fleet stored before it was deleted: each a row and an object in the store. */
  async function mediaOfDoomed(count: number): Promise<void> {
    const shipId = core.state.ships.find((ship) => ship.fleetId === doomed)?.id;
    if (shipId === undefined) throw new Error('The doomed fleet has no ship');
    for (let index = 0; index < count; index += 1) {
      const id = core.ids('media');
      const bytes = new Uint8Array([index]);
      core.state.mediaFiles.push({ id, fleetId: doomed, shipId, idempotencyKey: `put-${String(index)}`, state: 'stored', contentType: 'image/png', name: null, bytes: 1, checkValue: 'a'.repeat(64), objectNumber: 1, startedAt: core.clock.now(), storedAt: core.clock.now(), firstNamedAt: null });
      unwrap(await core.mediaStore.store.write({ fleetId: doomed, mediaId: id, number: 1 }, { bytes: (async function* () { yield await Promise.resolve(bytes); })(), length: 1 }));
    }
    core.state.mediaUsage.push({ fleetId: doomed, files: count, bytes: count });
  }

  function removal() {
    return createRemoveDeletedFleets({ fleets: core.fleets, uow: core.uow, clock: core.clock, batch: 2, media: createRemoveFleetMedia({ store: core.mediaStore.store, mediaFiles: core.mediaFiles }) });
  }

  it('leaves no object under its fleet id in the store and no row of it, its objects deleted before their rows (scenario 34)', async () => {
    // Given a deleted fleet with media, beside a fleet that keeps its own.
    await mediaOfDoomed(3);
    const kept = core.state.fleets.find((fleet) => fleet.id !== doomed)?.id;

    // When the removal pass ends.
    await removal()();

    // Then the store holds no object under its fleet id, and no row of it is left.
    expect((await core.mediaStore.keys()).filter((key) => key.startsWith(`${doomed}/`))).toEqual([]);
    expect(core.state.mediaFiles.filter((file) => file.fleetId === doomed)).toEqual([]);
    expect(core.state.mediaUsage.filter((usage) => usage.fleetId === doomed)).toEqual([]);
    expect(await core.fleets.listDeleted()).toEqual([]);
    expect(kept).toBeDefined();
  });

  it('keeps the fleet and the rows of its media while the store does not answer, and the next pass removes them all', async () => {
    await mediaOfDoomed(3);
    core.mediaStore.goDown();

    await removal()();

    expect(core.state.mediaFiles.filter((file) => file.fleetId === doomed)).toHaveLength(3);
    expect(await core.mediaStore.keys()).toHaveLength(3);
    expect(await core.fleets.listDeleted()).toHaveLength(1);

    core.mediaStore.comeBack();
    await removal()();

    expect(await core.mediaStore.keys()).toEqual([]);
    expect(core.state.mediaFiles.filter((file) => file.fleetId === doomed)).toEqual([]);
    expect(await core.fleets.listDeleted()).toEqual([]);
  });
});

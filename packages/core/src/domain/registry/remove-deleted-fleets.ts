import type { FleetId } from '@aeolus-fleet/common';

import type { Clock } from '../shared/clock.js';
import { ok } from '../shared/result.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import type { FleetMediaRemoval, FleetRemoval, FleetRepository, ShipRepository } from './ports.js';

/** How many rows of one kind a batch removes at most, as the pruning pass reads (500): each batch stays one short transaction. */
export const REMOVAL_BATCH = 500;
/** How long one fleet's removal runs in a pass before it leaves the rest to the next pass. */
export const REMOVAL_BUDGET_MS = 10_000;

export interface RemoveDeletedFleetsTx {
  ships: Pick<ShipRepository, 'lockOwnership'>;
  fleetRemoval: FleetRemoval;
}

/** Removes every fleet marked deleted; `onFleetError` is told of a fleet whose removal threw, and the pass goes on with the next fleet. */
export type RemoveDeletedFleets = (onFleetError?: (fleetId: FleetId, error: unknown) => void) => Promise<void>;

/**
 * Use case: the removal pass (decision 0020), run by core in the 30 second
 * pass, never through the API. It starts from the rows a fleet marked deleted
 * still has, so whatever stopped it, a failed batch, a failed last step or a
 * restart, the next pass goes on until the fleet is gone. Each fleet's history,
 * then its other records, go in batches, each one unit of work under the
 * fleet's removal lock taken with try (a fleet another server is removing is
 * skipped). Between the two its media goes (decision 0076, R13), each batch's
 * objects in the media store before its rows; while the store does not
 * answer the fleet stays, so nothing of it is left in the store. Then one
 * unit of work removes the fleet itself. A pass whose time budget is spent
 * leaves the rest to the next pass.
 */
export function createRemoveDeletedFleets(deps: {
  fleets: Pick<FleetRepository, 'listDeleted'>;
  uow: UnitOfWork<RemoveDeletedFleetsTx>;
  clock: Clock;
  /** The fleet's media, on a server that may hold some. */
  media?: FleetMediaRemoval;
  batch?: number;
  budgetMs?: number;
}): RemoveDeletedFleets {
  const batchSize = deps.batch ?? REMOVAL_BATCH;
  const budgetMs = deps.budgetMs ?? REMOVAL_BUDGET_MS;

  /** The fleet's media, a batch at a time: false when the store did not answer or the budget is spent, and the rest waits for the next pass. */
  const removeMedia = async (fleetId: FleetId, startedAt: number): Promise<boolean> => {
    const { media } = deps;
    if (media === undefined) {
      return true;
    }
    for (;;) {
      const batch = await media(fleetId, batchSize);
      if (batch === 'storeUnavailable') {
        return false;
      }
      if (batch === 'empty') {
        return true;
      }
      if (deps.clock.now().getTime() - startedAt >= budgetMs) {
        return false;
      }
    }
  };

  const removeOne = async (fleetId: FleetId): Promise<void> => {
    const startedAt = deps.clock.now().getTime();
    for (const step of ['removeHistoryBatch', 'media', 'removeRecordsBatch'] as const) {
      if (step === 'media') {
        if (!(await removeMedia(fleetId, startedAt))) {
          return;
        }
        continue;
      }
      for (;;) {
        const result = await deps.uow.run(async (tx) => {
          if (!(await tx.fleetRemoval.tryLock(fleetId))) {
            return ok('locked' as const);
          }
          await tx.ships.lockOwnership(fleetId);
          return ok(await tx.fleetRemoval[step](fleetId, batchSize));
        });
        const batch = result.isOk ? result.value : 'locked';
        if (batch === 'locked') {
          return;
        }
        if (batch === 'empty') {
          break;
        }
        if (deps.clock.now().getTime() - startedAt >= budgetMs) {
          return;
        }
      }
    }
    await deps.uow.run(async (tx) => {
      if (await tx.fleetRemoval.tryLock(fleetId)) {
        await tx.ships.lockOwnership(fleetId);
        await tx.fleetRemoval.removeRest(fleetId);
      }
      return ok(undefined);
    });
  };

  return async (onFleetError) => {
    for (const fleet of await deps.fleets.listDeleted()) {
      try {
        await removeOne(fleet.id);
      } catch (error) {
        onFleetError?.(fleet.id, error);
      }
    }
  };
}

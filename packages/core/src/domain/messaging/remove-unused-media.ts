import type { FleetId, IdGenerator } from '@aeolus-fleet/common';

import type { Clock } from '../shared/clock.js';
import { recordEvent, type EventLog } from '../shared/events.js';
import { ok } from '../shared/result.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import { objectOf, putsInProgressCutoff, removeTogether } from './media-file.js';
import type { MediaStore } from './media-store.js';
import type { MediaFileRepository } from './ports.js';

/** How many media files one batch removes at most: each batch stays one short transaction. */
export const MEDIA_REMOVAL_BATCH = 100;

export interface RemoveUnusedMediaTx {
  mediaFiles: MediaFileRepository;
  events: EventLog;
}

/** Removes what was never used, in every fleet; `onFleetError` (the pass always gives it) is told of a fleet whose removal threw, and the pass goes on with the next fleet. */
export type RemoveUnusedMedia = (onFleetError?: (fleetId: FleetId, error: unknown) => void) => Promise<void>;

/**
 * Use case: the removal of what was never used (decision 0076; the media
 * design, R11 and R12), run by core in the 30 second pass, never through the
 * API. For every fleet, with or without a retention, a put in progress that
 * started more than an hour ago is removed with whatever the store took of
 * it: in batches, each one unit of work that holds its rows, skipping a row
 * another unit of work holds, marks them removed and writes MediaRemoved
 * counting them and their bytes. The usage does not move: it never counted a
 * put in progress. Then the objects of the fleet's media files marked
 * removed are deleted, and their rows after them, so no object is left
 * without its row; a store that does not answer leaves them marked removed
 * for the next pass, which deletes them again. So the store is never listed.
 * A server with no media store has none of it to remove.
 */
export function createRemoveUnusedMedia(deps: {
  uow: UnitOfWork<RemoveUnusedMediaTx>;
  clock: Clock;
  ids: IdGenerator;
  store: MediaStore | undefined;
  mediaFiles: Pick<MediaFileRepository, 'fleetsWithMediaToRemove' | 'findRemoved' | 'deleteRemoved'>;
  batch?: number;
}): RemoveUnusedMedia {
  const limit = deps.batch ?? MEDIA_REMOVAL_BATCH;

  /** Marks one batch of the fleet's old puts in progress removed: how many it took. */
  const markBatch = (fleetId: FleetId, startedBefore: Date) =>
    deps.uow.run(async (tx) => {
      const taken = await tx.mediaFiles.takePutsInProgress(fleetId, { startedBefore, limit });
      if (taken.length === 0) {
        return ok(0);
      }
      const { states, events } = removeTogether({ fleetId, files: taken }, deps.clock.now());
      for (const state of states) {
        await tx.mediaFiles.save(state);
      }
      for (const event of events) {
        await recordEvent({ events: tx.events, ids: deps.ids }, event);
      }
      return ok(taken.length);
    });

  const removeFleet = async (store: MediaStore, { fleetId, startedBefore }: { fleetId: FleetId; startedBefore: Date }) => {
    for (;;) {
      const marked = await markBatch(fleetId, startedBefore);
      if (!marked.isOk || marked.value < limit) {
        break;
      }
    }
    for (;;) {
      const removed = await deps.mediaFiles.findRemoved(fleetId, limit);
      if (removed.length === 0) {
        return;
      }
      const deleted = await store.delete(removed.map(objectOf));
      if (!deleted.isOk) {
        return;
      }
      await deps.mediaFiles.deleteRemoved(fleetId, removed.map((file) => file.id));
      if (removed.length < limit) {
        return;
      }
    }
  };

  return async (onFleetError) => {
    const { store } = deps;
    if (store === undefined) {
      return;
    }
    const startedBefore = putsInProgressCutoff(deps.clock.now());
    for (const fleetId of await deps.mediaFiles.fleetsWithMediaToRemove(startedBefore)) {
      try {
        await removeFleet(store, { fleetId, startedBefore });
      } catch (error) {
        onFleetError?.(fleetId, error);
      }
    }
  };
}

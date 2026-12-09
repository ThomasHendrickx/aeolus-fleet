import type { FleetId, IdGenerator } from '@aeolus-fleet/common';

import type { Clock } from '../shared/clock.js';
import { recordEvent, type EventLog } from '../shared/events.js';
import { ok } from '../shared/result.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import { objectsToDelete, putsInProgressCutoff, removeTogether, unnamedCutoff, type MediaFile } from './media-file.js';
import type { MediaStore } from './media-store.js';
import type { MediaFileRepository, MediaUsageRepository } from './ports.js';

/** How many media files one batch removes at most: each batch stays one short transaction. */
export const MEDIA_REMOVAL_BATCH = 100;

export interface RemoveUnusedMediaTx {
  mediaFiles: MediaFileRepository;
  mediaUsage: MediaUsageRepository;
  events: EventLog;
}

/** When the pass removes what was never used: puts in progress started before `startedBefore`, stored files no message named stored before `storedBefore`. */
interface Cutoffs {
  startedBefore: Date;
  storedBefore: Date;
}

/** Removes what was never used, in every fleet; `onFleetError` (the pass always gives it) is told of a fleet whose removal threw, and the pass goes on with the next fleet. */
export type RemoveUnusedMedia = (onFleetError?: (fleetId: FleetId, error: unknown) => void) => Promise<void>;

/**
 * Use case: the removal of what was never used (decision 0076; the media
 * design, R11 and R12), run by core in the 30 second pass, never through the
 * API. For every fleet, with or without a retention, a put in progress that
 * started more than an hour ago is removed with whatever the store took of
 * it, and a stored media file no message named for 24 hours with its
 * object: in batches, each one unit of work that holds its rows, skipping a
 * row another unit of work holds (a send naming the file), marks them
 * removed, takes the stored ones off the fleet's usage and writes
 * MediaRemoved counting them and their bytes. A send that comes for a file
 * once it is held waits and finds it removed. Then the objects of the
 * fleet's media files marked removed, by this pass or by the pruning pass
 * (R10), are deleted, and their rows after them, so no object is left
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

  /** Marks one batch the take holds removed, the stored ones off the usage: how many it took. */
  const markBatch = (fleetId: FleetId, take: (tx: RemoveUnusedMediaTx) => Promise<MediaFile[]>) =>
    deps.uow.run(async (tx) => {
      const taken = await take(tx);
      if (taken.length === 0) {
        return ok(0);
      }
      const { states, events, usageDown } = removeTogether({ fleetId, files: taken }, deps.clock.now());
      for (const state of states) {
        await tx.mediaFiles.save(state);
      }
      if (usageDown.files > 0) {
        const usage = await tx.mediaUsage.findForUpdate(fleetId);
        await tx.mediaUsage.save(fleetId, { files: usage.files - usageDown.files, bytes: usage.bytes - usageDown.bytes });
      }
      for (const event of events) {
        await recordEvent({ events: tx.events, ids: deps.ids }, event);
      }
      return ok(taken.length);
    });

  const markAll = async (fleetId: FleetId, take: (tx: RemoveUnusedMediaTx) => Promise<MediaFile[]>) => {
    for (;;) {
      const marked = await markBatch(fleetId, take);
      if (!marked.isOk || marked.value < limit) {
        return;
      }
    }
  };

  const removeFleet = async (store: MediaStore, { fleetId, startedBefore, storedBefore }: Cutoffs & { fleetId: FleetId }) => {
    await markAll(fleetId, (tx) => tx.mediaFiles.takePutsInProgress(fleetId, { startedBefore, limit }));
    await markAll(fleetId, (tx) => tx.mediaFiles.takeUnnamed(fleetId, { storedBefore, limit }));
    for (;;) {
      const removed = await deps.mediaFiles.findRemoved(fleetId, limit);
      if (removed.length === 0) {
        return;
      }
      const deleted = await store.delete(removed.flatMap(objectsToDelete));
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
    const now = deps.clock.now();
    const cutoffs = { startedBefore: putsInProgressCutoff(now), storedBefore: unnamedCutoff(now) };
    for (const fleetId of await deps.mediaFiles.fleetsWithMediaToRemove(cutoffs)) {
      try {
        await removeFleet(store, { fleetId, ...cutoffs });
      } catch (error) {
        onFleetError?.(fleetId, error);
      }
    }
  };
}

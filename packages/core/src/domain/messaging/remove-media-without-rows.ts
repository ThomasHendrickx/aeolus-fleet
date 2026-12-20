import type { FleetId } from '@aeolus-fleet/common';

import { refuse, type DomainError } from '../shared/errors.js';
import { ok, type Result } from '../shared/result.js';
import type { MediaObject, MediaStore } from './media-store.js';
import type { MediaFileRepository } from './ports.js';

/** How many objects one page of the listing holds. */
export const RESTORE_LIST_PAGE = 1000;

/** Deletes the fleet's objects no row names: how many went. */
export type RemoveMediaWithoutRows = (fleetId: FleetId) => Promise<Result<{ deletedObjects: number }, DomainError<'MEDIA_STORE_UNAVAILABLE'>>>;

/**
 * Use case: the settling of a restored fleet's media (the media design,
 * 5.6), run by `fleet:restored` while no core process runs. A restore to an
 * earlier point keeps the objects of media put after it, and no row names
 * them: this lists the fleet's objects in the store a page at a time, the one
 * time the store is listed, and deletes each one no media file's row names by
 * its id and its number. Media pruned after the backup has rows and no
 * objects: a fetch answers MEDIA_LOST until the pruning pass removes those
 * messages again. A store that does not answer stops it, and running it again
 * goes on.
 */
export function createRemoveMediaWithoutRows(deps: { store: MediaStore | undefined; mediaFiles: Pick<MediaFileRepository, 'withRows'>; page?: number }): RemoveMediaWithoutRows {
  const limit = deps.page ?? RESTORE_LIST_PAGE;
  const unavailable = () => refuse('MEDIA_STORE_UNAVAILABLE', 'The media store did not answer: run fleet:restored again once it does');
  return async (fleetId) => {
    const { store } = deps;
    if (store === undefined) {
      return ok({ deletedObjects: 0 });
    }
    let deletedObjects = 0;
    let after: MediaObject | undefined;
    for (;;) {
      const listed = await store.list(fleetId, { limit, ...(after === undefined ? {} : { after }) });
      if (!listed.isOk) {
        return unavailable();
      }
      const page = listed.value;
      const named = await deps.mediaFiles.withRows(fleetId, page);
      const isNamed = (object: MediaObject) => named.some((row) => row.mediaId === object.mediaId && row.number === object.number);
      const unnamed = page.filter((object) => !isNamed(object));
      if (unnamed.length > 0) {
        const deleted = await store.delete(unnamed);
        if (!deleted.isOk) {
          return unavailable();
        }
        deletedObjects += unnamed.length;
      }
      after = page.at(-1);
      if (page.length < limit) {
        return ok({ deletedObjects });
      }
    }
  };
}

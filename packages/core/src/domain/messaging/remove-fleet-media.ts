import type { FleetId } from '@aeolus-fleet/common';

import { objectsToDelete } from './media-file.js';
import type { MediaStore } from './media-store.js';
import type { MediaFileRepository } from './ports.js';

/** How one batch of a deleted fleet's media went: more may be left, none is, or the store did not answer and the batch stays for the next pass. */
export type FleetMediaBatch = 'more' | 'empty' | 'storeUnavailable';

/** Removes up to `limit` of a deleted fleet's media files: their objects, then their rows. */
export type RemoveFleetMedia = (fleetId: FleetId, limit: number) => Promise<FleetMediaBatch>;

/**
 * Use case: the media of a deleted fleet (decision 0076; the media design,
 * R13), a step of the removal of deleted fleets (decision 0020), after the
 * fleet's history took the names. A batch reads up to `limit` of the fleet's
 * media files, deletes their objects from the store, outside every unit of
 * work, then their rows: so no object is left without its row, and the store
 * is never listed. A store that does not answer leaves the batch to the next
 * pass, and the fleet with it. On a server with no media store there is no
 * object to delete, and the fleet's other records take the rows.
 */
export function createRemoveFleetMedia(deps: { store: MediaStore | undefined; mediaFiles: Pick<MediaFileRepository, 'findOfFleet' | 'deleteOfFleet'> }): RemoveFleetMedia {
  return async (fleetId, limit) => {
    const { store } = deps;
    if (store === undefined) {
      return 'empty';
    }
    const files = await deps.mediaFiles.findOfFleet(fleetId, limit);
    if (files.length === 0) {
      return 'empty';
    }
    const deleted = await store.delete(files.flatMap(objectsToDelete));
    if (!deleted.isOk) {
      return 'storeUnavailable';
    }
    await deps.mediaFiles.deleteOfFleet(fleetId, files.map((file) => file.id));
    return files.length < limit ? 'empty' : 'more';
  };
}

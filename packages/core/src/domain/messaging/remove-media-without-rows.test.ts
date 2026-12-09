import type { FleetId, ShipId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { agentCaller, initialiseFleet, messagingUseCases, operatorCaller, registryUseCases } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { inChunks, someBytes } from '../../../test/support/media-bytes.js';
import { newKey } from '../../testing/keys.js';
import { unwrap } from '../../testing/result.js';
import type { ShipCaller } from '../shared/caller.js';
import { createRemoveMediaWithoutRows, type RemoveMediaWithoutRows } from './remove-media-without-rows.js';

// The settling of a restored fleet (the media design, 5.6): a restore to an
// earlier point keeps the objects of media put after it, and no row names
// them, so the one time the store is listed, fleet:restored deletes them.

let core: InMemoryCore;
let fleetId: FleetId;
let scout: ShipCaller;

beforeEach(async () => {
  core = createInMemoryCore('2026-12-09T12:00:00.000Z');
  const fleet = await initialiseFleet(core);
  ({ fleetId } = fleet);
  const { shipId } = unwrap(await registryUseCases(core).commissionShip(operatorCaller(fleet), { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' }));
  scout = agentCaller({ fleetId, shipId: shipId satisfies ShipId });
});

function removeMediaWithoutRows(options: { page?: number } = {}): RemoveMediaWithoutRows {
  return createRemoveMediaWithoutRows({ store: core.mediaStore.store, mediaFiles: core.mediaFiles, ...options });
}

async function aStoredFile(seed: number): Promise<string> {
  const bytes = someBytes(10, seed);
  const { mediaId } = unwrap(await messagingUseCases(core).putMedia(scout, { bytes: inChunks(bytes), contentType: 'image/png', length: bytes.length, idempotencyKey: newKey() }));
  return mediaId;
}

/** A media file put after the backup: its object stays in the store, and the restore took its row. */
async function aFilePutAfterTheBackup(seed: number): Promise<string> {
  const mediaId = await aStoredFile(seed);
  core.state.mediaFiles.splice(core.state.mediaFiles.findIndex((file) => file.id === mediaId), 1);
  return mediaId;
}

describe('the settling of a restored fleet (decision 0076; the media design, 5.6)', () => {
  it('deletes the objects of the fleet no row names, in pages, and keeps every object a row names', async () => {
    // Given two files the restored database holds, and three put after the backup.
    const kept = [await aStoredFile(1), await aStoredFile(2)];
    for (const seed of [3, 4, 5]) {
      await aFilePutAfterTheBackup(seed);
    }

    // When fleet:restored settles the fleet, two objects a page.
    const settled = unwrap(await removeMediaWithoutRows({ page: 2 })(fleetId));

    // Then only the objects a row names are left.
    expect(settled).toEqual({ deletedObjects: 3 });
    expect(await core.mediaStore.keys()).toEqual(kept.map((mediaId) => `${fleetId}/${mediaId}/1`).sort());
  });

  it("leaves another fleet's objects alone", async () => {
    const other: FleetId = 'flt_01m62dg2f1v5nndyp9ft549m93';
    unwrap(await core.mediaStore.store.write({ fleetId: other, mediaId: 'med_01m9b0d2f1v5nndyp9ft549m90', number: 1 }, { bytes: inChunks(someBytes(5)), length: 5 }));

    unwrap(await removeMediaWithoutRows()(fleetId));

    expect(await core.mediaStore.keys()).toEqual([`${other}/med_01m9b0d2f1v5nndyp9ft549m90/1`]);
  });

  it('answers that the store did not answer, and deletes nothing', async () => {
    await aFilePutAfterTheBackup(1);
    core.mediaStore.goDown();

    const settled = await removeMediaWithoutRows()(fleetId);

    expect(settled).toMatchObject({ isOk: false, error: { kind: 'MEDIA_STORE_UNAVAILABLE' } });
    core.mediaStore.comeBack();
    expect(await core.mediaStore.keys()).toHaveLength(1);
  });

  it('deletes nothing on a server with no media store', async () => {
    const settled = await createRemoveMediaWithoutRows({ store: undefined, mediaFiles: core.mediaFiles })(fleetId);

    expect(unwrap(settled)).toEqual({ deletedObjects: 0 });
  });
});

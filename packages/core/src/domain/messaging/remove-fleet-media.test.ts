import type { FleetId, MediaId, ShipId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { addAgentShip, initialiseFleet } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { inChunks, someBytes } from '../../../test/support/media-bytes.js';
import { unwrap } from '../../testing/result.js';
import { createRemoveFleetMedia, type RemoveFleetMedia } from './remove-fleet-media.js';

// A deleted fleet's media (decision 0076; the media design, R13): a batch at
// a time, each batch's objects in the store before its rows.

let core: InMemoryCore;
let fleetId: FleetId;
let shipId: ShipId;

beforeEach(async () => {
  core = createInMemoryCore('2026-12-09T12:00:00.000Z');
  ({ fleetId } = await initialiseFleet(core));
  ({ shipId } = addAgentShip(core, { fleetId, name: 'scout' }));
});

function removeFleetMedia(): RemoveFleetMedia {
  return createRemoveFleetMedia({ store: core.mediaStore.store, mediaFiles: core.mediaFiles });
}

async function aMediaFile(state: 'inProgress' | 'stored' | 'removed'): Promise<MediaId> {
  const id = core.ids('media');
  core.state.mediaFiles.push({ id, fleetId, shipId, idempotencyKey: id, state, contentType: 'image/png', name: null, bytes: 5, checkValue: 'a'.repeat(64), objectNumber: 1, startedAt: core.clock.now(), storedAt: core.clock.now(), firstNamedAt: null, dataKeyId: null, noncePrefix: null, sealingObjectNumber: null, sealingClaimedAt: null, plainObjectNumber: null });
  unwrap(await core.mediaStore.store.write({ fleetId, mediaId: id, number: 1 }, { bytes: inChunks(someBytes(5)), length: 5 }));
  return id;
}

describe('the removal of a deleted fleet\'s media (decision 0076, R13)', () => {
  it('deletes the objects and the rows of every media file, whatever its state, a batch at a time', async () => {
    for (const state of ['inProgress', 'stored', 'removed'] as const) {
      await aMediaFile(state);
    }

    expect(await removeFleetMedia()(fleetId, 2)).toBe('more');
    expect(core.state.mediaFiles).toHaveLength(1);
    expect(await removeFleetMedia()(fleetId, 2)).toBe('empty');

    expect(core.state.mediaFiles).toEqual([]);
    expect(await core.mediaStore.keys()).toEqual([]);
  });

  it('keeps the rows while the store does not answer, so no object is left without one', async () => {
    await aMediaFile('stored');
    core.mediaStore.goDown();

    expect(await removeFleetMedia()(fleetId, 2)).toBe('storeUnavailable');

    expect(core.state.mediaFiles).toHaveLength(1);
  });

  it('leaves the rows to the fleet\'s other records on a server with no media store', async () => {
    await aMediaFile('stored');

    expect(await createRemoveFleetMedia({ store: undefined, mediaFiles: core.mediaFiles })(fleetId, 2)).toBe('empty');

    expect(core.state.mediaFiles).toHaveLength(1);
  });
});

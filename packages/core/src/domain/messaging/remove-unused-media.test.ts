import type { FleetId, MediaId, ShipId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { agentCaller, initialiseFleet, messagingUseCases, modelOf, operatorCaller, registryUseCases } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { inChunks, someBytes } from '../../../test/support/media-bytes.js';
import { newKey } from '../../testing/keys.js';
import { refusalOf, unwrap } from '../../testing/result.js';
import type { ShipCaller } from '../shared/caller.js';
import type { MediaStore } from './media-store.js';
import { DEFAULT_MEDIA_TRANSFERS_AT_ONCE, mediaTransfers } from './media-transfers.js';
import { createPutMedia } from './put-media.js';
import { createRemoveUnusedMedia, type RemoveUnusedMedia } from './remove-unused-media.js';

const NOW = '2026-12-08T12:00:00.000Z';
const KB = 1024;
const HOUR_MS = 60 * 60 * 1000;

let core: InMemoryCore;
let fleetId: FleetId;
let scoutId: ShipId;
let scout: ShipCaller;
let argo: ShipCaller;

beforeEach(async () => {
  core = createInMemoryCore(NOW);
  const fleet = await initialiseFleet(core);
  ({ fleetId } = fleet);
  argo = operatorCaller(fleet);
  ({ shipId: scoutId } = unwrap(await registryUseCases(core).commissionShip(operatorCaller(fleet), { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' })));
  scout = agentCaller({ fleetId, shipId: scoutId });
});

function removeUnusedMedia(options: { batch?: number } = {}): RemoveUnusedMedia {
  return createRemoveUnusedMedia({ uow: core.uow, clock: core.clock, ids: core.ids, store: core.mediaStore.store, mediaFiles: core.mediaFiles, ...options });
}

/** A put whose process dies once the store took every byte, before its last unit of work: it leaves its put in progress and its object. */
async function aPutWhoseProcessDied(bytes: Uint8Array): Promise<void> {
  const store: MediaStore = {
    ...core.mediaStore.store,
    write: async (object, content) => {
      await core.mediaStore.store.write(object, content);
      return Promise.reject(new Error('the process died'));
    },
  };
  const put = createPutMedia({ uow: core.uow, clock: core.clock, ids: core.ids, store, checkValues: core.mediaCheckValues, sealing: core.sealing, sealer: core.mediaSealer, transfers: mediaTransfers(DEFAULT_MEDIA_TRANSFERS_AT_ONCE) });
  await expect(put(scout, { bytes: inChunks(bytes), contentType: 'image/png', length: bytes.length, name: 'board.png', idempotencyKey: newKey() })).rejects.toThrow('the process died');
}

async function aStoredFile(bytes: Uint8Array): Promise<MediaId> {
  const { mediaId } = unwrap(await messagingUseCases(core).putMedia(scout, { bytes: inChunks(bytes), contentType: 'image/png', length: bytes.length, idempotencyKey: newKey() }));
  return mediaId;
}

function mediaRemovedEvents() {
  return core.state.events.filter((event) => event.type === 'MediaRemoved').map(({ fleetId: of, actor, details }) => ({ fleetId: of, actor, details }));
}

describe('the removal of puts in progress (decision 0076, R11 and R12, scenario 8)', () => {
  it('removes a put in progress older than 1 hour, its object first and then its row, and MediaRemoved counts it and its bytes; the usage does not move', async () => {
    // Given a put whose process was killed after the store took its bytes, beside a stored file.
    await aPutWhoseProcessDied(someBytes(400 * KB));
    const storedId = await aStoredFile(someBytes(10));
    core.state.events.length = 0;

    // When the pass runs 1 hour and 1 ms later.
    core.clock.advance(HOUR_MS + 1);
    await removeUnusedMedia()();

    // Then the put in progress and its object are gone, the stored file stays, and MediaRemoved counts what went.
    expect(core.state.mediaFiles.map((file) => ({ id: file.id, state: file.state }))).toEqual([{ id: storedId, state: 'stored' }]);
    expect(await core.mediaStore.keys()).toEqual([`${fleetId}/${storedId}/1`]);
    expect(core.state.mediaUsage).toEqual([{ fleetId, files: 1, bytes: 10 }]);
    expect(mediaRemovedEvents()).toEqual([{ fleetId, actor: { kind: 'system' }, details: { files: 1, bytes: 400 * KB } }]);
  });

  it('keeps a put in progress of exactly 1 hour', async () => {
    await aPutWhoseProcessDied(someBytes(10));

    core.clock.advance(HOUR_MS);
    await removeUnusedMedia()();

    expect(core.state.mediaFiles.map((file) => file.state)).toEqual(['inProgress']);
    expect(await core.mediaStore.keys()).toHaveLength(1);
    expect(mediaRemovedEvents()).toEqual([]);
  });

  it('keeps the row marked removed while the store does not answer, and deletes its object and its row on the next pass, counting it once', async () => {
    await aPutWhoseProcessDied(someBytes(10));
    core.clock.advance(HOUR_MS + 1);
    core.mediaStore.goDown();

    await removeUnusedMedia()();

    expect(core.state.mediaFiles.map((file) => file.state)).toEqual(['removed']);
    expect(await core.mediaStore.keys()).toHaveLength(1);

    core.mediaStore.comeBack();
    await removeUnusedMedia()();

    expect(core.state.mediaFiles).toEqual([]);
    expect(await core.mediaStore.keys()).toEqual([]);
    expect(mediaRemovedEvents()).toEqual([{ fleetId, actor: { kind: 'system' }, details: { files: 1, bytes: 10 } }]);
  });

  it('removes more puts in progress than one batch holds, one MediaRemoved for each batch', async () => {
    for (const seed of [1, 2, 3]) {
      await aPutWhoseProcessDied(someBytes(10, seed));
    }
    core.clock.advance(HOUR_MS + 1);

    await removeUnusedMedia({ batch: 2 })();

    expect(core.state.mediaFiles).toEqual([]);
    expect(await core.mediaStore.keys()).toEqual([]);
    expect(mediaRemovedEvents().map((event) => event.details)).toEqual([
      { files: 2, bytes: 20 },
      { files: 1, bytes: 10 },
    ]);
  });
});

const DAY_MS = 24 * HOUR_MS;

async function aShipNamed(name: string): Promise<ShipId> {
  return unwrap(await registryUseCases(core).commissionShip(argo, { idempotencyKey: newKey(), name, type: 'keeper' })).shipId;
}

describe('the removal of media files no message named (decision 0076, R11 and R12)', () => {
  it('removes a stored media file no message named for 24 hours, in a fleet with no retention, with MediaRemoved, its object gone and the usage down (scenario 31)', async () => {
    // Given a stored file no message named, beside one a message named, in a fleet with no retention.
    await aStoredFile(someBytes(400 * KB));
    const namedId = await aStoredFile(someBytes(10, 2));
    const keeperId = await aShipNamed('keeper');
    unwrap(await messagingUseCases(core).sendMessage(scout, { selector: { kind: 'ship', shipId: keeperId }, payload: '', media: [namedId], idempotencyKey: newKey(), ...modelOf(scout) }));
    core.state.events.length = 0;

    // When the pass runs 24 hours and 1 ms after it was stored.
    core.clock.advance(DAY_MS + 1);
    await removeUnusedMedia()();

    // Then the unnamed file, its object and its bytes in the usage are gone, and MediaRemoved counts it.
    expect(core.state.mediaFiles.map((file) => file.id)).toEqual([namedId]);
    expect(await core.mediaStore.keys()).toEqual([`${fleetId}/${namedId}/1`]);
    expect(core.state.mediaUsage).toEqual([{ fleetId, files: 1, bytes: 10 }]);
    expect(mediaRemovedEvents()).toEqual([{ fleetId, actor: { kind: 'system' }, details: { files: 1, bytes: 400 * KB } }]);
  });

  it('keeps a stored media file no message named for exactly 24 hours', async () => {
    await aStoredFile(someBytes(10));

    core.clock.advance(DAY_MS);
    await removeUnusedMedia()();

    expect(core.state.mediaFiles.map((file) => file.state)).toEqual(['stored']);
    expect(await core.mediaStore.keys()).toHaveLength(1);
    expect(mediaRemovedEvents()).toEqual([]);
  });

  it('refuses a send naming a file the pass removed as unnamed MEDIA_NOT_FOUND, storing nothing (scenario 32, the pass first)', async () => {
    const mediaId = await aStoredFile(someBytes(10));
    const keeperId = await aShipNamed('keeper');
    core.clock.advance(DAY_MS + 1);
    await removeUnusedMedia()();
    const messages = core.state.messages.length;

    const sent = await messagingUseCases(core).sendMessage(scout, { selector: { kind: 'ship', shipId: keeperId }, payload: '', media: [mediaId], idempotencyKey: newKey(), ...modelOf(scout) });

    expect(refusalOf(sent).kind).toBe('MEDIA_NOT_FOUND');
    expect(core.state.messages).toHaveLength(messages);
    expect(core.state.messageMedia).toEqual([]);
  });

  it('keeps a file a send named before the pass came, the send stored (scenario 32, the send first)', async () => {
    const mediaId = await aStoredFile(someBytes(10));
    const keeperId = await aShipNamed('keeper');
    core.clock.advance(DAY_MS + 1);
    unwrap(await messagingUseCases(core).sendMessage(scout, { selector: { kind: 'ship', shipId: keeperId }, payload: '', media: [mediaId], idempotencyKey: newKey(), ...modelOf(scout) }));

    await removeUnusedMedia()();

    expect(core.state.mediaFiles.map((file) => ({ id: file.id, state: file.state }))).toEqual([{ id: mediaId, state: 'stored' }]);
    expect(core.state.messageMedia.map((name) => name.mediaId)).toEqual([mediaId]);
  });

  it('deletes on the next pass the object and the row of a removed file whose delete failed, the usage counted down once (scenario 33)', async () => {
    await aStoredFile(someBytes(10));
    core.clock.advance(DAY_MS + 1);
    core.mediaStore.goDown();

    await removeUnusedMedia()();

    expect(core.state.mediaFiles.map((file) => file.state)).toEqual(['removed']);
    expect(await core.mediaStore.keys()).toHaveLength(1);

    core.mediaStore.comeBack();
    await removeUnusedMedia()();

    expect(core.state.mediaFiles).toEqual([]);
    expect(await core.mediaStore.keys()).toEqual([]);
    expect(core.state.mediaUsage).toEqual([{ fleetId, files: 0, bytes: 0 }]);
  });
});

describe('the objects a removal deletes (decision 0076, R12 and R13)', () => {
  it('deletes at most three objects of a file however many times the sealing pass claimed it, so a batch stays bounded', async () => {
    const mediaId = await aStoredFile(someBytes(10));
    const file = core.state.mediaFiles.find((held) => held.id === mediaId);
    if (file !== undefined) {
      file.sealingObjectNumber = 500;
      file.state = 'removed';
    }
    const deleted: number[] = [];
    const counting: MediaStore = {
      ...core.mediaStore.store,
      delete: (objects) => {
        deleted.push(objects.length);
        return core.mediaStore.store.delete(objects);
      },
    };

    await createRemoveUnusedMedia({ uow: core.uow, clock: core.clock, ids: core.ids, store: counting, mediaFiles: core.mediaFiles })();

    expect(deleted).toHaveLength(1);
    expect(deleted[0]).toBeLessThanOrEqual(3);
    expect(core.state.mediaFiles).toEqual([]);
  });
});

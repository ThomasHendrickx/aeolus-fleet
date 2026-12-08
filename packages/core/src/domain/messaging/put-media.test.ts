import { MEDIA_FILE_MAX_BYTES, type FleetId, type MediaId, type ShipId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { agentCaller, initialiseFleet, messagingUseCases, operatorCaller, registryUseCases, sealFleet, withInstallationSettings } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { inChunks, someBytes } from '../../../test/support/media-bytes.js';
import { newKey } from '../../testing/keys.js';
import { refusalOf, unwrap } from '../../testing/result.js';
import type { ShipCaller } from '../shared/caller.js';
import type { MediaStore } from './media-store.js';
import { mediaTransfers, DEFAULT_MEDIA_TRANSFERS_AT_ONCE } from './media-transfers.js';
import { createPutMedia, type MediaToPut, type PutMedia } from './put-media.js';
import { createRemoveUnusedMedia } from './remove-unused-media.js';

const NOW = '2026-12-08T12:00:00.000Z';
const KB = 1024;
const MB = 1024 * KB;

let core: InMemoryCore;
let putMedia: PutMedia;
let fleetId: FleetId;
let argo: ShipCaller;
let scoutId: ShipId;
let scout: ShipCaller;

beforeEach(async () => {
  core = createInMemoryCore(NOW);
  const fleet = await initialiseFleet(core);
  ({ fleetId } = fleet);
  argo = operatorCaller(fleet);
  ({ shipId: scoutId } = unwrap(await registryUseCases(core).commissionShip(argo, { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' })));
  scout = agentCaller({ fleetId, shipId: scoutId });
  putMedia = messagingUseCases(core).putMedia;
  core.state.events.length = 0;
});

/** A put of the bytes as a PNG named board.png, with a key of its own unless told otherwise. */
function aPut(bytes: Uint8Array, overrides: Partial<MediaToPut> = {}): MediaToPut {
  return { bytes: inChunks(bytes), contentType: 'image/png', length: bytes.length, name: 'board.png', idempotencyKey: newKey(), ...overrides };
}

async function put(caller: ShipCaller, input: MediaToPut): Promise<MediaId> {
  return unwrap(await putMedia(caller, input)).mediaId;
}

/** A put with the store the use case is given, or none. */
function putMediaWith(store: MediaStore | undefined, transfersAtOnce = DEFAULT_MEDIA_TRANSFERS_AT_ONCE): PutMedia {
  return createPutMedia({ uow: core.uow, clock: core.clock, ids: core.ids, store, checkValues: core.mediaCheckValues, transfers: mediaTransfers(transfersAtOnce) });
}

/**
 * A put that is slow to commit: once the store took its bytes, another put
 * runs whole and commits before it.
 */
function overtakenBy(other: MediaToPut): { slowPut: PutMedia; fastPut: () => ReturnType<PutMedia> } {
  let fast: ReturnType<PutMedia> | undefined;
  const store: MediaStore = {
    ...core.mediaStore.store,
    write: async (object, content) => {
      const written = await core.mediaStore.store.write(object, content);
      fast = putMedia(scout, other);
      await fast;
      return written;
    },
  };
  return { slowPut: putMediaWith(store), fastPut: () => fast ?? Promise.reject(new Error('The other put never started.')) };
}

describe('putting a media file (decision 0076, scenario 1)', () => {
  it('gives the media id once the store holds every byte and the media file is stored, and MediaStored names the media id and its size', async () => {
    // Given a ship with messages:send and a fleet within its limit.
    const png = someBytes(400 * KB);
    const input = aPut(png);

    // When it puts a 400 KB PNG.
    const mediaId = await put(scout, input);

    // Then the store holds every byte, the media file is stored, and MediaStored names it and its size.
    expect(mediaId).toMatch(/^med_/);
    expect(await core.mediaStore.stored({ fleetId, mediaId, number: 1 })).toEqual(png);
    expect(core.state.mediaFiles).toEqual([
      {
        id: mediaId,
        fleetId,
        shipId: scoutId,
        idempotencyKey: input.idempotencyKey,
        state: 'stored',
        contentType: 'image/png',
        name: 'board.png',
        bytes: 400 * KB,
        checkValue: core.state.mediaFiles[0]?.checkValue,
        objectNumber: 1,
        startedAt: new Date(NOW),
        storedAt: new Date(NOW),
        firstNamedAt: null,
      },
    ]);
    expect(core.state.mediaFiles[0]?.checkValue).toMatch(/^[0-9a-f]{64}$/);
    expect(core.state.mediaUsage).toEqual([{ fleetId, files: 1, bytes: 400 * KB }]);
    expect(core.state.events).toMatchObject([
      { fleetId, type: 'MediaStored', occurredAt: new Date(NOW), actor: { kind: 'ship', shipId: scoutId }, shipId: scoutId, details: { mediaId, bytes: 400 * KB } },
    ]);
  });

  it('holds the media file as a put in progress, counted nowhere, while the store takes its bytes', async () => {
    const png = someBytes(400 * KB);
    const whileWriting: unknown[] = [];
    const watchedStore: MediaStore = {
      ...core.mediaStore.store,
      write: (object, content) => {
        whileWriting.push({ states: core.state.mediaFiles.map((file) => file.state), usage: [...core.state.mediaUsage], events: core.state.events.length });
        return core.mediaStore.store.write(object, content);
      },
    };

    unwrap(await putMediaWith(watchedStore)(scout, aPut(png)));

    expect(whileWriting).toEqual([{ states: ['inProgress'], usage: [], events: 0 }]);
  });

  it('stores a media file without a name', async () => {
    const mediaId = await put(scout, aPut(someBytes(10), { name: undefined }));

    expect(core.state.mediaFiles).toMatchObject([{ id: mediaId, state: 'stored', name: null }]);
  });

  it("adds each stored media file to the fleet's usage", async () => {
    await put(scout, aPut(someBytes(300)));
    await put(scout, aPut(someBytes(200)));

    expect(core.state.mediaUsage).toEqual([{ fleetId, files: 2, bytes: 500 }]);
  });

  it('names no byte of the file and not its name in its event', async () => {
    await put(scout, aPut(someBytes(10), { name: 'secret-plan.png' }));

    expect(JSON.stringify(core.state.events)).not.toContain('secret-plan');
    expect(Object.keys(core.state.events[0]?.details ?? {})).toEqual(['mediaId', 'bytes']);
  });
});

describe('a media file over the limit (decision 0076, scenario 2)', () => {
  it('refuses a file of 25 MB and one byte MEDIA_TOO_LARGE naming both numbers, and reads and stores no byte', async () => {
    // Given a file of 25 MB and one byte.
    let wasRead = false;
    async function* body(): AsyncGenerator<Uint8Array> {
      wasRead = true;
      yield await Promise.resolve(someBytes(10));
    }

    // When a ship puts it.
    const refusal = refusalOf(await putMedia(scout, aPut(someBytes(0), { bytes: body(), length: MEDIA_FILE_MAX_BYTES + 1 })));

    // Then it is refused naming size and limit, and no byte is read or stored.
    expect(refusal).toEqual({ kind: 'MEDIA_TOO_LARGE', message: 'A media file is at most 26214400 bytes (25 MB), not 26214401' });
    expect(wasRead).toBe(false);
    expect(core.state.mediaFiles).toEqual([]);
    expect(await core.mediaStore.keys()).toEqual([]);
  });

  it('takes a file of exactly 25 MB by its stated length', async () => {
    const refusal = refusalOf(await putMedia(scout, aPut(someBytes(10), { length: MEDIA_FILE_MAX_BYTES })));

    expect(refusal.kind).not.toBe('MEDIA_TOO_LARGE');
  });
});

describe("a put at the fleet's storage limit (decision 0076, scenarios 3 and 4)", () => {
  it('refuses a put of 2 MB in a fleet 1 MB under its storage limit MEDIA_STORAGE_LIMIT, naming used, limit and size, and reads and stores no byte; a message without media is sent as before (scenario 3)', async () => {
    // Given a fleet 1 MB under its storage limit of 5 MB.
    withInstallationSettings(core, { defaultMediaStorageLimit: 5 * MB });
    const held = await put(scout, aPut(someBytes(4 * MB)));
    let wasRead = false;
    async function* body(): AsyncGenerator<Uint8Array> {
      wasRead = true;
      yield await Promise.resolve(someBytes(10));
    }

    // When a ship puts 2 MB.
    const refusal = refusalOf(await putMedia(scout, aPut(someBytes(0), { bytes: body(), length: 2 * MB })));

    // Then it is refused naming used, limit and size, no byte is read, and nothing is stored.
    expect(refusal).toEqual({
      kind: 'MEDIA_STORAGE_LIMIT',
      message: 'The fleet holds 4194304 bytes of media and its media storage limit is 5242880 bytes, so a file of 2097152 bytes does not fit: nothing is stored',
    });
    expect(wasRead).toBe(false);
    expect(core.state.mediaFiles).toHaveLength(1);
    expect(await core.mediaStore.keys()).toEqual([`${fleetId}/${held}/1`]);
    expect(core.state.mediaUsage).toEqual([{ fleetId, files: 1, bytes: 4 * MB }]);
    // And a message without media is sent as before.
    const sent = await messagingUseCases(core).sendMessage(scout, { selector: { kind: 'ship', name: 'argo' }, payload: 'no media here', model: 'claude-opus-5-5', idempotencyKey: newKey() });
    expect(sent.isOk).toBe(true);
  });

  it('takes a put that brings the fleet to exactly its storage limit', async () => {
    withInstallationSettings(core, { defaultMediaStorageLimit: 5 * MB });
    await put(scout, aPut(someBytes(4 * MB)));

    await put(scout, aPut(someBytes(1 * MB, 2)));

    expect(core.state.mediaUsage).toEqual([{ fleetId, files: 2, bytes: 5 * MB }]);
  });

  it('refuses any file in a fleet whose storage limit is 0, a file of 0 bytes too (scenario 4)', async () => {
    // Given a fleet whose own storage limit is 0, in an installation that sets none.
    unwrap(await registryUseCases(core).setFleetLimits({ fleetId, mediaStorage: { kind: 'fleet', limit: 0 } }));

    // When a ship puts a file of 1 byte, and one of 0 bytes.
    const oneByte = refusalOf(await putMedia(scout, aPut(someBytes(1))));
    const noBytes = refusalOf(await putMedia(scout, aPut(someBytes(0))));

    // Then each is refused, and nothing is stored.
    expect(oneByte).toEqual({
      kind: 'MEDIA_STORAGE_LIMIT',
      message: 'The fleet holds 0 bytes of media and its media storage limit is 0 bytes, so a file of 1 bytes does not fit: nothing is stored',
    });
    expect(noBytes.kind).toBe('MEDIA_STORAGE_LIMIT');
    expect(core.state.mediaFiles).toEqual([]);
    expect(await core.mediaStore.keys()).toEqual([]);
  });

  it("applies the fleet's own storage limit over the installation's: no limit takes a put the default would refuse", async () => {
    withInstallationSettings(core, { defaultMediaStorageLimit: 0 });
    unwrap(await registryUseCases(core).setFleetLimits({ fleetId, mediaStorage: { kind: 'fleet', limit: null } }));

    await put(scout, aPut(someBytes(400 * KB)));

    expect(core.state.mediaUsage).toEqual([{ fleetId, files: 1, bytes: 400 * KB }]);
  });
});

describe('two puts that together pass the storage limit (decision 0076, scenario 9)', () => {
  it('stores the one that commits first; the other is refused MEDIA_STORAGE_LIMIT, its put in progress and its object removed, and the usage equals the stored one', async () => {
    // Given a storage limit of 3 MB, and two puts of 2 MB that each fit alone.
    withInstallationSettings(core, { defaultMediaStorageLimit: 3 * MB });
    const { slowPut, fastPut } = overtakenBy(aPut(someBytes(2 * MB, 2)));

    // When they run at once.
    const slow = refusalOf(await slowPut(scout, aPut(someBytes(2 * MB, 1))));
    const fast = unwrap(await fastPut());

    // Then one is stored and one is refused, its put in progress and its object gone, and the usage equals the stored one.
    expect(slow).toEqual({
      kind: 'MEDIA_STORAGE_LIMIT',
      message: 'The fleet holds 2097152 bytes of media and its media storage limit is 3145728 bytes, so a file of 2097152 bytes does not fit: nothing is stored',
    });
    expect(core.state.mediaFiles).toMatchObject([{ id: fast.mediaId, state: 'stored' }]);
    expect(core.state.mediaFiles).toHaveLength(1);
    expect(await core.mediaStore.keys()).toEqual([`${fleetId}/${fast.mediaId}/1`]);
    expect(core.state.mediaUsage).toEqual([{ fleetId, files: 1, bytes: 2 * MB }]);
    expect(core.state.events.filter((event) => event.type === 'MediaStored')).toHaveLength(1);
  });

  it('answers the first of two puts with one key at once, though the fleet is at its storage limit with it: it stores nothing more', async () => {
    // Given a storage limit the file fills exactly, and two puts of that file with one key.
    withInstallationSettings(core, { defaultMediaStorageLimit: 2 * MB });
    const png = someBytes(2 * MB);
    const idempotencyKey = newKey();
    const { slowPut, fastPut } = overtakenBy(aPut(png, { idempotencyKey }));

    // When they run at once.
    const slow = unwrap(await slowPut(scout, aPut(png, { idempotencyKey })));
    const fast = unwrap(await fastPut());

    // Then both answer the one media file, and the usage equals it.
    expect(slow.mediaId).toBe(fast.mediaId);
    expect(core.state.mediaUsage).toEqual([{ fleetId, files: 1, bytes: 2 * MB }]);
  });
});

describe('a server with no media store (decision 0076, scenario 5)', () => {
  it('refuses a put MEDIA_NOT_AVAILABLE, and a send without media works', async () => {
    // Given a server with no media store.
    const putWithoutStore = putMediaWith(undefined);

    // When a ship puts.
    const refusal = refusalOf(await putWithoutStore(scout, aPut(someBytes(10))));

    // Then it is refused, nothing is stored, and a send without media works.
    expect(refusal).toEqual({ kind: 'MEDIA_NOT_AVAILABLE', message: 'This server has no media store, so it takes no media' });
    expect(core.state.mediaFiles).toEqual([]);
    const sent = await messagingUseCases(core).sendMessage(scout, { selector: { kind: 'ship', name: 'argo' }, payload: 'no media here', model: 'claude-opus-5-5', idempotencyKey: newKey() });
    expect(sent.isOk).toBe(true);
  });
});

describe('a sealed fleet, until media in a sealed fleet comes (decision 0076, S1; card d884b195)', () => {
  const SEALED_FLEET = 'This fleet is sealed, and media in a sealed fleet comes later: it takes no media yet';

  it('refuses a put in a sealed fleet MEDIA_NOT_AVAILABLE, saying media in a sealed fleet comes later, and reads and stores no byte', async () => {
    await sealFleet(core, fleetId);
    core.state.events.length = 0;
    let isRead = false;
    async function* watched(): AsyncGenerator<Uint8Array> {
      isRead = true;
      yield await Promise.resolve(someBytes(10));
    }

    const refusal = refusalOf(await putMedia(scout, aPut(someBytes(10), { bytes: watched() })));

    expect(refusal).toEqual({ kind: 'MEDIA_NOT_AVAILABLE', message: SEALED_FLEET });
    expect(isRead).toBe(false);
    expect(core.state.mediaFiles).toEqual([]);
    expect(await core.mediaStore.keys()).toEqual([]);
    expect(core.state.events).toEqual([]);
  });

  it('refuses a put in a fleet that is still sealing what it stored plain', async () => {
    await sealFleet(core, fleetId);
    core.state.fleetSealings = core.state.fleetSealings.map((sealing) => ({ ...sealing, state: 'sealing' }));

    const refusal = refusalOf(await putMedia(scout, aPut(someBytes(10))));

    expect(refusal).toEqual({ kind: 'MEDIA_NOT_AVAILABLE', message: SEALED_FLEET });
    expect(core.state.mediaFiles).toEqual([]);
  });

  it('refuses a put whose fleet turned sealing on while the store took its bytes, and removes its put in progress and its object', async () => {
    const store: MediaStore = {
      ...core.mediaStore.store,
      write: async (object, content) => {
        const written = await core.mediaStore.store.write(object, content);
        await sealFleet(core, fleetId);
        return written;
      },
    };

    const refusal = refusalOf(await putMediaWith(store)(scout, aPut(someBytes(10))));

    expect(refusal).toEqual({ kind: 'MEDIA_NOT_AVAILABLE', message: SEALED_FLEET });
    expect(core.state.mediaFiles).toEqual([]);
    expect(await core.mediaStore.keys()).toEqual([]);
    expect(core.state.mediaUsage).toEqual([]);
    expect(core.state.events.filter((event) => event.type === 'MediaStored')).toEqual([]);
  });
});

describe('more transfers at once than the server carries (decision 0076, R15, A6; card 78bd9657)', () => {
  it('refuses a put past the number at once SERVICE_UNAVAILABLE, reading and storing no byte, and takes the same call again once a transfer ends', async () => {
    // Given a server that carries 2 transfers at once, and 2 puts under way.
    core.mediaStore.holdWrites();
    const putMediaCarryingTwo = putMediaWith(core.mediaStore.store, 2);
    const underWay = [putMediaCarryingTwo(scout, aPut(someBytes(10, 1))), putMediaCarryingTwo(scout, aPut(someBytes(10, 2)))];
    await vi.waitFor(() => {
      expect(core.mediaStore.heldWrites()).toBe(2);
    });
    const third = aPut(someBytes(10, 3));
    let isRead = false;
    async function* watched(): AsyncGenerator<Uint8Array> {
      isRead = true;
      yield await Promise.resolve(someBytes(10, 3));
    }

    // When a third put comes.
    const refusal = refusalOf(await putMediaCarryingTwo(scout, { ...third, bytes: watched() }));

    // Then it is refused, reading and storing no byte.
    expect(refusal).toEqual({ kind: 'MEDIA_TRANSFERS_BUSY', message: 'The server carries as many media transfers as it takes at once; nothing was stored. Put it again with the same idempotency key.' });
    expect(isRead).toBe(false);
    expect(core.state.mediaFiles).toHaveLength(2);

    // And once the transfers under way end, the same call again is stored.
    core.mediaStore.letGo();
    for (const put of underWay) {
      unwrap(await put);
    }
    unwrap(await putMediaCarryingTwo(scout, third));
    expect(core.state.mediaFiles.filter((file) => file.state === 'stored')).toHaveLength(3);
  });

  it('frees its transfer when a put is refused, so a refusal holds none', async () => {
    const putMediaCarryingOne = putMediaWith(core.mediaStore.store, 1);
    core.mediaStore.goDown();
    refusalOf(await putMediaCarryingOne(scout, aPut(someBytes(10))));
    core.mediaStore.comeBack();

    expect(unwrap(await putMediaCarryingOne(scout, aPut(someBytes(10)))).mediaId).toMatch(/^med_/);
  });
});

describe('a media store that does not answer (decision 0076, scenario 6)', () => {
  it('refuses a put MEDIA_STORE_UNAVAILABLE with no media file, and the same call again stores one file once the store answers', async () => {
    // Given the store not answering.
    const png = someBytes(400 * KB);
    const idempotencyKey = newKey();
    core.mediaStore.goDown();

    // When a ship puts.
    const refusal = refusalOf(await putMedia(scout, aPut(png, { idempotencyKey })));

    // Then it is refused, and no media file exists.
    expect(refusal).toEqual({ kind: 'MEDIA_STORE_UNAVAILABLE', message: 'The media store did not take the file: nothing is stored, put it again with the same idempotency key' });
    expect(core.state.mediaFiles.filter((file) => file.state === 'stored')).toEqual([]);
    expect(core.state.mediaUsage).toEqual([]);
    expect(core.state.events).toEqual([]);

    // And the same call again, once the store answers, stores one file.
    core.mediaStore.comeBack();
    const mediaId = await put(scout, aPut(png, { idempotencyKey }));
    expect(core.state.mediaFiles.filter((file) => file.state === 'stored')).toMatchObject([{ id: mediaId, idempotencyKey }]);
    expect(await core.mediaStore.keys()).toEqual([`${fleetId}/${mediaId}/1`]);
    expect(core.state.mediaUsage).toEqual([{ fleetId, files: 1, bytes: 400 * KB }]);
  });

  it('leaves the refused put in progress, for the pass that removes it', async () => {
    core.mediaStore.goDown();

    refusalOf(await putMedia(scout, aPut(someBytes(10))));

    expect(core.state.mediaFiles).toMatchObject([{ state: 'inProgress', checkValue: null, storedAt: null }]);
  });
});

describe('a put slower than 1 hour (decision 0076, R4 and R11)', () => {
  it('stores nothing once the pass removed its put in progress while the store took its bytes: it is refused, to put again with the same key, and leaves no object', async () => {
    // Given a put whose store takes its bytes for more than 1 hour, while the pass runs.
    const store: MediaStore = {
      ...core.mediaStore.store,
      write: async (object, content) => {
        const written = await core.mediaStore.store.write(object, content);
        core.clock.advance(60 * 60 * 1000 + 1);
        await createRemoveUnusedMedia({ uow: core.uow, clock: core.clock, ids: core.ids, store: core.mediaStore.store, mediaFiles: core.mediaFiles })();
        return written;
      },
    };
    const idempotencyKey = newKey();

    // When its bytes are taken at last.
    const refusal = refusalOf(await putMediaWith(store)(scout, aPut(someBytes(10), { idempotencyKey })));

    // Then it is refused, nothing is stored, no object is left, and the same key puts the file again.
    expect(refusal).toEqual({ kind: 'MEDIA_STORE_UNAVAILABLE', message: 'The put took longer than 1 hour, so what it sent was removed: nothing is stored, put it again with the same idempotency key' });
    expect(core.state.mediaFiles).toEqual([]);
    expect(await core.mediaStore.keys()).toEqual([]);
    expect(core.state.mediaUsage).toEqual([]);
    expect(await put(scout, aPut(someBytes(10), { idempotencyKey }))).toMatch(/^med_/);
  });
});

describe('a repeat of a put (decision 0076, scenario 7)', () => {
  const png = someBytes(400 * KB);
  let original: MediaToPut;
  let originalId: MediaId;

  beforeEach(async () => {
    // Given a stored media file.
    original = aPut(png);
    originalId = await put(scout, original);
    core.state.events.length = 0;
  });

  it('answers the original id for the same bytes, type and name with the same key, and the usage is unchanged', async () => {
    // When its ship puts the same bytes, type and name with the same key.
    const again = await put(scout, aPut(png, { idempotencyKey: original.idempotencyKey }));

    // Then it gets the original id and nothing more is stored or counted.
    expect(again).toBe(originalId);
    expect(core.state.mediaFiles).toHaveLength(1);
    expect(await core.mediaStore.keys()).toEqual([`${fleetId}/${originalId}/1`]);
    expect(core.state.mediaUsage).toEqual([{ fleetId, files: 1, bytes: 400 * KB }]);
    expect(core.state.events).toEqual([]);
  });

  it.each([
    ['other bytes', { bytes: inChunks(someBytes(400 * KB, 2)) }],
    ['another length', { bytes: inChunks(someBytes(400 * KB + 1)), length: 400 * KB + 1 }],
    ['another content type', { contentType: 'image/jpeg' }],
    ['another name', { name: 'other.png' }],
    ['no name', { name: undefined }],
  ] as const)('refuses the same key with %s IDEMPOTENCY_KEY_REUSED, and stores nothing', async (_what, different) => {
    // When its ship puts with the same key and another request.
    const refusal = refusalOf(await putMedia(scout, aPut(png, { idempotencyKey: original.idempotencyKey, ...different })));

    // Then it is refused, and the original stays as it was.
    expect(refusal.kind).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(core.state.mediaFiles).toMatchObject([{ id: originalId, state: 'stored' }]);
    expect(await core.mediaStore.keys()).toEqual([`${fleetId}/${originalId}/1`]);
    expect(core.state.mediaUsage).toEqual([{ fleetId, files: 1, bytes: 400 * KB }]);
  });

  it('answers the original id though the fleet is at its storage limit, and refuses other bytes IDEMPOTENCY_KEY_REUSED: a repeat stores nothing, so the limit has nothing to refuse', async () => {
    // Given the stored media file fills its fleet's storage limit exactly.
    withInstallationSettings(core, { defaultMediaStorageLimit: 400 * KB });

    // When its ship puts the same bytes, type and name with the same key, and other bytes with it.
    const again = await put(scout, aPut(png, { idempotencyKey: original.idempotencyKey }));
    const others = refusalOf(await putMedia(scout, aPut(someBytes(400 * KB, 2), { idempotencyKey: original.idempotencyKey })));

    // Then the same put answers the original id, the other is told its key is used, and the usage is unchanged.
    expect(again).toBe(originalId);
    expect(others.kind).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(core.state.mediaUsage).toEqual([{ fleetId, files: 1, bytes: 400 * KB }]);
    // And a put with a key of its own is refused at the limit, as before.
    expect(refusalOf(await putMedia(scout, aPut(someBytes(1)))).kind).toBe('MEDIA_STORAGE_LIMIT');
  });

  it("takes another ship's put with the same key as a put of its own", async () => {
    const { shipId: plannerId } = unwrap(await registryUseCases(core).commissionShip(argo, { idempotencyKey: newKey(), name: 'planner', type: 'planner' }));

    const mediaId = await put(agentCaller({ fleetId, shipId: plannerId }), aPut(png, { idempotencyKey: original.idempotencyKey }));

    expect(mediaId).not.toBe(originalId);
    expect(core.state.mediaUsage).toEqual([{ fleetId, files: 2, bytes: 800 * KB }]);
  });
});

describe('a body that is not its stated length (decision 0076, scenario 10)', () => {
  it.each([
    { what: 'longer', given: 400 * KB + 1 },
    { what: 'shorter', given: 400 * KB - 1 },
  ])('refuses a body $what than its stated length, and nothing is stored', async ({ given }) => {
    // Given a put that states 400 KB.
    const input = aPut(someBytes(given), { length: 400 * KB });

    // When its body gives another number of bytes.
    const answer = await putMedia(scout, input);

    // Then the put is refused and nothing is stored.
    expect(answer.isOk).toBe(false);
    expect(core.state.mediaFiles.filter((file) => file.state === 'stored')).toEqual([]);
    expect(await core.mediaStore.keys()).toEqual([]);
    expect(core.state.mediaUsage).toEqual([]);
    expect(core.state.events).toEqual([]);
  });

  it('refuses a repeat whose body is not its stated length, and the stored media file stays as it was', async () => {
    const png = someBytes(400 * KB);
    const idempotencyKey = newKey();
    const mediaId = await put(scout, aPut(png, { idempotencyKey }));

    const answer = await putMedia(scout, aPut(someBytes(400 * KB - 1), { idempotencyKey, length: 400 * KB }));

    expect(answer.isOk).toBe(false);
    expect(await core.mediaStore.stored({ fleetId, mediaId, number: 1 })).toEqual(png);
    expect(core.state.mediaUsage).toEqual([{ fleetId, files: 1, bytes: 400 * KB }]);
  });
});

describe('two puts with one key at once (decision 0076, R5)', () => {
  it('stores one media file: the put that commits second answers the first one, and removes its own object', async () => {
    // Given two puts of the same file with one key at once.
    const png = someBytes(400 * KB);
    const idempotencyKey = newKey();
    const { slowPut, fastPut } = overtakenBy(aPut(png, { idempotencyKey }));

    // When both run.
    const slow = unwrap(await slowPut(scout, aPut(png, { idempotencyKey })));
    const fast = unwrap(await fastPut());

    // Then one media file is stored, both answer it, and the store holds its object alone.
    expect(slow.mediaId).toBe(fast.mediaId);
    expect(core.state.mediaFiles).toMatchObject([{ id: fast.mediaId, state: 'stored' }]);
    expect(await core.mediaStore.keys()).toEqual([`${fleetId}/${fast.mediaId}/1`]);
    expect(core.state.mediaUsage).toEqual([{ fleetId, files: 1, bytes: 400 * KB }]);
  });

  it('refuses the put that commits second IDEMPOTENCY_KEY_REUSED when its request differs, and removes its object', async () => {
    const idempotencyKey = newKey();
    const { slowPut, fastPut } = overtakenBy(aPut(someBytes(400 * KB, 2), { idempotencyKey }));

    const slow = refusalOf(await slowPut(scout, aPut(someBytes(400 * KB, 1), { idempotencyKey })));
    const fast = unwrap(await fastPut());

    expect(slow.kind).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(core.state.mediaFiles).toMatchObject([{ id: fast.mediaId, state: 'stored' }]);
    expect(await core.mediaStore.keys()).toEqual([`${fleetId}/${fast.mediaId}/1`]);
  });
});

describe('what a put states (decision 0076, R3)', () => {
  it.each([
    { what: 'a content type that is no media type', wrong: { contentType: 'a picture' }, kind: 'INVALID_CONTENT_TYPE' },
    { what: 'an empty name', wrong: { name: '' }, kind: 'INVALID_MEDIA_NAME' },
    { what: 'a name over 255 characters', wrong: { name: 'a'.repeat(256) }, kind: 'INVALID_MEDIA_NAME' },
    { what: 'a length that is no whole number', wrong: { length: 9.5 }, kind: 'INVALID_MEDIA_LENGTH' },
    { what: 'a length under 0', wrong: { length: -1 }, kind: 'INVALID_MEDIA_LENGTH' },
    { what: 'an empty idempotency key', wrong: { idempotencyKey: '' }, kind: 'INVALID_IDEMPOTENCY_KEY' },
  ] as const)('refuses $what, and stores nothing', async ({ wrong, kind }) => {
    const refusal = refusalOf(await putMedia(scout, aPut(someBytes(10), wrong)));

    expect(refusal.kind).toBe(kind);
    expect(core.state.mediaFiles).toEqual([]);
    expect(await core.mediaStore.keys()).toEqual([]);
  });

  it('takes a name of 255 characters', async () => {
    const mediaId = await put(scout, aPut(someBytes(10), { name: 'a'.repeat(255) }));

    expect(core.state.mediaFiles).toMatchObject([{ id: mediaId, state: 'stored' }]);
  });
});

import { MEDIA_FILE_MAX_BYTES, type FleetId, type MediaId, type ShipId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { agentCaller, initialiseFleet, messagingUseCases, operatorCaller, registryUseCases } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { inChunks, someBytes } from '../../../test/support/media-bytes.js';
import { newKey } from '../../testing/keys.js';
import { refusalOf, unwrap } from '../../testing/result.js';
import type { ShipCaller } from '../shared/caller.js';
import type { MediaStore } from './media-store.js';
import { createPutMedia, type MediaToPut, type PutMedia } from './put-media.js';

const NOW = '2026-12-08T12:00:00.000Z';
const KB = 1024;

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
function putMediaWith(store: MediaStore | undefined): PutMedia {
  return createPutMedia({ uow: core.uow, clock: core.clock, ids: core.ids, store, checkValues: core.mediaCheckValues });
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
  /**
   * A put that is slow to commit: once the store took its bytes, another put
   * with the same key runs whole and commits before it.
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

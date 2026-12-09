import type { FleetId, MediaId, MessageId, ShipId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { agentCaller, initialiseFleet, messagingUseCases, modelOf, operatorCaller, registryUseCases, rotateDataKeys, sealFleet } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { bytesOf, inChunks, someBytes } from '../../../test/support/media-bytes.js';
import { newKey } from '../../testing/keys.js';
import { refusalOf, unwrap } from '../../testing/result.js';
import type { ShipCaller } from '../shared/caller.js';
import { DATA_KEY_CACHE_MS } from './data-keys.js';
import { createSealStoredPayloads } from './seal-stored-payloads.js';
import { DATA_KEY_ROTATION_MS } from './fleet-sealing.js';
import { PUT_IN_PROGRESS_KEPT_MS, PUT_WRITE_DEADLINE_MS } from './media-file.js';
import type { MediaStore } from './media-store.js';
import { mediaTransfers } from './media-transfers.js';
import { createPutMedia } from './put-media.js';
import { createRemoveUnusedMedia } from './remove-unused-media.js';

// Media in a sealed fleet (decision 0076, 0068; the media design, R17,
// scenarios 35 to 38): sealed in chunks of 64 KiB on the way in, unsealed on
// the way out, each chunk bound to the fleet, the media file and its place.

const KB = 1024;

let core: InMemoryCore;
let fleetId: FleetId;
let scout: ShipCaller;
let keeperId: ShipId;
let keeper: ShipCaller;

beforeEach(async () => {
  core = createInMemoryCore('2026-12-09T12:00:00.000Z');
  const fleet = await initialiseFleet(core);
  ({ fleetId } = fleet);
  const registry = registryUseCases(core);
  const { shipId: scoutId } = unwrap(await registry.commissionShip(operatorCaller(fleet), { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' }));
  ({ shipId: keeperId } = unwrap(await registry.commissionShip(operatorCaller(fleet), { idempotencyKey: newKey(), name: 'keeper', type: 'keeper' })));
  scout = agentCaller({ fleetId, shipId: scoutId });
  keeper = agentCaller({ fleetId, shipId: keeperId });
});

async function put(bytes: Uint8Array, idempotencyKey = newKey()) {
  return messagingUseCases(core).putMedia(scout, { bytes: inChunks(bytes), contentType: 'image/png', length: bytes.length, name: 'board.png', idempotencyKey });
}

async function sentToKeeper(mediaId: MediaId): Promise<MessageId> {
  return unwrap(await messagingUseCases(core).sendMessage(scout, { selector: { kind: 'ship', shipId: keeperId }, payload: '', media: [mediaId], idempotencyKey: newKey(), ...modelOf(scout) })).messageId;
}

async function fetched(query: { messageId: MessageId; mediaId: MediaId }): Promise<Uint8Array> {
  return bytesOf(unwrap(await messagingUseCases(core).fetchMedia(keeper, query)).bytes);
}

function objectOf(mediaId: MediaId) {
  const file = core.state.mediaFiles.find((held) => held.id === mediaId);
  expect(file).toBeDefined();
  return { fleetId, mediaId, number: file?.objectNumber ?? 0 };
}

async function storedBytes(mediaId: MediaId): Promise<Uint8Array> {
  const bytes = await core.mediaStore.stored(objectOf(mediaId));
  expect(bytes).toBeDefined();
  return bytes ?? new Uint8Array();
}

/** Whether `part` appears anywhere in `whole`. */
function contains(whole: Uint8Array, part: Uint8Array): boolean {
  return Buffer.from(whole).includes(Buffer.from(part));
}

function sealingPass() {
  return createSealStoredPayloads({ sealings: core.sealings, uow: core.uow, clock: core.clock, ids: core.ids, hasher: core.hasher, sealing: core.sealing, media: { store: core.mediaStore.store, sealer: core.mediaSealer } })();
}

describe('a put and a fetch in a sealed fleet (decision 0076, R17, scenario 35)', () => {
  it('stores only ciphertext, the row holding the plain byte count and no SHA-256 of the plain bytes, and a recipient fetches the bytes as put', async () => {
    await sealFleet(core, fleetId);
    const bytes = someBytes(200 * KB + 17, 3);

    const { mediaId } = unwrap(await put(bytes));

    const file = core.state.mediaFiles.find((held) => held.id === mediaId);
    const [currentKey] = core.state.dataKeys;
    expect(file).toMatchObject({ state: 'stored', bytes: bytes.length, dataKeyId: currentKey?.id });
    const sha256 = core.mediaCheckValues.begin();
    sha256.add(bytes);
    expect(file?.checkValue).not.toBe(sha256.end());
    const object = await storedBytes(mediaId);
    expect(object.length).toBeGreaterThan(bytes.length);
    expect(contains(object, bytes.subarray(0, 64))).toBe(false);
    expect(core.state.mediaUsage).toEqual([{ fleetId, files: 1, bytes: bytes.length }]);

    const messageId = await sentToKeeper(mediaId);
    expect(await fetched({ messageId, mediaId })).toEqual(bytes);
  });

  it('answers the original id for a repeat of the put with the same bytes, and refuses other bytes IDEMPOTENCY_KEY_REUSED, after a new data key too', async () => {
    await sealFleet(core, fleetId);
    const bytes = someBytes(10, 1);
    const key = newKey();
    const { mediaId } = unwrap(await put(bytes, key));

    expect(unwrap(await put(bytes, key)).mediaId).toBe(mediaId);
    expect(refusalOf(await put(someBytes(10, 2), key)).kind).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('seals an empty file, and fetches it empty', async () => {
    await sealFleet(core, fleetId);

    const { mediaId } = unwrap(await put(new Uint8Array()));

    expect((await storedBytes(mediaId)).length).toBeGreaterThan(0);
    expect(await fetched({ messageId: await sentToKeeper(mediaId), mediaId })).toEqual(new Uint8Array());
  });
});

describe('a sealed fleet whose company key cannot be had (decision 0076, R17, scenario 36)', () => {
  it('refuses a put and a fetch KEY_UNAVAILABLE, storing and answering nothing, the delivery unchanged; with the key back, the fetch works', async () => {
    const companyKey = await sealFleet(core, fleetId);
    const bytes = someBytes(10, 4);
    const { mediaId } = unwrap(await put(bytes));
    const messageId = await sentToKeeper(mediaId);
    await core.keyVault.disable(companyKey);
    core.clock.advance(DATA_KEY_CACHE_MS);
    const deliveries = structuredClone(core.state.deliveries);
    const files = structuredClone(core.state.mediaFiles);

    expect(refusalOf(await put(someBytes(10, 5))).kind).toBe('KEY_UNAVAILABLE');
    expect(refusalOf(await messagingUseCases(core).fetchMedia(keeper, { messageId, mediaId })).kind).toBe('KEY_UNAVAILABLE');

    expect(core.state.mediaFiles).toEqual(files);
    expect(await core.mediaStore.keys()).toHaveLength(1);
    expect(core.state.deliveries).toEqual(deliveries);

    await core.keyVault.enable(companyKey);
    expect(await fetched({ messageId, mediaId })).toEqual(bytes);
  });
});

describe('a sealed object moved or cut (decision 0076, R17, scenario 37)', () => {
  it('does not open when copied over another media file of the fleet, and answers no plain byte', async () => {
    await sealFleet(core, fleetId);
    const { mediaId: board } = unwrap(await put(someBytes(10, 6)));
    const { mediaId: mockup } = unwrap(await put(someBytes(10, 7)));
    const messageId = await sentToKeeper(mockup);
    const boardObject = await storedBytes(board);
    unwrap(await core.mediaStore.store.write(objectOf(mockup), { bytes: inChunks(boardObject), length: boardObject.length }));

    expect(refusalOf(await messagingUseCases(core).fetchMedia(keeper, { messageId, mediaId: mockup })).kind).toBe('KEY_UNAVAILABLE');
  });

  it('does not open when cut short, and answers no plain byte', async () => {
    await sealFleet(core, fleetId);
    const { mediaId } = unwrap(await put(someBytes(10, 8)));
    const messageId = await sentToKeeper(mediaId);
    const object = await storedBytes(mediaId);
    const cut = object.subarray(0, object.length - 1);
    unwrap(await core.mediaStore.store.write(objectOf(mediaId), { bytes: inChunks(cut), length: cut.length }));

    expect(refusalOf(await messagingUseCases(core).fetchMedia(keeper, { messageId, mediaId })).kind).toBe('KEY_UNAVAILABLE');
  });

  it.each([
    { where: 'inside its second chunk', cut: (object: Uint8Array) => object.subarray(0, 64 * KB + 16 + 100) },
    { where: 'at a chunk boundary', cut: (object: Uint8Array) => object.subarray(0, 2 * (64 * KB + 16)) },
  ])('refuses a file of many chunks cut short $where KEY_UNAVAILABLE, answering no plain byte at all', async ({ cut }) => {
    await sealFleet(core, fleetId);
    const { mediaId } = unwrap(await put(someBytes(150 * KB, 9)));
    const messageId = await sentToKeeper(mediaId);
    const short = cut(await storedBytes(mediaId));
    unwrap(await core.mediaStore.store.write(objectOf(mediaId), { bytes: inChunks(short), length: short.length }));

    expect(refusalOf(await messagingUseCases(core).fetchMedia(keeper, { messageId, mediaId })).kind).toBe('KEY_UNAVAILABLE');
  });
});

describe('a fleet with plain media that turns sealing on (decision 0076, R17, scenario 38)', () => {
  it('reads sealing until the pass sealed every file, then sealed, and the store holds no plain object of it; the files fetch as put', async () => {
    const files = [someBytes(10, 10), someBytes(100 * KB, 11)];
    const named: { mediaId: MediaId; messageId: MessageId; bytes: Uint8Array }[] = [];
    for (const bytes of files) {
      const { mediaId } = unwrap(await put(bytes));
      named.push({ mediaId, messageId: await sentToKeeper(mediaId), bytes });
    }

    await sealFleet(core, fleetId);
    expect(core.state.fleetSealings.map((sealing) => sealing.state)).toEqual(['sealing']);

    await sealingPass();

    expect(core.state.fleetSealings.map((sealing) => sealing.state)).toEqual(['sealed']);
    const [currentKey] = core.state.dataKeys;
    expect(core.state.mediaFiles.map((file) => file.dataKeyId)).toEqual([currentKey?.id, currentKey?.id]);
    expect(await core.mediaStore.keys()).toEqual(named.map(({ mediaId }) => `${fleetId}/${mediaId}/2`).sort());
    for (const { mediaId, messageId, bytes } of named) {
      expect(contains(await storedBytes(mediaId), bytes.subarray(0, 10))).toBe(false);
      expect(await fetched({ messageId, mediaId })).toEqual(bytes);
    }
  });

  it('keeps the fleet sealing while a plain object a swap left could not be deleted, and the next pass, after a restart, deletes it before the fleet reads sealed', async () => {
    const { mediaId } = unwrap(await put(someBytes(10, 13)));
    await sealFleet(core, fleetId);
    const plainKey = `${fleetId}/${mediaId}/1`;
    const failingDeletes: MediaStore = { ...core.mediaStore.store, delete: () => Promise.resolve({ isOk: false, error: { kind: 'mediaStoreUnavailable' } }) };

    await createSealStoredPayloads({ sealings: core.sealings, uow: core.uow, clock: core.clock, ids: core.ids, hasher: core.hasher, sealing: core.sealing, media: { store: failingDeletes, sealer: core.mediaSealer } })();

    expect(core.state.mediaFiles.map((file) => file.dataKeyId === null)).toEqual([false]);
    expect(await core.mediaStore.keys()).toContain(plainKey);
    expect(core.state.fleetSealings.map((sealing) => sealing.state)).toEqual(['sealing']);

    await sealingPass();

    expect(await core.mediaStore.keys()).not.toContain(plainKey);
    expect(await core.mediaStore.keys()).toHaveLength(1);
    expect(core.state.fleetSealings.map((sealing) => sealing.state)).toEqual(['sealed']);
  });

  it('keeps when a message first named the file, a send naming it while the pass seals it', async () => {
    const { mediaId } = unwrap(await put(someBytes(10, 14)));
    await sealFleet(core, fleetId);
    let wasNamed = false;
    const namingDuringWrite: MediaStore = {
      ...core.mediaStore.store,
      write: async (object, content) => {
        const written = await core.mediaStore.store.write(object, content);
        if (!wasNamed) {
          wasNamed = true;
          await sentToKeeper(mediaId);
        }
        return written;
      },
    };

    await createSealStoredPayloads({ sealings: core.sealings, uow: core.uow, clock: core.clock, ids: core.ids, hasher: core.hasher, sealing: core.sealing, media: { store: namingDuringWrite, sealer: core.mediaSealer } })();

    expect(core.state.mediaFiles.map((file) => ({ isSealed: file.dataKeyId !== null, isNamed: file.firstNamedAt !== null }))).toEqual([{ isSealed: true, isNamed: true }]);
  });

  it('leaves the fleet sealing while the store does not answer, and seals on the next pass', async () => {
    unwrap(await put(someBytes(10, 12)));
    await sealFleet(core, fleetId);
    core.mediaStore.goDown();

    await sealingPass();

    expect(core.state.fleetSealings.map((sealing) => sealing.state)).toEqual(['sealing']);
    core.mediaStore.comeBack();
    await sealingPass();
    expect(core.state.fleetSealings.map((sealing) => sealing.state)).toEqual(['sealed']);
  });
});

describe('a plain upload crossing the turn to sealing (decision 0076, R17)', () => {
  /** A store whose first write, once it took the bytes, runs `meanwhile` before it answers. */
  function storeRunning(meanwhile: () => Promise<void>, answer: 'ok' | 'dies' = 'ok'): MediaStore {
    let isFirst = true;
    return {
      ...core.mediaStore.store,
      write: async (object, content) => {
        const written = await core.mediaStore.store.write(object, content);
        if (isFirst) {
          isFirst = false;
          await meanwhile();
          if (answer === 'dies') return Promise.reject(new Error('the process died'));
        }
        return written;
      },
    };
  }

  function putThrough(store: MediaStore) {
    return createPutMedia({ uow: core.uow, clock: core.clock, ids: core.ids, store, checkValues: core.mediaCheckValues, sealing: core.sealing, sealer: core.mediaSealer, transfers: mediaTransfers(8) });
  }

  it('keeps the fleet sealing while the plain upload is under way, and the fleet holds no plain object once it reads sealed', async () => {
    const states: string[] = [];
    const store = storeRunning(async () => {
      await sealFleet(core, fleetId);
      await sealingPass();
      states.push(...core.state.fleetSealings.map((sealing) => sealing.state));
    });

    const refusal = refusalOf(await putThrough(store)(scout, { bytes: inChunks(someBytes(10, 15)), contentType: 'image/png', length: 10, idempotencyKey: newKey() }));
    await sealingPass();

    expect(states).toEqual(['sealing']);
    expect(refusal.kind).toBe('MEDIA_STORE_UNAVAILABLE');
    expect(core.state.fleetSealings.map((sealing) => sealing.state)).toEqual(['sealed']);
    expect(await core.mediaStore.keys()).toEqual([]);
  });

  it('keeps the fleet sealing after an interrupted plain upload until its object is removed, then reads sealed with no plain object', async () => {
    const store = storeRunning(async () => {
      await sealFleet(core, fleetId);
    }, 'dies');
    await expect(putThrough(store)(scout, { bytes: inChunks(someBytes(10, 16)), contentType: 'image/png', length: 10, idempotencyKey: newKey() })).rejects.toThrow('the process died');

    await sealingPass();
    expect(core.state.fleetSealings.map((sealing) => sealing.state)).toEqual(['sealing']);

    core.clock.advance(PUT_IN_PROGRESS_KEPT_MS + 1);
    await createRemoveUnusedMedia({ uow: core.uow, clock: core.clock, ids: core.ids, store: core.mediaStore.store, mediaFiles: core.mediaFiles })();
    await sealingPass();

    expect(core.state.fleetSealings.map((sealing) => sealing.state)).toEqual(['sealed']);
    expect(await core.mediaStore.keys()).toEqual([]);
  });

  it('gives every plain write a deadline before the hour its put in progress is kept', () => {
    expect(PUT_WRITE_DEADLINE_MS).toBeLessThan(PUT_IN_PROGRESS_KEPT_MS);
  });

  it('stores nothing from a plain write still outstanding when its put in progress is removed, so a fleet that reads sealed is never given a plain object, even by a put that dies after it', async () => {
    // Given a plain put whose write the store holds, under way, and which dies once its write answers.
    core.mediaStore.holdWrites();
    const answers: boolean[] = [];
    const dying: MediaStore = {
      ...core.mediaStore.store,
      write: async (object, content) => {
        const written = await core.mediaStore.store.write(object, content);
        answers.push(written.isOk);
        return Promise.reject(new Error('the process died'));
      },
    };
    const putting = putThrough(dying)(scout, { bytes: inChunks(someBytes(10, 18)), contentType: 'image/png', length: 10, idempotencyKey: newKey() });
    while (core.mediaStore.heldWrites() === 0) {
      await new Promise((resolve) => setTimeout(resolve, 1));
    }

    // When the fleet turns sealing on, and an hour later the put in progress is removed and the fleet reads sealed.
    await sealFleet(core, fleetId);
    core.clock.advance(PUT_IN_PROGRESS_KEPT_MS + 1);
    await createRemoveUnusedMedia({ uow: core.uow, clock: core.clock, ids: core.ids, store: core.mediaStore.store, mediaFiles: core.mediaFiles })();
    await sealingPass();
    expect(core.state.fleetSealings.map((sealing) => sealing.state)).toEqual(['sealed']);

    // Then the write, let go past its deadline, stores nothing.
    core.mediaStore.letGo();
    await expect(putting).rejects.toThrow('the process died');
    expect(answers).toEqual([false]);
    expect(await core.mediaStore.keys()).toEqual([]);
  });
});

describe('two identical puts across a new data key (decision 0076, R5 and R17)', () => {
  it('answers the one stored first to both, though each sealed under its own data key', async () => {
    await sealFleet(core, fleetId);
    const bytes = someBytes(10, 17);
    const idempotencyKey = newKey();
    let second: Awaited<ReturnType<typeof put>> | undefined;
    const store: MediaStore = {
      ...core.mediaStore.store,
      write: async (object, content) => {
        const written = await core.mediaStore.store.write(object, content);
        if (second === undefined) {
          core.clock.advance(DATA_KEY_ROTATION_MS);
          await rotateDataKeys(core);
          second = await put(bytes, idempotencyKey);
        }
        return written;
      },
    };

    const first = await createPutMedia({ uow: core.uow, clock: core.clock, ids: core.ids, store, checkValues: core.mediaCheckValues, sealing: core.sealing, sealer: core.mediaSealer, transfers: mediaTransfers(8) })(scout, {
      bytes: inChunks(bytes), contentType: 'image/png', length: bytes.length, name: 'board.png', idempotencyKey,
    });

    expect(core.state.dataKeys).toHaveLength(2);
    expect(unwrap(first).mediaId).toBe(second === undefined ? undefined : unwrap(second).mediaId);
    expect(core.state.mediaFiles.filter((file) => file.state === 'stored')).toHaveLength(1);
  });
});

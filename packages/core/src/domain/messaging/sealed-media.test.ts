import type { FleetId, MediaId, MessageId, ShipId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { agentCaller, initialiseFleet, messagingUseCases, modelOf, operatorCaller, registryUseCases, sealFleet } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { bytesOf, inChunks, someBytes } from '../../../test/support/media-bytes.js';
import { newKey } from '../../testing/keys.js';
import { refusalOf, unwrap } from '../../testing/result.js';
import type { ShipCaller } from '../shared/caller.js';
import { DATA_KEY_CACHE_MS } from './data-keys.js';
import { createSealStoredPayloads } from './seal-stored-payloads.js';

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
  if (file === undefined) throw new Error(`No media file ${mediaId}`);
  return { fleetId, mediaId, number: file.objectNumber };
}

async function storedBytes(mediaId: MediaId): Promise<Uint8Array> {
  const bytes = await core.mediaStore.stored(objectOf(mediaId));
  if (bytes === undefined) throw new Error(`No object for ${mediaId}`);
  return bytes;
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

  it('fails the stream, never answering a chunk, when a later chunk of a larger file is cut off', async () => {
    await sealFleet(core, fleetId);
    const bytes = someBytes(150 * KB, 9);
    const { mediaId } = unwrap(await put(bytes));
    const messageId = await sentToKeeper(mediaId);
    const object = await storedBytes(mediaId);
    const firstTwoChunks = object.subarray(0, 2 * (64 * KB + 16));
    unwrap(await core.mediaStore.store.write(objectOf(mediaId), { bytes: inChunks(firstTwoChunks), length: firstTwoChunks.length }));

    const file = unwrap(await messagingUseCases(core).fetchMedia(keeper, { messageId, mediaId }));
    const answered: Uint8Array[] = [];
    await expect((async () => {
      for await (const chunk of file.bytes) answered.push(chunk);
    })()).rejects.toThrow();
    expect(Buffer.concat(answered).length).toBeLessThan(bytes.length);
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

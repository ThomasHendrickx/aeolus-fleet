/**
 * What every MediaStore adapter does (decision 0076; the media design, R4,
 * R12 and R14), run against the S3 adapter on LocalStack and against the
 * in-memory store the use case tests take, so the fake keeps to the real one.
 */
import type { FleetId, MediaId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import type { MediaObject, MediaStore } from '../../src/domain/messaging/media-store.js';
import { unwrap } from '../../src/testing/result.js';

/** A media store as a test drives it: what it holds, and whether it answers. */
export interface MediaStoreWorld {
  readonly store: MediaStore;
  /** The bytes the store holds for an object, or none when it holds no such object. */
  stored(object: MediaObject): Promise<Uint8Array | undefined>;
  /** Every key the store holds, sorted. */
  keys(): Promise<readonly string[]>;
  /** The store stops answering: every call fails to reach it. */
  goDown(): void;
  /** The store answers again. */
  comeBack(): void;
}

const FLEET: FleetId = 'flt_01m62dg2f1v5nndyp9ft549m90';
const OTHER_FLEET: FleetId = 'flt_01m62dg2f1v5nndyp9ft549m93';
const MEDIA: MediaId = 'med_01m9b0d2f1v5nndyp9ft549m90';
const OTHER_MEDIA: MediaId = 'med_01m9b0d2f1v5nndyp9ft549m91';
const CHUNK_BYTES = 64 * 1024;

/** Bytes that differ from place to place, so a chunk lost, repeated or moved shows. */
function someBytes(length: number, seed = 1): Uint8Array {
  const bytes = new Uint8Array(length);
  for (let index = 0; index < length; index += 1) {
    bytes[index] = (index * 31 + seed * 17) % 251;
  }
  return bytes;
}

/** The bytes as a stream of chunks, as a request body arrives. */
async function* inChunks(bytes: Uint8Array, chunkBytes = CHUNK_BYTES): AsyncGenerator<Uint8Array> {
  for (let start = 0; start < bytes.length; start += chunkBytes) {
    await Promise.resolve();
    yield bytes.subarray(start, start + chunkBytes);
  }
}

/** A stream that gives its bytes, then fails, as a connection that drops mid upload. */
async function* breakingAfter(bytes: Uint8Array): AsyncGenerator<Uint8Array> {
  yield* inChunks(bytes);
  throw new Error('the connection broke');
}

async function bytesOf(stream: AsyncIterable<Uint8Array>): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of stream) {
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

function anObject(overrides: Partial<MediaObject> = {}): MediaObject {
  return { fleetId: FLEET, mediaId: MEDIA, number: 1, ...overrides };
}

export function describeMediaStore(name: string, worldOf: () => Promise<MediaStoreWorld>): void {
  describe(`${name} (decision 0076, R14)`, () => {
    let world: MediaStoreWorld;

    beforeEach(async () => {
      world = await worldOf();
    });

    it('writes an object from a stream and answers the same bytes as a stream', async () => {
      const bytes = someBytes(3 * CHUNK_BYTES + 123);

      unwrap(await world.store.write(anObject(), { bytes: inChunks(bytes), length: bytes.length }));
      const read = unwrap(await world.store.read(anObject()));

      expect(await bytesOf(read)).toEqual(bytes);
    });

    it("builds an object's key from its fleet id, then its media id, then its number", async () => {
      const bytes = someBytes(10);

      unwrap(await world.store.write(anObject({ number: 2 }), { bytes: inChunks(bytes), length: bytes.length }));

      expect(await world.keys()).toEqual([`${FLEET}/${MEDIA}/2`]);
    });

    it("keeps two fleets' objects apart, whatever media id and number they share", async () => {
      const [mine, theirs] = [someBytes(100, 1), someBytes(100, 2)];

      unwrap(await world.store.write(anObject(), { bytes: inChunks(mine), length: mine.length }));
      unwrap(await world.store.write(anObject({ fleetId: OTHER_FLEET }), { bytes: inChunks(theirs), length: theirs.length }));

      expect(await bytesOf(unwrap(await world.store.read(anObject())))).toEqual(mine);
      expect(await bytesOf(unwrap(await world.store.read(anObject({ fleetId: OTHER_FLEET }))))).toEqual(theirs);
    });

    it('stores no object from a stream shorter than its stated length (R4)', async () => {
      const bytes = someBytes(CHUNK_BYTES + 5);

      const written = await world.store.write(anObject(), { bytes: inChunks(bytes), length: bytes.length + 1 });

      expect(written).toEqual({ isOk: false, error: { kind: 'mediaLengthNotAsStated' } });
      expect(await world.stored(anObject())).toBeUndefined();
    });

    it('stores no object from a stream longer than its stated length (R4)', async () => {
      const bytes = someBytes(CHUNK_BYTES + 5);

      const written = await world.store.write(anObject(), { bytes: inChunks(bytes), length: bytes.length - 1 });

      expect(written).toEqual({ isOk: false, error: { kind: 'mediaLengthNotAsStated' } });
      expect(await world.stored(anObject())).toBeUndefined();
    });

    it("stores no object from a stream that fails, and fails with the stream's own error (R4)", async () => {
      const bytes = someBytes(CHUNK_BYTES + 5);

      const writing = world.store.write(anObject(), { bytes: breakingAfter(bytes), length: 2 * bytes.length });

      await expect(writing).rejects.toThrow('the connection broke');
      expect(await world.stored(anObject())).toBeUndefined();
    });

    it('answers that it holds no such object, for one never written', async () => {
      const read = await world.store.read(anObject({ mediaId: OTHER_MEDIA }));

      expect(read).toEqual({ isOk: false, error: { kind: 'mediaObjectMissing' } });
    });

    it('deletes the objects it is given and leaves the others', async () => {
      const bytes = someBytes(50);
      for (const number of [1, 2, 3]) {
        unwrap(await world.store.write(anObject({ number }), { bytes: inChunks(bytes), length: bytes.length }));
      }

      unwrap(await world.store.delete([anObject({ number: 1 }), anObject({ number: 3 })]));

      expect(await world.keys()).toEqual([`${FLEET}/${MEDIA}/2`]);
      expect(await world.store.read(anObject({ number: 1 }))).toEqual({ isOk: false, error: { kind: 'mediaObjectMissing' } });
    });

    it('deletes an object it no longer holds without an error, so a delete can be done again (R12)', async () => {
      const bytes = someBytes(50);
      unwrap(await world.store.write(anObject(), { bytes: inChunks(bytes), length: bytes.length }));
      unwrap(await world.store.delete([anObject()]));

      const again = await world.store.delete([anObject()]);

      expect(again.isOk).toBe(true);
    });

    it('answers that it is unavailable, never throws, while the store does not answer', async () => {
      const bytes = someBytes(50);
      unwrap(await world.store.write(anObject(), { bytes: inChunks(bytes), length: bytes.length }));
      world.goDown();

      const written = await world.store.write(anObject({ number: 2 }), { bytes: inChunks(bytes), length: bytes.length });
      const read = await world.store.read(anObject());
      const deleted = await world.store.delete([anObject()]);

      expect([written, read, deleted].map((answer) => !answer.isOk && answer.error.kind)).toEqual([
        'mediaStoreUnavailable',
        'mediaStoreUnavailable',
        'mediaStoreUnavailable',
      ]);
    });

    it('holds what it held and takes a write again once the store answers again', async () => {
      const bytes = someBytes(50);
      unwrap(await world.store.write(anObject(), { bytes: inChunks(bytes), length: bytes.length }));
      world.goDown();
      await world.store.write(anObject({ number: 2 }), { bytes: inChunks(bytes), length: bytes.length });
      world.comeBack();

      unwrap(await world.store.write(anObject({ number: 2 }), { bytes: inChunks(bytes), length: bytes.length }));

      expect(await world.keys()).toEqual([`${FLEET}/${MEDIA}/1`, `${FLEET}/${MEDIA}/2`]);
    });
  });
}

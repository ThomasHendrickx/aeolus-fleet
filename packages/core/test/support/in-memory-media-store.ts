/**
 * A media store in memory, for the use case tests (decision 0076): its
 * objects by key, and whether it answers. It keeps the store's rules, as the
 * contract both it and the S3 adapter run states them: an object exists only
 * once a stream gave exactly its stated length.
 */
import { idSchema } from '@aeolus-fleet/common';

import type { MediaByteStream, MediaObject, MediaObjectContent, MediaStore, MediaStoreUnavailable } from '../../src/domain/messaging/media-store.js';
import { err, ok, type Result } from '../../src/domain/shared/result.js';
import type { MediaStoreWorld } from './media-store-contract.js';

/** How many bytes a read answers at a time, as a store answers a stream in chunks. */
const READ_CHUNK_BYTES = 64 * 1024;

function keyOf({ fleetId, mediaId, number }: MediaObject): string {
  return `${fleetId}/${mediaId}/${String(number)}`;
}

function unavailable(): Result<never, MediaStoreUnavailable> {
  return err({ kind: 'mediaStoreUnavailable' });
}

/** The stream's bytes when it gives exactly the stated length, else none. Reads no further than one chunk past it. */
async function exactly({ bytes, length }: MediaObjectContent): Promise<Uint8Array | undefined> {
  const chunks: Uint8Array[] = [];
  let taken = 0;
  for await (const chunk of bytes) {
    taken += chunk.length;
    if (taken > length) {
      return undefined;
    }
    chunks.push(chunk);
  }
  return taken === length ? new Uint8Array(Buffer.concat(chunks)) : undefined;
}

async function* inChunks(bytes: Uint8Array): AsyncGenerator<Uint8Array> {
  for (let start = 0; start < bytes.length; start += READ_CHUNK_BYTES) {
    await Promise.resolve();
    yield bytes.subarray(start, start + READ_CHUNK_BYTES);
  }
}

/** The media store in memory, whose writes a test can also hold, so as many puts as it likes are under way at once. */
export interface InMemoryMediaStoreWorld extends MediaStoreWorld {
  /** From now on every write waits before it takes a byte, until {@link letGo}. */
  holdWrites(): void;
  /** How many writes wait. */
  heldWrites(): number;
  /** The writes that wait go on, and the ones after them no longer wait. */
  letGo(): void;
}

/** `now` is the store's own clock, which a write's deadline is read against: the system's unless a test gives its own. */
export function createInMemoryMediaStore(now: () => Date = () => new Date()): InMemoryMediaStoreWorld {
  const objects = new Map<string, Uint8Array>();
  let isDown = false;
  let isHolding = false;
  const held: (() => void)[] = [];

  const store: MediaStore = {
    write: async (object, content) => {
      // The deadline runs from the call, while the write waits too.
      const until = content.withinMs === undefined ? undefined : now().getTime() + content.withinMs;
      const isPastDeadline = () => until !== undefined && now().getTime() >= until;
      if (isHolding) {
        const { promise, resolve } = Promise.withResolvers<undefined>();
        held.push(() => {
          resolve(undefined);
        });
        await promise;
      }
      if (isDown || isPastDeadline()) {
        return unavailable();
      }
      const bytes = await exactly(content);
      if (bytes === undefined) {
        return err({ kind: 'mediaLengthNotAsStated' });
      }
      // Stopped at its deadline: a write still under way then stores nothing.
      if (isPastDeadline()) {
        return unavailable();
      }
      objects.set(keyOf(object), bytes);
      return ok(undefined);
    },
    read: (object) => {
      if (isDown) {
        return Promise.resolve(unavailable());
      }
      const bytes = objects.get(keyOf(object));
      const stream: MediaByteStream | undefined = bytes === undefined ? undefined : inChunks(bytes);
      return Promise.resolve(stream === undefined || bytes === undefined ? err({ kind: 'mediaObjectMissing' }) : ok({ bytes: stream, length: bytes.length }));
    },
    delete: (gone) => {
      if (isDown) {
        return Promise.resolve(unavailable());
      }
      for (const object of gone) {
        objects.delete(keyOf(object));
      }
      return Promise.resolve(ok(undefined));
    },
    list: (fleetId, { after, limit }) => {
      if (isDown) {
        return Promise.resolve(unavailable());
      }
      const from = after === undefined ? '' : keyOf(after);
      const listed = [...objects.keys()]
        .filter((key) => key.startsWith(`${fleetId}/`) && key > from)
        .sort()
        .slice(0, limit)
        .map((key) => {
          const [, mediaId = '', number = ''] = key.split('/');
          return { fleetId, mediaId: idSchema('media').parse(mediaId), number: Number(number) };
        });
      return Promise.resolve(ok(listed));
    },
  };

  return {
    store,
    stored: (object) => Promise.resolve(objects.get(keyOf(object))),
    keys: () => Promise.resolve([...objects.keys()].sort()),
    goDown: () => {
      isDown = true;
    },
    comeBack: () => {
      isDown = false;
    },
    holdWrites: () => {
      isHolding = true;
    },
    heldWrites: () => held.length,
    letGo: () => {
      isHolding = false;
      for (const go of held.splice(0)) {
        go();
      }
    },
  };
}

/**
 * A media store in memory, for the use case tests (decision 0076): its
 * objects by key, and whether it answers. It keeps the store's rules, as the
 * contract both it and the S3 adapter run states them: an object exists only
 * once a stream gave exactly its stated length.
 */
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

export function createInMemoryMediaStore(): MediaStoreWorld {
  const objects = new Map<string, Uint8Array>();
  let isDown = false;

  const store: MediaStore = {
    write: async (object, content) => {
      if (isDown) {
        return unavailable();
      }
      const bytes = await exactly(content);
      if (bytes === undefined) {
        return err({ kind: 'mediaLengthNotAsStated' });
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
      return Promise.resolve(stream === undefined ? err({ kind: 'mediaObjectMissing' }) : ok(stream));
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
  };
}

/**
 * The media store on S3-compatible object storage (decision 0076; the media
 * design, R14): `PutObject`, `GetObject` and `DeleteObject` in the
 * installation's one bucket, with the bucket's own keys. An object's key is
 * its fleet id, then its media id, then its number. It asks only what every
 * S3-compatible store answers: no checksum the store must know, no upload in
 * parts, no delete of many objects in one call, and no listing. The store's
 * refusals and silences are answers, never thrown: each is
 * `mediaStoreUnavailable`.
 */
import { Readable } from 'node:stream';

import { DeleteObjectCommand, GetObjectCommand, NoSuchKey, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

import type { MediaByteStream, MediaObject, MediaObjectContent, MediaStore, MediaStoreUnavailable } from '../../domain/messaging/media-store.js';
import { err, ok, type Result } from '../../domain/shared/result.js';

/** How long the store may take to take a connection, and to answer a call: a delete, and a read up to its first byte. */
const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;
/** How long a connection to the store may stand still, while a write or a read is under way, before the call fails. */
const DEFAULT_STALL_TIMEOUT_MS = 30_000;
/** One try: a caller refused `MEDIA_STORE_UNAVAILABLE` calls again itself, and a stream cannot be given twice. */
const MAX_ATTEMPTS = 1;
/** How many objects one delete removes at a time. */
const DELETES_AT_ONCE = 8;
/** A checksum only where the store's API needs one: the newer ones are not known to every S3-compatible store. */
const CHECKSUMS = 'WHEN_REQUIRED';/**
 * The client warns on the console for every write that fails, and says
 * nothing in it; the failure is answered to the caller instead.
 */
const QUIET = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined };

export interface S3MediaStoreSettings {
  readonly bucket: string;
  readonly region: string;
  /**
   * Another endpoint than AWS S3's own for the region: an S3-compatible
   * store's, or LocalStack's. The bucket is then named in the path, which
   * every such store answers.
   */
  readonly endpoint?: string | undefined;
  /** The bucket's own keys. */
  readonly credentials: { readonly accessKeyId: string; readonly secretAccessKey: string };
  readonly requestTimeoutMs?: number | undefined;
  readonly stallTimeoutMs?: number | undefined;
}

function keyOf({ fleetId, mediaId, number }: MediaObject): string {
  return `${fleetId}/${mediaId}/${String(number)}`;
}

function unavailable(): Result<never, MediaStoreUnavailable> {
  return err({ kind: 'mediaStoreUnavailable' });
}

/** Why a feed gave the store less than the object. */
type FeedFailure = { readonly kind: 'lengthNotAsStated' } | { readonly kind: 'streamFailed'; readonly error: unknown };

interface Feed {
  readonly bytes: AsyncGenerator<Uint8Array>;
  failure(): FeedFailure | undefined;
}

/**
 * The stream as the store is given it. The last chunk is held back until the
 * stream ended at its stated length, so the store never holds every byte of
 * an object whose stream is longer, shorter or failing: the feed stops the
 * upload instead, and the store keeps nothing of it.
 */
function feedOf(content: MediaObjectContent, stopUpload: () => void): Feed {
  let failure: FeedFailure | undefined;

  async function* bytes(): AsyncGenerator<Uint8Array> {
    let held: Uint8Array | undefined;
    let taken = 0;
    try {
      for await (const chunk of content.bytes) {
        taken += chunk.length;
        if (taken > content.length) {
          break;
        }
        if (held !== undefined) {
          yield held;
        }
        held = chunk;
      }
    } catch (error) {
      failure = { kind: 'streamFailed', error };
    }
    if (failure === undefined && taken !== content.length) {
      failure = { kind: 'lengthNotAsStated' };
    }
    if (failure !== undefined) {
      stopUpload();
      return;
    }
    if (held !== undefined) {
      yield held;
    }
  }

  return { bytes: bytes(), failure: () => failure };
}

/** The answered object's bytes, chunk by chunk. Stopping early closes the connection they come over. */
async function* bytesOf(body: AsyncIterable<unknown>): AsyncGenerator<Uint8Array> {
  for await (const chunk of body) {
    if (!(chunk instanceof Uint8Array)) {
      throw new Error('The media store answered an object in something other than bytes.');
    }
    yield chunk;
  }
}

export function createS3MediaStore(settings: S3MediaStoreSettings): MediaStore {
  const requestTimeoutMs = settings.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const s3 = new S3Client({
    region: settings.region,
    endpoint: settings.endpoint,
    forcePathStyle: settings.endpoint !== undefined,
    credentials: settings.credentials,
    maxAttempts: MAX_ATTEMPTS,
    requestChecksumCalculation: CHECKSUMS,
    responseChecksumValidation: CHECKSUMS,
    requestHandler: { connectionTimeout: requestTimeoutMs, socketTimeout: settings.stallTimeoutMs ?? DEFAULT_STALL_TIMEOUT_MS },
    logger: QUIET,
  });

  /**
   * A call that must answer within the request timeout. The timer stops with
   * the answer, so the stream a read answers goes on after it.
   */
  const answered = async <T>(call: (abortSignal: AbortSignal) => Promise<T>): Promise<T> => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, requestTimeoutMs);
    try {
      return await call(controller.signal);
    } finally {
      clearTimeout(timer);
    }
  };

  const deleteOne = async (object: MediaObject): Promise<void> => {
    await answered((abortSignal) => s3.send(new DeleteObjectCommand({ Bucket: settings.bucket, Key: keyOf(object) }), { abortSignal }));
  };

  return {
    write: async (object, content) => {
      const upload = new AbortController();
      const feed = feedOf(content, () => {
        upload.abort();
      });
      const body = Readable.from(feed.bytes, { objectMode: false });
      let isStored = true;
      try {
        await s3.send(
          new PutObjectCommand({ Bucket: settings.bucket, Key: keyOf(object), Body: body, ContentLength: content.length }),
          { abortSignal: upload.signal },
        );
      } catch {
        isStored = false;
      } finally {
        // The stream is let go of whatever happened, so its source is closed.
        body.destroy();
      }
      const failure = feed.failure();
      if (failure?.kind === 'streamFailed') {
        throw failure.error;
      }
      if (failure !== undefined) {
        return err({ kind: 'mediaLengthNotAsStated' });
      }
      return isStored ? ok(undefined) : unavailable();
    },

    read: async (object) => {
      let body: unknown;
      try {
        const answer = await answered((abortSignal) => s3.send(new GetObjectCommand({ Bucket: settings.bucket, Key: keyOf(object) }), { abortSignal }));
        body = answer.Body;
      } catch (error) {
        return error instanceof NoSuchKey ? err({ kind: 'mediaObjectMissing' }) : unavailable();
      }
      if (!(body instanceof Readable)) {
        throw new Error('The media store answered an object without its bytes.');
      }
      const stream: MediaByteStream = bytesOf(body);
      return ok(stream);
    },

    delete: async (objects) => {
      try {
        for (let start = 0; start < objects.length; start += DELETES_AT_ONCE) {
          await Promise.all(objects.slice(start, start + DELETES_AT_ONCE).map(deleteOne));
        }
      } catch {
        return unavailable();
      }
      return ok(undefined);
    },
  };
}

/**
 * The media store on S3-compatible object storage (decision 0076; the media
 * design, R14): `PutObject`, `GetObject` and `DeleteObject` in the
 * installation's one bucket, with the bucket's own keys, and
 * `ListObjectsV2` under one fleet's prefix to settle a restored fleet (5.6).
 * An object's key is its fleet id, then its media id, then its number. It
 * asks only what every S3-compatible store answers: no checksum the store
 * must know, no upload in parts and no delete of many objects in one call. The store's
 * refusals and silences are answers, never thrown: each is
 * `mediaStoreUnavailable`.
 */
import { Readable } from 'node:stream';

import { idSchema, type FleetId } from '@aeolus-fleet/common';
import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, NoSuchKey, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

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
  /** Where a call the store refused or left unanswered is told, so an operator sees why: none, and it is told nowhere. */
  readonly log?: MediaStoreLog | undefined;
}

/** A call the store refused or left unanswered: which call, for which fleet, and the store's own name for the error. Never a key, a name or a byte of a file. */
export interface MediaStoreLog {
  warn(fields: { mediaStoreCall: 'write' | 'read' | 'delete' | 'list'; fleetId: FleetId; mediaStoreError: string }, message: string): void;
}

const UNAVAILABLE_MESSAGE = 'the media store refused the call or did not answer it: the call is answered MEDIA_STORE_UNAVAILABLE';

/**
 * The store's own name for an error: the S3 error code a store answered,
 * such as NoSuchBucket or AccessDenied; the system's code for a connection
 * that failed, such as ECONNREFUSED; else the error's name, such as
 * TimeoutError or AbortError. Never its message, which may quote a key.
 */
function errorName(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'unknown';
  }
  const code = 'code' in error ? error.code : undefined;
  return error.name === 'Error' && typeof code === 'string' ? code : error.name;
}

function keyOf({ fleetId, mediaId, number }: MediaObject): string {
  return `${fleetId}/${mediaId}/${String(number)}`;
}

/** The object a key of the fleet names: its media id and its number after the fleet's prefix. None for a key core never writes. */
function objectOfKey(fleetId: FleetId, key: string): MediaObject | undefined {
  const [mediaId, number, ...rest] = key.slice(fleetId.length + 1).split('/');
  const media = idSchema('media').safeParse(mediaId);
  const parsed = Number(number);
  return media.success && rest.length === 0 && Number.isInteger(parsed) && parsed >= 1 ? { fleetId, mediaId: media.data, number: parsed } : undefined;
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

  const told = (mediaStoreCall: 'write' | 'read' | 'delete' | 'list', at: { fleetId: FleetId; error: unknown }): void => {
    settings.log?.warn({ mediaStoreCall, fleetId: at.fleetId, mediaStoreError: errorName(at.error) }, UNAVAILABLE_MESSAGE);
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
      // A deadline the write may not pass: it is stopped then, so the store keeps nothing of it.
      const left = content.withinMs;
      if (left !== undefined && left <= 0) {
        return unavailable();
      }
      const deadline = left === undefined ? undefined : setTimeout(() => { upload.abort(); }, left);
      const body = Readable.from(feed.bytes, { objectMode: false });
      let failure: { error: unknown } | undefined;
      try {
        await s3.send(
          new PutObjectCommand({ Bucket: settings.bucket, Key: keyOf(object), Body: body, ContentLength: content.length }),
          { abortSignal: upload.signal },
        );
      } catch (error) {
        failure = { error };
      } finally {
        clearTimeout(deadline);
        // The stream is let go of whatever happened, so its source is closed.
        body.destroy();
      }
      const fed = feed.failure();
      if (fed?.kind === 'streamFailed') {
        throw fed.error;
      }
      if (fed !== undefined) {
        return err({ kind: 'mediaLengthNotAsStated' });
      }
      if (failure !== undefined) {
        told('write', { fleetId: object.fleetId, error: failure.error });
        return unavailable();
      }
      return ok(undefined);
    },

    read: async (object) => {
      let body: unknown;
      let length: number | undefined;
      try {
        const answer = await answered((abortSignal) => s3.send(new GetObjectCommand({ Bucket: settings.bucket, Key: keyOf(object) }), { abortSignal }));
        body = answer.Body;
        length = answer.ContentLength;
      } catch (error) {
        if (error instanceof NoSuchKey) {
          return err({ kind: 'mediaObjectMissing' });
        }
        told('read', { fleetId: object.fleetId, error });
        return unavailable();
      }
      if (!(body instanceof Readable) || length === undefined) {
        throw new Error('The media store answered an object without its bytes or its length.');
      }
      const stream: MediaByteStream = bytesOf(body);
      return ok({ bytes: stream, length });
    },

    delete: async (objects) => {
      try {
        for (let start = 0; start < objects.length; start += DELETES_AT_ONCE) {
          await Promise.all(objects.slice(start, start + DELETES_AT_ONCE).map(deleteOne));
        }
      } catch (error) {
        const [first] = objects;
        if (first !== undefined) {
          told('delete', { fleetId: first.fleetId, error });
        }
        return unavailable();
      }
      return ok(undefined);
    },

    list: async (fleetId, { after, limit }) => {
      try {
        const answer = await answered((abortSignal) =>
          s3.send(new ListObjectsV2Command({ Bucket: settings.bucket, Prefix: `${fleetId}/`, MaxKeys: limit, ...(after === undefined ? {} : { StartAfter: keyOf(after) }) }), { abortSignal }),
        );
        const objects = (answer.Contents ?? []).flatMap((listed) => {
          const object = listed.Key === undefined ? undefined : objectOfKey(fleetId, listed.Key);
          return object === undefined ? [] : [object];
        });
        return ok(objects);
      } catch (error) {
        told('list', { fleetId, error });
        return unavailable();
      }
    },
  };
}

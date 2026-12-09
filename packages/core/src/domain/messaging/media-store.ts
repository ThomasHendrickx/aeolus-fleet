/**
 * Outbound port: the media store, where the bytes of media files live
 * (decision 0076; the media design, R14). Core writes an object from a
 * stream, reads one as a stream and deletes objects. It lists a fleet's
 * objects only to settle a restored fleet (the media design, 5.6), never to
 * find what to delete. Every object is named by its fleet first, and the adapter builds
 * the key from it, so no caller names another fleet's object. Called outside
 * every transaction, each call within the adapter's timeouts.
 */
import type { FleetId, MediaId } from '@aeolus-fleet/common';

import type { Result } from '../shared/result.js';

/** One object of a media file in the store. */
export interface MediaObject {
  readonly fleetId: FleetId;
  readonly mediaId: MediaId;
  /** The number of the media file's object, 1 first: a file stored again takes the next. */
  readonly number: number;
}

/** Bytes as a stream of chunks, read with back pressure: the next chunk is made when it is asked for. */
export type MediaByteStream = AsyncIterable<Uint8Array>;

/** An object as the store answers it: its bytes as a stream, and how many it holds, known before the first one. */
export interface StoredObject {
  readonly bytes: MediaByteStream;
  readonly length: number;
}

/** What a write stores: the stream, and how many bytes it gives, known before the first one. */
export interface MediaObjectContent {
  readonly bytes: MediaByteStream;
  readonly length: number;
  /** How long from the call the write may take before it stores nothing: one still under way then is stopped; 0 or less, it is refused. */
  readonly withinMs?: number;
}

/** The store refused, failed or did not answer in time: nothing changed there that core counts on. */
export interface MediaStoreUnavailable {
  readonly kind: 'mediaStoreUnavailable';
}

/** The store holds no such object. */
export interface MediaObjectMissing {
  readonly kind: 'mediaObjectMissing';
}

/** The stream ended before its stated length, or gave more bytes than it. */
export interface MediaLengthNotAsStated {
  readonly kind: 'mediaLengthNotAsStated';
}

export interface MediaStore {
  /**
   * Stores the object once the stream gave exactly its stated length; a
   * stream of another length stores none. A stream that fails is thrown on
   * as its own error, and stores none either. A write not finished by its
   * deadline stores none and answers unavailable.
   */
  write(object: MediaObject, content: MediaObjectContent): Promise<Result<void, MediaLengthNotAsStated | MediaStoreUnavailable>>;
  /** The object's bytes as a stream, with how many it holds. A store that stops giving them mid stream fails the stream. */
  read(object: MediaObject): Promise<Result<StoredObject, MediaObjectMissing | MediaStoreUnavailable>>;
  /** Deletes the objects. One the store no longer holds is deleted already, so a delete can be done again. */
  delete(objects: readonly MediaObject[]): Promise<Result<void, MediaStoreUnavailable>>;
  /** Up to `limit` of the fleet's objects in key order, after the one given; none past the last. */
  list(fleetId: FleetId, page: { after?: MediaObject; limit: number }): Promise<Result<MediaObject[], MediaStoreUnavailable>>;
}

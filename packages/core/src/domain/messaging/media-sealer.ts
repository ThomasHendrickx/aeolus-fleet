/**
 * Outbound port: seals and unseals the bytes of a sealed fleet's media files
 * as they stream (decision 0076, 0068; the media design, R17). The plain
 * bytes go in chunks of 64 KiB, each sealed on its own and bound to its
 * fleet, its media file, its place and whether it is the last, so a chunk
 * cut, reordered or moved to another media file or fleet does not open, and
 * no plain byte of a chunk is given before that chunk is checked.
 */
import type { FleetId, MediaId } from '@aeolus-fleet/common';

import type { MediaCheckValues } from './media-check-value.js';
import type { MediaByteStream } from './media-store.js';
import type { DataKey } from './payload-sealer.js';

/** How many plain bytes one sealed chunk holds. */
export const MEDIA_SEAL_CHUNK_BYTES = 64 * 1024;

/** The kind of the error an unsealed stream fails with when a chunk does not open. */
const NOT_OPENED = 'mediaSealNotOpened';

/** What a media file's bytes are sealed for: the data key, the media file in its fleet, and the nonce prefix kept with its row. */
export interface MediaSealInput {
  readonly key: DataKey;
  readonly file: { readonly fleetId: FleetId; readonly mediaId: MediaId };
  readonly noncePrefix: Uint8Array<ArrayBuffer>;
}

export interface MediaSealer {
  /** A new random nonce prefix for a media file, kept with its row. */
  noncePrefix(): Uint8Array<ArrayBuffer>;
  /** How many bytes the sealed object of a file of that many plain bytes holds. */
  sealedLength(plainBytes: number): number;
  /** The plain stream sealed, chunk by chunk, as it is read. */
  seal(input: MediaSealInput, plain: MediaByteStream): MediaByteStream;
  /**
   * The sealed stream unsealed, chunk by chunk, as it is read. A chunk that
   * does not open, one out of its place and a stream that ends before its
   * last chunk fail the stream with an error {@link isMediaSealNotOpened}
   * knows, before a byte of that chunk is given.
   */
  unseal(input: MediaSealInput, sealed: MediaByteStream): MediaByteStream;
  /** The check values of a media file sealed under the key: an HMAC-SHA-256 of its plain bytes, so a copy of the database confirms no guessed file. */
  checkValues(key: DataKey): MediaCheckValues;
}

/** The error an unsealed stream fails with when a chunk does not open. */
export function mediaSealNotOpened(): Error & { kind: typeof NOT_OPENED } {
  return Object.assign(new Error('A sealed chunk of the media file did not open'), { kind: NOT_OPENED } as const);
}

export function isMediaSealNotOpened(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'kind' in error && error.kind === NOT_OPENED;
}

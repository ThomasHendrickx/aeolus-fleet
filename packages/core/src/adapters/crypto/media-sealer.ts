/**
 * Seals media files with AES-256-GCM in chunks of 64 KiB (decision 0076,
 * R17). Each chunk's 96-bit nonce is the file's random 7-byte prefix, the
 * chunk's number in 4 bytes and 1 byte marking the last chunk; its
 * additional data names the version, the fleet and the media file. So a
 * chunk opens only under its key, for its file, at its place, and a file cut
 * at a chunk boundary is told by its missing last chunk. A file of no bytes
 * is one empty last chunk.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

import type { MediaCheckValues } from '../../domain/messaging/media-check-value.js';
import { MEDIA_SEAL_CHUNK_BYTES, mediaSealNotOpened, type MediaSealer, type MediaSealInput } from '../../domain/messaging/media-sealer.js';
import type { MediaByteStream } from '../../domain/messaging/media-store.js';

const CIPHER = 'aes-256-gcm';
const PREFIX_BYTES = 7;
const TAG_BYTES = 16;
const SEALED_CHUNK_BYTES = MEDIA_SEAL_CHUNK_BYTES + TAG_BYTES;
const VERSION = 'aeolus/v1';
/** What the check value's key is made for, so it is never the data key itself. */
const CHECK_KEY_TEXT = `${VERSION} media check value`;

function nonceOf(prefix: Uint8Array, chunk: { number: number; isLast: boolean }): Buffer {
  const nonce = Buffer.alloc(PREFIX_BYTES + 5);
  nonce.set(prefix.subarray(0, PREFIX_BYTES), 0);
  nonce.writeUInt32BE(chunk.number, PREFIX_BYTES);
  nonce.writeUInt8(chunk.isLast ? 1 : 0, PREFIX_BYTES + 4);
  return nonce;
}

/** Ids never hold a NUL, so the parts cannot run into each other. */
function additionalDataOf({ file }: MediaSealInput): Buffer {
  return Buffer.from([VERSION, file.fleetId, file.mediaId].join('\0'), 'utf8');
}

/**
 * The stream in pieces of exactly `size` bytes, the last one shorter; each
 * piece is told whether it is the last, which is known once the next byte
 * comes or the stream ends. An empty stream is one empty last piece.
 */
async function* piecesOf(stream: MediaByteStream, size: number): AsyncGenerator<{ bytes: Buffer; isLast: boolean }> {
  let held = Buffer.alloc(0);
  for await (const chunk of stream) {
    held = held.length === 0 ? Buffer.from(chunk) : Buffer.concat([held, chunk]);
    // A full piece is given only once a byte after it came, so it is known not to be the last.
    while (held.length > size) {
      yield { bytes: held.subarray(0, size), isLast: false };
      held = held.subarray(size);
    }
  }
  yield { bytes: held, isLast: true };
}

function sealChunk(input: MediaSealInput, chunk: { bytes: Buffer; number: number; isLast: boolean }): Buffer {
  const cipher = createCipheriv(CIPHER, input.key.material, nonceOf(input.noncePrefix, chunk), { authTagLength: TAG_BYTES });
  cipher.setAAD(additionalDataOf(input));
  return Buffer.concat([cipher.update(chunk.bytes), cipher.final(), cipher.getAuthTag()]);
}

function openChunk(input: MediaSealInput, chunk: { bytes: Buffer; number: number; isLast: boolean }): Buffer {
  const tagStart = chunk.bytes.length - TAG_BYTES;
  if (tagStart < 0) {
    throw mediaSealNotOpened();
  }
  const decipher = createDecipheriv(CIPHER, input.key.material, nonceOf(input.noncePrefix, chunk), { authTagLength: TAG_BYTES });
  decipher.setAAD(additionalDataOf(input));
  decipher.setAuthTag(chunk.bytes.subarray(tagStart));
  try {
    return Buffer.concat([decipher.update(chunk.bytes.subarray(0, tagStart)), decipher.final()]);
  } catch {
    // GCM's final() throws when the tag does not match: another key, file or fleet, another place, or damaged.
    throw mediaSealNotOpened();
  }
}

export const aesGcmMediaSealer: MediaSealer = {
  noncePrefix: () => new Uint8Array(randomBytes(PREFIX_BYTES)),

  sealedLength: (plainBytes) => plainBytes + TAG_BYTES * Math.max(1, Math.ceil(plainBytes / MEDIA_SEAL_CHUNK_BYTES)),

  seal: (input, plain) =>
    (async function* sealing() {
      let number = 0;
      for await (const piece of piecesOf(plain, MEDIA_SEAL_CHUNK_BYTES)) {
        yield new Uint8Array(sealChunk(input, { ...piece, number }));
        number += 1;
      }
    })(),

  unseal: (input, sealed) =>
    (async function* unsealing() {
      let number = 0;
      for await (const piece of piecesOf(sealed, SEALED_CHUNK_BYTES)) {
        // A piece shorter than a sealed chunk can only be the last: one that says otherwise does not open.
        yield new Uint8Array(openChunk(input, { ...piece, number }));
        number += 1;
      }
    })(),

  checkValues: (key): MediaCheckValues => ({
    begin: () => {
      const checkKey = createHmac('sha256', key.material).update(CHECK_KEY_TEXT, 'utf8').digest();
      const hmac = createHmac('sha256', checkKey);
      return {
        add: (chunk) => {
          hmac.update(chunk);
        },
        end: () => hmac.digest('hex'),
      };
    },
  }),
};

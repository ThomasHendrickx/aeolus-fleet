import { randomBytes } from 'node:crypto';

import { idSchema, type FleetId, type MediaId } from '@aeolus-fleet/common';
import { describe, expect, it } from 'vitest';

import { bytesOf, inChunks, someBytes } from '../../../test/support/media-bytes.js';
import { isMediaSealNotOpened, MEDIA_SEAL_CHUNK_BYTES } from '../../domain/messaging/media-sealer.js';
import { aesGcmMediaSealer } from './media-sealer.js';

// AES-256-GCM in chunks of 64 KiB (decision 0076, R17): each chunk opens only
// under its key, for its fleet, its media file and its place.

const FLEET: FleetId = 'flt_01m62dg2f1v5nndyp9ft549m90';
const OTHER_FLEET: FleetId = 'flt_01m62dg2f1v5nndyp9ft549m93';
const MEDIA: MediaId = 'med_01m9b0d2f1v5nndyp9ft549m90';
const OTHER_MEDIA: MediaId = 'med_01m9b0d2f1v5nndyp9ft549m91';
const KEY = { id: idSchema('dataKey').parse('dky_01m9b0d2f1v5nndyp9ft549m90'), material: new Uint8Array(randomBytes(32)) };
const OTHER_KEY = { id: idSchema('dataKey').parse('dky_01m9b0d2f1v5nndyp9ft549m91'), material: new Uint8Array(randomBytes(32)) };
const SEALED_CHUNK = MEDIA_SEAL_CHUNK_BYTES + 16;

const noncePrefix = aesGcmMediaSealer.noncePrefix();

function input(overrides: Partial<{ key: typeof KEY; fleetId: FleetId; mediaId: MediaId }> = {}) {
  return { key: overrides.key ?? KEY, file: { fleetId: overrides.fleetId ?? FLEET, mediaId: overrides.mediaId ?? MEDIA }, noncePrefix };
}

async function sealed(plain: Uint8Array): Promise<Uint8Array> {
  return bytesOf(aesGcmMediaSealer.seal(input(), inChunks(plain)));
}

async function opened(sealedBytes: Uint8Array, overrides: Parameters<typeof input>[0] = {}): Promise<Uint8Array> {
  return bytesOf(aesGcmMediaSealer.unseal(input(overrides), inChunks(sealedBytes)));
}

async function refusal(sealedBytes: Uint8Array, overrides: Parameters<typeof input>[0] = {}): Promise<unknown> {
  return opened(sealedBytes, overrides).then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe('the AES-256-GCM media sealer (decision 0076, R17)', () => {
  it.each([0, 1, MEDIA_SEAL_CHUNK_BYTES - 1, MEDIA_SEAL_CHUNK_BYTES, MEDIA_SEAL_CHUNK_BYTES + 1, 3 * MEDIA_SEAL_CHUNK_BYTES + 77])('seals %i bytes to the length it states, and opens them as they were', async (length) => {
    const plain = someBytes(length, 5);

    const sealedBytes = await sealed(plain);

    expect(sealedBytes.length).toBe(aesGcmMediaSealer.sealedLength(length));
    expect(await opened(sealedBytes)).toEqual(plain);
  });

  it('holds no plain byte in what it seals', async () => {
    const plain = someBytes(2 * MEDIA_SEAL_CHUNK_BYTES, 6);

    expect(Buffer.from(await sealed(plain)).includes(Buffer.from(plain.subarray(0, 32)))).toBe(false);
  });

  it.each([
    { what: 'another data key', overrides: { key: OTHER_KEY } },
    { what: 'another fleet', overrides: { fleetId: OTHER_FLEET } },
    { what: 'another media file', overrides: { mediaId: OTHER_MEDIA } },
  ])('does not open under $what', async ({ overrides }) => {
    expect(isMediaSealNotOpened(await refusal(await sealed(someBytes(100, 7)), overrides))).toBe(true);
  });

  it('does not open with two chunks swapped', async () => {
    const sealedBytes = await sealed(someBytes(3 * MEDIA_SEAL_CHUNK_BYTES, 8));
    const swapped = Buffer.concat([sealedBytes.subarray(SEALED_CHUNK, 2 * SEALED_CHUNK), sealedBytes.subarray(0, SEALED_CHUNK), sealedBytes.subarray(2 * SEALED_CHUNK)]);

    expect(isMediaSealNotOpened(await refusal(new Uint8Array(swapped)))).toBe(true);
  });

  it('does not open cut at a chunk boundary, so a file cut short never reads as a shorter one', async () => {
    const sealedBytes = await sealed(someBytes(2 * MEDIA_SEAL_CHUNK_BYTES + 5, 9));

    expect(isMediaSealNotOpened(await refusal(sealedBytes.subarray(0, 2 * SEALED_CHUNK)))).toBe(true);
  });

  it('does not open cut inside a chunk, nor with a byte changed', async () => {
    const sealedBytes = await sealed(someBytes(100, 10));
    const changed = new Uint8Array(sealedBytes);
    changed[3] = (changed[3] ?? 0) ^ 1;

    expect(isMediaSealNotOpened(await refusal(sealedBytes.subarray(0, sealedBytes.length - 1)))).toBe(true);
    expect(isMediaSealNotOpened(await refusal(changed))).toBe(true);
  });

  it('makes check values that tell bytes apart under one key, and differ under another key', () => {
    const valueOf = (key: typeof KEY, bytes: Uint8Array) => {
      const running = aesGcmMediaSealer.checkValues(key).begin();
      running.add(bytes);
      return running.end();
    };

    expect(valueOf(KEY, someBytes(10, 1))).toBe(valueOf(KEY, someBytes(10, 1)));
    expect(valueOf(KEY, someBytes(10, 1))).not.toBe(valueOf(KEY, someBytes(10, 2)));
    expect(valueOf(KEY, someBytes(10, 1))).not.toBe(valueOf(OTHER_KEY, someBytes(10, 1)));
  });
});

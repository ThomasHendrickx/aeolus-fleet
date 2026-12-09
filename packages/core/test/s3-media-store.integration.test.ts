import { setTimeout as wait } from 'node:timers/promises';

import { CreateBucketCommand, GetObjectCommand, ListObjectsV2Command, NoSuchKey, S3Client } from '@aws-sdk/client-s3';
import type { FleetId, MediaId } from '@aeolus-fleet/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createS3MediaStore } from '../src/adapters/s3/s3-media-store.js';
import type { MediaObject } from '../src/domain/messaging/media-store.js';
import { unwrap } from '../src/testing/result.js';
import { startLocalStack, type StartedLocalStack } from './support/localstack.js';
import { inChunks, someBytes } from './support/media-bytes.js';
import { describeMediaStore, type MediaStoreWorld } from './support/media-store-contract.js';
import { startOutageRelay, type OutageRelay } from './support/outage-relay.js';

const REGION = 'eu-central-1';
const CREDENTIALS = { accessKeyId: 'test', secretAccessKey: 'test' };
const FLEET: FleetId = 'flt_01m62dg2f1v5nndyp9ft549m90';
const MEDIA: MediaId = 'med_01m9b0d2f1v5nndyp9ft549m90';
const SHORT_TIMEOUT_MS = 500;
/** More bytes than a connection holds waiting, so a read is still under way after its first chunk. */
const LARGE_BYTES = 16 * 1024 * 1024;

let localStack: StartedLocalStack;
let relay: OutageRelay;
/** Reads the bucket beside the adapter, straight at LocalStack. */
let bucketOwner: S3Client;
let buckets = 0;

beforeAll(async () => {
  localStack = await startLocalStack();
  relay = await startOutageRelay(localStack.s3Endpoint);
  bucketOwner = new S3Client({ endpoint: localStack.s3Endpoint, region: REGION, credentials: CREDENTIALS, forcePathStyle: true });
});

afterAll(async () => {
  bucketOwner.destroy();
  await relay.close();
  await localStack.stop();
});

async function aBucket(): Promise<string> {
  buckets += 1;
  const bucket = `media-${String(buckets)}`;
  await bucketOwner.send(new CreateBucketCommand({ Bucket: bucket, CreateBucketConfiguration: { LocationConstraint: REGION } }));
  return bucket;
}

function keyOf({ fleetId, mediaId, number }: MediaObject): string {
  return `${fleetId}/${mediaId}/${String(number)}`;
}

async function storedIn(bucket: string, object: MediaObject): Promise<Uint8Array | undefined> {
  try {
    const answer = await bucketOwner.send(new GetObjectCommand({ Bucket: bucket, Key: keyOf(object) }));
    return await answer.Body?.transformToByteArray();
  } catch (error) {
    if (error instanceof NoSuchKey) {
      return undefined;
    }
    throw error;
  }
}

async function keysIn(bucket: string): Promise<readonly string[]> {
  const listed = await bucketOwner.send(new ListObjectsV2Command({ Bucket: bucket }));
  return (listed.Contents ?? []).map((object) => object.Key ?? '').sort();
}

async function aWorld(): Promise<MediaStoreWorld> {
  relay.comeBack();
  const bucket = await aBucket();
  return {
    store: createS3MediaStore({ bucket, region: REGION, endpoint: relay.endpoint, credentials: CREDENTIALS }),
    stored: (object) => storedIn(bucket, object),
    keys: () => keysIn(bucket),
    goDown: () => {
      relay.goDown();
    },
    comeBack: () => {
      relay.comeBack();
    },
  };
}

describeMediaStore('the S3 media store on LocalStack', aWorld);

describe('what the S3 media store tells its log (decision 0076; the media design, scenario 39)', () => {
  it("logs why it answered unavailable at warn: the call, the fleet and the store's error name, never the file's name or a byte of it", async () => {
    const lines: { fields: unknown; message: string }[] = [];
    const store = createS3MediaStore({
      bucket: 'no-such-bucket',
      region: REGION,
      endpoint: relay.endpoint,
      credentials: CREDENTIALS,
      log: {
        warn: (fields, message) => {
          lines.push({ fields, message });
        },
      },
    });
    const object: MediaObject = { fleetId: FLEET, mediaId: MEDIA, number: 1 };
    const bytes = someBytes(100);

    const written = await store.write(object, { bytes: inChunks(bytes), length: bytes.length });
    const read = await store.read(object);
    const deleted = await store.delete([object]);

    expect([written.isOk, read.isOk, deleted.isOk]).toEqual([false, false, false]);
    const message = 'the media store refused the call or did not answer it: the call is answered MEDIA_STORE_UNAVAILABLE';
    expect(lines).toEqual([
      { fields: { mediaStoreCall: 'write', fleetId: FLEET, mediaStoreError: 'NoSuchBucket' }, message },
      { fields: { mediaStoreCall: 'read', fleetId: FLEET, mediaStoreError: 'NoSuchBucket' }, message },
      { fields: { mediaStoreCall: 'delete', fleetId: FLEET, mediaStoreError: 'NoSuchBucket' }, message },
    ]);
  });

  it('logs nothing for a call that succeeds, nor for an object the store no longer holds', async () => {
    const lines: unknown[] = [];
    const store = createS3MediaStore({ bucket: await aBucket(), region: REGION, endpoint: relay.endpoint, credentials: CREDENTIALS, log: { warn: (fields) => lines.push(fields) } });
    const object: MediaObject = { fleetId: FLEET, mediaId: MEDIA, number: 1 };

    expect((await store.read(object)).isOk).toBe(false);
    expect((await store.write(object, { bytes: inChunks(someBytes(10)), length: 10 })).isOk).toBe(true);

    expect(lines).toEqual([]);
  });
});

describe('the S3 media store when the store does not answer in time (decision 0076, R14)', () => {
  it('answers unavailable for a write, a read and a delete the store leaves unanswered', async () => {
    const bucket = await aBucket();
    const store = createS3MediaStore({
      bucket,
      region: REGION,
      endpoint: relay.endpoint,
      credentials: CREDENTIALS,
      requestTimeoutMs: SHORT_TIMEOUT_MS,
      stallTimeoutMs: SHORT_TIMEOUT_MS,
    });
    const object: MediaObject = { fleetId: FLEET, mediaId: MEDIA, number: 1 };
    const bytes = someBytes(100);
    relay.goSilent();

    const written = await store.write(object, { bytes: inChunks(bytes), length: bytes.length });
    const read = await store.read(object);
    const deleted = await store.delete([object]);

    relay.comeBack();
    expect([written, read, deleted]).toEqual([
      { isOk: false, error: { kind: 'mediaStoreUnavailable' } },
      { isOk: false, error: { kind: 'mediaStoreUnavailable' } },
      { isOk: false, error: { kind: 'mediaStoreUnavailable' } },
    ]);
    expect(await keysIn(bucket)).toEqual([]);
  });

  it('goes on reading an object past the time the store has to answer, while its bytes keep coming (R14, R15)', async () => {
    const bucket = await aBucket();
    const store = createS3MediaStore({ bucket, region: REGION, endpoint: relay.endpoint, credentials: CREDENTIALS, requestTimeoutMs: SHORT_TIMEOUT_MS });
    const object: MediaObject = { fleetId: FLEET, mediaId: MEDIA, number: 1 };
    const bytes = someBytes(LARGE_BYTES);
    unwrap(await store.write(object, { bytes: inChunks(bytes), length: bytes.length }));

    const chunks: Uint8Array[] = [];
    for await (const chunk of unwrap(await store.read(object)).bytes) {
      if (chunks.length === 0) {
        await wait(2 * SHORT_TIMEOUT_MS);
      }
      chunks.push(chunk);
    }

    expect(Buffer.concat(chunks).equals(bytes)).toBe(true);
  });
});

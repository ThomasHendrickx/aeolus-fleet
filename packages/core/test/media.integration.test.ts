import { createFetchMedia } from '../src/domain/messaging/fetch-media.js';
import { createPrismaDeliveryRepository } from '../src/adapters/prisma/messaging.js';
import { createPrismaExchangeRollups } from '../src/adapters/prisma/exchange-rollups.js';
import { bytesOf } from './support/media-bytes.js';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

import { CreateBucketCommand, GetObjectCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { createIdGenerator, idSchema, MEDIA_FILE_MAX_BYTES, type MediaMetadata } from '@aeolus-fleet/common';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { sha256MediaCheckValues } from '../src/adapters/crypto/media-check-values.js';
import { createPrismaClientTellingStatements, type PrismaClient } from '../src/adapters/prisma/client.js';
import { createPrismaFleetRemoval } from '../src/adapters/prisma/fleet-removal.js';
import { createPrismaHistoryPruner } from '../src/adapters/prisma/history-pruner.js';
import { createPrismaMediaFileRepository } from '../src/adapters/prisma/media.js';
import { createPrismaUnitOfWork } from '../src/adapters/prisma/unit-of-work.js';
import { createS3MediaStore } from '../src/adapters/s3/s3-media-store.js';
import { createApp } from '../src/app.js';
import type { MediaStore } from '../src/domain/messaging/media-store.js';
import { DEFAULT_MEDIA_TRANSFERS_AT_ONCE, mediaTransfers } from '../src/domain/messaging/media-transfers.js';
import { createPutMedia, type MediaToPut } from '../src/domain/messaging/put-media.js';
import { UNDELIVERABLE_AT_ATTEMPT } from '../src/domain/messaging/delivery.js';
import { createResendDelivery } from '../src/domain/messaging/resend-delivery.js';
import { createSendMessage } from '../src/domain/messaging/send-message.js';
import { createReceiveDeliveries } from '../src/domain/messaging/receive-deliveries.js';
import { createPushReceiveDeliveries } from '../src/domain/messaging/push-receive-deliveries.js';
import { createReadRecord } from '../src/domain/messaging/read-record.js';
import { createReadExchange } from '../src/domain/messaging/read-exchange.js';
import { createReadMeeting } from '../src/domain/messaging/read-meeting.js';
import { readCall } from '../src/domain/messaging/call-round.js';
import { heldForList } from '../src/domain/messaging/data-keys.js';
import { createReadReachOf } from '../src/domain/registry/read-reach.js';
import { createTurnOnSealing } from '../src/domain/messaging/turn-on-sealing.js';
import { aesGcmPayloadSealer } from '../src/adapters/crypto/payload-sealer.js';
import { sha256Hasher } from '../src/adapters/crypto/secrets.js';
import { ageRecoveryKeys } from '../src/adapters/crypto/age-recovery-keys.js';
import { createPrismaFleetSealingRepository } from '../src/adapters/prisma/sealings.js';
import { createPrismaFeatureFlagRepository } from '../src/adapters/prisma/feature-flags.js';
import type { Crew, ShipCaller } from '../src/domain/shared/caller.js';
import { newKey } from '../src/testing/keys.js';
import { refusalOf, unwrap } from '../src/testing/result.js';
import { createUseCases } from '../src/wiring.js';
import { assertIndexedPlan } from './support/assert-indexed-plan.js';
import { agentCaller, FLEET_URL, operatorCaller, secretOf } from './support/core-fixtures.js';
import { createInMemoryKeyVault } from './support/in-memory-key-vault.js';
import { startLocalStack, type StartedLocalStack } from './support/localstack.js';
import { inChunks, someBytes } from './support/media-bytes.js';
import { withOperatorLogin } from './support/operator-login.js';
import { startOutageRelay, type OutageRelay } from './support/outage-relay.js';
import { createPostgresCore, type PostgresCore } from './support/postgres-core.js';
import { unsealedFleetsOnly } from './support/sealing.js';

// A put on a real Postgres and a LocalStack bucket (decision 0076; the media
// design, R3 to R5 and R20): the media file, the fleet's usage and
// MediaStored commit together, after the bucket holds every byte.

const REGION = 'eu-central-1';
const CREDENTIALS = { accessKeyId: 'test', secretAccessKey: 'test' };
const KB = 1024;
const MB = 1024 * KB;
const MODEL = 'claude-opus-5-5';

class RolledBack extends Error {}

let localStack: StartedLocalStack;
let relay: OutageRelay;
/** Reads the bucket beside core, straight at LocalStack. */
let bucketOwner: S3Client;
let buckets = 0;
let bucket: string;
let store: MediaStore;
let core: PostgresCore;
let argo: ShipCaller;
let scout: ShipCaller;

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

beforeEach(async () => {
  relay.comeBack();
  buckets += 1;
  bucket = `fleet-media-${String(buckets)}`;
  await bucketOwner.send(new CreateBucketCommand({ Bucket: bucket, CreateBucketConfiguration: { LocationConstraint: REGION } }));
  store = createS3MediaStore({ bucket, region: REGION, endpoint: relay.endpoint, credentials: CREDENTIALS });
  core = await createPostgresCore({ mediaStore: store });
  argo = operatorCaller(unwrap(await withOperatorLogin(core.prisma, core.useCases.initialiseFleet({ name: 'home fleet' }))));
  const { shipId } = unwrap(await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' }));
  scout = agentCaller({ fleetId: argo.fleetId, shipId });
});

afterEach(async () => {
  await core.close();
});

/** A put of the bytes as a PNG named board.png, with a key of its own unless told otherwise. */
function aPut(bytes: Uint8Array, overrides: Partial<MediaToPut> = {}): MediaToPut {
  return { bytes: inChunks(bytes), contentType: 'image/png', length: bytes.length, name: 'board.png', idempotencyKey: newKey(), ...overrides };
}

async function keysInBucket(): Promise<string[]> {
  const listed = await bucketOwner.send(new ListObjectsV2Command({ Bucket: bucket }));
  return (listed.Contents ?? []).map((object) => object.Key ?? '').sort();
}

async function bytesInBucket(key: string): Promise<Uint8Array | undefined> {
  const answer = await bucketOwner.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  return answer.Body?.transformToByteArray();
}

function storedFiles() {
  return core.prisma.mediaFile.findMany({ where: { fleetId: scout.fleetId, state: 'stored' } });
}

async function usage() {
  const rows = await core.prisma.mediaUsage.findMany({ where: { fleetId: scout.fleetId } });
  return rows.map((row) => ({ files: row.files, bytes: Number(row.bytes) }));
}

function mediaEvents() {
  return core.prisma.event.findMany({ where: { fleetId: scout.fleetId, type: 'MediaStored' }, select: { shipId: true, actorShipId: true, details: true } });
}

const HOUR_MS = 60 * 60 * 1000;
/** As many stored media files as make the planner prefer an index to reading the table. */
const STORED_FILES = 2000;

/** A put whose process dies once the bucket took every byte, before its last transaction commits: its put in progress and its object stay. */
async function aPutWhoseProcessDied(bytes: Uint8Array): Promise<void> {
  const uow = createPrismaUnitOfWork(core.prisma);
  const dying = createPutMedia({
    uow: { run: (work) => uow.run((tx) => work({ ...tx, events: { ...tx.events, append: () => Promise.reject(new Error('the process died')) } })) },
    clock: core.clock,
    ids: createIdGenerator(),
    store,
    checkValues: sha256MediaCheckValues,
    transfers: mediaTransfers(DEFAULT_MEDIA_TRANSFERS_AT_ONCE),
  });
  await expect(dying(scout, aPut(bytes))).rejects.toThrow('the process died');
}

describe('a put on Postgres and a LocalStack bucket (decision 0076, scenario 1)', () => {
  it('stores the media file, counts it and writes MediaStored, with every byte in the bucket under its fleet', async () => {
    const png = someBytes(400 * KB);
    const input = aPut(png);

    const { mediaId } = unwrap(await core.useCases.putMedia(scout, input));

    expect(await bytesInBucket(`${scout.fleetId}/${mediaId}/1`)).toEqual(png);
    const [{ checkValue, ...file } = { checkValue: null }, ...others] = await core.prisma.mediaFile.findMany({ where: { fleetId: scout.fleetId } });
    expect(others).toEqual([]);
    expect(file).toEqual({
      id: mediaId,
      fleetId: scout.fleetId,
      shipId: scout.shipId,
      idempotencyKey: input.idempotencyKey,
      state: 'stored',
      contentType: 'image/png',
      name: 'board.png',
      bytes: 400 * KB,
      objectNumber: 1,
      startedAt: core.clock.now(),
      storedAt: core.clock.now(),
      firstNamedAt: null,
    });
    expect(checkValue).toMatch(/^[0-9a-f]{64}$/);
    expect(await usage()).toEqual([{ files: 1, bytes: 400 * KB }]);
    expect(await mediaEvents()).toEqual([{ shipId: scout.shipId, actorShipId: scout.shipId, details: { mediaId, bytes: 400 * KB } }]);
    // The fleet's limits answer the bytes it now holds, from the same usage.
    expect((await core.useCases.readFleetLimits(argo)).mediaStorage).toEqual({ limit: null, used: 400 * KB });
  });

  it('loses no stored media file over a restart: a repeat of the key on a new server answers the original', async () => {
    const png = someBytes(400 * KB);
    const idempotencyKey = newKey();
    const { mediaId } = unwrap(await core.useCases.putMedia(scout, aPut(png, { idempotencyKey })));

    const restarted = createUseCases({ prisma: core.prisma, clock: core.clock, mediaStore: createS3MediaStore({ bucket, region: REGION, endpoint: relay.endpoint, credentials: CREDENTIALS }) });
    const again = unwrap(await restarted.putMedia(scout, aPut(png, { idempotencyKey })));

    expect(again.mediaId).toBe(mediaId);
    expect(await keysInBucket()).toEqual([`${scout.fleetId}/${mediaId}/1`]);
    expect(await usage()).toEqual([{ files: 1, bytes: 400 * KB }]);
  });
});

describe('a put refused at each check stores nothing (decision 0076, R20)', () => {
  it('stores no row and no object for a file over 25 MB', async () => {
    const refusal = refusalOf(await core.useCases.putMedia(scout, aPut(someBytes(10), { length: MEDIA_FILE_MAX_BYTES + 1 })));

    expect(refusal.kind).toBe('MEDIA_TOO_LARGE');
    expect(await core.prisma.mediaFile.count()).toBe(0);
    expect(await keysInBucket()).toEqual([]);
  });

  it('stores no row and no object for a put of 2 MB in a fleet 1 MB under its storage limit, refused MEDIA_STORAGE_LIMIT, and a send without media works (scenario 3)', async () => {
    // Given a fleet 1 MB under its storage limit of 5 MB.
    unwrap(await core.useCases.setFleetLimits({ fleetId: scout.fleetId, mediaStorage: { kind: 'fleet', limit: 5 * MB } }));
    const held = unwrap(await core.useCases.putMedia(scout, aPut(someBytes(4 * MB))));

    // When its ship puts 2 MB.
    const refusal = refusalOf(await core.useCases.putMedia(scout, aPut(someBytes(2 * MB, 2))));

    // Then it is refused naming used, limit and size, and the fleet holds what it held.
    expect(refusal).toEqual({
      kind: 'MEDIA_STORAGE_LIMIT',
      message: 'The fleet holds 4194304 bytes of media and its media storage limit is 5242880 bytes, so a file of 2097152 bytes does not fit: nothing is stored',
    });
    expect((await core.prisma.mediaFile.findMany({ where: { fleetId: scout.fleetId } })).map((file) => [file.id, file.state])).toEqual([[held.mediaId, 'stored']]);
    expect(await keysInBucket()).toEqual([`${scout.fleetId}/${held.mediaId}/1`]);
    expect(await usage()).toEqual([{ files: 1, bytes: 4 * MB }]);
    const sent = await core.useCases.sendMessage(scout, { selector: { kind: 'ship', name: 'argo' }, payload: 'no media here', model: MODEL, idempotencyKey: newKey() });
    expect(sent.isOk).toBe(true);
  });

  it('refuses every put in a fleet whose storage limit is 0, storing nothing (scenario 4)', async () => {
    unwrap(await core.useCases.setFleetLimits({ fleetId: scout.fleetId, mediaStorage: { kind: 'fleet', limit: 0 } }));

    const refusal = refusalOf(await core.useCases.putMedia(scout, aPut(someBytes(10))));

    expect(refusal.kind).toBe('MEDIA_STORAGE_LIMIT');
    expect(await core.prisma.mediaFile.count()).toBe(0);
    expect(await keysInBucket()).toEqual([]);
  });

  it('answers MEDIA_NOT_AVAILABLE on a server with no media store, and a send without media works (scenario 5)', async () => {
    const withoutStore = createUseCases({ prisma: core.prisma, clock: core.clock });

    const refusal = refusalOf(await withoutStore.putMedia(scout, aPut(someBytes(10))));

    expect(refusal.kind).toBe('MEDIA_NOT_AVAILABLE');
    expect(await core.prisma.mediaFile.count()).toBe(0);
    const sent = await withoutStore.sendMessage(scout, { selector: { kind: 'ship', shipId: argo.shipId }, payload: 'no media here', contentType: 'text/plain', model: MODEL, idempotencyKey: newKey() });
    expect(sent.isOk).toBe(true);
  });

  it('stores no media file while the store does not answer, and one file once the same call comes again (scenario 6)', async () => {
    const png = someBytes(400 * KB);
    const idempotencyKey = newKey();
    relay.goDown();

    const refusal = refusalOf(await core.useCases.putMedia(scout, aPut(png, { idempotencyKey })));

    expect(refusal.kind).toBe('MEDIA_STORE_UNAVAILABLE');
    expect(await storedFiles()).toEqual([]);
    expect(await usage()).toEqual([]);
    expect(await mediaEvents()).toEqual([]);

    relay.comeBack();
    const { mediaId } = unwrap(await core.useCases.putMedia(scout, aPut(png, { idempotencyKey })));
    expect((await storedFiles()).map((file) => file.id)).toEqual([mediaId]);
    expect(await keysInBucket()).toEqual([`${scout.fleetId}/${mediaId}/1`]);
    expect(await usage()).toEqual([{ files: 1, bytes: 400 * KB }]);
  });
});

describe('a repeat of a put on Postgres (decision 0076, scenario 7)', () => {
  it('answers the original id for the same bytes, type and name, and refuses other bytes IDEMPOTENCY_KEY_REUSED, the usage unchanged', async () => {
    const png = someBytes(400 * KB);
    const idempotencyKey = newKey();
    const { mediaId } = unwrap(await core.useCases.putMedia(scout, aPut(png, { idempotencyKey })));

    const again = unwrap(await core.useCases.putMedia(scout, aPut(png, { idempotencyKey })));
    const other = refusalOf(await core.useCases.putMedia(scout, aPut(someBytes(400 * KB, 2), { idempotencyKey })));

    expect(again.mediaId).toBe(mediaId);
    expect(other.kind).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await core.prisma.mediaFile.count()).toBe(1);
    expect(await keysInBucket()).toEqual([`${scout.fleetId}/${mediaId}/1`]);
    expect(await usage()).toEqual([{ files: 1, bytes: 400 * KB }]);
  });
});

/** The store, with every write held once the bucket took its bytes until `writes` of them have. */
function writingTogether(writes: number): MediaStore {
  let arrived = 0;
  const together = Promise.withResolvers<undefined>();
  return {
    ...store,
    write: async (object, content) => {
      const written = await store.write(object, content);
      arrived += 1;
      if (arrived === writes) {
        together.resolve(undefined);
      }
      await together.promise;
      return written;
    },
  };
}

describe('two puts that together pass the storage limit, at once (decision 0076, scenario 9)', () => {
  it('store one and refuse the other MEDIA_STORAGE_LIMIT: the usage equals the stored one, and the refused put leaves no row and no object', async () => {
    // Given a storage limit of 3 MB, and two ships whose puts of 2 MB each fit alone.
    unwrap(await core.useCases.setFleetLimits({ fleetId: scout.fleetId, mediaStorage: { kind: 'fleet', limit: 3 * MB } }));
    const { shipId } = unwrap(await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'second-scout', type: 'reviewer' }));
    const secondScout = agentCaller({ fleetId: argo.fleetId, shipId });
    const racing = createUseCases({ prisma: core.prisma, clock: core.clock, mediaStore: writingTogether(2) });

    // When both run at once: each passes the first check, and the bucket takes both bodies before either commits.
    const answers = await Promise.all([racing.putMedia(scout, aPut(someBytes(2 * MB, 1))), racing.putMedia(secondScout, aPut(someBytes(2 * MB, 2)))]);

    // Then one is stored and one is refused, and the fleet holds the stored one alone.
    const stored = answers.flatMap((answer) => (answer.isOk ? [answer.value.mediaId] : []));
    const refused = answers.flatMap((answer) => (answer.isOk ? [] : [answer.error]));
    expect(stored).toHaveLength(1);
    expect(refused).toEqual([
      {
        kind: 'MEDIA_STORAGE_LIMIT',
        message: 'The fleet holds 2097152 bytes of media and its media storage limit is 3145728 bytes, so a file of 2097152 bytes does not fit: nothing is stored',
      },
    ]);
    expect(await usage()).toEqual([{ files: 1, bytes: 2 * MB }]);
    expect((await core.prisma.mediaFile.findMany({ where: { fleetId: scout.fleetId } })).map((file) => [file.id, file.state])).toEqual([[stored[0], 'stored']]);
    expect(await keysInBucket()).toEqual([`${scout.fleetId}/${String(stored[0])}/1`]);
    expect(await mediaEvents()).toHaveLength(1);
  });
});

describe('two puts with one key at once (decision 0076, R5 and R20)', () => {
  it('store one media file, both answering it, with one object in the bucket', async () => {
    const png = someBytes(400 * KB);
    const idempotencyKey = newKey();
    const racing = createUseCases({ prisma: core.prisma, clock: core.clock, mediaStore: writingTogether(2) });

    const answers = await Promise.all([racing.putMedia(scout, aPut(png, { idempotencyKey })), racing.putMedia(scout, aPut(png, { idempotencyKey }))]);

    const [first, second] = answers.map((answer) => unwrap(answer).mediaId);
    expect(first).toBe(second);
    expect((await core.prisma.mediaFile.findMany({ where: { fleetId: scout.fleetId } })).map((file) => [file.id, file.state])).toEqual([[first, 'stored']]);
    expect(await keysInBucket()).toEqual([`${scout.fleetId}/${String(first)}/1`]);
    expect(await usage()).toEqual([{ files: 1, bytes: 400 * KB }]);
    expect(await mediaEvents()).toHaveLength(1);
  });

  it('store the first to commit and refuse the other IDEMPOTENCY_KEY_REUSED when their bytes differ, removing its object', async () => {
    const idempotencyKey = newKey();
    const racing = createUseCases({ prisma: core.prisma, clock: core.clock, mediaStore: writingTogether(2) });

    const answers = await Promise.all([
      racing.putMedia(scout, aPut(someBytes(400 * KB, 1), { idempotencyKey })),
      racing.putMedia(scout, aPut(someBytes(400 * KB, 2), { idempotencyKey })),
    ]);

    const stored = answers.flatMap((answer) => (answer.isOk ? [answer.value.mediaId] : []));
    const refused = answers.flatMap((answer) => (answer.isOk ? [] : [answer.error.kind]));
    expect(stored).toHaveLength(1);
    expect(refused).toEqual(['IDEMPOTENCY_KEY_REUSED']);
    expect(await keysInBucket()).toEqual([`${scout.fleetId}/${String(stored[0])}/1`]);
    expect(await usage()).toEqual([{ files: 1, bytes: 400 * KB }]);
  });
});

describe('the media tables (decision 0076)', () => {
  it('keep one stored media file per ship and idempotency key, beside its puts in progress', async () => {
    const insert = (state: 'inProgress' | 'stored') =>
      core.prisma.mediaFile.create({
        data: {
          id: `med_${newKey()}`,
          fleetId: scout.fleetId,
          shipId: scout.shipId,
          idempotencyKey: 'one-key',
          state,
          contentType: 'image/png',
          name: null,
          bytes: 10,
          checkValue: state === 'stored' ? 'a'.repeat(64) : null,
          objectNumber: 1,
          startedAt: core.clock.now(),
          storedAt: state === 'stored' ? core.clock.now() : null,
        },
      });
    await insert('inProgress');
    await insert('inProgress');
    await insert('stored');

    await expect(insert('stored')).rejects.toThrow(/media_files_stored_key/);
  });

  /** The statements on the media tables that `run` sends through its own client. */
  async function mediaStatements(run: (client: PrismaClient) => Promise<unknown>) {
    const statements: { query: string; params: string }[] = [];
    const client = createPrismaClientTellingStatements(core.databaseUrl, (query, params) => {
      if (query.includes('media_files') || query.includes('media_usage') || query.includes('message_media')) {
        statements.push({ query, params });
      }
    });
    try {
      await run(client);
    } finally {
      await client.$disconnect();
    }
    return statements;
  }

  /** The plans of the statements, each of which names its fleet. */
  async function plansWithinFleet(statements: { query: string; params: string }[]): Promise<string[]> {
    expect(statements.length).toBeGreaterThan(0);
    const plans: string[] = [];
    for (const statement of statements) {
      expect(statement.query).toContain('fleet_id');
      plans.push(await assertIndexedPlan(core.prisma, statement));
    }
    return plans;
  }

  it('are read and written by a put under a storage limit, its repeat and the removal of a put in progress through their indexes, each statement within its fleet', async () => {
    const png = someBytes(10);
    const idempotencyKey = newKey();
    unwrap(await core.useCases.setFleetLimits({ fleetId: scout.fleetId, mediaStorage: { kind: 'fleet', limit: 5 * MB } }));

    const statements = await mediaStatements(async (client) => {
      const useCases = createUseCases({ prisma: client, clock: core.clock, mediaStore: store });
      const { mediaId } = unwrap(await useCases.putMedia(scout, aPut(png, { idempotencyKey })));
      unwrap(await useCases.putMedia(scout, aPut(png, { idempotencyKey })));
      await createPrismaMediaFileRepository(client).removeInProgress(scout.fleetId, mediaId);
    });

    for (const plan of await plansWithinFleet(statements)) {
      expect(plan).not.toContain('Seq Scan');
    }
  });

  it('are read and written by the removal of puts in progress through their indexes, among many stored files', async () => {
    // Given a fleet that stored many media files, and one put in progress older than 1 hour.
    await core.prisma.mediaFile.createMany({
      data: Array.from({ length: STORED_FILES }, (_, index) => ({
        id: `med_${newKey()}`,
        fleetId: scout.fleetId,
        shipId: scout.shipId,
        idempotencyKey: `stored-${String(index)}`,
        state: 'stored' as const,
        contentType: 'image/png',
        bytes: 10,
        checkValue: 'a'.repeat(64),
        objectNumber: 1,
        startedAt: core.clock.now(),
        storedAt: core.clock.now(),
      })),
    });
    await aPutWhoseProcessDied(someBytes(10));
    await core.prisma.$executeRaw`ANALYZE media_files`;
    core.clock.advance(HOUR_MS + 1);

    const statements = await mediaStatements(async (client) => {
      const useCases = createUseCases({ prisma: client, clock: core.clock, mediaStore: store });
      await useCases.removeUnusedMedia();
    });

    expect(statements.some((statement) => statement.query.includes('SKIP LOCKED'))).toBe(true);
    for (const plan of await plansWithinFleet(statements)) {
      expect(plan).not.toContain('Seq Scan');
    }
    expect(await core.prisma.mediaFile.count({ where: { fleetId: scout.fleetId, state: { not: 'stored' } } })).toBe(0);
  });

  it('go with their fleet in the removal batches, each statement finding its rows by the fleet', async () => {
    const { mediaId } = unwrap(await core.useCases.putMedia(scout, aPut(someBytes(10))));
    unwrap(await core.useCases.sendMessage(scout, { selector: { kind: 'ship', name: 'argo' }, payload: '', model: MODEL, idempotencyKey: newKey(), media: [mediaId] }));
    const ofFleet = { where: { fleetId: scout.fleetId } };

    // Rolled back: the batches before the media tables take the fleet's other records first.
    const statements = await mediaStatements(async (client) => {
      await expect(
        client.$transaction(async (tx) => {
          const removal = createPrismaFleetRemoval(tx);
          while ((await removal.removeHistoryBatch(scout.fleetId, 500)) === 'more') {
            // The fleet's history goes first, the media files' names with it.
          }
          while ((await tx.mediaFile.count(ofFleet)) + (await tx.mediaUsage.count(ofFleet)) > 0) {
            await removal.removeRecordsBatch(scout.fleetId, 500);
          }
          throw new RolledBack('roll back');
        }),
      ).rejects.toThrow(RolledBack);
    });

    // A batch's rows are found through an index on the fleet; the delete then
    // takes them by their place in the table, which on a table this small
    // reads as a scan of it.
    const removals = statements.filter((statement) => statement.query.includes('DELETE'));
    expect(removals.some((removal) => removal.query.includes('media_files'))).toBe(true);
    expect(removals.some((removal) => removal.query.includes('media_usage'))).toBe(true);
    expect(removals.some((removal) => removal.query.includes('message_media'))).toBe(true);
    for (const plan of await plansWithinFleet(removals)) {
      expect(plan).toContain(`"Index Cond": "(fleet_id = '${scout.fleetId}'::text)"`);
    }
    expect(await usage()).toEqual([{ files: 1, bytes: 10 }]);
  });
});

describe('a fleet and sealing, until sealed media comes (decision 0076, S1; card d884b195)', () => {
  it('refuses turning sealing on in a fleet that holds media FLEET_HOLDS_MEDIA, reading its media usage by the fleet, and a sealed fleet refuses a put MEDIA_NOT_AVAILABLE', async () => {
    const world = createInMemoryKeyVault();
    unwrap(await core.useCases.putMedia(scout, aPut(someBytes(10))));
    const companyKey = await world.aCompanyKey();
    await world.bindToFleet(companyKey, scout.fleetId);

    const statements: { query: string; params: string }[] = [];
    const client = createPrismaClientTellingStatements(core.databaseUrl, (query, params) => {
      statements.push({ query, params });
    });
    try {
      const turnOnSealing = createTurnOnSealing({
        uow: createPrismaUnitOfWork(client),
        clock: core.clock,
        ids: createIdGenerator(),
        vault: world.vault,
        sealer: aesGcmPayloadSealer,
        recoveryKeys: ageRecoveryKeys,
        sealings: createPrismaFleetSealingRepository(client),
        featureFlags: { source: { kind: 'server', on: ['sealing'] }, flags: createPrismaFeatureFlagRepository(client) },
      });
      expect(refusalOf(await turnOnSealing(argo, { companyKey })).kind).toBe('FLEET_HOLDS_MEDIA');
    } finally {
      await client.$disconnect();
    }

    const usageStatements = statements.filter((statement) => statement.query.includes('media_usage'));
    expect(usageStatements).toHaveLength(1);
    for (const statement of usageStatements) {
      expect(await assertIndexedPlan(core.prisma, statement)).toContain('media_usage_pkey');
    }
    expect(await core.prisma.fleet.findUnique({ where: { id: scout.fleetId }, select: { sealingState: true } })).toEqual({ sealingState: null });

    const other = await createPostgresCore({ mediaStore: store, keyVault: world.vault });
    try {
      const otherArgo = operatorCaller(unwrap(await withOperatorLogin(other.prisma, other.useCases.initialiseFleet({ name: 'sealed fleet' }))));
      const otherKey = await world.aCompanyKey();
      await world.bindToFleet(otherKey, otherArgo.fleetId);
      unwrap(await other.useCases.turnOnSealing(otherArgo, { companyKey: otherKey }));

      expect(refusalOf(await other.useCases.putMedia(otherArgo, aPut(someBytes(10)))).kind).toBe('MEDIA_NOT_AVAILABLE');
      expect(await other.prisma.mediaFile.count()).toBe(0);
    } finally {
      await other.close();
    }
  });
});

describe('a put whose last transaction fails (the guarantee: a forced failure stores nothing)', () => {
  it('stores no media file, counts nothing and writes no event, the put left in progress', async () => {
    const uow = createPrismaUnitOfWork(core.prisma);
    const failing = createPutMedia({
      uow: { run: (work) => uow.run((tx) => work({ ...tx, events: { ...tx.events, append: () => Promise.reject(new Error('forced failure')) } })) },
      clock: core.clock,
      ids: createIdGenerator(),
      store,
      checkValues: sha256MediaCheckValues,
      transfers: mediaTransfers(DEFAULT_MEDIA_TRANSFERS_AT_ONCE),
    });

    await expect(failing(scout, aPut(someBytes(400 * KB)))).rejects.toThrow('forced failure');

    expect((await core.prisma.mediaFile.findMany({ where: { fleetId: scout.fleetId } })).map((file) => file.state)).toEqual(['inProgress']);
    expect(await usage()).toEqual([]);
    expect(await mediaEvents()).toEqual([]);
  });
});

describe('a put whose process is killed after the bucket took its bytes (decision 0076, R11, R12, scenario 8)', () => {
  it('stores no media file once core starts again, and after 1 hour the pass has removed its object and its row, with MediaRemoved', async () => {
    // Given a put whose process was killed after the bucket took its bytes.
    await aPutWhoseProcessDied(someBytes(400 * KB));
    const [object] = await keysInBucket();

    // When core starts again, and the pass runs before and after 1 hour.
    const restarted = createUseCases({ prisma: core.prisma, clock: core.clock, mediaStore: createS3MediaStore({ bucket, region: REGION, endpoint: relay.endpoint, credentials: CREDENTIALS }) });
    expect(await storedFiles()).toEqual([]);
    core.clock.advance(HOUR_MS);
    await restarted.removeUnusedMedia();
    const keptForAnHour = await keysInBucket();
    core.clock.advance(1);
    await restarted.removeUnusedMedia();

    // Then the object stayed its hour, and is gone with its row after it, counted by MediaRemoved; the usage never moved.
    expect(keptForAnHour).toEqual([object]);
    expect(await keysInBucket()).toEqual([]);
    expect(await core.prisma.mediaFile.findMany({ where: { fleetId: scout.fleetId } })).toEqual([]);
    expect(await usage()).toEqual([]);
    expect(await core.prisma.event.findMany({ where: { fleetId: scout.fleetId, type: 'MediaRemoved' }, select: { actorKind: true, details: true } })).toEqual([
      { actorKind: 'system', details: { files: 1, bytes: 400 * KB } },
    ]);
  });
});

async function crewed(name: string, type: string): Promise<Crew> {
  const { shipId, secret } = unwrap(await core.useCases.commissionShip(argo, { name, type, idempotencyKey: newKey() }));
  const { crewToken } = unwrap(await core.useCases.claimShip({ shipId, secret: secretOf(secret), location: { kind: 'CLOUD' }, harness: 'claude-code' }));
  return unwrap(await core.useCases.authenticate.byCrewToken(crewToken));
}

describe('a send that names media on Postgres (decision 0076, R6, scenarios 11 and 16)', () => {


  async function names() {
    return core.prisma.messageMedia.findMany({ where: { fleetId: scout.fleetId }, orderBy: [{ messageId: 'asc' }, { place: 'asc' }], select: { messageId: true, mediaId: true, place: true } });
  }

  it('stores the names with the message, marks each file named, and lets a ship that received it by its type pass it on', async () => {
    const author = await crewed('author', 'reviewer');
    const lookout = await crewed('lookout', 'lookout');
    const { mediaId } = unwrap(await core.useCases.putMedia(author, aPut(someBytes(10))));

    const { messageId: first } = unwrap(await core.useCases.sendMessage(author, { selector: { kind: 'type', type: 'lookout' }, payload: '', model: MODEL, idempotencyKey: newKey(), media: [mediaId] }));
    expect(refusalOf(await core.useCases.sendMessage(lookout, { selector: { kind: 'ship', name: 'argo' }, payload: 'see', model: MODEL, idempotencyKey: newKey(), media: [mediaId] })).kind).toBe('MEDIA_NOT_FOUND');
    unwrap(await core.useCases.receiveDeliveries(lookout, {}));
    const { messageId: second } = unwrap(await core.useCases.sendMessage(lookout, { selector: { kind: 'ship', name: 'argo' }, payload: 'see', model: MODEL, idempotencyKey: newKey(), media: [mediaId] }));

    expect(await names()).toEqual(
      [
        { messageId: first, mediaId, place: 1 },
        { messageId: second, mediaId, place: 1 },
      ].sort((a, b) => a.messageId.localeCompare(b.messageId)),
    );
    expect(await core.prisma.mediaFile.findMany({ where: { id: mediaId }, select: { firstNamedAt: true } })).toEqual([{ firstNamedAt: core.clock.now() }]);
    expect(await usage()).toEqual([{ files: 1, bytes: 10 }]);
  });

  it('finds the files a send names and writes their names through their indexes, each statement within its fleet', async () => {
    const author = await crewed('author', 'reviewer');
    const { mediaId } = unwrap(await core.useCases.putMedia(author, aPut(someBytes(10))));
    unwrap(await core.useCases.sendMessage(author, { selector: { kind: 'ship', name: 'argo' }, payload: '', model: MODEL, idempotencyKey: newKey(), media: [mediaId] }));

    const statements: { query: string; params: string }[] = [];
    const client = createPrismaClientTellingStatements(core.databaseUrl, (query, params) => {
      if (query.includes('media_files') || query.includes('message_media')) {
        statements.push({ query, params });
      }
    });
    try {
      const sendMessage = createSendMessage({ sealing: unsealedFleetsOnly, uow: createPrismaUnitOfWork(client), clock: core.clock, ids: createIdGenerator(), hasher: sha256Hasher });
      unwrap(await sendMessage(author, { selector: { kind: 'ship', name: 'argo' }, payload: 'again', model: MODEL, idempotencyKey: newKey(), media: [mediaId] }));
    } finally {
      await client.$disconnect();
    }

    expect(statements.length).toBeGreaterThan(0);
    for (const statement of statements) {
      expect(statement.query).toContain('fleet_id');
      expect(await assertIndexedPlan(core.prisma, statement)).not.toContain('Seq Scan');
    }
  });

  it('reads the names and metadata of a page of messages in their place order, through the fleet indexes (R7, scenario 20)', async () => {
    const author = await crewed('author', 'reviewer');
    const lookout = await crewed('lookout', 'lookout');
    const { mediaId: board } = unwrap(await core.useCases.putMedia(author, aPut(someBytes(10))));
    const { mediaId: mockup } = unwrap(await core.useCases.putMedia(author, aPut(someBytes(15), { name: 'mockup.png' })));
    const send = (media: typeof board[]) => core.useCases.sendMessage(author, { selector: { kind: 'ship', shipId: lookout.shipId }, payload: '', idempotencyKey: newKey(), model: MODEL, media });
    const { messageId: first } = unwrap(await send([mockup, board]));
    const { messageId: second } = unwrap(await send([board]));
    const metadata = [
      { id: mockup, name: 'mockup.png', contentType: 'image/png', bytes: 15 },
      { id: board, name: 'board.png', contentType: 'image/png', bytes: 10 },
    ];

    const statements: { query: string; params: string }[] = [];
    const client = createPrismaClientTellingStatements(core.databaseUrl, (query, params) => {
      if (query.includes('message_media')) statements.push({ query, params });
    });
    try {
      const names = await createPrismaMediaFileRepository(client).namesOf(author.fleetId, [second, first]);
      expect(names.get(first)).toEqual(metadata);
      expect(names.get(second)).toEqual(metadata.slice(1));
      expect(statements).toHaveLength(1);
      const uow = createPrismaUnitOfWork(client);
      const deps = { uow, clock: core.clock, ids: createIdGenerator(), sealing: unsealedFleetsOnly };
      const readMedia = (items: readonly { messageId: string; media?: MediaMetadata[] }[]) => {
        expect(items.find((item) => item.messageId === first)?.media).toEqual(metadata);
        expect(items.find((item) => item.messageId === second)?.media).toEqual(metadata.slice(1));
      };
      readMedia(unwrap(await createReceiveDeliveries(deps)(lookout, { max: 2 })).deliveries);
      readMedia(unwrap(await createReadRecord(deps)(lookout, { limit: 20 })).items);
      readMedia(unwrap(await createReadExchange(deps)(lookout, { otherShipId: author.shipId, limit: 20 })).items);
      readMedia(unwrap(await createPushReceiveDeliveries(deps)(lookout, { max: 2 })).deliveries);

      const { meetingId } = unwrap(await core.useCases.openMeeting(author, { ships: [{ shipId: lookout.shipId }], idempotencyKey: newKey(), model: MODEL }));
      const { callId } = unwrap(await core.useCases.openCall(author, { meetingId, question: 'Which board?', excludedShipIds: [author.shipId], idempotencyKey: newKey(), model: MODEL }));
      const { messageId: answerId } = unwrap(await core.useCases.sendMessage(lookout, { selector: { kind: 'meeting', meetingId }, callId, payload: 'This one', media: [board], idempotencyKey: newKey(), model: MODEL }));
      const meeting = unwrap(await createReadMeeting(deps)(author, { meetingId, limit: 20 }));
      expect(meeting.contributions.items.find((item) => item.messageId === answerId)?.media).toEqual(metadata.slice(1));
      expect(meeting.call?.answers.find((item) => item.messageId === answerId)?.media).toEqual(metadata.slice(1));
      const held = await heldForList({ fleetId: author.fleetId, sealing: unsealedFleetsOnly }, []);
      const round = unwrap(await uow.run(async (tx) => {
        const call = await tx.meetings.findCall(author.fleetId, { meetingId, callId });
        if (call === undefined) throw new Error('The call was not stored');
        return readCall({ tx, held }, call);
      }));
      expect(round.answers.find((item) => item.messageId === answerId)?.media).toEqual(metadata.slice(1));

      // One statement per delivery page or exchange, one each for a meeting's contributions and answers, and one for the round itself.
      expect(statements).toHaveLength(8);
      for (const statement of statements) {
        expect(statement.query).toContain('fleet_id');
        expect(await assertIndexedPlan(core.prisma, statement)).not.toContain('Seq Scan');
      }
    } finally {
      await client.$disconnect();
    }
  });

  it('resends an undeliverable delivery naming what the original named, reading and writing the names through their indexes (R9)', async () => {
    // Given a message naming two files, which lookout received five times without acknowledging it.
    const author = await crewed('author', 'reviewer');
    const lookout = await crewed('lookout', 'lookout');
    const { mediaId: board } = unwrap(await core.useCases.putMedia(author, aPut(someBytes(10, 1))));
    const { mediaId: mockup } = unwrap(await core.useCases.putMedia(author, aPut(someBytes(10, 2))));
    const toLookout = (payload: string, media?: typeof board[]) =>
      core.useCases.sendMessage(author, { selector: { kind: 'ship', shipId: lookout.shipId }, payload, model: MODEL, idempotencyKey: newKey(), ...(media === undefined ? {} : { media }) });
    const { messageId: original } = unwrap(await toLookout('see', [mockup, board]));
    const { messageId: next } = unwrap(await toLookout('next'));
    for (let claim = 1; claim <= UNDELIVERABLE_AT_ATTEMPT; claim += 1) {
      core.clock.advance(1_000);
      unwrap(await core.useCases.receiveDeliveries(lookout, {}));
    }
    const deliveryOf = async (messageId: string) => idSchema('delivery').parse((await core.prisma.delivery.findFirstOrThrow({ where: { messageId } })).id);
    unwrap(await core.useCases.acknowledgeDelivery(lookout, { deliveryId: await deliveryOf(next) }));

    // When argo resends it.
    const statements: { query: string; params: string }[] = [];
    const client = createPrismaClientTellingStatements(core.databaseUrl, (query, params) => {
      if (query.includes('media_files') || query.includes('message_media')) {
        statements.push({ query, params });
      }
    });
    let resent: string;
    try {
      const uow = createPrismaUnitOfWork(client);
      const resendDelivery = createResendDelivery({ uow, clock: core.clock, ids: createIdGenerator(), hasher: sha256Hasher, readReach: createReadReachOf({ uow }), sealing: unsealedFleetsOnly });
      ({ messageId: resent } = unwrap(await resendDelivery(argo, { deliveryId: await deliveryOf(original) })));
    } finally {
      await client.$disconnect();
    }

    // Then the resend names both files in their order, and every statement on them stays within the fleet through an index.
    expect((await names()).filter((named) => named.messageId === resent)).toEqual([
      { messageId: resent, mediaId: mockup, place: 1 },
      { messageId: resent, mediaId: board, place: 2 },
    ]);
    expect(statements.length).toBeGreaterThan(0);
    for (const statement of statements) {
      expect(statement.query).toContain('fleet_id');
      expect(await assertIndexedPlan(core.prisma, statement)).not.toContain('Seq Scan');
    }
  });

  it("let a pruned message's names go with it by its key, and mark the media file only it named removed (R10)", async () => {
    const author = await crewed('author', 'reviewer');
    const { mediaId } = unwrap(await core.useCases.putMedia(author, aPut(someBytes(10))));
    const { messageId } = unwrap(await core.useCases.sendMessage(author, { selector: { kind: 'ship', name: 'argo' }, payload: '', model: MODEL, idempotencyKey: newKey(), media: [mediaId] }));

    const statements: { query: string; params: string }[] = [];
    const client = createPrismaClientTellingStatements(core.databaseUrl, (query, params) => {
      if (query.includes('message_media')) {
        statements.push({ query, params });
      }
    });
    try {
      await client.$transaction((tx) =>
        createPrismaHistoryPruner(tx).go(scout.fleetId, {
          messageIds: [messageId],
          meetingEventIds: [],
          shipIds: [],
          removedAt: core.clock.now(),
          eventIds: [],
          leaseIds: [],
          credentialIds: [],
          consoleSessionIds: [],
          signInTicketHashes: [],
          reachRefusalIds: [],
        }),
      );
    } finally {
      await client.$disconnect();
    }

    expect(await names()).toEqual([]);
    expect(await core.prisma.mediaFile.count({ where: { id: mediaId, state: 'removed' } })).toBe(1);
    expect(statements).toHaveLength(2);
    for (const statement of statements) {
      expect(await assertIndexedPlan(core.prisma, statement)).not.toContain('Seq Scan');
    }
  });
});

describe('a put over REST on the whole server (decision 0076, R18)', () => {
  it('stores a request body larger than a JSON call may be in the bucket, and answers its media id', async () => {
    const server = createApp({ databaseUrl: core.databaseUrl, publicUrl: FLEET_URL, logger: false, hasMaintenancePass: false, mediaStore: store });
    try {
      const address = await server.listen({ host: '127.0.0.1', port: 0 });
      const { shipId, secret } = unwrap(await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'lookout', type: 'reviewer' }));
      const { crewToken } = unwrap(await core.useCases.claimShip({ shipId, secret: secretOf(secret), location: { kind: 'CLOUD' }, harness: 'claude-code' }));
      const photo = someBytes(3 * MB);

      const response = await fetch(`${address}/api/v1/ship/putMedia`, {
        method: 'POST',
        headers: { authorization: `Bearer ${crewToken}`, 'content-type': 'image/jpeg', 'idempotency-key': newKey(), 'aeolus-media-name': 'harbour.jpg' },
        body: photo,
      });

      expect(response.status).toBe(200);
      const { mediaId } = z.object({ mediaId: z.string() }).parse(await response.json());
      expect(await bytesInBucket(`${scout.fleetId}/${mediaId}/1`)).toEqual(photo);
      expect(await core.prisma.mediaFile.findMany({ where: { shipId }, select: { id: true, state: true, name: true, contentType: true, bytes: true } })).toEqual([
        { id: mediaId, state: 'stored', name: 'harbour.jpg', contentType: 'image/jpeg', bytes: 3 * MB },
      ]);
    } finally {
      await server.close();
    }
  });
});

describe('8 puts of 25 MB at once over REST (decision 0076, R15, scenario 40)', () => {
  /** Where each put's body waits, half sent, while the memory is read. */
  const PAUSED_AT = 12 * MB;
  /** One chunk, sent again and again: the client holds nothing of what it sent. */
  const CHUNK = someBytes(64 * KB);
  /** How little the memory may still fall between two readings for the bytes already on their way to have passed through. */
  const SETTLED_BYTES = MB;
  const SETTLE_WAIT_MS = 500;

  /**
   * What the process holds once what it no longer needs is collected: its
   * heap, and the buffers that carry bytes. Not the other memory beside the
   * heap, which the database client takes and keeps for its queries.
   */
  function heldBytes(): number {
    setFlagsFromString('--expose-gc');
    z.function().parse(runInNewContext('gc'))();
    const { heapUsed, arrayBuffers } = process.memoryUsage();
    return heapUsed + arrayBuffers;
  }

  /** The memory held once the bytes already sent have passed through: it no longer falls. */
  async function settledHeldBytes(): Promise<number> {
    let last = heldBytes();
    for (;;) {
      await new Promise((resolve) => setTimeout(resolve, SETTLE_WAIT_MS));
      const now = heldBytes();
      if (last - now < SETTLED_BYTES) {
        return now;
      }
      last = now;
    }
  }

  /** A put of 25 MB over a plain HTTP connection, written only as fast as it is read, that waits half sent until let go. */
  function aPutOf25Mb(put: { url: URL; crewToken: string; halfSent: () => void; letGo: Promise<unknown> }): Promise<number> {
    return new Promise((resolve, reject) => {
      const headers = { authorization: `Bearer ${put.crewToken}`, 'content-type': 'video/mp4', 'content-length': String(MEDIA_FILE_MAX_BYTES), 'idempotency-key': newKey() };
      const request = httpRequest(new URL('/api/v1/ship/putMedia', put.url), { method: 'POST', headers }, (response) => {
        response.resume();
        response.on('end', () => {
          resolve(response.statusCode ?? 0);
        });
      });
      request.on('error', reject);
      void (async () => {
        for (let sent = 0; sent < MEDIA_FILE_MAX_BYTES; sent += CHUNK.length) {
          if (sent === PAUSED_AT) {
            put.halfSent();
            await put.letGo;
          }
          if (!request.write(CHUNK)) {
            await once(request, 'drain');
          }
        }
        request.end();
      })();
    });
  }

  it('hold under 1 MB of memory each while under way, with every byte streamed to the bucket', { timeout: 180_000 }, async () => {
    // Given a server straight on the bucket that has taken one put already, so what it loads once is loaded.
    const server = createApp({
      databaseUrl: core.databaseUrl,
      publicUrl: FLEET_URL,
      logger: false,
      hasMaintenancePass: false,
      mediaStore: createS3MediaStore({ bucket, region: REGION, endpoint: localStack.s3Endpoint, credentials: CREDENTIALS }),
    });
    try {
      const url = new URL(await server.listen({ host: '127.0.0.1', port: 0 }));
      const { shipId, secret } = unwrap(await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'lookout', type: 'reviewer' }));
      const { crewToken } = unwrap(await core.useCases.claimShip({ shipId, secret: secretOf(secret), location: { kind: 'CLOUD' }, harness: 'claude-code' }));
      const first = await fetch(new URL('/api/v1/ship/putMedia', url), { method: 'POST', headers: { authorization: `Bearer ${crewToken}`, 'content-type': 'image/png', 'idempotency-key': newKey() }, body: someBytes(10) });
      expect(first.status).toBe(200);
      const before = await settledHeldBytes();

      // When 8 puts of 25 MB run at once, and each is half sent.
      const letGo = Promise.withResolvers<undefined>();
      const allHalfSent = Promise.withResolvers<undefined>();
      let halfSent = 0;
      const answers = Array.from({ length: 8 }, () =>
        aPutOf25Mb({
          url,
          crewToken,
          halfSent: () => {
            halfSent += 1;
            if (halfSent === 8) {
              allHalfSent.resolve(undefined);
            }
          },
          letGo: letGo.promise,
        }),
      );
      await allHalfSent.promise;
      const during = await settledHeldBytes();
      letGo.resolve(undefined);

      // Then the server holds less than 1 MB more a transfer, and each put is stored whole.
      expect(during - before).toBeLessThan(8 * MB);
      expect(await Promise.all(answers)).toEqual(Array.from({ length: 8 }, () => 200));
      expect((await storedFiles()).filter((file) => file.bytes === MEDIA_FILE_MAX_BYTES)).toHaveLength(8);
    } finally {
      await server.close();
    }
  });
});

describe('fetch named media (R8)', () => {
  it('fetches from S3 for a reached ship and reads the message and file through fleet indexes', async () => {
    const author = await crewed('author', 'reviewer');
    const receiver = await crewed('receiver', 'lookout');
    const bytes = someBytes(400);
    const { mediaId } = unwrap(await core.useCases.putMedia(author, aPut(bytes)));
    const { messageId } = unwrap(await core.useCases.sendMessage(author, { selector: { kind: 'ship', shipId: receiver.shipId }, payload: '', media: [mediaId], idempotencyKey: newKey(), model: MODEL }));
    const input = { messageId, mediaId };
    const statements: { query: string; params: string }[] = [];
    const client = createPrismaClientTellingStatements(core.databaseUrl, (query, params) => {
      if (query.includes('media_files') || query.includes('deliveries')) statements.push({ query, params });
    });
    try {
      const uow = createPrismaUnitOfWork(client);
      const fetch = createFetchMedia({ uow, readReach: createReadReachOf({ uow }), store, transfers: mediaTransfers(DEFAULT_MEDIA_TRANSFERS_AT_ONCE) });
      const found = unwrap(await fetch(receiver, input));
      expect(await bytesOf(found.bytes)).toEqual(bytes);
      const files = createPrismaMediaFileRepository(client);
      const deliveries = createPrismaDeliveryRepository(client, createPrismaExchangeRollups(client));
      expect(await files.findNamedStored(author.fleetId, input)).toMatchObject({ id: mediaId, bytes: 400 });
      expect(await deliveries.hasDeliveryInReadReach(author.fleetId, { messageId, shipIds: [receiver.shipId], types: [] })).toBe(true);
      for (const statement of statements) {
        expect(await assertIndexedPlan(core.prisma, statement)).not.toContain('Seq Scan');
      }
    } finally {
      await client.$disconnect();
    }
  });
});

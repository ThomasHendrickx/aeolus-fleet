import { CreateBucketCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { createIdGenerator, idSchema, SCOPES, type FleetId, type MediaId, type MessageId } from '@aeolus-fleet/common';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createPrismaClientTellingStatements, type PrismaClient } from '../src/adapters/prisma/client.js';
import { createPrismaMediaFileRepository } from '../src/adapters/prisma/media.js';
import { createPrismaHistoryPruner } from '../src/adapters/prisma/history-pruner.js';
import { createS3MediaStore } from '../src/adapters/s3/s3-media-store.js';
import type { MediaStore } from '../src/domain/messaging/media-store.js';
import { createRemoveMediaWithoutRows } from '../src/domain/messaging/remove-media-without-rows.js';
import { createRemoveUnusedMedia } from '../src/domain/messaging/remove-unused-media.js';
import { createPrismaUnitOfWork } from '../src/adapters/prisma/unit-of-work.js';
import type { Crew, ShipCaller } from '../src/domain/shared/caller.js';
import { newKey } from '../src/testing/keys.js';
import { refusalOf, unwrap } from '../src/testing/result.js';
import { createUseCases } from '../src/wiring.js';
import { assertIndexedPlan } from './support/assert-indexed-plan.js';
import { operatorCaller, secretOf } from './support/core-fixtures.js';
import { startLocalStack, type StartedLocalStack } from './support/localstack.js';
import { bytesOf, inChunks, someBytes } from './support/media-bytes.js';
import { withOperatorLogin } from './support/operator-login.js';
import { startOutageRelay, type OutageRelay } from './support/outage-relay.js';
import { createPostgresCore, type PostgresCore } from './support/postgres-core.js';

// The removal of media on a real Postgres and a LocalStack bucket (decision
// 0076; the media design, R10 to R13 and 5.6, scenarios 28 to 34): a media
// file goes with the last message that names it, after 24 hours unnamed, or
// with its fleet, its object deleted before its row.

const REGION = 'eu-central-1';
const CREDENTIALS = { accessKeyId: 'test', secretAccessKey: 'test' };
const KB = 1024;
const MODEL = 'claude-opus-5-5';
const DAY_MS = 24 * 60 * 60 * 1000;
const RETENTION_DAYS = 30;

let localStack: StartedLocalStack;
let relay: OutageRelay;
let bucketOwner: S3Client;
let buckets = 0;
let bucket: string;
let store: MediaStore;
let core: PostgresCore;
let argo: ShipCaller;
let scout: Crew;
let planner: Crew;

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

async function crewed({ name, type }: { name: string; type: string }, of: ShipCaller = argo): Promise<Crew> {
  const { shipId, secret } = unwrap(await core.useCases.commissionShip(of, { name, type, idempotencyKey: newKey() }));
  const { crewToken } = unwrap(await core.useCases.claimShip({ shipId, secret: secretOf(secret), location: { kind: 'CLOUD' }, harness: 'claude-code' }));
  return unwrap(await core.useCases.authenticate.byCrewToken(crewToken));
}

beforeEach(async () => {
  relay.comeBack();
  buckets += 1;
  bucket = `media-removal-${String(buckets)}`;
  await bucketOwner.send(new CreateBucketCommand({ Bucket: bucket, CreateBucketConfiguration: { LocationConstraint: REGION } }));
  store = createS3MediaStore({ bucket, region: REGION, endpoint: relay.endpoint, credentials: CREDENTIALS });
  core = await createPostgresCore({ mediaStore: store });
  argo = operatorCaller(unwrap(await withOperatorLogin(core.prisma, core.useCases.initialiseFleet({ name: 'home fleet' }))));
  scout = await crewed({ name: 'scout', type: 'reviewer' });
  planner = await crewed({ name: 'planner', type: 'planner' });
});

afterEach(async () => {
  await core.close();
});

async function keysInBucket(): Promise<string[]> {
  const listed = await bucketOwner.send(new ListObjectsV2Command({ Bucket: bucket }));
  return (listed.Contents ?? []).map((object) => object.Key ?? '').sort();
}

async function aStoredFile(bytes: number, { seed = 1, by = scout }: { seed?: number; by?: ShipCaller } = {}): Promise<MediaId> {
  const content = someBytes(bytes, seed);
  return unwrap(await core.useCases.putMedia(by, { bytes: inChunks(content), contentType: 'image/png', length: bytes, name: 'board.png', idempotencyKey: newKey() })).mediaId;
}

function sendNaming(media: MediaId[]) {
  return core.useCases.sendMessage(scout, { selector: { kind: 'ship', shipId: planner.shipId }, payload: '', model: MODEL, idempotencyKey: newKey(), media });
}

/** A message the scout sends the planner naming the files, which the planner receives and acknowledges: finished. */
async function aFinishedMessageNaming(media: MediaId[]): Promise<MessageId> {
  core.clock.advance(1_000);
  const { messageId } = unwrap(await sendNaming(media));
  core.clock.advance(1_000);
  unwrap(await core.useCases.receiveDeliveries(planner, { max: 10 }));
  const { id } = await core.prisma.delivery.findFirstOrThrow({ where: { messageId } });
  unwrap(await core.useCases.acknowledgeDelivery(planner, { deliveryId: idSchema('delivery').parse(id) }));
  return messageId;
}

/** The 30 second pass, as far as media goes: the snapshot close, the pruning pass, then the removal of media. */
async function passAfter(ms: number): Promise<void> {
  core.clock.advance(ms);
  await core.useCases.closeHealthSnapshots();
  await core.useCases.pruneHistory();
  await core.useCases.removeUnusedMedia();
}

async function retain(): Promise<void> {
  await core.prisma.$executeRaw`UPDATE fleets SET retention_set = true, retention_days = ${RETENTION_DAYS} WHERE id = ${argo.fleetId}`;
}

async function usage(fleetId: FleetId = argo.fleetId) {
  const rows = await core.prisma.mediaUsage.findMany({ where: { fleetId } });
  return rows.map((row) => ({ files: row.files, bytes: Number(row.bytes) }));
}

function filesOfFleet(fleetId: FleetId = argo.fleetId) {
  return core.prisma.mediaFile.findMany({ where: { fleetId }, select: { id: true, state: true } });
}

async function fetched(reader: ShipCaller, query: { messageId: MessageId; mediaId: MediaId }): Promise<Uint8Array> {
  return bytesOf(unwrap(await core.useCases.fetchMedia(reader, query)).bytes);
}

async function statementsOf(run: (client: PrismaClient) => Promise<unknown>): Promise<{ query: string; params: string }[]> {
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

async function expectIndexedWithinFleet(statements: { query: string; params: string }[]): Promise<void> {
  expect(statements.length).toBeGreaterThan(0);
  for (const statement of statements) {
    expect(statement.query).toContain('fleet_id');
    expect(await assertIndexedPlan(core.prisma, statement)).not.toContain('Seq Scan');
  }
}

describe('removal with the last message that names a file (decision 0076, R10)', () => {
  it('lets a finished message past the retention that alone names a file go with the name, the media file and its object, the usage down by its bytes and HistoryPruned counting it (scenario 28)', async () => {
    await retain();
    const mediaId = await aStoredFile(400 * KB);
    const messageId = await aFinishedMessageNaming([mediaId]);

    await passAfter((RETENTION_DAYS + 1) * DAY_MS);

    expect(await core.prisma.message.count({ where: { id: messageId } })).toBe(0);
    expect(await core.prisma.messageMedia.count({ where: { fleetId: argo.fleetId } })).toBe(0);
    expect(await filesOfFleet()).toEqual([]);
    expect(await keysInBucket()).toEqual([]);
    expect(await usage()).toEqual([{ files: 0, bytes: 0 }]);
    const pruned = await core.prisma.event.findMany({ where: { fleetId: argo.fleetId, type: 'HistoryPruned' }, select: { details: true } });
    expect(pruned.map((event) => event.details)).toMatchObject([{ messages: 1, mediaFiles: 1, mediaBytes: 400 * KB }]);
  });

  it("keeps a file a kept message also names, and both the kept message's readers fetch it (scenario 29)", async () => {
    await retain();
    const content = someBytes(10, 7);
    const mediaId = unwrap(await core.useCases.putMedia(scout, { bytes: inChunks(content), contentType: 'image/png', length: content.length, idempotencyKey: newKey() })).mediaId;
    const old = await aFinishedMessageNaming([mediaId]);
    core.clock.advance(20 * DAY_MS);
    const kept = await aFinishedMessageNaming([mediaId]);

    await passAfter(11 * DAY_MS);

    expect(await core.prisma.message.count({ where: { id: { in: [old, kept] } } })).toBe(1);
    expect(await filesOfFleet()).toEqual([{ id: mediaId, state: 'stored' }]);
    expect(await usage()).toEqual([{ files: 1, bytes: 10 }]);
    for (const reader of [scout, planner]) {
      expect(await fetched(reader, { messageId: kept, mediaId })).toEqual(content);
    }
  });

  it('keeps a message with an open delivery older than the retention, and its media (scenario 30)', async () => {
    await retain();
    const mediaId = await aStoredFile(10);
    const { messageId } = unwrap(await sendNaming([mediaId]));

    await passAfter(300 * DAY_MS);

    expect(await core.prisma.message.count({ where: { id: messageId } })).toBe(1);
    expect(await filesOfFleet()).toEqual([{ id: mediaId, state: 'stored' }]);
    expect(await keysInBucket()).toHaveLength(1);
  });

  it("marks the pruned messages' files no kept message names through their indexes, each statement within its fleet", async () => {
    const mediaId = await aStoredFile(10);
    const messageId = await aFinishedMessageNaming([mediaId]);

    const statements = await statementsOf((client) =>
      client.$transaction((tx) =>
        createPrismaHistoryPruner(tx).go(argo.fleetId, {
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
      ),
    );

    expect(await filesOfFleet()).toEqual([{ id: mediaId, state: 'removed' }]);
    await expectIndexedWithinFleet(statements);
  });
});

describe('removal of what no message named (decision 0076, R11 and R12)', () => {
  it('removes a media file no message named for 24 hours, in a fleet with no retention, with MediaRemoved and its object gone (scenario 31)', async () => {
    await aStoredFile(400 * KB);
    const named = await aStoredFile(10, { seed: 2 });
    unwrap(await sendNaming([named]));

    core.clock.advance(DAY_MS);
    await core.useCases.removeUnusedMedia();
    const keptForADay = await keysInBucket();
    core.clock.advance(1);
    await core.useCases.removeUnusedMedia();

    expect(keptForADay).toHaveLength(2);
    expect(await filesOfFleet()).toEqual([{ id: named, state: 'stored' }]);
    expect(await keysInBucket()).toEqual([`${argo.fleetId}/${named}/1`]);
    expect(await usage()).toEqual([{ files: 1, bytes: 10 }]);
    expect(await core.prisma.event.findMany({ where: { fleetId: argo.fleetId, type: 'MediaRemoved' }, select: { actorKind: true, details: true } })).toEqual([
      { actorKind: 'system', details: { files: 1, bytes: 400 * KB } },
    ]);
  });

  it('keeps the file when a send holds it as the pass comes: the send is stored with its name (scenario 32, the send first)', async () => {
    const mediaId = await aStoredFile(10);
    core.clock.advance(DAY_MS + 1);
    const sendHolds = Promise.withResolvers<undefined>();
    const passDone = Promise.withResolvers<undefined>();

    // A send's transaction holds the file as naming does, while the pass runs.
    const sending = core.prisma.$transaction(async (tx) => {
      expect(await createPrismaMediaFileRepository(tx).holdNameable(argo.fleetId, { shipId: scout.shipId, mediaIds: [mediaId] })).toEqual([mediaId]);
      sendHolds.resolve(undefined);
      await passDone.promise;
    });
    await sendHolds.promise;
    await core.useCases.removeUnusedMedia();
    passDone.resolve(undefined);
    await sending;
    const sent = await sendNaming([mediaId]);

    expect(sent.isOk).toBe(true);
    expect(await filesOfFleet()).toEqual([{ id: mediaId, state: 'stored' }]);
    expect(await keysInBucket()).toHaveLength(1);
  });

  it('refuses a send naming a file the pass holds MEDIA_NOT_FOUND once the pass commits, storing nothing (scenario 32, the pass first)', async () => {
    const mediaId = await aStoredFile(10);
    core.clock.advance(DAY_MS + 1);
    const passHolds = Promise.withResolvers<undefined>();
    const sendWaits = Promise.withResolvers<undefined>();

    // The pass's transaction holds the file and marks it removed; the send comes while it holds it.
    const passing = core.prisma.$transaction(async (tx) => {
      const files = createPrismaMediaFileRepository(tx);
      const [taken] = await files.takeUnnamed(argo.fleetId, { storedBefore: core.clock.now(), limit: 10 });
      if (taken === undefined) throw new Error('The pass took no file');
      await files.save({ ...taken, state: 'removed' });
      passHolds.resolve(undefined);
      await sendWaits.promise;
    });
    await passHolds.promise;
    const sending = sendNaming([mediaId]);
    // The send waits on the file's row; the pass then commits.
    await new Promise((resolve) => setTimeout(resolve, 200));
    sendWaits.resolve(undefined);
    await passing;
    const sent = await sending;

    expect(refusalOf(sent).kind).toBe('MEDIA_NOT_FOUND');
    expect(await core.prisma.message.count({ where: { fleetId: argo.fleetId, senderShipId: scout.shipId } })).toBe(0);
    expect(await core.prisma.messageMedia.count({ where: { fleetId: argo.fleetId } })).toBe(0);
  });

  it('deletes on the next pass the object and the row of a file whose delete failed (scenario 33)', async () => {
    await aStoredFile(10);
    core.clock.advance(DAY_MS + 1);
    relay.goDown();

    await core.useCases.removeUnusedMedia();

    expect((await filesOfFleet()).map((file) => file.state)).toEqual(['removed']);
    relay.comeBack();
    expect(await keysInBucket()).toHaveLength(1);

    await core.useCases.removeUnusedMedia();

    expect(await filesOfFleet()).toEqual([]);
    expect(await keysInBucket()).toEqual([]);
    expect(await usage()).toEqual([{ files: 0, bytes: 0 }]);
  });

  it('takes the stored files no message named through their index, among many named ones', async () => {
    const named = await aStoredFile(10, { seed: 1 });
    unwrap(await sendNaming([named]));
    await core.prisma.mediaFile.createMany({
      data: Array.from({ length: 2000 }, (_, index) => ({
        id: `med_${newKey()}`,
        fleetId: argo.fleetId,
        shipId: scout.shipId,
        idempotencyKey: `named-${String(index)}`,
        state: 'stored' as const,
        contentType: 'image/png',
        bytes: 10,
        checkValue: 'a'.repeat(64),
        objectNumber: 1,
        startedAt: core.clock.now(),
        storedAt: core.clock.now(),
        firstNamedAt: core.clock.now(),
      })),
    });
    await aStoredFile(10, { seed: 2 });
    await core.prisma.$executeRaw`ANALYZE media_files`;
    core.clock.advance(DAY_MS + 1);

    const statements = await statementsOf(async (client) => {
      await createRemoveUnusedMedia({ uow: createPrismaUnitOfWork(client), clock: core.clock, ids: createIdGenerator(), store, mediaFiles: createPrismaMediaFileRepository(client) })();
    });

    expect(statements.some((statement) => statement.query.includes('SKIP LOCKED'))).toBe(true);
    await expectIndexedWithinFleet(statements.filter((statement) => !statement.query.includes('SELECT DISTINCT fleet_id')));
    expect(await core.prisma.mediaFile.count({ where: { fleetId: argo.fleetId, firstNamedAt: null } })).toBe(0);
  });
});

describe('a deleted fleet (decision 0076, R13)', () => {
  it('leaves no object under its fleet id in the store and no row of it once the removal pass ends (scenario 34)', async () => {
    // Given a second fleet with media, named and not, and the home fleet's own file.
    const { fleetId: doomed, operatorShipId } = unwrap(await core.useCases.createFleet({ requestId: newKey(), name: 'away fleet', operatorEmail: 'away@example.com' }));
    const awayArgo: ShipCaller = { shipId: operatorShipId, fleetId: doomed, kind: 'operator', scopes: [...SCOPES] };
    const away = await crewed({ name: 'away', type: 'reviewer' }, awayArgo);
    const kept = await aStoredFile(10, { seed: 9 });
    for (const seed of [1, 2, 3]) {
      const mediaId = await aStoredFile(10, { seed, by: away });
      if (seed === 1) {
        unwrap(await core.useCases.sendMessage(away, { selector: { kind: 'ship', name: 'argo' }, payload: '', model: MODEL, idempotencyKey: newKey(), media: [mediaId] }));
      }
    }
    expect((await keysInBucket()).filter((key) => key.startsWith(`${doomed}/`))).toHaveLength(3);

    // When the fleet is deleted and the removal pass ends.
    unwrap(await core.useCases.deleteFleet({ requestId: newKey(), fleetId: doomed }));
    await core.useCases.removeDeletedFleets();

    // Then the store holds no object under its fleet id, and no row of it is left.
    expect(await keysInBucket()).toEqual([`${argo.fleetId}/${kept}/1`]);
    expect(await core.prisma.mediaFile.count({ where: { fleetId: doomed } })).toBe(0);
    expect(await core.prisma.mediaUsage.count({ where: { fleetId: doomed } })).toBe(0);
    expect(await core.prisma.fleet.count({ where: { id: doomed } })).toBe(0);
  });

  it("reads and deletes its media files a batch at a time through the fleet's index", async () => {
    const { fleetId: doomed, operatorShipId } = unwrap(await core.useCases.createFleet({ requestId: newKey(), name: 'away fleet', operatorEmail: 'away@example.com' }));
    const away = await crewed({ name: 'away', type: 'reviewer' }, { shipId: operatorShipId, fleetId: doomed, kind: 'operator', scopes: [...SCOPES] });
    await aStoredFile(10, { seed: 1, by: away });
    unwrap(await core.useCases.deleteFleet({ requestId: newKey(), fleetId: doomed }));

    const statements = await statementsOf(async (client) => {
      await createUseCases({ prisma: client, clock: core.clock, mediaStore: store }).removeDeletedFleets();
    });

    const media = statements.filter((statement) => statement.query.includes('media_files') && !statement.query.includes('ctid'));
    for (const statement of media) {
      expect(statement.query).toContain('fleet_id');
      expect(await assertIndexedPlan(core.prisma, statement)).toContain(`'${doomed}'`);
    }
    expect(media.length).toBeGreaterThan(0);
    expect(await core.prisma.fleet.count({ where: { id: doomed } })).toBe(0);
  });
});

describe('the settling of a restored fleet (decision 0076; the media design, 5.6)', () => {
  it('deletes the objects of media put after the backup, which no row names, and keeps every object a row names, reading the rows through their index', async () => {
    // Given a file the restored database holds, and one put after the backup whose row the restore took.
    const kept = await aStoredFile(10, { seed: 1 });
    const putAfter = await aStoredFile(10, { seed: 2 });
    await core.prisma.mediaFile.delete({ where: { fleetId_id: { fleetId: argo.fleetId, id: putAfter } } });

    // When fleet:restored settles the fleet.
    const statements = await statementsOf(async (client) => {
      unwrap(await createRemoveMediaWithoutRows({ store, mediaFiles: createPrismaMediaFileRepository(client) })(argo.fleetId));
    });

    // Then only the object a row names is left.
    expect(await keysInBucket()).toEqual([`${argo.fleetId}/${kept}/1`]);
    await expectIndexedWithinFleet(statements);
  });
});

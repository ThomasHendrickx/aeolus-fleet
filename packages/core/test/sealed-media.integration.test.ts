import { createHash } from 'node:crypto';

import { CreateBucketCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createIdGenerator, type MediaId, type MessageId } from '@aeolus-fleet/common';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { aesGcmMediaSealer } from '../src/adapters/crypto/media-sealer.js';
import { aesGcmPayloadSealer } from '../src/adapters/crypto/payload-sealer.js';
import { createPrismaClientTellingStatements } from '../src/adapters/prisma/client.js';
import { createPrismaFleetSealingRepository } from '../src/adapters/prisma/sealings.js';
import { createPrismaUnitOfWork } from '../src/adapters/prisma/unit-of-work.js';
import { createS3MediaStore } from '../src/adapters/s3/s3-media-store.js';
import { sha256Hasher } from '../src/adapters/crypto/secrets.js';
import { createFleetDataKeys, DATA_KEY_CACHE_MS } from '../src/domain/messaging/data-keys.js';
import { ageRecoveryKeys } from '../src/adapters/crypto/age-recovery-keys.js';
import type { MediaStore } from '../src/domain/messaging/media-store.js';
import { createSealStoredPayloads } from '../src/domain/messaging/seal-stored-payloads.js';
import { createTurnOnSealing } from '../src/domain/messaging/turn-on-sealing.js';
import { createRemoveUnusedMedia } from '../src/domain/messaging/remove-unused-media.js';
import { UNNAMED_KEPT_MS } from '../src/domain/messaging/media-file.js';
import { createPrismaMediaFileRepository } from '../src/adapters/prisma/media.js';
import { createPrismaFeatureFlagRepository } from '../src/adapters/prisma/feature-flags.js';
import type { Crew, ShipCaller } from '../src/domain/shared/caller.js';
import { newKey } from '../src/testing/keys.js';
import { refusalOf, unwrap } from '../src/testing/result.js';
import { assertIndexedPlan } from './support/assert-indexed-plan.js';
import { operatorCaller, secretOf } from './support/core-fixtures.js';
import { createInMemoryKeyVault } from './support/in-memory-key-vault.js';
import type { KeyVaultWorld } from './support/key-vault-contract.js';
import { startLocalStack, type StartedLocalStack } from './support/localstack.js';
import { bytesOf, inChunks, someBytes } from './support/media-bytes.js';
import { withOperatorLogin } from './support/operator-login.js';
import { createPostgresCore, type PostgresCore } from './support/postgres-core.js';

// Media in a sealed fleet on a real Postgres and a LocalStack bucket
// (decision 0076, 0068; the media design, R17, scenarios 35 to 38): the
// bucket holds ciphertext only, and every fetch is unsealed on the way out.

const REGION = 'eu-central-1';
const CREDENTIALS = { accessKeyId: 'test', secretAccessKey: 'test' };
const KB = 1024;
const MODEL = 'claude-opus-5-5';

let localStack: StartedLocalStack;
let bucketOwner: S3Client;
let buckets = 0;
let bucket: string;
let store: MediaStore;
let world: KeyVaultWorld;
let core: PostgresCore;
let argo: ShipCaller;
let scout: Crew;
let keeper: Crew;

beforeAll(async () => {
  localStack = await startLocalStack();
  bucketOwner = new S3Client({ endpoint: localStack.s3Endpoint, region: REGION, credentials: CREDENTIALS, forcePathStyle: true });
});

afterAll(async () => {
  bucketOwner.destroy();
  await localStack.stop();
});

async function crewed({ name, type }: { name: string; type: string }): Promise<Crew> {
  const { shipId, secret } = unwrap(await core.useCases.commissionShip(argo, { name, type, idempotencyKey: newKey() }));
  const { crewToken } = unwrap(await core.useCases.claimShip({ shipId, secret: secretOf(secret), location: { kind: 'CLOUD' }, harness: 'claude-code' }));
  return unwrap(await core.useCases.authenticate.byCrewToken(crewToken));
}

beforeEach(async () => {
  buckets += 1;
  bucket = `sealed-media-${String(buckets)}`;
  await bucketOwner.send(new CreateBucketCommand({ Bucket: bucket, CreateBucketConfiguration: { LocationConstraint: REGION } }));
  store = createS3MediaStore({ bucket, region: REGION, endpoint: localStack.s3Endpoint, credentials: CREDENTIALS });
  world = createInMemoryKeyVault();
  core = await createPostgresCore({ mediaStore: store, keyVault: world.vault });
  argo = operatorCaller(unwrap(await withOperatorLogin(core.prisma, core.useCases.initialiseFleet({ name: 'home fleet' }))));
  scout = await crewed({ name: 'scout', type: 'reviewer' });
  keeper = await crewed({ name: 'keeper', type: 'keeper' });
});

afterEach(async () => {
  await core.close();
});

async function sealTheFleet(): Promise<string> {
  const companyKey = await world.aCompanyKey();
  await world.bindToFleet(companyKey, argo.fleetId);
  unwrap(await core.useCases.turnOnSealing(argo, { companyKey }));
  return companyKey;
}

async function put(bytes: Uint8Array): Promise<MediaId> {
  return unwrap(await core.useCases.putMedia(scout, { bytes: inChunks(bytes), contentType: 'image/png', length: bytes.length, name: 'board.png', idempotencyKey: newKey() })).mediaId;
}

async function sentToKeeper(mediaId: MediaId): Promise<MessageId> {
  return unwrap(await core.useCases.sendMessage(scout, { selector: { kind: 'ship', shipId: keeper.shipId }, payload: '', model: MODEL, idempotencyKey: newKey(), media: [mediaId] })).messageId;
}

async function keysInBucket(): Promise<string[]> {
  const listed = await bucketOwner.send(new ListObjectsV2Command({ Bucket: bucket }));
  return (listed.Contents ?? []).map((object) => object.Key ?? '').sort();
}

async function objectBytes(key: string): Promise<Uint8Array> {
  const answer = await bucketOwner.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  return (await answer.Body?.transformToByteArray()) ?? new Uint8Array();
}

async function keyOf(mediaId: MediaId): Promise<string> {
  const file = await core.prisma.mediaFile.findUniqueOrThrow({ where: { fleetId_id: { fleetId: argo.fleetId, id: mediaId } } });
  return `${argo.fleetId}/${mediaId}/${String(file.objectNumber)}`;
}

function contains(whole: Uint8Array, part: Uint8Array): boolean {
  return Buffer.from(whole).includes(Buffer.from(part));
}

describe('a put and a fetch in a sealed fleet (decision 0076, R17, scenario 35)', () => {
  it('stores only ciphertext in the bucket, the row holding the plain byte count, its data key and no SHA-256 of the plain bytes, and a recipient fetches the bytes as put', async () => {
    await sealTheFleet();
    const bytes = someBytes(200 * KB + 5, 21);

    const mediaId = await put(bytes);

    const row = await core.prisma.mediaFile.findUniqueOrThrow({ where: { fleetId_id: { fleetId: argo.fleetId, id: mediaId } } });
    expect(row.bytes).toBe(bytes.length);
    expect(row.dataKeyId).toMatch(/^dky_/);
    expect(row.checkValue).not.toBe(createHash('sha256').update(bytes).digest('hex'));
    const object = await objectBytes(await keyOf(mediaId));
    expect(object.length).toBeGreaterThan(bytes.length);
    expect(contains(object, bytes.subarray(1000, 1064))).toBe(false);

    const messageId = await sentToKeeper(mediaId);
    expect(await bytesOf(unwrap(await core.useCases.fetchMedia(keeper, { messageId, mediaId })).bytes)).toEqual(bytes);
  });
});

describe('a sealed fleet whose company key cannot be had (decision 0076, R17, scenario 36)', () => {
  it('refuses a put and a fetch KEY_UNAVAILABLE, storing and answering nothing and leaving the delivery as it was; with the key back, the fetch works', async () => {
    const companyKey = await sealTheFleet();
    const bytes = someBytes(10, 22);
    const mediaId = await put(bytes);
    const messageId = await sentToKeeper(mediaId);
    await world.disable(companyKey);
    core.clock.advance(DATA_KEY_CACHE_MS);
    const delivery = await core.prisma.delivery.findFirstOrThrow({ where: { messageId } });

    expect(refusalOf(await core.useCases.putMedia(scout, { bytes: inChunks(bytes), contentType: 'image/png', length: bytes.length, idempotencyKey: newKey() })).kind).toBe('KEY_UNAVAILABLE');
    expect(refusalOf(await core.useCases.fetchMedia(keeper, { messageId, mediaId })).kind).toBe('KEY_UNAVAILABLE');

    expect(await core.prisma.mediaFile.count({ where: { fleetId: argo.fleetId } })).toBe(1);
    expect(await keysInBucket()).toHaveLength(1);
    expect(await core.prisma.delivery.findFirstOrThrow({ where: { messageId } })).toEqual(delivery);

    await world.enable(companyKey);
    expect(await bytesOf(unwrap(await core.useCases.fetchMedia(keeper, { messageId, mediaId })).bytes)).toEqual(bytes);
  });
});

describe('a sealed object moved or cut (decision 0076, R17, scenario 37)', () => {
  it.each([
    { what: 'copied over another media file of the fleet', damage: (_object: Uint8Array, other: Uint8Array) => other },
    { what: 'cut short by a byte', damage: (object: Uint8Array) => object.subarray(0, object.length - 1) },
    { what: 'cut short inside its second chunk', damage: (object: Uint8Array) => object.subarray(0, 64 * KB + 16 + 100) },
    { what: 'cut short at a chunk boundary', damage: (object: Uint8Array) => object.subarray(0, 2 * (64 * KB + 16)) },
  ])('does not open when $what, and answers no plain byte', async ({ damage }) => {
    await sealTheFleet();
    const board = await put(someBytes(150 * KB, 23));
    const mockup = await put(someBytes(150 * KB, 24));
    const messageId = await sentToKeeper(mockup);
    const damaged = damage(await objectBytes(await keyOf(mockup)), await objectBytes(await keyOf(board)));
    await bucketOwner.send(new PutObjectCommand({ Bucket: bucket, Key: await keyOf(mockup), Body: damaged }));

    expect(refusalOf(await core.useCases.fetchMedia(keeper, { messageId, mediaId: mockup })).kind).toBe('KEY_UNAVAILABLE');
  });
});

describe('a fleet with plain media that turns sealing on (decision 0076, R17, scenario 38)', () => {
  it('reads sealing until the pass seals every file, then sealed, the bucket holding no plain object of it and each file fetching as put', async () => {
    const bytes = someBytes(100 * KB, 25);
    const mediaId = await put(bytes);
    const messageId = await sentToKeeper(mediaId);
    const plainKey = await keyOf(mediaId);

    await sealTheFleet();
    expect(await core.prisma.fleet.findUniqueOrThrow({ where: { id: argo.fleetId }, select: { sealingState: true } })).toEqual({ sealingState: 'sealing' });

    await core.useCases.sealStoredPayloads();

    expect(await core.prisma.fleet.findUniqueOrThrow({ where: { id: argo.fleetId }, select: { sealingState: true } })).toEqual({ sealingState: 'sealed' });
    const sealedKey = await keyOf(mediaId);
    expect(await keysInBucket()).toEqual([sealedKey]);
    expect(sealedKey).not.toBe(plainKey);
    expect(contains(await objectBytes(sealedKey), bytes.subarray(0, 64))).toBe(false);
    expect(await bytesOf(unwrap(await core.useCases.fetchMedia(keeper, { messageId, mediaId })).bytes)).toEqual(bytes);
  });

  it('keeps the fleet sealing while the plain object a swap left could not be deleted, and the pass after a restart deletes it before the fleet reads sealed', async () => {
    const mediaId = await put(someBytes(10, 28));
    const plainKey = await keyOf(mediaId);
    await sealTheFleet();
    const failingDeletes: MediaStore = { ...store, delete: () => Promise.resolve({ isOk: false, error: { kind: 'mediaStoreUnavailable' } }) };
    const sealingPassWith = (media: MediaStore, client = core.prisma) => {
      const uow = createPrismaUnitOfWork(client);
      const sealings = createPrismaFleetSealingRepository(client);
      const ids = createIdGenerator();
      const dataKeys = createFleetDataKeys({ sealings, vault: world.vault, sealer: aesGcmPayloadSealer, recoveryKeys: ageRecoveryKeys, clock: core.clock, uow, ids });
      return createSealStoredPayloads({ sealings, uow, clock: core.clock, ids, hasher: sha256Hasher, sealing: { sealer: aesGcmPayloadSealer, dataKeys }, media: { store: media, sealer: aesGcmMediaSealer } })();
    };

    await sealingPassWith(failingDeletes);

    expect(await keysInBucket()).toContain(plainKey);
    expect(await core.prisma.fleet.findUniqueOrThrow({ where: { id: argo.fleetId }, select: { sealingState: true } })).toEqual({ sealingState: 'sealing' });

    // A restart: a new server's pass on the same database and bucket.
    await sealingPassWith(store);

    expect(await keysInBucket()).toEqual([await keyOf(mediaId)]);
    expect(await keysInBucket()).not.toContain(plainKey);
    expect(await core.prisma.fleet.findUniqueOrThrow({ where: { id: argo.fleetId }, select: { sealingState: true } })).toEqual({ sealingState: 'sealed' });
  });

  it('finds and seals the plain media files through their index, each statement within its fleet', async () => {
    await put(someBytes(10, 26));
    await sealTheFleet();

    const statements: { query: string; params: string }[] = [];
    const client = createPrismaClientTellingStatements(core.databaseUrl, (query, params) => {
      if (query.includes('media_files')) statements.push({ query, params });
    });
    try {
      const uow = createPrismaUnitOfWork(client);
      const sealings = createPrismaFleetSealingRepository(client);
      const dataKeys = createFleetDataKeys({ sealings, vault: world.vault, sealer: aesGcmPayloadSealer, recoveryKeys: ageRecoveryKeys, clock: core.clock, uow, ids: createIdGenerator() });
      const sealing = { sealer: aesGcmPayloadSealer, dataKeys };
      await createSealStoredPayloads({ sealings, uow, clock: core.clock, ids: createIdGenerator(), hasher: sha256Hasher, sealing, media: { store, sealer: aesGcmMediaSealer } })();
    } finally {
      await client.$disconnect();
    }

    expect(statements.length).toBeGreaterThan(0);
    for (const statement of statements) {
      expect(statement.query).toContain('fleet_id');
      expect(await assertIndexedPlan(core.prisma, statement)).not.toContain('Seq Scan');
    }
    expect(await core.prisma.mediaFile.count({ where: { fleetId: argo.fleetId, dataKeyId: null } })).toBe(0);
  });
});

describe('turning sealing on with plain media, and removing a sealed file (decision 0076, R17)', () => {
  it('finds plain media and removes a sealed file with every object it may have, through their indexes, each statement within its fleet', async () => {
    const mediaId = await put(someBytes(10, 27));
    const companyKey = await world.aCompanyKey();
    await world.bindToFleet(companyKey, argo.fleetId);

    const statements: { query: string; params: string }[] = [];
    const client = createPrismaClientTellingStatements(core.databaseUrl, (query, params) => {
      if (query.includes('media_files')) statements.push({ query, params });
    });
    try {
      const uow = createPrismaUnitOfWork(client);
      const ids = createIdGenerator();
      const sealings = createPrismaFleetSealingRepository(client);
      const turnOnSealing = createTurnOnSealing({ uow, clock: core.clock, ids, vault: world.vault, sealer: aesGcmPayloadSealer, recoveryKeys: ageRecoveryKeys, sealings, featureFlags: { source: { kind: 'server', on: ['sealing'] }, flags: createPrismaFeatureFlagRepository(client) } });
      expect(unwrap(await turnOnSealing(argo, { companyKey })).state).toBe('sealing');
      const dataKeys = createFleetDataKeys({ sealings, vault: world.vault, sealer: aesGcmPayloadSealer, recoveryKeys: ageRecoveryKeys, clock: core.clock, uow, ids });
      await createSealStoredPayloads({ sealings, uow, clock: core.clock, ids, hasher: sha256Hasher, sealing: { sealer: aesGcmPayloadSealer, dataKeys }, media: { store, sealer: aesGcmMediaSealer } })();
      core.clock.advance(UNNAMED_KEPT_MS + 1);
      await createRemoveUnusedMedia({ uow, clock: core.clock, ids, store, mediaFiles: createPrismaMediaFileRepository(client) })();
    } finally {
      await client.$disconnect();
    }

    expect(await core.prisma.mediaFile.count({ where: { id: mediaId } })).toBe(0);
    expect(await keysInBucket()).toEqual([]);
    // The pass's look across the installation for fleets with work reads its partial indexes whole, as the S4 test says.
    for (const statement of statements.filter((each) => !each.query.includes('SELECT fleet_id AS "fleetId" FROM media_files'))) {
      expect(statement.query).toContain('fleet_id');
      expect(await assertIndexedPlan(core.prisma, statement)).not.toContain('Seq Scan');
    }
  });
});

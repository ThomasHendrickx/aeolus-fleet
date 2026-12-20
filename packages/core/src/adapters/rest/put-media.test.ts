import { connect } from 'node:net';

import { accountIdSchema, MEDIA_FILE_MAX_BYTES, type FleetId, type MediaId, type Scope } from '@aeolus-fleet/common';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { addAgentShip, applyNetworkRules, argoAboard, crewShip, everyShipMay, FLEET_URL, historyUseCases, hostedFleet, identityUseCases, initialiseFleet, messagingUseCases, OPERATOR, putMediaCarrying, putMediaWithoutStore, registryUseCases, withInstallationSettings } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { someBytes } from '../../../test/support/media-bytes.js';
import { buildHttpServer } from '../http/server.js';
import type { UseCases } from '../trpc/context.js';

// A put at /api/v1/ship/putMedia (decision 0076; the media design, R18),
// through the HTTP host on the in-memory core: the bytes as the request
// body, the put's other fields as headers. The whole flow on Postgres and a
// bucket is in test/media.integration.test.ts.

const KB = 1024;
const PUT_URL = '/api/v1/ship/putMedia';
/** Text no log line and no event may hold: a name, and bytes of a file. */
const NAME = 'client-board-7.png';
const MARKER = 'bytes-of-the-board-7';

let core: InMemoryCore;
let fleetId: FleetId;
let server: FastifyInstance;
let crewToken: string;
let keys = 0;

beforeEach(async () => {
  core = createInMemoryCore('2026-12-08T12:00:00.000Z');
  ({ fleetId } = await initialiseFleet(core));
  const { shipId } = addAgentShip(core, { fleetId, name: 'scout' });
  crewToken = crewShip(core, { fleetId, shipId });
});

afterEach(async () => {
  await server.close();
});

function useCasesOf(overrides: Partial<UseCases> = {}): UseCases {
  return {
    ...identityUseCases(core),
    ...registryUseCases(core),
    ...messagingUseCases(core),
    ...historyUseCases(core),
    ping: () => Promise.resolve({ serverTime: core.clock.now(), fleetCount: 1 }),
    ...overrides,
  };
}

function start(options: { useCases?: UseCases; logLines?: string[] } = {}): void {
  const { logLines } = options;
  server = buildHttpServer({
    fleetUrl: FLEET_URL,
    useCases: options.useCases ?? useCasesOf(),
    checkDatabase: () => Promise.resolve(),
    latestMigration: () => Promise.resolve(null),
    clock: core.clock,
    logger: logLines
      ? {
          level: 'debug',
          stream: {
            write: (line: string) => {
              logLines.push(line);
            },
          },
        }
      : false,
    consoleOrigin: 'https://fleet.example.com',
  });
}

function freshKey(): string {
  keys += 1;
  return `put-key-${String(keys)}`;
}

/** A put as curl makes it: the bytes as the body, a PNG named board.png with a key of its own unless the headers say otherwise; a header given as undefined is left out. */
function put(bytes: Uint8Array, headers: Record<string, string | undefined> = {}) {
  const all: Record<string, string | undefined> = {
    authorization: `Bearer ${crewToken}`,
    'content-type': 'image/png',
    'idempotency-key': freshKey(),
    'aeolus-media-name': 'board.png',
    ...headers,
  };
  return server.inject({
    method: 'POST',
    url: PUT_URL,
    headers: Object.fromEntries(Object.entries(all).flatMap(([name, value]) => (value === undefined ? [] : [[name, value]]))),
    payload: Buffer.from(bytes),
  });
}

const putSchema = z.object({ mediaId: z.string().regex(/^med_/) });
const refusalSchema = z.object({ code: z.string(), message: z.string() });

function mediaIdOf(response: { statusCode: number; body: string; json: () => unknown }): MediaId {
  expect(response.statusCode, response.body).toBe(200);
  const { mediaId } = putSchema.parse(response.json());
  const [stored] = core.state.mediaFiles.filter((file) => file.id === mediaId);
  if (stored === undefined) {
    throw new Error(`No media file ${mediaId}`);
  }
  return stored.id;
}

function refusalOf(response: { statusCode: number; json: () => unknown }): { status: number; code: string; message: string } {
  return { status: response.statusCode, ...refusalSchema.parse(response.json()) };
}

function storedFiles() {
  return core.state.mediaFiles.filter((file) => file.state === 'stored');
}

describe('a put at POST /api/v1/ship/putMedia (decision 0076, R18)', () => {
  it('stores the body as a media file, its content type, length, name and idempotency key read from the headers, and answers its media id (scenario 1)', async () => {
    start();
    const png = someBytes(400 * KB);

    const response = await put(png, { 'idempotency-key': 'board-put-1' });

    const mediaId = mediaIdOf(response);
    expect(await core.mediaStore.stored({ fleetId, mediaId, number: 1 })).toEqual(png);
    expect(storedFiles()).toMatchObject([{ id: mediaId, contentType: 'image/png', bytes: 400 * KB, name: 'board.png', idempotencyKey: 'board-put-1' }]);
  });

  it('reads the name percent-encoded as UTF-8, so a name holds any character', async () => {
    start();
    const name = 'schéma 100% – board 板.png';

    const response = await put(someBytes(10), { 'aeolus-media-name': encodeURIComponent(name) });

    mediaIdOf(response);
    expect(storedFiles().map((file) => file.name)).toEqual([name]);
  });

  it('takes a put that names no file', async () => {
    start();

    const response = await put(someBytes(10), { 'aeolus-media-name': undefined });

    mediaIdOf(response);
    expect(storedFiles().map((file) => file.name)).toEqual([null]);
  });

  it('refuses a name that is not percent-encoded text as a bad request, storing nothing', async () => {
    start();

    const response = await put(someBytes(10), { 'aeolus-media-name': 'board%E0%A4%A.png' });

    expect(refusalOf(response)).toMatchObject({ status: 400, code: 'BAD_REQUEST' });
    expect(refusalOf(response).message).toContain('Aeolus-Media-Name');
    expect(core.state.mediaFiles).toEqual([]);
  });

  it.each([
    { header: 'content-type', field: 'contentType' },
    { header: 'idempotency-key', field: 'idempotencyKey' },
  ])('refuses a put without $header as a bad request naming $field, storing nothing', async ({ header, field }) => {
    start();

    const response = await put(someBytes(10), { [header]: undefined });

    expect(refusalOf(response)).toMatchObject({ status: 400, code: 'BAD_REQUEST' });
    expect(refusalOf(response).message).toContain(field);
    expect(core.state.mediaFiles).toEqual([]);
  });

  it('refuses a put with no crew token UNAUTHORIZED and a ship without messages:send FORBIDDEN, storing nothing', async () => {
    start();
    const { shipId } = addAgentShip(core, { fleetId, name: 'listener', scopes: ['messages:receive'] });
    const listenerToken = crewShip(core, { fleetId, shipId });

    const unknown = await put(someBytes(10), { authorization: undefined });
    const listener = await put(someBytes(10), { authorization: `Bearer ${listenerToken}` });

    expect(refusalOf(unknown)).toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    expect(refusalOf(listener)).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(core.state.mediaFiles).toEqual([]);
    expect(await core.mediaStore.keys()).toEqual([]);
  });

  it('refuses a file of 25 MB and one byte MEDIA_TOO_LARGE, naming both numbers, storing nothing (scenario 2)', async () => {
    start();

    const response = await put(new Uint8Array(MEDIA_FILE_MAX_BYTES + 1));

    const refusal = refusalOf(response);
    expect(refusal).toMatchObject({ status: 413, code: 'MEDIA_TOO_LARGE' });
    expect(refusal.message).toContain('26214400');
    expect(refusal.message).toContain('26214401');
    expect(core.state.mediaFiles).toEqual([]);
    expect(await core.mediaStore.keys()).toEqual([]);
  });

  it('refuses a put past the storage limit of its fleet MEDIA_STORAGE_LIMIT as forbidden, naming used, limit and size, storing nothing (scenario 3)', async () => {
    // Given a fleet 100 KB under its storage limit of 500 KB.
    withInstallationSettings(core, { defaultMediaStorageLimit: 500 * KB });
    start();
    mediaIdOf(await put(someBytes(400 * KB)));

    // When its ship puts 200 KB.
    const response = await put(someBytes(200 * KB, 2));

    // Then the door answers the refusal with the three numbers, and one media file is stored as before.
    expect(refusalOf(response)).toEqual({
      status: 403,
      code: 'MEDIA_STORAGE_LIMIT',
      message: 'The fleet holds 409600 bytes of media and its media storage limit is 512000 bytes, so a file of 204800 bytes does not fit: nothing is stored',
    });
    expect(storedFiles()).toHaveLength(1);
    expect(core.state.mediaFiles).toHaveLength(1);
  });

  it('refuses a body longer than its stated length MEDIA_LENGTH_MISMATCH as a bad request, storing nothing (scenario 10)', async () => {
    start();

    const response = await put(someBytes(400), { 'content-length': '300' });

    expect(refusalOf(response)).toEqual({
      status: 400,
      code: 'MEDIA_LENGTH_MISMATCH',
      message: 'The body is not the 300 bytes the put stated: nothing is stored, put it again with its exact length',
    });
    expect(storedFiles()).toEqual([]);
  });

  it('answers SERVICE_UNAVAILABLE past the media transfers the server carries at once, storing nothing (R15, A6)', async () => {
    start({ useCases: useCasesOf({ putMedia: putMediaCarrying(core, 1) }) });
    core.mediaStore.holdWrites();
    const underWay = put(someBytes(10));
    await vi.waitFor(() => {
      expect(core.mediaStore.heldWrites()).toBe(1);
    });

    const response = await put(someBytes(10, 2));

    expect(refusalOf(response)).toEqual({
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      message: 'The server carries as many media transfers as it takes at once; nothing was stored. Put it again with the same idempotency key.',
    });
    expect(core.state.mediaFiles).toHaveLength(1);
    core.mediaStore.letGo();
    mediaIdOf(await underWay);
  });

  it('answers MEDIA_NOT_AVAILABLE on a server with no media store (scenario 5)', async () => {
    start({ useCases: useCasesOf({ putMedia: putMediaWithoutStore(core) }) });

    const response = await put(someBytes(10));

    expect(refusalOf(response)).toMatchObject({ status: 501, code: 'MEDIA_NOT_AVAILABLE' });
    expect(core.state.mediaFiles).toEqual([]);
  });

  it('answers MEDIA_STORE_UNAVAILABLE while the store does not answer, and stores one file once the same call comes again (scenario 6)', async () => {
    start();
    const png = someBytes(400 * KB);
    core.mediaStore.goDown();

    const refused = await put(png, { 'idempotency-key': 'board-put-6' });

    expect(refusalOf(refused)).toMatchObject({ status: 503, code: 'MEDIA_STORE_UNAVAILABLE' });
    expect(storedFiles()).toEqual([]);

    core.mediaStore.comeBack();
    const mediaId = mediaIdOf(await put(png, { 'idempotency-key': 'board-put-6' }));
    expect(storedFiles().map((file) => file.id)).toEqual([mediaId]);
  });

  it('answers the original id for the same bytes, type and name with the same key, and refuses other bytes IDEMPOTENCY_KEY_REUSED (scenario 7)', async () => {
    start();
    const png = someBytes(400 * KB);
    const mediaId = mediaIdOf(await put(png, { 'idempotency-key': 'board-put-7' }));

    const again = await put(png, { 'idempotency-key': 'board-put-7' });
    const other = await put(someBytes(400 * KB, 2), { 'idempotency-key': 'board-put-7' });

    expect(mediaIdOf(again)).toBe(mediaId);
    expect(refusalOf(other)).toMatchObject({ status: 409, code: 'IDEMPOTENCY_KEY_REUSED' });
    expect(storedFiles().map((file) => file.id)).toEqual([mediaId]);
  });
});

describe('a send naming media at POST /api/v1/ship/send (decision 0076, R6, R18)', () => {
  it('names a file the ship put, and answers a file it may not name MEDIA_NOT_FOUND by its code (404)', async () => {
    start();
    const mediaId = mediaIdOf(await put(someBytes(10)));
    const send = (media: string[]) =>
      server.inject({
        method: 'POST',
        url: '/api/v1/ship/send',
        headers: { authorization: `Bearer ${crewToken}`, 'content-type': 'application/json' },
        payload: { selector: { kind: 'ship', name: 'argo' }, payload: '', model: 'claude-opus-5-5', idempotencyKey: freshKey(), media },
      });

    const named = await send([mediaId]);
    const refused = await send(['med_01m9b0d2f1v5nndyp9ft549m90']);

    expect(named.statusCode, named.body).toBe(200);
    expect(refusalOf(refused)).toMatchObject({ status: 404, code: 'MEDIA_NOT_FOUND' });
  });
});

it.each([
  { call: 'send', body: { payload: '' } },
  { call: 'ask', body: { id: '11111111-1111-4111-8111-111111111111', title: 'Review the board?', context: '', options: [{ key: 1, label: 'Review' }] } },
])('$call refuses a media id named twice as INVALID_MEDIA without storing a message (#2241)', async ({ call, body }) => {
  start();
  const mediaId = mediaIdOf(await put(someBytes(10)));

  const refused = await server.inject({
    method: 'POST',
    url: `/api/v1/ship/${call}`,
    headers: { authorization: `Bearer ${crewToken}` },
    payload: { ...body, selector: { kind: 'ship', name: 'argo' }, model: 'test-model', idempotencyKey: freshKey(), media: [mediaId, mediaId] },
  });

  expect(refusalOf(refused)).toEqual({ status: 400, code: 'INVALID_MEDIA', message: 'media names 1 to 10 media files, each once' });
  expect(core.state.messages).toEqual([]);
});

describe('a put whose client goes away before its body ends (decision 0076, R4)', () => {
  /** Sends a put that states 1000 bytes and gives 400, then closes the connection once the put is in progress. */
  async function putCutShort(): Promise<void> {
    const address = new URL(await server.listen({ host: '127.0.0.1', port: 0 }));
    const socket = connect(Number(address.port), address.hostname);
    socket.write(
      [
        `POST ${PUT_URL} HTTP/1.1`,
        `Host: ${address.host}`,
        `Authorization: Bearer ${crewToken}`,
        'Content-Type: image/png',
        'Content-Length: 1000',
        'Idempotency-Key: board-put-cut',
        '',
        '',
      ].join('\r\n'),
    );
    socket.write(Buffer.alloc(400, 1));
    await vi.waitFor(() => {
      expect(core.state.mediaFiles).toHaveLength(1);
    });
    socket.destroy();
  }

  it('stores no media file and logs no failure: the put is refused as a body shorter than stated', async () => {
    const logLines: string[] = [];
    const { putMedia } = messagingUseCases(core);
    const answered = Promise.withResolvers<Awaited<ReturnType<UseCases['putMedia']>>>();
    start({
      logLines,
      useCases: useCasesOf({
        putMedia: (caller, input) => {
          const answer = putMedia(caller, input);
          answered.resolve(answer);
          return answer;
        },
      }),
    });

    await putCutShort();
    const answer = await answered.promise;
    await server.close();

    expect(answer.isOk).toBe(false);
    expect(storedFiles()).toEqual([]);
    expect(await core.mediaStore.keys()).toEqual([]);
    expect(logLines.filter((line) => line.includes('"level":50'))).toEqual([]);
  });
});

describe('what a put leaves in the log and the events (decision 0076, scenario 39)', () => {
  it('holds no byte of the file and not its name, whether the put is stored or refused', async () => {
    const logLines: string[] = [];
    start({ logLines });
    const bytes = new Uint8Array(Buffer.from(MARKER.repeat(100)));

    mediaIdOf(await put(bytes, { 'aeolus-media-name': NAME }));
    core.mediaStore.goDown();
    await put(bytes, { 'aeolus-media-name': NAME });
    core.mediaStore.comeBack();
    await put(bytes, { 'aeolus-media-name': NAME, 'idempotency-key': undefined });
    expect(refusalOf(await put(bytes, { 'aeolus-media-name': NAME, 'content-length': '10' })).code).toBe('MEDIA_LENGTH_MISMATCH');
    withInstallationSettings(core, { defaultMediaStorageLimit: 0 });
    expect(refusalOf(await put(bytes, { 'aeolus-media-name': NAME })).code).toBe('MEDIA_STORAGE_LIMIT');

    expect(logLines.length).toBeGreaterThan(0);
    const written = `${logLines.join('\n')}\n${JSON.stringify(core.state.events)}`;
    expect(written).not.toContain(NAME);
    expect(written).not.toContain(MARKER);
    expect(written).not.toContain(Buffer.from(MARKER).toString('base64').slice(0, 16));
    expect(written).not.toContain(Buffer.from(MARKER).toString('hex'));
  });
});

describe('the put in the OpenAPI spec and at the other doors (decision 0076, R18)', () => {
  it('is a POST of the bytes as the request body, with its other fields as headers, answering the media id', async () => {
    start();

    const response = await server.inject({ method: 'GET', url: '/api/v1/openapi.json' });

    const operation = z
      .object({
        operationId: z.string(),
        description: z.string(),
        security: z.array(z.record(z.string(), z.array(z.string()))),
        parameters: z.array(z.object({ name: z.string(), in: z.string(), required: z.boolean() })),
        requestBody: z.object({ required: z.boolean(), content: z.record(z.string(), z.unknown()) }),
        responses: z.object({ '200': z.object({ content: z.object({ 'application/json': z.object({ schema: z.object({ required: z.array(z.string()) }) }) }) }) }),
      })
      .parse(z.object({ paths: z.record(z.string(), z.record(z.string(), z.unknown())) }).parse(response.json()).paths['/ship/putMedia']?.post);
    expect(operation.operationId).toBe('putMedia');
    expect(operation.security).toEqual([{ crewToken: [] }]);
    expect(operation.parameters).toEqual([
      { name: 'Idempotency-Key', in: 'header', required: true },
      { name: 'Aeolus-Media-Name', in: 'header', required: false },
    ]);
    expect(operation.requestBody.required).toBe(true);
    expect(Object.keys(operation.requestBody.content)).toEqual(['*/*']);
    expect(operation.responses['200'].content['application/json'].schema.required).toEqual(['mediaId']);
    expect(operation.description).toContain('Content-Type');
    expect(operation.description).toContain('Content-Length');
    expect(operation.description).toContain('MEDIA_LENGTH_MISMATCH when the body ends before the stated length');
    expect(operation.description).toContain('bytes beyond Content-Length are outside the request body');
  });

  it('is refused over /trpc, which carries no bytes: REST alone carries them', async () => {
    start();

    const response = await server.inject({
      method: 'POST',
      url: '/trpc/ship.putMedia',
      headers: { authorization: `Bearer ${crewToken}`, 'content-type': 'application/json' },
      payload: JSON.stringify({ contentType: 'image/png', length: 10, idempotencyKey: freshKey(), bytes: [1, 2, 3] }),
    });

    expect(response.statusCode).toBe(400);
    expect(response.body).toContain('/api/v1/ship/putMedia');
    expect(core.state.mediaFiles).toEqual([]);
  });
});

describe('a fetch of named media (R8, R18)', () => {
  it('21: answers the exact file as a download with the stated content type and length', async () => {
    start();
    const bytes = someBytes(400);
    const mediaId = mediaIdOf(await put(bytes));
    const sent = await server.inject({ method: 'POST', url: '/api/v1/ship/send', headers: { authorization: `Bearer ${crewToken}` }, payload: { selector: { kind: 'ship', name: 'argo' }, payload: '', media: [mediaId], idempotencyKey: freshKey(), model: 'test-model' } });
    expect(sent.statusCode).toBe(200);
    const { messageId } = z.object({ messageId: z.string() }).parse(sent.json());

    const got = await server.inject({ method: 'POST', url: '/api/v1/ship/media', headers: { authorization: `Bearer ${crewToken}` }, payload: { messageId, mediaId } });

    expect(got.statusCode).toBe(200);
    expect(got.headers['content-type']).toBe('image/png');
    expect(got.headers['content-length']).toBe('400');
    expect(got.headers['content-disposition']).toBe('attachment');
    expect(got.headers['x-content-type-options']).toBe('nosniff');
    expect(new Uint8Array(got.rawPayload)).toEqual(bytes);
  });
});

describe('a fleet reader fetching named media (R8, R18, scenario 24)', () => {
  it('answers the same bytes to a fleet reader and refuses a ship without fleet:read', async () => {
    start();
    const bytes = someBytes(400);
    const mediaId = mediaIdOf(await put(bytes));
    const sent = await server.inject({ method: 'POST', url: '/api/v1/ship/send', headers: { authorization: `Bearer ${crewToken}` }, payload: { selector: { kind: 'ship', name: 'argo' }, payload: '', media: [mediaId], idempotencyKey: freshKey(), model: 'test-model' } });
    expect(sent.statusCode).toBe(200);
    const { messageId } = z.object({ messageId: z.string() }).parse(sent.json());
    const reader = addAgentShip(core, { fleetId, name: 'reader', scopes: ['fleet:read'] });
    const readerToken = crewShip(core, { fleetId, shipId: reader.shipId });

    const got = await server.inject({ method: 'POST', url: '/api/v1/fleet/media', headers: { authorization: `Bearer ${readerToken}` }, payload: { messageId, mediaId } });
    const refused = await server.inject({ method: 'POST', url: '/api/v1/fleet/media', headers: { authorization: `Bearer ${crewToken}` }, payload: { messageId, mediaId } });

    expect(got.statusCode).toBe(200);
    expect(new Uint8Array(got.rawPayload)).toEqual(bytes);
    expect(refused.statusCode).toBe(403);
  });
});

const CONSOLE_MEDIA_URL = '/api/v1/console/media';

async function nameMedia(mediaId: MediaId) {
  const sent = await server.inject({ method: 'POST', url: '/api/v1/ship/send', headers: { authorization: `Bearer ${crewToken}` }, payload: { selector: { kind: 'ship', name: 'argo' }, payload: '', media: [mediaId], idempotencyKey: freshKey(), model: 'test-model' } });
  expect(sent.statusCode).toBe(200);
  return z.object({ messageId: z.string() }).parse(sent.json()).messageId;
}

async function operatorCookie() {
  const signIn = await server.inject({ method: 'POST', url: '/trpc/console.signIn', headers: { origin: 'https://fleet.example.com' }, payload: OPERATOR });
  return z.string().parse(signIn.headers['set-cookie']).split(';')[0];
}

function startWithAccount(accountFleetId: FleetId, scopes: Scope[]) {
  const token = 'signed-console-test-account';
  const { authenticateAccount } = identityUseCases(core, {
    verify: (presented) => Promise.resolve(presented === token ? {
      accountId: accountIdSchema.parse('acc-reader'),
      issuer: 'test-account-app',
      organisationId: 'test-organisation',
      fleetId: accountFleetId,
      scopes,
      groupValues: [],
      personShipId: null,
      isArgoAllowed: false,
      issuedAt: core.clock.now(),
      endsAt: new Date('2026-12-08T12:05:00.000Z'),
    } : undefined),
  });
  start({ useCases: useCasesOf({ authenticateAccount }) });
  return `aeolus_account_token=${token}`;
}

describe('console media access', () => {
  it('serves the named image only to a signed-in console viewer', async () => {
    start();
    const bytes = someBytes(400);
    const mediaId = mediaIdOf(await put(bytes));
    const messageId = await nameMedia(mediaId);
    const cookie = await operatorCookie();

    const signedIn = await server.inject({ method: 'GET', url: CONSOLE_MEDIA_URL, headers: { cookie }, query: { messageId, mediaId } });
    const signedOut = await server.inject({ method: 'GET', url: CONSOLE_MEDIA_URL, query: { messageId, mediaId } });

    expect(signedIn.statusCode).toBe(200);
    expect(signedIn.headers['content-disposition']).toBe('inline');
    expect(new Uint8Array(signedIn.rawPayload)).toEqual(bytes);
    expect(signedOut.statusCode).toBe(401);
  });

  it.each([
    { name: 'without fleet:read', scopes: [], status: 403, isOtherFleet: false },
    { name: 'without reach to the message', scopes: ['fleet:read'], status: 404, isOtherFleet: false },
    { name: 'in another fleet', scopes: ['fleet:read'], status: 404, isOtherFleet: true },
  ] satisfies { name: string; scopes: Scope[]; status: number; isOtherFleet: boolean }[])('refuses a signed-in viewer $name', async ({ isOtherFleet, scopes, status }) => {
    const accountFleetId = isOtherFleet ? (await hostedFleet(core, 'other@example.com')).fleetId : fleetId;
    if (!isOtherFleet && scopes.includes('fleet:read')) {
      await applyNetworkRules(registryUseCases(core), { by: await argoAboard(core), rules: [everyShipMay('send')] });
    }
    const cookie = startWithAccount(accountFleetId, scopes);
    const mediaId = mediaIdOf(await put(someBytes(400)));
    const messageId = await nameMedia(mediaId);

    const response = await server.inject({ method: 'GET', url: CONSOLE_MEDIA_URL, headers: { cookie }, query: { messageId, mediaId } });

    expect(response.statusCode).toBe(status);
  });

  it('refuses a signed-in viewer requesting a file the message does not name', async () => {
    start();
    const messageId = await nameMedia(mediaIdOf(await put(someBytes(400))));
    const mediaId = mediaIdOf(await put(someBytes(400)));
    const cookie = await operatorCookie();

    const response = await server.inject({ method: 'GET', url: CONSOLE_MEDIA_URL, headers: { cookie }, query: { messageId, mediaId } });

    expect(refusalOf(response)).toMatchObject({ status: 404, code: 'MEDIA_NOT_FOUND' });
  });

  it('downloads unsupported preview types as attachments', async () => {
    start();
    const bytes = Buffer.from('<html>attachment</html>');
    const mediaId = mediaIdOf(await put(bytes, { 'content-type': 'text/html' }));
    const messageId = await nameMedia(mediaId);
    const cookie = await operatorCookie();

    const response = await server.inject({ method: 'GET', url: CONSOLE_MEDIA_URL, headers: { cookie }, query: { messageId, mediaId } });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-disposition']).toBe('attachment');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.rawPayload).toEqual(bytes);
  });
});

import { fleetStreamItemSchema, type FleetId, type ShipId } from '@aeolus-fleet/common';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  argoIdOf,
  addAgentShip,
  appendFleetEvents,
  crewShip,
  deliveryInFlight,
  FLEET_URL,
  historyUseCases,
  identityUseCases,
  initialiseFleet,
  messagingUseCases,
  openLeaseOf,
  OPERATOR,
  registryUseCases,
} from '../../../test/support/core-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import type { RateLimit } from '../http/rate-limiter.js';
import { buildHttpServer } from '../http/server.js';
import type { UseCases } from '../trpc/context.js';
import { SHIP_CALLS } from '../trpc/ship-contract.js';
import { SHIP_PROTOCOL } from '../trpc/ship-protocol.js';
import { registerRestApi } from './rest-api.js';

// The ship contract as REST at /api/v1, through the HTTP host on the
// in-memory core: the OpenAPI spec, the crew token as a bearer, and how a
// refusal or a failure reads. The whole flow on Postgres is in
// test/rest.integration.test.ts.

const FLEET_ORIGIN = 'https://fleet.example.com';
const ID_BODY = '[0-7][0-9a-hjkmnp-tv-z]{25}';

let core: InMemoryCore;
let fleetId: FleetId;
let server: FastifyInstance;

beforeEach(async () => {
  core = createInMemoryCore('2026-09-30T12:00:00.000Z');
  ({ fleetId } = await initialiseFleet(core));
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

function start(options: { useCases?: UseCases; registerRateLimit?: RateLimit; logLines?: string[] } = {}): void {
  const { logLines } = options;
  server = buildHttpServer({
    fleetUrl: FLEET_URL,
    useCases: options.useCases ?? useCasesOf(),
    checkDatabase: () => Promise.resolve(),
    latestMigration: () => Promise.resolve(null),
    clock: core.clock,
    logger: logLines
      ? {
          level: 'error',
          stream: {
            write: (line: string) => {
              logLines.push(line);
            },
          },
        }
      : false,
    registerRateLimit: options.registerRateLimit,
    consoleOrigin: FLEET_ORIGIN,
  });
}

/** A new agent ship a session crews, straight into the state: its crew token. */
function crewedShip(name?: string): string {
  const { shipId } = addAgentShip(core, { fleetId, name });
  return crewShip(core, { fleetId, shipId });
}

const operationSchema = z.object({
  operationId: z.string(),
  description: z.string(),
  security: z.array(z.record(z.string(), z.array(z.string()))),
  requestBody: z
    .object({
      required: z.boolean(),
      content: z.object({ 'application/json': z.object({ schema: z.record(z.string(), z.unknown()) }) }),
    })
    .optional(),
  parameters: z.array(z.object({ name: z.string(), in: z.string(), required: z.boolean(), description: z.string() })).optional(),
  responses: z.record(
    z.string(),
    z.object({
      description: z.string(),
      // JSON for a call; server-sent events for a stream.
      content: z.record(z.string(), z.object({ schema: z.record(z.string(), z.unknown()) })),
    }),
  ),
});

const specSchema = z.object({
  openapi: z.string(),
  info: z.object({ title: z.string(), version: z.string(), description: z.string() }),
  servers: z.array(z.object({ url: z.string() })),
  paths: z.record(z.string(), z.record(z.string(), operationSchema)),
  components: z.object({
    securitySchemes: z.record(z.string(), z.record(z.string(), z.string())),
    schemas: z.record(z.string(), z.record(z.string(), z.unknown())),
  }),
});

async function spec(): Promise<z.infer<typeof specSchema>> {
  const response = await server.inject({ method: 'GET', url: '/api/v1/openapi.json' });
  expect(response.statusCode).toBe(200);
  return specSchema.parse(response.json());
}

async function operation(path: string, method: string): Promise<z.infer<typeof operationSchema>> {
  const found = (await spec()).paths[path]?.[method];
  if (!found) {
    throw new Error(`No ${method} ${path} in the spec`);
  }
  return found;
}

describe('the OpenAPI spec at /api/v1/openapi.json', () => {
  it('is an OpenAPI 3.1 document for the ship contract under /api/v1', async () => {
    start();

    const document = await spec();

    expect(document.openapi).toMatch(/^3\.1\.\d+$/);
    expect(document.servers).toEqual([{ url: '/api/v1' }]);
    expect(document.info.description).toMatch(/Authorization: Bearer/);
  });

  it('states the ship protocol in its description, as the MCP server instructions do', async () => {
    start();

    const document = await spec();

    expect(document.info.description.startsWith(`${SHIP_PROTOCOL}\n\n`)).toBe(true);
  });

  it('lists every ship procedure, then the fleet actions, then the wake stream: a query without input to GET, the others to POST', async () => {
    start();

    const { paths } = await spec();

    expect(Object.entries(paths).map(([path, methods]) => [path, Object.keys(methods)])).toEqual([
      ['/ship/register', ['post']],
      ['/ship/whoami', ['get']],
      ['/ship/isDirectChild', ['post']],
      ['/ship/send', ['post']],
      ['/ship/ask', ['post']],
      ['/ship/step', ['post']],
      ['/ship/withdraw', ['post']],
      ['/ship/openCall', ['post']],
      ['/ship/closeCall', ['post']],
      ['/ship/openMeeting', ['post']],
      ['/ship/meeting', ['post']],
      ['/ship/meetings', ['post']],
      ['/ship/requestMic', ['post']],
      ['/ship/withdrawMicRequest', ['post']],
      ['/ship/releaseMic', ['post']],
      ['/ship/giveMic', ['post']],
      ['/ship/takeMic', ['post']],
      ['/ship/setMicPattern', ['post']],
      ['/ship/addToMeeting', ['post']],
      ['/ship/leaveMeeting', ['post']],
      ['/ship/rejoinMeeting', ['post']],
      ['/ship/revokeFromMeeting', ['post']],
      ['/ship/transferMeeting', ['post']],
      ['/ship/nameModerator', ['post']],
      ['/ship/endMeeting', ['post']],
      ['/ship/schedule', ['post']],
      ['/ship/schedules', ['post']],
      ['/ship/readSchedule', ['post']],
      ['/ship/pauseSchedule', ['post']],
      ['/ship/resumeSchedule', ['post']],
      ['/ship/cancelSchedule', ['post']],
      ['/ship/receive', ['post']],
      ['/ship/receiveReply', ['post']],
      ['/ship/pushReceive', ['post']],
      ['/ship/handed', ['post']],
      ['/ship/handled', ['post']],
      ['/ship/notHandled', ['post']],
      ['/ship/ack', ['post']],
      ['/ship/ackUpTo', ['post']],
      ['/ship/ackMeetingUpTo', ['post']],
      ['/ship/pong', ['post']],
      ['/ship/report', ['post']],
      ['/ship/turn', ['post']],
      ['/ship/reportLog', ['get']],
      ['/ship/setStatement', ['post']],
      ['/ship/lookup', ['post']],
      ['/ship/discover', ['get']],
      ['/ship/sentMessage', ['post']],
      ['/ship/delivery', ['post']],
      ['/ship/record', ['post']],
      ['/ship/exchanges', ['post']],
      ['/ship/exchange', ['post']],
      ['/ship/inbox', ['post']],
      ['/ship/deregister', ['post']],
      ['/fleet/callPlugin', ['post']],
      ['/fleet/list', ['post']],
      ['/fleet/ship', ['post']],
      ['/fleet/shipTimeline', ['post']],
      ['/fleet/commission', ['post']],
      ['/fleet/getStartingPrompt', ['post']],
      ['/fleet/release', ['post']],
      ['/fleet/recrew', ['post']],
      ['/fleet/retire', ['post']],
      ['/fleet/schedules', ['post']],
      ['/fleet/pauseSchedule', ['post']],
      ['/fleet/cancelSchedule', ['post']],
      ['/fleet/ping', ['post']],
      ['/fleet/follow', ['post']],
      ['/fleet/crewRequest', ['post']],
      ['/fleet/removeCrewRequest', ['post']],
      ['/fleet/assignCrew', ['post']],
      ['/fleet/explainCrewRequest', ['post']],
      ['/fleet/reportCrewStatus', ['post']],
      ['/fleet/reportActivity', ['post']],
      ['/fleet/confirmCrewRelease', ['post']],
      ['/fleet/giveBackCrewRequest', ['post']],
      ['/fleet/assignedCrewRequests', ['get']],
      ['/fleet/clearWorktree', ['post']],
      ['/fleet/clearRequests', ['get']],
      ['/fleet/confirmWorktreeCleared', ['post']],
      ['/fleet/labels', ['get']],
      ['/fleet/defineLabel', ['post']],
      ['/fleet/changeLabelValues', ['post']],
      ['/fleet/assignLabel', ['post']],
      ['/fleet/unassignLabel', ['post']],
      ['/fleet/deleteLabel', ['post']],
      ['/fleet/findLabelValue', ['post']],
      ['/fleet/networkRules', ['get']],
      ['/fleet/saveNetworkRulesDraft', ['post']],
      ['/fleet/discardNetworkRulesDraft', ['post']],
      ['/fleet/networkRulesDraftChanges', ['get']],
      ['/fleet/applyNetworkRules', ['post']],
      ['/fleet/exportNetworkRules', ['get']],
      ['/fleet/checkNetworkRulesFile', ['post']],
      ['/fleet/importNetworkRules', ['post']],
      ['/fleet/setBuiltInRule', ['post']],
      ['/fleet/declareNetworkRules', ['post']],
      ['/fleet/declaredNetworkRules', ['get']],
      ['/fleet/scopes', ['get']],
      ['/fleet/declareScopes', ['post']],
      ['/fleet/grantScopes', ['post']],
      ['/fleet/approveCommission', ['post']],
      ['/fleet/withdrawCommissionApproval', ['post']],
      ['/fleet/defineScope', ['post']],
      ['/fleet/describeScope', ['post']],
      ['/fleet/removeScope', ['post']],
      ['/fleet/setVerifiedFacts', ['post']],
      ['/fleet/setExpectations', ['post']],
      ['/fleet/recordPluginRead', ['post']],
      ['/fleet/raiseAlert', ['post']],
      ['/fleet/clearAlert', ['post']],
      ['/fleet/openAlerts', ['post']],
      ['/fleet/checkManage', ['post']],
      ['/fleet/limits', ['get']],
      ['/ship/wakeups', ['get']],
      ['/fleet/events', ['get']],
    ]);
  });

  it('describes each operation with the rules its procedure states, as the MCP tool does', async () => {
    start();

    const { paths } = await spec();

    for (const call of SHIP_CALLS) {
      const described = paths[call.route]?.[call.method === 'GET' ? 'get' : 'post'];
      expect(described?.operationId, call.name).toBe(call.name);
      expect(described?.description, call.name).toBe(call.description);
    }
    expect(paths['/ship/receive']?.post?.description).toMatch(/answers at once/);
  });

  it('asks every operation but register for the crew token as a bearer', async () => {
    start();

    const document = await spec();

    expect(document.components.securitySchemes.crewToken).toMatchObject({ type: 'http', scheme: 'bearer' });
    for (const [path, methods] of Object.entries(document.paths)) {
      for (const described of Object.values(methods)) {
        expect(described.security, path).toEqual(path === '/ship/register' ? [] : [{ crewToken: [] }]);
      }
    }
  });

  it("describes send's body with the schema the router parses it with, model required, and its answer", async () => {
    start();

    const send = await operation('/ship/send', 'post');

    expect(send.requestBody?.required).toBe(true);
    expect(send.requestBody?.content['application/json'].schema).toMatchObject({
      type: 'object',
      required: ['selector', 'payload', 'model', 'idempotencyKey'],
      properties: { inReplyTo: { type: 'string', pattern: `^msg_${ID_BODY}$` } },
    });
    expect(send.responses['200']?.content['application/json']?.schema).toMatchObject({
      type: 'object',
      properties: { messageId: { pattern: `^msg_${ID_BODY}$` } },
    });
  });

  it('leaves the body of receive optional, and gives whoami and deregister none', async () => {
    start();

    expect((await operation('/ship/receive', 'post')).requestBody?.required).toBe(false);
    expect((await operation('/ship/whoami', 'get')).requestBody).toBeUndefined();
    expect((await operation('/ship/deregister', 'post')).requestBody).toBeUndefined();
  });

  it('describes what a refusal or a failure answers: its code, its message, and for a failure the request id', async () => {
    start();

    const document = await spec();
    const ack = await operation('/ship/ack', 'post');

    expect(ack.responses.default?.content['application/json']?.schema).toEqual({ $ref: '#/components/schemas/Error' });
    expect(document.components.schemas.Error).toMatchObject({
      type: 'object',
      required: ['code', 'message'],
      properties: { code: { type: 'string' }, message: { type: 'string' }, requestId: { type: 'string' } },
    });
  });
});

describe('the fleet events as server-sent events at GET /api/v1/fleet/events', () => {
  /** The most missed events a follower is sent one by one (architecture, live updates). */
  const REPLAY_LIMIT = 1000;

  /** The stream as a client reads it: each next message, until the client hangs up. */
  async function openStream(options: { crewToken: string; lastEventId?: string }): Promise<{ contentType: string | null; next: () => Promise<Map<string, string> | undefined>; hangUp: () => void }> {
    const address = await server.listen({ host: '127.0.0.1', port: 0 });
    const headers: Record<string, string> = { authorization: `Bearer ${options.crewToken}`, accept: 'text/event-stream' };
    if (options.lastEventId !== undefined) {
      headers['last-event-id'] = options.lastEventId;
    }
    const stopped = new AbortController();
    const response = await fetch(`${address}/api/v1/fleet/events`, { headers, signal: stopped.signal });
    const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
    const complete: string[] = [];
    let buffered = '';
    const next = async (): Promise<Map<string, string> | undefined> => {
      while (complete.length === 0) {
        const read = await reader?.read();
        if (!read || read.done) {
          return undefined;
        }
        buffered += read.value;
        const messages = buffered.split('\n\n');
        buffered = messages.pop() ?? '';
        complete.push(...messages);
      }
      const message = complete.shift() ?? '';
      return new Map(message.split('\n').map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()]));
    };
    return { contentType: response.headers.get('content-type'), next, hangUp: () => { stopped.abort(); } };
  }

  /** The first messages the stream sends, then the client hangs up. */
  async function firstMessages(options: { crewToken: string; lastEventId?: string; count: number }): Promise<{ contentType: string | null; messages: Map<string, string>[] }> {
    const stream = await openStream(options);
    const messages: Map<string, string>[] = [];
    for (let message = await stream.next(); message && messages.push(message) < options.count; message = await stream.next()) {
      // Read on until count messages came.
    }
    stream.hangUp();
    return { contentType: stream.contentType, messages };
  }

  async function appendEvents(count: number): Promise<void> {
    await appendFleetEvents(core, { fleetId, count });
  }

  function eventCount(): number {
    return core.state.events.filter((event) => event.fleetId === fleetId).length;
  }

  function follower(): string {
    const { shipId } = addAgentShip(core, { fleetId, name: 'follower', scopes: ['fleet:read'] });
    return crewShip(core, { fleetId, shipId });
  }

  it('is listed in the spec as server-sent events, for a crew token with fleet:read, taking Last-Event-ID', async () => {
    start();

    const events = await operation('/fleet/events', 'get');

    expect(events.operationId).toBe('events');
    expect(events.description).toMatch(/fleet:read/);
    expect(events.description).toMatch(/Last-Event-ID/);
    expect(events.parameters).toEqual([expect.objectContaining({ name: 'Last-Event-ID', in: 'header', required: false })]);
    expect(Object.keys(events.responses['200']?.content ?? {})).toEqual(['text/event-stream']);
    expect(events.security).toEqual([{ crewToken: [] }]);
  });

  it('tells a follower without Last-Event-ID to load the fleet again, at the last number', async () => {
    start();
    const crewToken = follower();

    const { contentType, messages } = await firstMessages({ crewToken, count: 1 });

    expect(contentType).toMatch(/^text\/event-stream/);
    expect(messages.map((message) => Object.fromEntries(message))).toEqual([{ id: String(eventCount()), data: '{"kind":"resync"}' }]);
  });

  it('sends a follower coming back with Last-Event-ID every event after it, each with its number as the id', async () => {
    start();
    const crewToken = follower();
    const reached = eventCount();
    await appendEvents(2);

    const { messages } = await firstMessages({ crewToken, lastEventId: String(reached), count: 2 });

    expect(messages.map((message) => message.get('id'))).toEqual([String(reached + 1), String(reached + 2)]);
    expect(messages.map((message) => fleetStreamItemSchema.parse(JSON.parse(message.get('data') ?? 'null')))).toMatchObject([
      { kind: 'event', event: { seq: reached + 1, type: 'StartingPromptIssued' } },
      { kind: 'event', event: { seq: reached + 2, type: 'StartingPromptIssued' } },
    ]);
  });

  it(`tells a follower more than ${String(REPLAY_LIMIT)} events behind to load the fleet again (resync)`, async () => {
    start();
    const crewToken = follower();
    const reached = eventCount();
    await appendEvents(REPLAY_LIMIT + 1);

    const { messages } = await firstMessages({ crewToken, lastEventId: String(reached), count: 1 });

    expect(messages.map((message) => Object.fromEntries(message))).toEqual([{ id: String(eventCount()), data: '{"kind":"resync"}' }]);
  });

  it('keeps a quiet stream open with a comment every 25 seconds', async () => {
    vi.useFakeTimers({ toFake: ['setInterval'] });
    try {
      start();
      const stream = await openStream({ crewToken: follower() });
      await stream.next();

      vi.advanceTimersByTime(25_000);

      expect(Object.fromEntries((await stream.next()) ?? [])).toEqual({ '': 'keep-alive' });
      stream.hangUp();
    } finally {
      vi.useRealTimers();
    }
  });

  it('refuses a crew without fleet:read with 403 and FORBIDDEN, and opens no stream', async () => {
    start();
    const crewToken = crewedShip('scout');

    const response = await server.inject({ method: 'GET', url: '/api/v1/fleet/events', headers: { authorization: `Bearer ${crewToken}` } });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ code: 'FORBIDDEN', message: 'This call needs the fleet:read scope' });
  });

  it('refuses a crew whose lease has ended with 401 and LEASE_ENDED, and opens no stream', async () => {
    start();
    const crewToken = follower();
    const authorization = `Bearer ${crewToken}`;
    await server.inject({ method: 'POST', url: '/api/v1/ship/deregister', headers: { authorization } });

    const response = await server.inject({ method: 'GET', url: '/api/v1/fleet/events', headers: { authorization } });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ code: 'LEASE_ENDED', message: 'This ship was released; this session no longer crews it.' });
  });
});

describe('the API docs at /api/v1/docs', () => {
  const DOCS_PAGE = '/api/v1/docs/';
  const FLEET_URL = 'https://fleet.example.com';

  async function docsPage(): Promise<string> {
    const response = await server.inject({ method: 'GET', url: DOCS_PAGE });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toMatch(/^text\/html/);
    return response.body;
  }

  /** Every URL the page loads: its src and href attributes, resolved against the page. */
  function loadedBy(page: string): URL[] {
    return [...page.matchAll(/\s(?:src|href)="([^"]+)"/g)].map(([, url]) => new URL(url ?? '', `${FLEET_URL}${DOCS_PAGE}`));
  }

  /** What the page hands the viewer: the configuration in its call to Scalar.createApiReference. */
  function viewerConfiguration(page: string): Record<string, unknown> {
    const configuration = /Scalar\.createApiReference\('#app', (\{[\s\S]*?\})\)\s*<\/script>/.exec(page)?.[1];
    if (configuration === undefined) {
      throw new Error('The page never starts the viewer');
    }
    return z.record(z.string(), z.unknown()).parse(JSON.parse(configuration));
  }

  it('sends /api/v1/docs on to the page at /api/v1/docs/', async () => {
    start();

    const response = await server.inject({ method: 'GET', url: '/api/v1/docs' });

    expect(response.statusCode).toBe(301);
    expect(response.headers.location).toBe(DOCS_PAGE);
  });

  it('answers with the viewer, rendering the spec at /api/v1/openapi.json', async () => {
    start();

    const page = await docsPage();

    expect(viewerConfiguration(page)).toMatchObject({ url: '/api/v1/openapi.json' });
  });

  it('titles the page as the spec is titled: Aeolus ship API', async () => {
    start();

    const page = await docsPage();

    expect(/<title>([^<]*)<\/title>/.exec(page)?.[1]).toBe('Aeolus ship API');
    expect((await spec()).info.title).toBe('Aeolus ship API');
  });

  it("talks only to the fleet's own server: it serves the viewer's script itself, with Scalar's agent, developer tools, telemetry and request proxy off", async () => {
    start();

    const page = await docsPage();
    const loaded = loadedBy(page);
    const answers = await Promise.all(
      loaded.map((url) => server.inject({ method: 'GET', url: `${url.pathname}${url.search}` })),
    );
    const configuration = viewerConfiguration(page);

    expect(loaded).not.toEqual([]);
    expect(loaded.map((url) => url.origin)).toEqual(loaded.map(() => FLEET_URL));
    expect(answers.map((answer) => answer.statusCode)).toEqual(loaded.map(() => 200));
    expect(configuration).toMatchObject({ agent: { disabled: true }, showDeveloperTools: 'never', telemetry: false });
    // Without a proxy, "Try it" calls the fleet itself, at the spec's relative server /api/v1.
    expect(configuration).not.toHaveProperty('proxyUrl');
  });

  it("keeps the viewer off Scalar's font CDN: it uses the browser's own fonts", async () => {
    start();

    const page = await docsPage();

    expect(viewerConfiguration(page)).toMatchObject({ withDefaultFonts: false });
  });
});

describe('a ship call at /api/v1', () => {
  it('answers direct ownership with a boolean only and refuses unauthenticated or malformed calls', async () => {
    start();
    const owner = addAgentShip(core, { fleetId });
    const child = addAgentShip(core, { fleetId });
    const other = addAgentShip(core, { fleetId });
    await core.ships.setOwner({ fleetId, shipId: child.shipId, ownerShipId: owner.shipId });
    const authorization = `Bearer ${crewShip(core, { fleetId, shipId: owner.shipId })}`;
    const url = '/api/v1/ship/isDirectChild';

    const positive = await server.inject({ method: 'POST', url, headers: { authorization }, payload: { shipId: child.shipId } });
    const negative = await server.inject({ method: 'POST', url, headers: { authorization }, payload: { shipId: other.shipId } });
    expect(positive.statusCode).toBe(200);
    expect(positive.json()).toEqual({ isDirectChild: true });
    expect(negative.statusCode).toBe(200);
    expect(negative.json()).toEqual({ isDirectChild: false });
    await expect(server.inject({ method: 'POST', url, payload: { shipId: child.shipId } })).resolves.toMatchObject({ statusCode: 401 });
    await expect(server.inject({ method: 'POST', url, headers: { authorization }, payload: { shipId: 'invalid' } })).resolves.toMatchObject({ statusCode: 400 });
  });

  it('answers with the output as JSON', async () => {
    start();
    const agent = addAgentShip(core, { fleetId, name: 'scout' });

    const registered = await server.inject({
      method: 'POST',
      url: '/api/v1/ship/register',
      payload: { shipId: agent.shipId, secret: agent.secret, location: { kind: 'CLOUD' }, harness: 'claude-code' },
    });
    const { crewToken } = z.object({ crewToken: z.string() }).parse(registered.json());
    const whoami = await server.inject({
      method: 'GET',
      url: '/api/v1/ship/whoami',
      headers: { authorization: `Bearer ${crewToken}` },
    });

    expect(registered.statusCode).toBe(200);
    expect(whoami.statusCode).toBe(200);
    expect(whoami.json()).toEqual({ shipId: agent.shipId, fleetId, name: 'scout', type: 'reviewer', ownerShipId: argoIdOf(core, fleetId), ownerName: 'argo', ownerRoot: 'argo', ownerKind: 'argo' });
  });

  it('takes the crew token from the bearer only: the console session cookie is no crew token', async () => {
    start();
    const signedIn = await server.inject({
      method: 'POST',
      url: '/trpc/console.signIn',
      payload: OPERATOR,
      headers: { origin: FLEET_ORIGIN },
    });
    const cookie = signedIn.headers['set-cookie']?.toString().split(';')[0] ?? '';

    const whoami = await server.inject({
      method: 'GET',
      url: '/api/v1/ship/whoami',
      headers: { cookie, origin: FLEET_ORIGIN },
    });

    expect(signedIn.statusCode).toBe(200);
    expect(whoami.statusCode).toBe(401);
    expect(whoami.headers['set-cookie']).toBeUndefined();
  });

  it("refuses with the HTTP status of the refusal's code, answering its code and message", async () => {
    start();

    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/ship/whoami',
      headers: { authorization: 'Bearer aeolus_ct_v1_wrong' },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ code: 'UNAUTHORIZED', message: 'Call with the crew token register gave you' });
  });

  it.each([
    { method: 'GET', call: 'whoami', payload: undefined },
    {
      method: 'POST',
      call: 'send',
      payload: { selector: { kind: 'ship', name: 'scout' }, payload: 'Anyone aboard?', idempotencyKey: 'key-1' },
    },
    { method: 'POST', call: 'receive', payload: undefined },
  ] as const)('refuses $method $call without a crew token or with a wrong one, naming only the crew token: a ship has no console to sign in to', async ({ method, call, payload }) => {
    start();

    const without = await server.inject({ method, url: `/api/v1/ship/${call}`, payload });
    const wrong = await server.inject({
      method,
      url: `/api/v1/ship/${call}`,
      payload,
      headers: { authorization: 'Bearer aeolus_ct_v1_wrong' },
    });

    for (const response of [without, wrong]) {
      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({ code: 'UNAUTHORIZED', message: 'Call with the crew token register gave you' });
    }
  });

  it.each([
    { method: 'GET', call: 'whoami', payload: undefined },
    {
      method: 'POST',
      call: 'send',
      payload: { selector: { kind: 'ship', name: 'scout' }, payload: 'Anyone aboard?', idempotencyKey: 'key-1' },
    },
    { method: 'POST', call: 'receive', payload: undefined },
    { method: 'POST', call: 'deregister', payload: undefined },
  ] as const)('refuses $method $call with a crew token whose lease has ended with 401 and LEASE_ENDED: the ship was released', async ({ method, call, payload }) => {
    start();
    const crewToken = crewedShip('scout');
    const authorization = `Bearer ${crewToken}`;
    const deregistered = await server.inject({ method: 'POST', url: '/api/v1/ship/deregister', headers: { authorization } });

    const response = await server.inject({ method, url: `/api/v1/ship/${call}`, payload, headers: { authorization } });

    expect(deregistered.statusCode).toBe(200);
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ code: 'LEASE_ENDED', message: 'This ship was released; this session no longer crews it.' });
  });

  it("refuses an ack of a delivery another ship holds with 403 and its delivery code, DELIVERY_HELD_BY_ANOTHER_SHIP, so a ship can tell it from a refused crew token (#832)", async () => {
    start();
    const crewToken = crewedShip('scout');
    const { shipId: otherShipId } = addAgentShip(core, { fleetId, name: 'lookout' });
    crewShip(core, { fleetId, shipId: otherShipId });
    const { deliveryId } = deliveryInFlight(core, { fleetId, shipId: otherShipId, leaseId: openLeaseOf(core, otherShipId) });

    const response = await server.inject({ method: 'POST', url: '/api/v1/ship/ack', headers: { authorization: `Bearer ${crewToken}` }, payload: { deliveryId } });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ code: 'DELIVERY_HELD_BY_ANOTHER_SHIP', message: `Delivery ${deliveryId} is held by another ship: only the ship that received it acknowledges it` });
  });

  it('refuses a hand-over of an acknowledged delivery at a higher number with 409 and its delivery code, DELIVERY_NOT_IN_FLIGHT (#832)', async () => {
    start();
    const { shipId } = addAgentShip(core, { fleetId, name: 'scout' });
    const crewToken = crewShip(core, { fleetId, shipId });
    const { deliveryId } = deliveryInFlight(core, { fleetId, shipId, leaseId: openLeaseOf(core, shipId) });
    const authorization = `Bearer ${crewToken}`;
    const handed = await server.inject({ method: 'POST', url: '/api/v1/ship/handed', headers: { authorization }, payload: { deliveryId, handOverNumber: 1 } });
    const acknowledged = await server.inject({ method: 'POST', url: '/api/v1/ship/ack', headers: { authorization }, payload: { deliveryId } });

    const response = await server.inject({ method: 'POST', url: '/api/v1/ship/handed', headers: { authorization }, payload: { deliveryId, handOverNumber: 2 } });

    expect([handed.statusCode, acknowledged.statusCode]).toEqual([200, 200]);
    expect(response.statusCode).toBe(409);
    expect(z.object({ code: z.string() }).parse(response.json()).code).toBe('DELIVERY_NOT_IN_FLIGHT');
  });

  it('refuses input that does not parse with 400, naming the field and what it must be', async () => {
    start();
    const crewToken = crewedShip();

    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/ship/ack',
      headers: { authorization: `Bearer ${crewToken}` },
      payload: { deliveryId: core.ids('message') },
    });

    const { code, message } = z.object({ code: z.string(), message: z.string() }).parse(response.json());
    expect(response.statusCode).toBe(400);
    expect(code).toBe('BAD_REQUEST');
    expect(message).toContain('must be a delivery id (dlv_...)');
    expect(message).toContain('deliveryId');
  });

  it("shows a working example in report's description, which report takes as it stands", async () => {
    start();
    const crewToken = crewedShip();
    const description = SHIP_CALLS.find((call) => call.name === 'report')?.description ?? '';
    const example = /Example: (\{.*\})/.exec(description)?.[1] ?? '';

    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/ship/report',
      payload: example,
      headers: { authorization: `Bearer ${crewToken}`, 'content-type': 'application/json' },
    });

    expect(example).not.toBe('');
    expect(response.statusCode).toBe(200);
  });

  it('refuses report arguments that do not parse with the shape report takes', async () => {
    start();
    const crewToken = crewedShip();

    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/ship/report',
      headers: { authorization: `Bearer ${crewToken}` },
      payload: { status: 'working', message: 'on PR 89' },
    });

    const { code, message } = z.object({ code: z.string(), message: z.string() }).parse(response.json());
    expect(response.statusCode).toBe(400);
    expect(code).toBe('BAD_REQUEST');
    expect(message).toContain('state');
    expect(message).toContain('Call report like this: {"state":"working","note":"reviewing PR 89"}');
  });

  it('push receives a fresh delivery past held hand-overs through REST (#1164)', async () => {
    start();
    const lookout = `Bearer ${crewedShip('lookout')}`;
    const scout = `Bearer ${crewedShip('scout')}`;
    const send = (payload: string) => server.inject({
      method: 'POST', url: '/api/v1/ship/send', headers: { authorization: lookout },
      payload: { selector: { kind: 'ship', name: 'scout' }, payload, contentType: 'text/plain', model: 'gpt-6.1-sol', idempotencyKey: payload },
    });
    await send('held');
    const pushed = await server.inject({ method: 'POST', url: '/api/v1/ship/pushReceive', headers: { authorization: scout }, payload: { max: 1 } });
    const { deliveryId } = z.object({ deliveries: z.tuple([z.object({ deliveryId: z.string() })]) }).parse(pushed.json()).deliveries[0];
    const handed = await server.inject({ method: 'POST', url: '/api/v1/ship/handed', headers: { authorization: scout }, payload: { deliveryId, handOverNumber: 1 } });
    await send('fresh');

    const response = await server.inject({ method: 'POST', url: '/api/v1/ship/pushReceive', headers: { authorization: scout }, payload: { max: 1, shouldSkipHanded: true } });

    expect(handed.statusCode).toBe(200);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ deliveries: [{ payload: 'fresh', state: 'received', handOverNumber: null }] });
  });

  it('re-reads a delivery taken with pushReceive and acknowledged, with no attempt counted (#1106)', async () => {
    start();
    const lookout = `Bearer ${crewedShip('lookout')}`;
    const scout = `Bearer ${crewedShip('scout')}`;
    const sent = await server.inject({
      method: 'POST',
      url: '/api/v1/ship/send',
      headers: { authorization: lookout },
      payload: { selector: { kind: 'ship', name: 'scout' }, payload: 'Look up account 42', contentType: 'text/plain', model: 'claude-opus-5-5', idempotencyKey: 'look-up-42' },
    });
    const pushed = await server.inject({ method: 'POST', url: '/api/v1/ship/pushReceive', headers: { authorization: scout }, payload: { max: 1 } });
    const { deliveryId } = z.object({ deliveries: z.tuple([z.object({ deliveryId: z.string() })]) }).parse(pushed.json()).deliveries[0];
    const acknowledged = await server.inject({ method: 'POST', url: '/api/v1/ship/ack', headers: { authorization: scout }, payload: { deliveryId } });

    const response = await server.inject({ method: 'POST', url: '/api/v1/ship/delivery', headers: { authorization: scout }, payload: { deliveryId } });

    expect([sent.statusCode, pushed.statusCode, acknowledged.statusCode]).toEqual([200, 200, 200]);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ deliveryId, payload: 'Look up account 42', attempts: 0, state: 'acknowledged' });
  });

  it('receives without a body: one delivery at most', async () => {
    start();
    const crewToken = crewedShip();

    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/ship/receive',
      headers: { authorization: `Bearer ${crewToken}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ deliveries: [] });
  });

  it('counts a failed register against the client address, in one budget with /trpc', async () => {
    start({ registerRateLimit: { limit: 2, windowMs: 60_000 } });
    const agent = addAgentShip(core, { fleetId });
    const aWrongClaim = { shipId: core.ids('ship'), secret: 'aeolus_sk_v1_wrong', location: { kind: 'DEVICE' }, harness: 'claude-code' };

    const overTrpc = await server.inject({ method: 'POST', url: '/trpc/ship.register', payload: aWrongClaim });
    const overRest = await server.inject({ method: 'POST', url: '/api/v1/ship/register', payload: aWrongClaim });
    const limited = await server.inject({
      method: 'POST',
      url: '/api/v1/ship/register',
      payload: { shipId: agent.shipId, secret: agent.secret, location: { kind: 'DEVICE' }, harness: 'claude-code' },
    });

    expect([overTrpc.statusCode, overRest.statusCode, limited.statusCode]).toEqual([401, 401, 429]);
    expect(limited.json()).toEqual({
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many failed register attempts. Wait a minute.',
    });
    expect(core.state.leases.filter((lease) => lease.shipId === agent.shipId)).toEqual([]);
  });

  it("answers a server failure with 500, a generic message and the request's id, and logs safe diagnostics under that id", async () => {
    const logLines: string[] = [];
    start({ useCases: useCasesOf({ whoami: () => Promise.reject(new Error('harmless-rest-procedure-marker')) }), logLines });
    const crewToken = crewedShip();

    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/ship/whoami',
      headers: { authorization: `Bearer ${crewToken}` },
    });

    const answered = z
      .strictObject({ code: z.literal('INTERNAL_SERVER_ERROR'), message: z.literal('Internal error'), requestId: z.string() })
      .parse(response.json());
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('harmless-rest-procedure-marker');
    const [logged, ...more] = logLines.map((line) => z.record(z.string(), z.unknown()).parse(JSON.parse(line)));
    expect(more).toEqual([]);
    expect(logged).toMatchObject({
      msg: 'procedure failed',
      reqId: answered.requestId,
      path: 'ship.whoami',
      reason: 'Unexpected failure',
      errorType: 'Error',
    });
    expect(logged).not.toHaveProperty('stack');
    expect(logLines.join('')).not.toContain('harmless-');
  });
});

describe('a failure inside the REST adapter, outside any procedure', () => {
  it("answers 500 with the generic message and the request's id, and logs safe diagnostics under that id", async () => {
    const logLines: string[] = [];
    server = Fastify({ logger: { level: 'error', stream: { write: (line: string) => void logLines.push(line) } } });
    registerRestApi(server, {
      contextFor: () => {
        throw new Error('harmless-rest-context-marker');
      },
    });

    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/ship/whoami',
      headers: { authorization: 'Bearer aeolus_ct_v1_crew' },
    });

    const answered = z
      .strictObject({ code: z.literal('INTERNAL_SERVER_ERROR'), message: z.literal('Internal error'), requestId: z.string() })
      .parse(response.json());
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('harmless-rest-context-marker');
    const [logged, ...more] = logLines.map((line) => z.record(z.string(), z.unknown()).parse(JSON.parse(line)));
    expect(more).toEqual([]);
    expect(logged).toMatchObject({ msg: 'request failed', reqId: answered.requestId, reason: 'Unexpected failure', errorType: 'Error' });
    expect(logged).not.toHaveProperty('stack');
    expect(logLines.join('')).not.toContain('harmless-');
  });

  it("leaves Fastify's own refusal of a body that is not JSON a refusal: 400, never a server failure", async () => {
    start();
    const crewToken = crewedShip();

    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/ship/send',
      headers: { authorization: `Bearer ${crewToken}`, 'content-type': 'application/json' },
      payload: '{ not json',
    });

    expect(response.statusCode).toBe(400);
    expect(response.body).not.toContain('Internal error');
  });
});

/** One server-sent event as a client reads it: its event name and data, or a comment line alone. */
interface ReadEvent {
  event?: string;
  data?: unknown;
  comment?: string;
}

/**
 * The events of a server-sent event stream, read as a Node caller reads it:
 * fetch, then the body line by line, an event ending at a blank line.
 */
async function* eventsOf(response: Response): AsyncGenerator<ReadEvent> {
  const reader = (response.body ?? expect.unreachable('a stream has a body')).pipeThrough(new TextDecoderStream()).getReader();
  let buffered = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return;
    }
    buffered += value;
    let end = buffered.indexOf('\n\n');
    while (end !== -1) {
      const read: ReadEvent = {};
      for (const line of buffered.slice(0, end).split('\n')) {
        if (line.startsWith(':')) {
          read.comment = line.slice(1).trim();
        } else if (line.startsWith('event: ')) {
          read.event = line.slice('event: '.length);
        } else if (line.startsWith('data: ')) {
          read.data = JSON.parse(line.slice('data: '.length));
        }
      }
      yield read;
      buffered = buffered.slice(end + 2);
      end = buffered.indexOf('\n\n');
    }
  }
}

describe('the wake stream at GET /api/v1/ship/wakeups', () => {
  let address: string;
  const opened: AbortController[] = [];

  beforeEach(async () => {
    start();
    address = await server.listen({ host: '127.0.0.1', port: 0 });
  });

  afterEach(() => {
    for (const stream of opened.splice(0)) {
      stream.abort();
    }
  });

  function openStream(crewToken: string): Promise<Response> {
    const stream = new AbortController();
    opened.push(stream);
    return fetch(`${address}/api/v1/ship/wakeups`, { headers: { authorization: `Bearer ${crewToken}` }, signal: stream.signal });
  }

  /** Ends the ship's open lease in the state, as a release ends it. */
  function endLeaseOf(shipId: ShipId): void {
    const leaseId = openLeaseOf(core, shipId);
    core.state.leases = core.state.leases.map((lease) => (lease.id === leaseId ? { ...lease, endedAt: core.clock.now() } : lease));
  }

  async function nextEvent(events: AsyncGenerator<ReadEvent>): Promise<ReadEvent | 'closed'> {
    const next = await events.next();
    return next.done === true ? 'closed' : next.value;
  }

  it('answers server-sent events, the first a wake with reason open', async () => {
    const response = await openStream(crewedShip());

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/^text\/event-stream/);
    await expect(nextEvent(eventsOf(response))).resolves.toEqual({ event: 'wake', data: { reason: 'open' } });
  });

  it('sends a wake for each notice and a keep-alive comment when 25 s pass without one', async () => {
    const events = eventsOf(await openStream(crewedShip()));
    await nextEvent(events);

    core.wakeStreams.wake('notice');
    await expect(nextEvent(events)).resolves.toEqual({ event: 'wake', data: { reason: 'notice' } });
    core.wakeStreams.passKeepAlive();
    await expect(nextEvent(events)).resolves.toEqual({ comment: 'keep-alive' });
  });

  it('sends event end with LEASE_ENDED once the lease ended, and closes', async () => {
    const { shipId } = addAgentShip(core, { fleetId });
    const events = eventsOf(await openStream(crewShip(core, { fleetId, shipId })));
    await nextEvent(events);
    endLeaseOf(shipId);

    core.wakeStreams.passKeepAlive();

    await expect(nextEvent(events)).resolves.toEqual({ event: 'end', data: { code: 'LEASE_ENDED', message: 'This ship was released; this session no longer crews it.' } });
    await expect(nextEvent(events)).resolves.toBe('closed');
  });

  it('refuses a crew token whose lease ended with 401 LEASE_ENDED, as any ship call', async () => {
    const { shipId } = addAgentShip(core, { fleetId });
    const crewToken = crewShip(core, { fleetId, shipId });
    endLeaseOf(shipId);

    const response = await openStream(crewToken);

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ code: 'LEASE_ENDED' });
  });

  it('refuses a stream while the server stops with 503', async () => {
    core.wakeStreams.stop();

    const response = await openStream(crewedShip());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
  });

  it('closes the stream when the server stops', async () => {
    const events = eventsOf(await openStream(crewedShip()));
    await nextEvent(events);

    core.wakeStreams.stop();

    await expect(nextEvent(events)).resolves.toBe('closed');
  });

  it('is listed in the spec as server-sent events, for the crew token', async () => {
    const wakeups = await operation('/ship/wakeups', 'get');

    expect(wakeups.security).toEqual([{ crewToken: [] }]);
    expect(Object.keys(wakeups.responses['200']?.content ?? {})).toEqual(['text/event-stream']);
    expect(wakeups.description).toContain('event: wake');
  });
});

describe('ask, step and withdraw at /api/v1 (docs/design/ask-and-step)', () => {
  const MODEL = 'claude-opus-5-5';
  const QUESTION_ID = '11111111-1111-4111-8111-111111111111';
  const STEP_ID = '22222222-2222-4222-8222-222222222222';
  const aQuestionInput = { id: QUESTION_ID, title: 'Ship it?', context: '', options: [{ key: 2, label: 'Ship' }, { key: 4, label: 'Wait', detail: 'After the walk' }], pick: { option: 2, why: 'Ready' } };

  async function post(call: string, request: { crewToken: string; body: Record<string, unknown> }) {
    const { crewToken, body } = request;
    return server.inject({ method: 'POST', url: `/api/v1/ship/${call}`, headers: { authorization: `Bearer ${crewToken}` }, payload: { selector: { kind: 'ship', name: 'argo' }, model: MODEL, idempotencyKey: core.ids('message'), ...body } });
  }

  function storedOf(messageId: unknown) {
    const message = core.state.messages.find((stored) => stored.id === messageId);
    return { payload: message?.payload, contentType: message?.contentType, recipients: core.state.deliveries.filter((delivery) => delivery.messageId === messageId).map((delivery) => delivery.recipient) };
  }

  it('step: POST /ship/step stores the step as JSON of the step content type, with one delivery to the ship named, and answers its message id', async () => {
    start();
    const crewToken = crewedShip('scout');

    const response = await post('step', { crewToken, body: { id: STEP_ID, title: 'Sign in', why: '', link: 'https://github.com/login' } });

    expect(response.statusCode).toBe(200);
    const { messageId } = z.object({ messageId: z.string() }).parse(response.json());
    expect(storedOf(messageId)).toEqual({
      payload: `{"id":"${STEP_ID}","title":"Sign in","why":"","link":"https://github.com/login"}`,
      contentType: 'application/vnd.aeolus.step+json',
      recipients: [{ kind: 'ship', shipId: argoIdOf(core, fleetId) }],
    });
  });

  it('ask: POST /ship/ask fills an omitted option detail with empty text and keeps empty context and keys that are not consecutive', async () => {
    start();
    const crewToken = crewedShip('scout');

    const response = await post('ask', { crewToken, body: aQuestionInput });

    expect(response.statusCode).toBe(200);
    expect(storedOf(z.object({ messageId: z.string() }).parse(response.json()).messageId)).toMatchObject({
      payload: `{"id":"${QUESTION_ID}","title":"Ship it?","context":"","options":[{"key":2,"label":"Ship","detail":""},{"key":4,"label":"Wait","detail":"After the walk"}],"pick":{"option":2,"why":"Ready"}}`,
      contentType: 'application/vnd.aeolus.question+json',
    });
  });

  it('ask: accepts a question without a pick', async () => {
    start();
    const crewToken = crewedShip('scout');
    const question = Object.fromEntries(Object.entries(aQuestionInput).filter(([key]) => key !== 'pick'));

    const response = await post('ask', { crewToken, body: question });

    expect(response.statusCode).toBe(200);
    expect(storedOf(z.object({ messageId: z.string() }).parse(response.json()).messageId).payload).toBe(
      `{"id":"${QUESTION_ID}","title":"Ship it?","context":"","options":[{"key":2,"label":"Ship","detail":""},{"key":4,"label":"Wait","detail":"After the walk"}]}`,
    );
  });

  it.each([
    { target: { kind: 'question', questionId: QUESTION_ID }, payload: `{"questionId":"${QUESTION_ID}"}`, contentType: 'application/vnd.aeolus.question-withdrawal+json' },
    { target: { kind: 'step', stepId: STEP_ID }, payload: `{"stepId":"${STEP_ID}"}`, contentType: 'application/vnd.aeolus.step-withdrawal+json' },
  ])('withdraw: POST /ship/withdraw of a $target.kind stores its existing withdrawal payload and content type', async ({ target, payload, contentType }) => {
    start();
    const crewToken = crewedShip('scout');

    const response = await post('withdraw', { crewToken, body: { target } });

    expect(response.statusCode).toBe(200);
    expect(storedOf(z.object({ messageId: z.string() }).parse(response.json()).messageId)).toEqual({ payload, contentType, recipients: [{ kind: 'ship', shipId: argoIdOf(core, fleetId) }] });
  });

  it.each([
    { label: 'an ask with two options of one number', call: 'ask', body: { ...aQuestionInput, options: [{ key: 2, label: 'Ship' }, { key: 2, label: 'Wait' }] }, field: 'options' },
    { label: 'an ask whose pick names no option', call: 'ask', body: { ...aQuestionInput, pick: { option: 3, why: 'Ready' } }, field: 'pick.option' },
    { label: 'a step whose link is no http(s) URL', call: 'step', body: { id: STEP_ID, title: 'Sign in', why: '', link: 'ftp://example.com' }, field: 'link' },
    { label: 'a withdraw without a target', call: 'withdraw', body: {}, field: 'target' },
    { label: 'a withdraw of an invalid uuid', call: 'withdraw', body: { target: { kind: 'question', questionId: 'not-a-uuid' } }, field: 'target.questionId' },
    { label: "a withdraw with the other target's field", call: 'withdraw', body: { target: { kind: 'question', stepId: STEP_ID } }, field: 'target' },
    { label: 'an ask to a type rather than one ship', call: 'ask', body: { ...aQuestionInput, selector: { kind: 'type', type: 'reviewer' } }, field: 'selector' },
  ])('refuses $label with 400 BAD_REQUEST naming the field, and sends nothing', async ({ call, body, field }) => {
    start();
    const crewToken = crewedShip('scout');

    const response = await post(call, { crewToken, body });

    expect(response.statusCode).toBe(400);
    const { code, message } = z.object({ code: z.string(), message: z.string() }).parse(response.json());
    expect(code).toBe('BAD_REQUEST');
    expect(message).toContain(`at ${field}`);
    expect(core.state.messages).toEqual([]);
  });

  it('refuses a ship without messages:send with 403 FORBIDDEN, and sends nothing', async () => {
    start();
    const { shipId } = addAgentShip(core, { fleetId, name: 'listener', scopes: ['messages:receive'] });
    const crewToken = crewShip(core, { fleetId, shipId });

    const response = await post('step', { crewToken, body: { id: STEP_ID, title: 'Sign in', why: '' } });

    expect(response.statusCode).toBe(403);
    expect(z.object({ code: z.string() }).parse(response.json()).code).toBe('FORBIDDEN');
    expect(core.state.messages).toEqual([]);
  });
});

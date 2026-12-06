import type { FleetScope, ShipId } from '@aeolus-fleet/common';
import { createIdGenerator, reportLogOutputSchema, requestMicOutputSchema, shipStatusSchema } from '@aeolus-fleet/common';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createPrismaClient, type PrismaClient } from '../src/adapters/prisma/client.js';
import { SHIP_CALLS } from '../src/adapters/trpc/ship-contract.js';
import { createApp } from '../src/app.js';
import type { ShipCaller } from '../src/domain/shared/caller.js';
import { createUseCases } from '../src/wiring.js';
import { FLEET_URL, operatorCaller, secretOf } from './support/core-fixtures.js';
import { createMigratedDatabase } from '../src/testing/database.js';
import { unwrap } from '../src/testing/result.js';
import { newKey } from '../src/testing/keys.js';
import { wholeShips } from './support/ships.js';
import { withOperatorLogin } from './support/operator-login.js';

// The ship contract as MCP tools, from the official MCP client over HTTP to
// Postgres and back. A conversation registers with its ship's id and secret
// and passes the crew token to every other tool: the connection carries no
// ship (ADR 0015), so conversations sharing it crew different ships.

const newId = createIdGenerator();


/** The protocol revisions the SDK client speaks: the 2025-era handshake by default, 2026-07-28 when it negotiates. */
const ERAS = ['2025 handshake', '2026-07-28 negotiation'] as const;
type Era = (typeof ERAS)[number];

let databaseUrl: string;
let database: PrismaClient;
let argo: ShipCaller;
let server: FastifyInstance;
let address: string;
let clients: Client[] = [];
let shipCount = 0;

beforeAll(async () => {
  databaseUrl = await createMigratedDatabase();
  database = createPrismaClient(databaseUrl);
  argo = operatorCaller(
    unwrap(await withOperatorLogin(database, createUseCases({ prisma: database }).initialiseFleet({ name: 'home fleet' }))),
  );
  server = createApp({ databaseUrl, publicUrl: FLEET_URL, logger: false });
  address = await server.listen({ host: '127.0.0.1', port: 0 });
});

afterEach(async () => {
  await Promise.all(clients.map((client) => client.close()));
  clients = [];
});

afterAll(async () => {
  await server.close();
  await database.$disconnect();
});

/** A new MCP connection to the fleet, as a Claude Code session configured with /mcp holds one. */
async function connect(era: Era = '2025 handshake'): Promise<Client> {
  const client = new Client(
    { name: 'ship-session', version: '1.0.0' },
    era === '2026-07-28 negotiation' ? { versionNegotiation: { mode: 'auto' } } : {},
  );
  await client.connect(new StreamableHTTPClientTransport(new URL(`${address}/mcp`)));
  clients.push(client);
  return client;
}

/** A new ship commissioned by argo with fleet scopes: its id, name and secret. */
async function commissionedWithFleetScopes(
  fleetScopes: FleetScope[],
): Promise<{ shipId: ShipId; name: string; secret: string }> {
  shipCount += 1;
  const name = `manager-${shipCount}`;
  const { shipId, secret } = unwrap(
    await createUseCases({ prisma: database }).commissionShip(argo, { idempotencyKey: newKey(), name, type: 'squadron', scopes: fleetScopes }),
  );
  return { shipId, name, secret: secretOf(secret) };
}

/** A new agent ship, commissioned by argo: its id, name and the secret its starting prompt holds. */
async function commissioned(): Promise<{ shipId: ShipId; name: string; secret: string }> {
  shipCount += 1;
  const name = `ship-${shipCount}`;
  const { shipId, secret } = unwrap(
    await createUseCases({ prisma: database }).commissionShip(argo, { idempotencyKey: newKey(), name, type: 'reviewer' }),
  );
  return { shipId, name, secret: secretOf(secret) };
}

const toolResultSchema = z.object({
  content: z.array(z.object({ type: z.literal('text'), text: z.string() })),
  structuredContent: z.unknown().optional(),
  isError: z.boolean().optional(),
});

/** A tool with what it answers, and the arguments to call it with. */
interface ToolCall<T> {
  tool: { name: string; answers: z.ZodType<T> };
  arguments: Record<string, unknown>;
}

/**
 * Calls a tool and parses what it answers: its structured content, or the
 * JSON text of a tool that answers a list. Fails with the tool's own text when
 * it answers with an error.
 */
async function call<T>(client: Client, { tool, arguments: args }: ToolCall<T>): Promise<T> {
  const result = toolResultSchema.parse(await client.callTool({ name: tool.name, arguments: args }));
  if (result.isError) {
    throw new Error(`${tool.name} answered an error: ${result.content.map((block) => block.text).join('\n')}`);
  }
  const text = result.content.map((block) => block.text).join('');
  return tool.answers.parse(result.structuredContent ?? JSON.parse(text));
}

/** The text a tool answers with an error. Fails when the call succeeds. */
async function refusalOf(client: Client, request: { name: string; arguments: Record<string, unknown> }): Promise<string> {
  const result = toolResultSchema.parse(await client.callTool(request));
  expect(result.isError, `${request.name} succeeded`).toBe(true);
  return result.content.map((block) => block.text).join('\n');
}

const tools = {
  register: { name: 'register', answers: z.object({ crewToken: z.string() }) },
  whoami: { name: 'whoami', answers: z.object({ shipId: z.string(), name: z.string(), type: z.string() }) },
  isDirectChild: { name: 'isDirectChild', answers: z.strictObject({ isDirectChild: z.boolean() }) },
  send: { name: 'send', answers: z.object({ messageId: z.string() }) },
  receive: {
    name: 'receive',
    answers: z.object({
      deliveries: z.array(
        z.object({
          deliveryId: z.string(),
          messageId: z.string(),
          senderShipId: z.string(),
          senderName: z.string(),
          payload: z.string(),
          inReplyTo: z.string().nullable(),
        }),
      ),
    }),
  },
  ack: { name: 'ack', answers: z.strictObject({}) },
  pong: { name: 'pong', answers: z.strictObject({}) },
  deregister: { name: 'deregister', answers: z.strictObject({}) },
};

/** Claims the ship through the register tool, from a DEVICE. Returns the crew token. */
async function register(client: Client, ship: { shipId: ShipId; secret: string }): Promise<string> {
  const { crewToken } = await call(client, { tool: tools.register, arguments: { ...ship, location: { kind: 'DEVICE' }, harness: 'claude-code' } });
  return crewToken;
}

it('checks the same direct-child fact through MCP, without disclosing reasons for negative answers', async () => {
  const client = await connect();
  const owner = await commissioned();
  const child = await commissioned();
  const other = await commissioned();
  const crewToken = await register(client, owner);
  unwrap(await createUseCases({ prisma: database }).setOwner(argo, { shipId: child.shipId, ownerShipId: owner.shipId }));

  await expect(call(client, { tool: tools.isDirectChild, arguments: { crewToken, shipId: child.shipId } })).resolves.toEqual({ isDirectChild: true });
  for (const shipId of [owner.shipId, other.shipId, newId('ship')]) {
    await expect(call(client, { tool: tools.isDirectChild, arguments: { crewToken, shipId } })).resolves.toEqual({ isDirectChild: false });
  }
  await expect(refusalOf(client, { name: 'isDirectChild', arguments: { shipId: child.shipId } })).resolves.toMatch(/^UNAUTHORIZED:/);
  await expect(refusalOf(client, { name: 'isDirectChild', arguments: { crewToken, shipId: 'invalid' } })).resolves.toMatch(/^BAD_REQUEST:/);
});

describe("the sender's status at /mcp (#1714)", () => {
  const statused = z.object({ deliveryId: z.string(), senderShipId: z.string(), senderStatus: shipStatusSchema });
  const delivered = (name: string) => ({ name, answers: z.object({ deliveries: z.array(statused) }) });

  it('every delivery read answers it: receiveReply, receive, delivery, record and pushReceive', async () => {
    // Given the mooring asked the harbour, which replied; the tender wrote to the mooring, then retired; the harbour wrote to the dock.
    const [harbour, mooring, tender, dock] = [await commissioned(), await commissioned(), await commissioned(), await commissioned()];
    const session = await connect();
    const [harbourToken, mooringToken, tenderToken, dockToken] = [await register(session, harbour), await register(session, mooring), await register(session, tender), await register(session, dock)];
    const send = (crewToken: string, args: Record<string, unknown>) =>
      call(session, { tool: tools.send, arguments: { crewToken, model: 'claude-opus-5-5', idempotencyKey: freshKey(), ...args } });
    const { messageId: question } = await send(mooringToken, { selector: { kind: 'ship', name: harbour.name }, payload: 'Is berth 4 free?' });
    await send(harbourToken, { selector: { kind: 'ship', name: mooring.name }, payload: 'Berth 4 is free', inReplyTo: question });
    await send(tenderToken, { selector: { kind: 'ship', name: mooring.name }, payload: 'Leaving port' });
    await send(harbourToken, { selector: { kind: 'ship', name: dock.name }, payload: 'Moor at berth 4' });
    const useCases = createUseCases({ prisma: database });
    unwrap(await useCases.retireShip(argo, { shipId: tender.shipId }));

    // When the mooring reads its reply, its next delivery, that delivery again and its record; then the harbour's crew is released and the dock pushes a receive.
    const replied = await call(session, { tool: delivered('receiveReply'), arguments: { crewToken: mooringToken, messageId: question } });
    await call(session, { tool: tools.ack, arguments: { crewToken: mooringToken, deliveryId: replied.deliveries[0]?.deliveryId } });
    const received = await call(session, { tool: delivered('receive'), arguments: { crewToken: mooringToken } });
    const fromTender = received.deliveries[0]?.deliveryId;
    await call(session, { tool: tools.ack, arguments: { crewToken: mooringToken, deliveryId: fromTender } });
    const reread = await call(session, { tool: { name: 'delivery', answers: statused }, arguments: { crewToken: mooringToken, deliveryId: fromTender } });
    const record = await call(session, { tool: { name: 'record', answers: z.object({ items: z.array(statused) }) }, arguments: { crewToken: mooringToken } });
    unwrap(await useCases.releaseShip(argo, { shipId: harbour.shipId }));
    const pushed = await call(session, { tool: delivered('pushReceive'), arguments: { crewToken: dockToken } });

    // Then each names its sender's status at that read.
    expect(replied.deliveries).toMatchObject([{ senderShipId: harbour.shipId, senderStatus: 'crewed' }]);
    expect(received.deliveries).toMatchObject([{ senderShipId: tender.shipId, senderStatus: 'retired' }]);
    expect(reread).toMatchObject({ deliveryId: fromTender, senderStatus: 'retired' });
    expect(record.items.map(({ senderShipId, senderStatus }) => [senderShipId, senderStatus])).toEqual([
      [tender.shipId, 'retired'],
      [harbour.shipId, 'crewed'],
    ]);
    expect(pushed.deliveries).toMatchObject([{ senderShipId: harbour.shipId, senderStatus: 'awaitingCrew' }]);
  });
});

describe('the exchange tool at /mcp', () => {
  const PRUNED_UP_TO = '2026-10-08T12:00:00.000Z';

  it("answers the reader's own delivery on a message it received (docs/design/exchange-read, section 7)", async () => {
    // Given one ship wrote to another by id.
    const writer = await commissioned();
    const reader = await commissioned();
    const writerSession = await connect();
    const readerSession = await connect();
    const writerToken = await register(writerSession, writer);
    const readerToken = await register(readerSession, reader);
    const { messageId } = await call(writerSession, {
      tool: tools.send,
      arguments: { crewToken: writerToken, model: 'claude-opus-5-5', selector: { kind: 'ship', shipId: reader.shipId }, payload: 'Review PR #32', idempotencyKey: freshKey() },
    });

    // When the reader reads its exchange with the writer.
    const page = await call(readerSession, {
      tool: { name: 'exchange', answers: z.object({ items: z.array(z.object({ messageId: z.string(), receivedDelivery: z.unknown() })) }) },
      arguments: { crewToken: readerToken, otherShipId: writer.shipId },
    });

    // Then the message carries the reader's delivery of it.
    const { id: deliveryId } = await database.delivery.findFirstOrThrow({ where: { messageId }, select: { id: true } });
    expect(page.items).toEqual([{ messageId, receivedDelivery: { deliveryId, state: 'pending' } }]);
  });

  it('answers how far pruning went: null while it removed none, else an ISO time (docs/design/exchange-history)', async () => {
    // Given one ship wrote to another, and pruning marked their exchange.
    const writer = await commissioned();
    const reader = await commissioned();
    const writerSession = await connect();
    const readerSession = await connect();
    const writerToken = await register(writerSession, writer);
    const readerToken = await register(readerSession, reader);
    await call(writerSession, {
      tool: tools.send,
      arguments: { crewToken: writerToken, model: 'claude-opus-5-5', selector: { kind: 'ship', shipId: reader.shipId }, payload: 'Review PR #32', idempotencyKey: freshKey() },
    });
    const readPage = () =>
      call(readerSession, { tool: { name: 'exchange', answers: z.object({ prunedUpTo: z.string().nullable() }) }, arguments: { crewToken: readerToken, otherShipId: writer.shipId } });
    const before = await readPage();
    const writerId = writer.shipId;
    const readerId = reader.shipId;
    await database.$executeRaw`
      INSERT INTO pruned_exchanges (fleet_id, ship_id, other_ship_id, pruned_up_to)
      SELECT fleet_id, least(${writerId}, ${readerId}), greatest(${writerId}, ${readerId}), ${new Date(PRUNED_UP_TO)} FROM ships WHERE id = ${writerId}`;

    // When the reader reads its exchange with the writer.
    const after = await readPage();

    // Then it answers the mark, none before it was made.
    expect(before.prunedUpTo).toBeNull();
    expect(after.prunedUpTo).toBe(PRUNED_UP_TO);
  });
});

describe('the ship tools at /mcp', () => {
  it.each(ERAS)('register, send, receive, ack and deregister: two ships exchange a message and its answer (%s)', async (era) => {
    const harbour = await commissioned();
    const mooring = await commissioned();
    const harbourSession = await connect(era);
    const mooringSession = await connect(era);
    const harbourToken = await register(harbourSession, harbour);
    const mooringToken = await register(mooringSession, mooring);

    const { messageId } = await call(harbourSession, {
      tool: tools.send,
      arguments: {
        crewToken: harbourToken,
        model: 'claude-opus-5-5',
        selector: { kind: 'ship', name: mooring.name },
        payload: 'Review https://github.com/ThomasHendrickx/aeolus-fleet/pull/32',
        idempotencyKey: freshKey(),
      },
    });
    const received = await call(mooringSession, { tool: tools.receive, arguments: { crewToken: mooringToken } });
    const [delivery] = received.deliveries;
    if (!delivery) {
      throw new Error('mooring received nothing');
    }
    await call(mooringSession, { tool: tools.ack, arguments: { crewToken: mooringToken, deliveryId: delivery.deliveryId } });
    const { messageId: answerId } = await call(mooringSession, {
      tool: tools.send,
      arguments: {
        crewToken: mooringToken,
        model: 'claude-opus-5-5',
        selector: { kind: 'ship', name: delivery.senderName },
        payload: 'Reviewed: approved',
        idempotencyKey: freshKey(),
        inReplyTo: delivery.messageId,
      },
    });
    const answered = await call(harbourSession, { tool: tools.receive, arguments: { crewToken: harbourToken } });
    const [answer] = answered.deliveries;
    await call(harbourSession, { tool: tools.ack, arguments: { crewToken: harbourToken, deliveryId: answer?.deliveryId } });
    await call(mooringSession, { tool: tools.deregister, arguments: { crewToken: mooringToken } });

    expect(delivery).toMatchObject({ messageId, senderShipId: harbour.shipId, senderName: harbour.name });
    expect(answer).toMatchObject({ messageId: answerId, senderName: mooring.name, inReplyTo: messageId });
    await expect(call(harbourSession, { tool: tools.receive, arguments: { crewToken: harbourToken } })).resolves.toEqual({
      deliveries: [],
    });
    await expect(
      refusalOf(mooringSession, { name: 'whoami', arguments: { crewToken: mooringToken } }),
    ).resolves.toBe('LEASE_ENDED: This ship was released; this session no longer crews it.');
  });

  it('take part in a meeting: open it, request the mic, contribute, read it, release the mic and end it (decision 0061)', async () => {
    const chief = await commissionedWithFleetScopes(['meetings:open']);
    const head = await commissioned();
    const [chiefSession, headSession] = [await connect(), await connect()];
    const [chiefToken, headToken] = [await register(chiefSession, chief), await register(headSession, head)];
    const changed = z.strictObject({});

    const { meetingId } = await call(chiefSession, {
      tool: { name: 'openMeeting', answers: z.object({ meetingId: z.string() }) },
      arguments: { crewToken: chiefToken, ships: [{ name: head.name }], idempotencyKey: freshKey(), model: 'claude-opus-5-5', title: 'Launch' },
    });
    await call(headSession, { tool: { name: 'requestMic', answers: requestMicOutputSchema }, arguments: { crewToken: headToken, meetingId } });
    await call(chiefSession, { tool: { name: 'giveMic', answers: changed }, arguments: { crewToken: chiefToken, meetingId, shipId: head.shipId } });
    const { messageId } = await call(headSession, {
      tool: tools.send,
      arguments: { crewToken: headToken, model: 'claude-opus-5-5', selector: { kind: 'meeting', meetingId }, payload: 'Copy is ready', idempotencyKey: freshKey() },
    });
    const read = await call(chiefSession, {
      tool: { name: 'meeting', answers: z.object({ title: z.string().nullable(), contributions: z.object({ items: z.array(z.object({ messageId: z.string() })) }) }) },
      arguments: { crewToken: chiefToken, meetingId },
    });
    await call(headSession, { tool: { name: 'releaseMic', answers: changed }, arguments: { crewToken: headToken, meetingId } });
    await call(chiefSession, { tool: { name: 'endMeeting', answers: changed }, arguments: { crewToken: chiefToken, meetingId } });

    expect(read).toEqual({ title: 'Launch', contributions: { items: [{ messageId }] } });
    await expect(refusalOf(headSession, { name: 'requestMic', arguments: { crewToken: headToken, meetingId } })).resolves.toBe(`CONFLICT: Meeting ${meetingId} ended: its mic no longer changes`);
  });

  it('schedule a message, list it and cancel it (decision 0062)', async () => {
    const scout = await commissioned();
    const session = await connect();
    const crewToken = await register(session, scout);
    const scheduled = z.object({ scheduleId: z.string() });

    const { scheduleId } = await call(session, {
      tool: { name: 'schedule', answers: scheduled },
      arguments: { crewToken, model: 'claude-opus-5-5', selector: { kind: 'ship', name: 'argo' }, payload: 'Reminder', idempotencyKey: freshKey(), timing: { kind: 'once', at: '2027-01-01T09:00:00.000Z' } },
    });
    const listed = await call(session, { tool: { name: 'schedules', answers: z.object({ items: z.array(z.object({ scheduleId: z.string(), state: z.string() })) }) }, arguments: { crewToken } });
    const cancelled = await call(session, { tool: { name: 'cancelSchedule', answers: z.object({ scheduleId: z.string(), state: z.string() }) }, arguments: { crewToken, scheduleId } });

    expect(listed.items).toEqual([{ scheduleId, state: 'active' }]);
    expect(cancelled).toEqual({ scheduleId, state: 'cancelled' });
  });

  it('pong: a ship answers the ping argo sent it, and the ping is acknowledged', async () => {
    const skiff = await commissioned();
    const session = await connect();
    const crewToken = await register(session, skiff);
    const { messageId } = unwrap(
      await createUseCases({ prisma: database }).pingShip(argo, { shipId: skiff.shipId }),
    );
    const [ping] = (await call(session, { tool: tools.receive, arguments: { crewToken } })).deliveries;

    await call(session, { tool: tools.pong, arguments: { crewToken, deliveryId: ping?.deliveryId } });

    expect(ping).toMatchObject({ messageId });
    await expect(database.delivery.findFirstOrThrow({ where: { messageId } })).resolves.toMatchObject({
      state: 'acknowledged',
    });
  });

  it('lets a ship with fleet:read and fleet:manage list the fleet and commission a ship through the fleet tools', async () => {
    const manager = await commissionedWithFleetScopes(['fleet:read', 'fleet:commission', 'fleet:manage']);
    const session = await connect();
    const crewToken = await register(session, manager);

    const listed = await call(session, {
      tool: { name: 'fleet_list', answers: z.object({ items: z.array(z.object({ name: z.string() })) }) },
      arguments: { crewToken },
    });
    const { shipId } = await call(session, {
      tool: { name: 'fleet_commission', answers: z.object({ shipId: z.string() }) },
      arguments: { crewToken, name: `${manager.name}-member`, type: 'squadron', idempotencyKey: 'commission-member' },
    });

    expect(listed.items.map((ship) => ship.name)).toContain(manager.name);
    expect(shipId).toMatch(/^shp_/);
  });

  it('refuses through fleet_crewRequest settings no trierarch could take, with the reason, and stores nothing (#809)', async () => {
    const manager = await commissionedWithFleetScopes(['fleet:read', 'fleet:commission', 'fleet:manage']);
    const scout = await commissioned();
    const session = await connect();
    const crewToken = await register(session, manager);
    const settings = { workspace: { kind: 'folder', name: 'notes' }, options: {}, firstPrompt: 'x'.repeat(8 * 1024 + 1) };

    await expect(refusalOf(session, { name: 'fleet_crewRequest', arguments: { crewToken, shipId: scout.shipId, settings } })).resolves.toContain(
      'settings are not valid crew settings: firstPrompt: A first prompt is at most 8192 bytes',
    );
    await expect(database.crewRequest.count({ where: { shipId: scout.shipId } })).resolves.toBe(0);
  });

  it('refuses through fleet_crewRequest a machine label that is no label value of the fleet, with the reason, and stores nothing (#811)', async () => {
    const manager = await commissionedWithFleetScopes(['fleet:read', 'fleet:commission', 'fleet:manage']);
    const scout = await commissioned();
    const session = await connect();
    const crewToken = await register(session, manager);
    const unknown = newId('labelValue');
    const settings = { workspace: { kind: 'folder', name: 'notes' }, options: {}, machineLabels: [unknown] };

    await expect(refusalOf(session, { name: 'fleet_crewRequest', arguments: { crewToken, shipId: scout.shipId, settings } })).resolves.toContain(
      `settings are not valid crew settings: machineLabels.0: The fleet has no label value ${unknown}`,
    );
    await expect(database.crewRequest.count({ where: { shipId: scout.shipId } })).resolves.toBe(0);
  });

  it('lets a ship with fleet:read follow the fleet through fleet_follow', async () => {
    const reader = await commissionedWithFleetScopes(['fleet:read']);
    const session = await connect();
    const crewToken = await register(session, reader);
    const followed = { name: 'fleet_follow', answers: z.object({ events: z.array(z.object({ type: z.string() })), lastSeq: z.number() }) };
    const { lastSeq } = await call(session, { tool: followed, arguments: { crewToken } });
    await commissioned();

    const { events } = await call(session, { tool: followed, arguments: { crewToken, afterSeq: lastSeq } });

    expect(events.map((event) => event.type)).toEqual(['ShipCommissioned', 'OwnerSet', 'StartingPromptIssued']);
  });

  it('refuses every fleet tool but its own to a ship with only crew:run', async () => {
    const trierarch = await commissionedWithFleetScopes(['crew:run']);
    const session = await connect();
    const crewToken = await register(session, trierarch);
    const others = SHIP_CALLS.map((each) => each.name).filter(
      (name) => name.startsWith('fleet_') && !['fleet_ship', 'fleet_getStartingPrompt', 'fleet_release', 'fleet_reportCrewStatus', 'fleet_reportActivity', 'fleet_confirmCrewRelease', 'fleet_giveBackCrewRequest', 'fleet_assignedCrewRequests', 'fleet_clearRequests', 'fleet_confirmWorktreeCleared', 'fleet_checkManage', 'fleet_withdrawCommissionApproval'].includes(name),
    );

    const refusals = await Promise.all(others.map(async (name) => [name, await refusalOf(session, { name, arguments: { crewToken } })]));

    expect(others.length).toBeGreaterThan(0);
    for (const [name, refusal] of refusals) {
      expect(refusal, name).toMatch(/^FORBIDDEN: /);
    }
  });

  it('refuses a fleet tool to a ship without its scope, with the code first', async () => {
    const agent = await commissioned();
    const session = await connect();
    const crewToken = await register(session, agent);

    await expect(refusalOf(session, { name: 'fleet_list', arguments: { crewToken } })).resolves.toBe(
      'FORBIDDEN: This call needs the fleet:read scope',
    );
  });

  it('report: a crew says it is blocked, shown with its ship', async () => {
    const skiff = await commissioned();
    const session = await connect();
    const crewToken = await register(session, skiff);

    await call(session, { tool: { name: 'report', answers: z.strictObject({}) }, arguments: { crewToken, state: 'blocked', note: 'waiting for review' } });

    const listed = wholeShips((await createUseCases({ prisma: database }).listFleet(argo)).ships);
    expect(listed.find((ship) => ship.id === skiff.shipId)?.report).toMatchObject({ state: 'blocked', note: 'waiting for review' });
  });

  it('report: a crew names its task and step over MCP, and a bad step is refused', async () => {
    const skiff = await commissioned();
    const session = await connect();
    const crewToken = await register(session, skiff);
    const task = { kind: 'url', url: 'https://github.com/acme/ops/pull/1391' };

    await call(session, { tool: { name: 'report', answers: z.strictObject({}) }, arguments: { crewToken, state: 'working', task, step: { at: 2, of: 3 } } });
    const refusal = await refusalOf(session, { name: 'report', arguments: { crewToken, state: 'working', step: { at: 0, of: 3 } } });

    expect(refusal).toMatch(/^BAD_REQUEST: /);
    const log = await call(session, { tool: { name: 'reportLog', answers: reportLogOutputSchema }, arguments: { crewToken } });
    expect(log).toMatchObject({ report: { state: 'working', task, step: { at: 2, of: 3 } } });
  });

  it("reportLog: a crew patches its report's details and reads them back", async () => {
    const skiff = await commissioned();
    const session = await connect();
    const crewToken = await register(session, skiff);
    await call(session, { tool: { name: 'report', answers: z.strictObject({}) }, arguments: { crewToken, state: 'working', detailsPatch: { running: 4 } } });

    const log = await call(session, { tool: { name: 'reportLog', answers: reportLogOutputSchema }, arguments: { crewToken } });

    expect(log).toMatchObject({ report: { state: 'working', details: { running: 4 }, detailsVersion: 1 }, previousCrew: null });
  });

  it('crews two different ships from two conversations on one connection, each by its own crew token', async () => {
    const scout = await commissioned();
    const lookout = await commissioned();
    const connection = await connect();

    const scoutToken = await register(connection, scout);
    const lookoutToken = await register(connection, lookout);
    await call(connection, {
      tool: tools.send,
      arguments: {
        crewToken: scoutToken,
        model: 'claude-opus-5-5',
        selector: { kind: 'ship', name: lookout.name },
        payload: 'Land ho',
        idempotencyKey: freshKey(),
      },
    });

    await expect(call(connection, { tool: tools.whoami, arguments: { crewToken: scoutToken } })).resolves.toMatchObject({
      shipId: scout.shipId,
      name: scout.name,
    });
    await expect(call(connection, { tool: tools.whoami, arguments: { crewToken: lookoutToken } })).resolves.toMatchObject({
      shipId: lookout.shipId,
      name: lookout.name,
    });
    await expect(call(connection, { tool: tools.receive, arguments: { crewToken: lookoutToken } })).resolves.toMatchObject({
      deliveries: [{ payload: 'Land ho', senderShipId: scout.shipId }],
    });
    await expect(call(connection, { tool: tools.receive, arguments: { crewToken: scoutToken } })).resolves.toEqual({
      deliveries: [],
    });
  });

  it('refuses a second register of a ship a session crews, with readable text naming its code', async () => {
    const scout = await commissioned();
    await register(await connect(), scout);

    const text = await refusalOf(await connect(), {
      name: 'register',
      arguments: { shipId: scout.shipId, secret: scout.secret, location: { kind: 'CLOUD' }, harness: 'claude-code' },
    });

    expect(text).toBe(`CONFLICT: ${scout.name} is crewed: a session claims a ship only while it awaits crew`);
  });

  it('refuses a tool call without a crew token, or with one that is not valid', async () => {
    const scout = await commissioned();
    const connection = await connect();
    await register(connection, scout);
    const sending = {
      selector: { kind: 'ship', name: scout.name },
      payload: 'Anyone aboard?',
      model: 'claude-opus-5-5',
      idempotencyKey: freshKey(),
    };
    const messagesBefore = await database.message.count();

    await expect(refusalOf(connection, { name: 'send', arguments: sending })).resolves.toBe(
      'UNAUTHORIZED: Call with the crew token register gave you',
    );
    await expect(
      refusalOf(connection, { name: 'send', arguments: { ...sending, crewToken: 'aeolus_ct_v1_not-a-crew' } }),
    ).resolves.toBe('UNAUTHORIZED: Call with the crew token register gave you');
    await expect(refusalOf(connection, { name: 'receive', arguments: { crewToken: scout.secret } })).resolves.toMatch(
      /^UNAUTHORIZED: /,
    );
    await expect(database.message.count()).resolves.toBe(messagesBefore);
  });
});

let keyCount = 0;

/** A new idempotency key: every message gets its own. */
function freshKey(): string {
  keyCount += 1;
  return `key-${keyCount}`;
}


it('MCP commission selects requester ownership and rejects ownership without a requester', async () => {
  // Given an authenticated commissioner and an active requesting ship.
  const commissioner = await commissionedWithFleetScopes(['fleet:commission', 'fleet:on-behalf']);
  const requester = await commissioned();
  const connection = await connect();
  const { crewToken } = await call(connection, { tool: tools.register, arguments: { shipId: commissioner.shipId, secret: commissioner.secret, location: { kind: 'SERVER' } } });
  const input = { crewToken, name: 'mcp-requester-helper', type: 'reviewer', idempotencyKey: newKey(), ownerOf: requester.shipId, ownership: 'requester' };

  // When the mapped tool commissions and replays the same choice.
  const first = await call(connection, { tool: { name: 'fleet_commission', answers: z.object({ shipId: z.string(), secret: z.string() }) }, arguments: input });
  const replay = await call(connection, { tool: { name: 'fleet_commission', answers: z.object({ shipId: z.string(), secret: z.null(), prompt: z.null(), crewLines: z.null() }) }, arguments: input });
  const refused = await refusalOf(connection, { name: 'fleet_commission', arguments: { crewToken, name: 'mcp-invalid-owner-mode', type: 'reviewer', idempotencyKey: newKey(), ownership: 'requester' } });

  // Then every door keeps the explicit choice and rejects incomplete choices.
  expect(replay.shipId).toBe(first.shipId);
  expect(refused).toMatch(/ownerOf/);
  await expect(database.ship.findUniqueOrThrow({ where: { id: first.shipId } })).resolves.toMatchObject({ ownerShipId: requester.shipId });
  await expect(database.ship.count({ where: { fleetId: argo.fleetId, name: 'mcp-invalid-owner-mode' } })).resolves.toBe(0);
});


it('carries ruleSet and guard through MCP and publishes guard and refused in tools/list (#2070)', async () => {
  const manager = await commissionedWithFleetScopes(['fleet:manage', 'fleet:read', 'crew:assign', 'crew:run']);
  const scout = await commissioned();
  const session = await connect();
  const crewToken = await register(session, manager);
  const settings = { workspace: { kind: 'folder', name: 'notes' }, options: {}, ruleSet: 'no-push' };
  const guard = { sets: [{ name: 'no-push', repository: 'company/rules', commit: '8d41e07', floor: false }], refusals: 0, recent: [] };
  await call(session, { tool: { name: 'fleet_crewRequest', answers: z.object({ settingsVersion: z.literal(1) }) }, arguments: { crewToken, shipId: scout.shipId, settings } });
  await call(session, { tool: { name: 'fleet_assignCrew', answers: z.strictObject({}) }, arguments: { crewToken, shipId: scout.shipId, trierarchShipId: manager.shipId, settingsVersion: 1 } });

  await call(session, { tool: { name: 'fleet_reportCrewStatus', answers: z.strictObject({}) }, arguments: { crewToken, shipId: scout.shipId, status: 'running', guard } });

  const read = await call(session, { tool: { name: 'fleet_ship', answers: z.object({ crewRequest: z.unknown() }) }, arguments: { crewToken, shipId: scout.shipId } });
  expect(read.crewRequest).toMatchObject({ settings, guard });
  const listed = await session.listTools();
  expect(JSON.stringify(listed.tools.find((tool) => tool.name === 'fleet_reportCrewStatus')?.inputSchema)).toContain('guard');
  expect(JSON.stringify(listed.tools.find((tool) => tool.name === 'fleet_reportActivity')?.inputSchema)).toContain('refused');
});

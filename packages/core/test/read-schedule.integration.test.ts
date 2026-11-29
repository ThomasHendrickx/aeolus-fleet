/** A ship reads only its own schedules through the ship contract on Postgres. */
import { createIdGenerator, SCOPES, type FleetId, type ScheduleId, type CommissionedShipKind } from '@aeolus-fleet/common';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createPrismaClientTellingStatements } from '../src/adapters/prisma/client.js';
import { createPrismaLabelRepository } from '../src/adapters/prisma/registry.js';
import { createPrismaScheduleRepository } from '../src/adapters/prisma/schedules.js';
import { buildHttpServer } from '../src/adapters/http/server.js';
import { DATA_KEY_CACHE_MS } from '../src/domain/messaging/data-keys.js';
import { createReadSchedule } from '../src/domain/messaging/read-schedule.js';
import type { ShipCaller } from '../src/domain/shared/caller.js';
import { newKey } from '../src/testing/keys.js';
import { unwrap } from '../src/testing/result.js';
import { assertIndexedPlan } from './support/assert-indexed-plan.js';
import { FLEET_URL, SESSION_MODEL, secretOf } from './support/core-fixtures.js';
import { createInMemoryKeyVault } from './support/in-memory-key-vault.js';
import { createPostgresCore, type PostgresCore } from './support/postgres-core.js';
import { unsealedFleetsOnly } from './support/sealing.js';

const newId = createIdGenerator();
const keyVault = createInMemoryKeyVault();
const PAYLOAD = 'Check in at the café';
const FUTURE = '2090-09-30T12:01:00.000Z';
const schedulesPage = z.object({ items: z.array(z.record(z.string(), z.unknown())).length(1), nextCursor: z.null() });

let core: PostgresCore;
let server: FastifyInstance;
let address: string;
let argo: ShipCaller;

async function aFleet(): Promise<ShipCaller> {
  const { fleetId, operatorShipId } = unwrap(await core.useCases.createFleet({
    requestId: newKey(), name: 'schedule fleet', operatorEmail: `${newKey()}@example.com`,
  }));
  return { fleetId, shipId: operatorShipId, kind: 'operator', scopes: SCOPES };
}

async function aCrew(owner: ShipCaller, kind: CommissionedShipKind = 'agent') {
  const { shipId, secret } = unwrap(await core.useCases.commissionShip(owner, { name: newKey(), type: 'scheduling', kind, idempotencyKey: newKey() }));
  const { crewToken } = unwrap(await core.useCases.claimShip({ shipId, secret: secretOf(secret), location: { kind: 'SERVER' }, harness: 'codex' }));
  return { crewToken, crew: unwrap(await core.useCases.authenticate.byCrewToken(crewToken)) };
}

async function aSchedule(ship: ShipCaller, options: { at?: string; payload?: string } = {}) {
  const { at = FUTURE, payload = PAYLOAD } = options;
  const idempotencyKey = newKey();
  const model = ship.kind === 'agent' ? SESSION_MODEL : undefined;
  const { scheduleId } = unwrap(await core.useCases.scheduleMessage(ship, {
    selector: { kind: 'ship', shipId: ship.shipId },
    payload, idempotencyKey, ...(model === undefined ? {} : { model }),
    timing: { kind: 'once', at: new Date(at) },
  }));
  return { scheduleId, idempotencyKey, payload, model: model ?? null };
}

async function post(name: string, { crewToken, payload }: { crewToken: string; payload: Record<string, unknown> }) {
  const response = await server.inject({ method: 'POST', url: `/api/v1/ship/${name}`, headers: { authorization: `Bearer ${crewToken}` }, payload });
  const body: unknown = response.json();
  return { status: response.statusCode, body };
}

const read = (crewToken: string, scheduleId: ScheduleId) => post('readSchedule', { crewToken, payload: { scheduleId } });

const stored = (fleetId: FleetId, id: ScheduleId) => core.prisma.schedule.findFirstOrThrow({ where: { fleetId, id } });

beforeAll(async () => {
  core = await createPostgresCore({ keyVault: keyVault.vault });
  argo = await aFleet();
  server = buildHttpServer({
    fleetUrl: FLEET_URL, useCases: core.useCases, clock: core.clock,
    checkDatabase: () => Promise.resolve(), latestMigration: () => Promise.resolve(null), consoleOrigin: FLEET_URL, logger: false,
  });
  address = await server.listen({ host: '127.0.0.1', port: 0 });
});

afterAll(async () => {
  await server.close();
  await core.close();
});

describe('ship.readSchedule on Postgres', () => {
  it('answers a schedule in every state with its listed fields, payload, key and model without changing it', async () => {
    const { crew, crewToken } = await aCrew(argo);
    const active = await aSchedule(crew);
    const paused = await aSchedule(crew);
    unwrap(await core.useCases.pauseSchedule(crew, paused));
    const cancelled = await aSchedule(crew);
    unwrap(await core.useCases.cancelSchedule(crew, cancelled));
    const sendTime = '2026-09-29T12:01:00.000Z';
    const ended = await aSchedule(crew, { at: sendTime });
    core.clock.set(sendTime);
    await core.useCases.sendDueSchedules();

    const rows = await core.prisma.schedule.findMany({ where: { fleetId: crew.fleetId, shipId: crew.shipId }, orderBy: { id: 'asc' } });
    const events = await core.prisma.event.count({ where: { fleetId: crew.fleetId } });
    for (const [state, schedule] of Object.entries({ active, paused, ended, cancelled })) {
      const listed = await post('schedules', { crewToken, payload: { states: [state] } });
      expect(listed.status).toBe(200);
      const [item] = schedulesPage.parse(listed.body).items;
      expect(item).toMatchObject({ scheduleId: schedule.scheduleId, state });
      expect(item).not.toHaveProperty('payload');

      const detail = await read(crewToken, schedule.scheduleId);

      expect(detail).toEqual({ status: 200, body: { ...item, ...schedule } });
    }
    expect(await core.prisma.schedule.findMany({ where: { fleetId: crew.fleetId, shipId: crew.shipId }, orderBy: { id: 'asc' } })).toEqual(rows);
    expect(await core.prisma.event.count({ where: { fleetId: crew.fleetId } })).toBe(events);
  });

  it('answers the same schedule over REST and MCP with a null model when none was stated', async () => {
    const { crew, crewToken } = await aCrew(argo, 'app');
    const schedule = await aSchedule(crew);
    const mcp = new Client({ name: 'schedule reader', version: '1.0.0' });
    await mcp.connect(new StreamableHTTPClientTransport(new URL(`${address}/mcp`)));
    try {
      const rest = await read(crewToken, schedule.scheduleId);
      const result = await mcp.callTool({ name: 'readSchedule', arguments: { crewToken, scheduleId: schedule.scheduleId } });

      expect(rest.status).toBe(200);
      expect(rest.body).toMatchObject(schedule);
      expect(result).toMatchObject({ structuredContent: rest.body });
    } finally {
      await mcp.close();
    }
  });

  it('refuses a crew without messages:send before reading its own schedule', async () => {
    const { crew, crewToken } = await aCrew(argo);
    const { scheduleId } = await aSchedule(crew);
    // The fleet does not revoke base scopes through its normal procedures.
    await core.prisma.ship.update({ where: { fleetId_id: { fleetId: crew.fleetId, id: crew.shipId } }, data: { scopes: ['fleet:read'] } });

    const answer = await read(crewToken, scheduleId);

    expect(answer).toEqual({ status: 403, body: { code: 'FORBIDDEN', message: 'This call needs the messages:send scope' } });
  });

  it.each(['another ship', 'another fleet', 'an unknown id'])('refuses %s as SCHEDULE_NOT_FOUND', async (foreign) => {
    const { crewToken } = await aCrew(argo);
    const owner = foreign === 'another fleet' ? await aFleet() : argo;
    const scheduleId = foreign === 'an unknown id' ? newId('schedule') : (await aSchedule((await aCrew(owner)).crew)).scheduleId;

    const answer = await read(crewToken, scheduleId);

    expect(answer).toEqual({ status: 404, body: { code: 'SCHEDULE_NOT_FOUND', message: `Schedule ${scheduleId} does not exist` } });
  });

  it('accepts scheduleId as the only input field', async () => {
    const { crew, crewToken } = await aCrew(argo);
    const { scheduleId } = await aSchedule(crew);

    const answer = await post('readSchedule', { crewToken, payload: { scheduleId, shipId: crew.shipId } });

    expect(answer).toMatchObject({ status: 400, body: { code: 'BAD_REQUEST' } });
  });

  it('unseals one 256 KB payload, refuses its unavailable key and answers it again when the key returns', async () => {
    const owner = await aFleet();
    const { crew, crewToken } = await aCrew(owner);
    const legacy = await aSchedule(crew);
    const companyKey = await keyVault.aCompanyKey();
    await keyVault.bindToFleet(companyKey, owner.fleetId);
    unwrap(await core.useCases.turnOnSealing(owner, { companyKey }));
    const schedule = await aSchedule(crew, { payload: 'ø'.repeat(131_072) });
    const row = await stored(crew.fleetId, schedule.scheduleId);
    const keyChanges = () => core.prisma.event.findMany({
      where: { fleetId: crew.fleetId, type: { in: ['FleetKeyUnavailable', 'FleetKeyAvailable'] } },
      orderBy: { id: 'asc' }, select: { type: true },
    });
    expect(row).toMatchObject({ payload: null, sealedPayloadBytes: 262_144 });
    const available = await read(crewToken, schedule.scheduleId);
    expect(available.status).toBe(200);
    expect(available.body).toMatchObject({ scheduleId: schedule.scheduleId, model: schedule.model, idempotencyKey: schedule.idempotencyKey });
    expect(z.object({ payload: z.string() }).parse(available.body).payload === schedule.payload).toBe(true);

    await keyVault.disable(companyKey);
    core.clock.advance(DATA_KEY_CACHE_MS + 1);
    const unavailable = await read(crewToken, schedule.scheduleId);
    const unavailableAgain = await read(crewToken, schedule.scheduleId);
    const plain = await read(crewToken, legacy.scheduleId);

    expect(unavailable).toMatchObject({ status: 503, body: { code: 'KEY_UNAVAILABLE' } });
    expect(unavailableAgain).toEqual(unavailable);
    expect(plain.status).toBe(200);
    expect(plain.body).toMatchObject(legacy);
    expect(await keyChanges()).toEqual([{ type: 'FleetKeyUnavailable' }]);

    await keyVault.enable(companyKey);
    expect(await read(crewToken, schedule.scheduleId)).toEqual(available);
    expect(await keyChanges()).toEqual([{ type: 'FleetKeyUnavailable' }, { type: 'FleetKeyAvailable' }]);
    expect(await stored(crew.fleetId, schedule.scheduleId)).toEqual(row);
  });

  it('looks up one row on a schedule index, filtering by fleet, ship and schedule id', async () => {
    const { crew } = await aCrew(argo);
    const { fleetId, shipId } = crew;
    const { scheduleId } = await aSchedule(crew);
    const history = 1_000;
    await core.prisma.$executeRaw`
      INSERT INTO schedules (id, fleet_id, ship_id, selector_kind, selector_ship_id, payload, content_type, is_forced,
        timing_kind, once_at, on_refused, retry_window, on_missed, grace, idempotency_key, request_hash, state, created_at, cancelled_at)
      SELECT 'sch_' || lpad(i::text, 26, '0'), ${fleetId}, ${shipId}, 'ship', ${shipId}, 'Earlier payload', 'text/plain', false,
        'once', now(), 'skip', 'PT1H', 'each', 'PT5M', 'earlier-' || i, 'hash', 'cancelled', now(), now()
      FROM generate_series(1, ${history}::int) i`;
    await core.prisma.$executeRaw`ANALYZE schedules`;
    const statements: { query: string; params: string }[] = [];
    const telling = createPrismaClientTellingStatements(core.databaseUrl, (query, params) => statements.push({ query, params }));
    try {
      const readSchedule = createReadSchedule({
        uow: { run: (work) => work({ schedules: createPrismaScheduleRepository(telling), labels: createPrismaLabelRepository(telling) }) },
        sealing: unsealedFleetsOnly,
      });

      const found = unwrap(await readSchedule(crew, { scheduleId }));

      expect(found.schedule.id).toBe(scheduleId);
      expect(statements).toHaveLength(1);
      const [statement] = statements;
      if (statement === undefined) throw new Error('No schedule lookup ran');
      expect(statement.query.split(' WHERE ')[1]).toMatch(/"fleet_id".*"ship_id".*"id"/);
      const plan = await assertIndexedPlan(core.prisma, statement);
      expect(plan).toMatch(/"Index Name":\s*"schedules_(?:pkey|fleet_id_id_key|fleet_id_ship_id_id_idx)"/);
      expect(plan).toMatch(/"Plan Rows":\s*1\b/);
    } finally {
      await telling.$disconnect();
    }
  });
});

/** The authenticated direct-child read uses current ownership and a bounded indexed point read. */
import { createIdGenerator, idSchema, type ShipId } from '@aeolus-fleet/common';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createTRPCClient, httpBatchLink } from '@trpc/client';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createPrismaClient, createPrismaClientTellingStatements, type PrismaClient } from '../src/adapters/prisma/client.js';
import { createPrismaShipRepository } from '../src/adapters/prisma/registry.js';
import { createApp } from '../src/app.js';
import { createIsDirectChild } from '../src/domain/registry/is-direct-child.js';
import type { ShipCaller } from '../src/domain/shared/caller.js';
import type { AppRouter } from '../src/index.js';
import { createMigratedDatabase } from '../src/testing/database.js';
import { newKey } from '../src/testing/keys.js';
import { unwrap } from '../src/testing/result.js';
import { createUseCases } from '../src/wiring.js';
import { assertIndexedPlan } from './support/assert-indexed-plan.js';
import { FLEET_URL, operatorCaller, secretOf } from './support/core-fixtures.js';
import { withOperatorLogin } from './support/operator-login.js';

const ids = createIdGenerator();
const SHIPS = 3_000;
let databaseUrl: string;
let prisma: PrismaClient;
let server: FastifyInstance;
let address: string;
let argo: ShipCaller;
let owner: ShipCaller;
let childId: ShipId;
let grandchildId: ShipId;
let unrelatedId: ShipId;
let foreignId: ShipId;
let crewToken: string;

beforeAll(async () => {
  databaseUrl = await createMigratedDatabase();
  prisma = createPrismaClient(databaseUrl);
  const useCases = createUseCases({ prisma });
  argo = operatorCaller(unwrap(await withOperatorLogin(prisma, useCases.initialiseFleet({ name: 'direct child fleet' }))));
  const commission = async (name: string) => unwrap(await useCases.commissionShip(argo, { name, type: 'agent', idempotencyKey: newKey() }));
  const parent = await commission('parent');
  owner = { fleetId: argo.fleetId, shipId: parent.shipId, kind: 'agent', scopes: [] };
  ({ shipId: childId } = await commission('child'));
  ({ shipId: grandchildId } = await commission('grandchild'));
  ({ shipId: unrelatedId } = await commission('unrelated'));
  unwrap(await useCases.setOwner(argo, { shipId: childId, ownerShipId: owner.shipId }));
  unwrap(await useCases.setOwner(argo, { shipId: grandchildId, ownerShipId: childId }));
  await prisma.ship.update({ where: { id: owner.shipId }, data: { scopes: [] } });
  const foreignFleet = ids('fleet');
  foreignId = ids('ship');
  await prisma.fleet.create({ data: { id: foreignFleet, name: 'foreign fleet', createdAt: new Date() } });
  await prisma.ship.create({ data: { id: foreignId, fleetId: foreignFleet, name: 'foreign', type: 'agent', kind: 'agent', scopes: [], createdAt: new Date() } });
  await prisma.$executeRaw`
    INSERT INTO ships (id, fleet_id, name, type, created_at, kind, scopes)
    SELECT 'shp_' || lpad(i::text, 26, '0'), ${argo.fleetId}, 'ship-' || i, 'agent', now(), 'agent', '{}'
    FROM generate_series(1, ${SHIPS}::int) i`;
  await prisma.$executeRaw`ANALYZE`;
  // Seed and analyze before app construction starts background database maintenance.
  server = createApp({ databaseUrl, publicUrl: FLEET_URL, logger: false });
  address = await server.listen({ host: '127.0.0.1', port: 0 });
  const registered = await server.inject({ method: 'POST', url: '/api/v1/ship/register', payload: { shipId: owner.shipId, secret: secretOf(parent.secret), location: { kind: 'SERVER' } } });
  expect(registered.statusCode).toBe(200);
  crewToken = z.object({ crewToken: z.string() }).parse(registered.json()).crewToken;
});

afterAll(async () => {
  await server.close();
  await prisma.$disconnect();
});

async function rest(input: unknown, token = crewToken) {
  return server.inject({ method: 'POST', url: '/api/v1/ship/isDirectChild', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, payload: JSON.stringify(input) });
}

describe('direct-child contract with current Postgres ownership', () => {
  it('answers equally through tRPC, REST and MCP without extra scope', async () => {
    const trpc = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: `${address}/trpc`, headers: { authorization: `Bearer ${crewToken}` } })] });
    const mcp = new Client({ name: 'direct-child-test', version: '1.0.0' });
    await mcp.connect(new StreamableHTTPClientTransport(new URL(`${address}/mcp`)));
    try {
      for (const shipId of [childId, grandchildId, unrelatedId, owner.shipId, foreignId, ids('ship')]) {
        const expected = { isDirectChild: shipId === childId };
        const response = await rest({ shipId });
        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual(expected);
        await expect(trpc.ship.isDirectChild.query({ shipId })).resolves.toEqual(expected);
        expect((await mcp.callTool({ name: 'isDirectChild', arguments: { shipId, crewToken } })).structuredContent).toEqual(expected);
      }
    } finally {
      await mcp.close();
    }
  });

  it('rejects invalid input and unauthenticated callers', async () => {
    for (const input of [{}, { shipId: 'invalid' }, { shipId: childId, owner: owner.shipId }, { shipId: childId, fleetId: owner.fleetId }]) {
      expect((await rest(input)).statusCode).toBe(400);
    }
    expect((await rest({ shipId: childId }, 'invalid')).statusCode).toBe(401);
  });

  it('reads an indexed point query for hits and misses at fleet scale', async () => {
    const statements: { query: string; params: string }[] = [];
    const client = createPrismaClientTellingStatements(databaseUrl, (query, params) => statements.push({ query, params }));
    try {
      const check = createIsDirectChild({ ships: createPrismaShipRepository(client) });
      for (const shipId of [childId, idSchema('ship').parse('shp_00000000000000000000000001'), ids('ship'), foreignId]) {
        await check(owner, { shipId });
      }
      const reads = statements.filter(({ query }) => /^\s*SELECT/i.test(query));
      expect(reads).toHaveLength(4);
      for (const statement of reads) {
        const plan = await assertIndexedPlan(prisma, statement);
        expect(plan).toMatch(/Index/);
        expect(plan).toMatch(/"Relation Name": "ships"/);
        expect(plan).not.toMatch(/Seq Scan/);
      }
    } finally {
      await client.$disconnect();
    }
  });

  it('observes reassignment and retirement using the original crew token', async () => {
    const useCases = createUseCases({ prisma });
    expect((await rest({ shipId: childId })).json()).toEqual({ isDirectChild: true });

    unwrap(await useCases.setOwner(argo, { shipId: childId, ownerShipId: unrelatedId }));
    expect((await rest({ shipId: childId })).json()).toEqual({ isDirectChild: false });
    unwrap(await useCases.setOwner(argo, { shipId: childId, ownerShipId: owner.shipId }));
    expect((await rest({ shipId: childId })).json()).toEqual({ isDirectChild: true });
    unwrap(await useCases.retireShip(argo, { shipId: childId }));
    expect((await rest({ shipId: childId })).json()).toEqual({ isDirectChild: false });
  });
});

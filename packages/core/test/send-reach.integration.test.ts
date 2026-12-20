/** Current subscriber send reach through the fleet API and Postgres. */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createPrismaClient, type PrismaClient } from '../src/adapters/prisma/client.js';
import { createApp } from '../src/app.js';
import { createMigratedDatabase } from '../src/testing/database.js';
import { newKey } from '../src/testing/keys.js';
import { unwrap } from '../src/testing/result.js';
import { createUseCases } from '../src/wiring.js';
import { FLEET_URL, operatorCaller, secretOf } from './support/core-fixtures.js';
import { withOperatorLogin } from './support/operator-login.js';

let prisma: PrismaClient;
let server: FastifyInstance;

beforeAll(async () => {
  const databaseUrl = await createMigratedDatabase();
  prisma = createPrismaClient(databaseUrl);
  server = createApp({ databaseUrl, publicUrl: FLEET_URL, logger: false });
});

afterAll(async () => {
  await server.close();
  await prisma.$disconnect();
});

describe('fleet.sendReach', () => {
  it('lets a gateway check current send reach for an uncrewed subscriber', async () => {
    const useCases = createUseCases({ prisma });
    const fleet = unwrap(await withOperatorLogin(prisma, useCases.initialiseFleet({ name: 'calendar fleet' })));
    const caller = operatorCaller(fleet);
    const gateway = unwrap(await useCases.commissionShip(caller, {
      name: 'calendar-gateway', type: 'gateway', kind: 'app',
      scopes: ['fleet:read', 'fleet:on-behalf'], idempotencyKey: newKey(),
    }));
    const subscriber = unwrap(await useCases.commissionShip(caller, {
      name: 'calendar-subscriber', type: 'agent', idempotencyKey: newKey(),
    }));
    const party = unwrap(await useCases.commissionShip(caller, {
      name: 'calendar-party', type: 'calendar', kind: 'app', idempotencyKey: newKey(),
    }));
    const registered = await server.inject({ method: 'POST', url: '/api/v1/ship/register', payload: {
      shipId: gateway.shipId, secret: secretOf(gateway.secret), location: { kind: 'SERVER' },
    } });
    expect(registered.statusCode).toBe(200);
    const gatewayToken = z.object({ crewToken: z.string() }).parse(registered.json()).crewToken;

    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/fleet/sendReach',
      headers: { authorization: `Bearer ${gatewayToken}`, 'content-type': 'application/json' },
      payload: { senderShipId: subscriber.shipId, recipientShipId: party.shipId },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ isReachable: true });
  });
});

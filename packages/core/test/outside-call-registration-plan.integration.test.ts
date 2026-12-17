import { createIdGenerator } from '@aeolus-fleet/common';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { createPrismaClient, type PrismaClient } from '../src/adapters/prisma/client.js';
import { outsideCallDelegationStatement } from '../src/adapters/prisma/outside-call-delegations.js';
import { outsideCallByIdStatement } from '../src/adapters/prisma/outside-calls.js';
import { createPrismaUnitOfWork } from '../src/adapters/prisma/unit-of-work.js';
import { createRegisterOutsideCall } from '../src/domain/messaging/register-outside-call.js';
import { createMigratedDatabase } from '../src/testing/database.js';
import { assertIndexedPlan } from './support/assert-indexed-plan.js';

let prisma: PrismaClient;
const ids = createIdGenerator();
const fleetId = ids('fleet');
const proxyShipId = ids('ship');
const callId = 'c5276ef6-23ad-472e-9fd5-d43ccda40e18';

beforeAll(async () => {
  prisma = createPrismaClient(await createMigratedDatabase());
});

afterAll(async () => {
  await prisma.$disconnect();
});

it('looks up a registered outside call by fleet, proxy and call ID through the primary key', async () => {
  const plan = await assertIndexedPlan(prisma, outsideCallByIdStatement(fleetId, { proxyShipId, callId }));

  const register = createRegisterOutsideCall({
    uow: createPrismaUnitOfWork(prisma), ids, clock: { now: () => new Date() },
  });
  const result = await register({ fleetId, shipId: proxyShipId, kind: 'app', scopes: [], leaseId: ids('lease') }, {
    callId, deliveryId: ids('delivery'), callingShipId: ids('ship'),
  });

  expect(plan).toContain('outside_calls_pkey');
  expect(result).toMatchObject({ isOk: false, error: { kind: 'DELIVERY_NOT_FOUND' } });
});

it('looks up delegation through the fleet, proxy, call, agent and grantor primary key', async () => {
  const agentShipId = ids('ship');
  const plan = await assertIndexedPlan(prisma, outsideCallDelegationStatement(fleetId, { proxyShipId, callId, agentShipId, grantorShipId: ids('ship') }));
  expect(plan).toContain('outside_call_delegations_pkey');
});

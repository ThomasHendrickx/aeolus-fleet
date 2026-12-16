import { createIdGenerator } from '@aeolus-fleet/common';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { createPrismaClient, type PrismaClient } from '../src/adapters/prisma/client.js';
import { outsideCallByIdStatement } from '../src/adapters/prisma/outside-calls.js';
import { createPrismaUnitOfWork } from '../src/adapters/prisma/unit-of-work.js';
import { ok } from '../src/domain/shared/result.js';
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

  const lookup = await createPrismaUnitOfWork(prisma).run(async (tx) =>
    ok(await tx.outsideCalls.findForUpdate(fleetId, { proxyShipId, callId })));

  expect(plan).toContain('outside_calls_pkey');
  expect(lookup).toEqual(ok(undefined));
});

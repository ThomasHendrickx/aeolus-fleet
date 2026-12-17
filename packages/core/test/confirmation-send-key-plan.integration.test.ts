import { createIdGenerator } from '@aeolus-fleet/common';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { createPrismaClient, type PrismaClient } from '../src/adapters/prisma/client.js';
import { confirmationSendKeyStatement } from '../src/adapters/prisma/confirmation-send-keys.js';
import { createPrismaUnitOfWork } from '../src/adapters/prisma/unit-of-work.js';
import { createResolveConfirmationSend } from '../src/domain/messaging/resolve-confirmation-send.js';
import { createMigratedDatabase } from '../src/testing/database.js';
import { unwrap } from '../src/testing/result.js';
import { createUseCases } from '../src/wiring.js';
import { operatorCaller } from './support/core-fixtures.js';
import { assertIndexedPlan } from './support/assert-indexed-plan.js';
import { withOperatorLogin } from './support/operator-login.js';

const ids = createIdGenerator();
let databaseUrl: string;
let prisma: PrismaClient;

beforeAll(async () => {
  databaseUrl = await createMigratedDatabase();
  prisma = createPrismaClient(databaseUrl);
});

afterAll(async () => {
  await prisma.$disconnect();
});

it('serializes two resolutions of an unused key and recovers the seal after reconnecting', async () => {
  const caller = operatorCaller(unwrap(await withOperatorLogin(prisma, createUseCases({ prisma }).initialiseFleet({ name: 'home fleet' }))));
  const { fleetId, shipId } = caller;
  const idempotencyKey = 'outside-call-hop-one';
  const createResolver = (client: PrismaClient) => createResolveConfirmationSend({
    uow: createPrismaUnitOfWork(client), clock: { now: () => new Date() }, ids,
  });

  const resolve = createResolver(prisma);
  const receipts = await Promise.all([resolve(caller, { idempotencyKey }), resolve(caller, { idempotencyKey })]);

  expect(receipts.map(unwrap)).toEqual([{ state: 'sealed' }, { state: 'sealed' }]);
  expect(await prisma.event.count({ where: { fleetId, type: 'ConfirmationSendKeySealed' } })).toBe(1);

  const plan = await assertIndexedPlan(prisma, confirmationSendKeyStatement({ fleetId, senderShipId: shipId, idempotencyKey }));
  expect(plan).toContain('confirmation_send_keys_pkey');

  const reconnected = createPrismaClient(databaseUrl);
  try {
    expect(unwrap(await createResolver(reconnected)(caller, { idempotencyKey }))).toEqual({ state: 'sealed' });
    expect(await reconnected.event.count({ where: { fleetId, type: 'ConfirmationSendKeySealed' } })).toBe(1);
  } finally {
    await reconnected.$disconnect();
  }
});

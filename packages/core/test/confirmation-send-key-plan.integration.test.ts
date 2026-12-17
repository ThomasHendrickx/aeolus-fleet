import { createIdGenerator } from '@aeolus-fleet/common';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { createPrismaClient, type PrismaClient } from '../src/adapters/prisma/client.js';
import { confirmationQuestionExistsStatement, confirmationQuestionStatement, confirmationSendKeyStatement } from '../src/adapters/prisma/confirmation-send-keys.js';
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

  await prisma.$executeRaw`
    INSERT INTO confirmation_send_keys (fleet_id, sender_ship_id, idempotency_key)
    SELECT ${fleetId}, ${shipId}, 'earlier-seal-' || n FROM generate_series(1, 3000) AS n
  `;
  await prisma.$executeRaw`
    INSERT INTO confirmation_send_keys (fleet_id, sender_ship_id, idempotency_key, message_id, question_id, request_hash)
    SELECT ${fleetId}, ${shipId}, 'earlier-question-' || n, 'msg_' || lpad(n::text, 26, '0'),
      'c5276ef6-23ad-472e-9fd5-d43ccda40e18'::uuid, 'request'
    FROM generate_series(1, 3000) AS n
  `;
  await prisma.$executeRaw`ANALYZE confirmation_send_keys`;
  const plan = await assertIndexedPlan(prisma, confirmationSendKeyStatement({ fleetId, senderShipId: shipId, idempotencyKey }));
  expect(plan).toContain('confirmation_send_keys_pkey');
  const questionPlan = await assertIndexedPlan(prisma, confirmationQuestionStatement(fleetId, {
    senderShipId: shipId, messageId: ids('message'), questionId: 'c5276ef6-23ad-472e-9fd5-d43ccda40e18',
  }));
  expect(questionPlan).toContain('confirmation_send_keys_sender_message_key');
  expect(questionPlan).toContain('LockRows');
  const correlationPlan = await assertIndexedPlan(prisma, confirmationQuestionExistsStatement(fleetId, 'c5276ef6-23ad-472e-9fd5-d43ccda40e19'));
  expect(correlationPlan).toContain('confirmation_send_keys_question_idx');

  const reconnected = createPrismaClient(databaseUrl);
  try {
    expect(unwrap(await createResolver(reconnected)(caller, { idempotencyKey }))).toEqual({ state: 'sealed' });
    expect(await reconnected.event.count({ where: { fleetId, type: 'ConfirmationSendKeySealed' } })).toBe(1);
  } finally {
    await reconnected.$disconnect();
  }
});

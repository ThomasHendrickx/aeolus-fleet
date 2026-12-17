import { CONFIRMATION_RELAY_REPLY_CONTENT_TYPE, OUTSIDE_CONFIRMATION_CONTENT_TYPE, OUTSIDE_CONFIRMATION_WITHDRAWAL_CONTENT_TYPE, createIdGenerator } from '@aeolus-fleet/common';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { aesGcmPayloadSealer } from '../src/adapters/crypto/payload-sealer.js';
import { sha256Hasher } from '../src/adapters/crypto/secrets.js';
import { createPrismaClientTellingStatements, type PrismaClient } from '../src/adapters/prisma/client.js';
import { createPrismaUnitOfWork } from '../src/adapters/prisma/unit-of-work.js';
import { checkedSend, sendWithin, type MessageToSend } from '../src/domain/messaging/send-message.js';
import { createMigratedDatabase } from '../src/testing/database.js';
import { unwrap } from '../src/testing/result.js';
import { createUseCases, systemClock } from '../src/wiring.js';
import { assertIndexedPlan } from './support/assert-indexed-plan.js';
import { operatorCaller } from './support/core-fixtures.js';
import { withOperatorLogin } from './support/operator-login.js';

const ids = createIdGenerator();
const statements: { query: string; params: string }[] = [];
let prisma: PrismaClient;

beforeAll(async () => {
  prisma = createPrismaClientTellingStatements(await createMigratedDatabase(), (query, params) => {
    statements.push({ query, params });
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

it('refuses a relay reply before the indexed ordinary send key lookup', async () => {
  const useCases = createUseCases({ prisma });
  const caller = operatorCaller(unwrap(await withOperatorLogin(prisma, useCases.initialiseFleet({ name: 'home fleet' }))));
  const { shipId } = unwrap(await useCases.commissionShip(caller, { name: 'scout', type: 'reviewer', idempotencyKey: 'commission scout' }));
  const uow = createPrismaUnitOfWork(prisma);
  const send = (input: MessageToSend) => uow.run((tx) => sendWithin({
    tx, clock: systemClock, ids, hasher: sha256Hasher, held: { sealer: aesGcmPayloadSealer, keys: new Map() },
  }, { caller, request: unwrap(checkedSend(input, sha256Hasher)) }));
  const plain: MessageToSend = { selector: { kind: 'ship', shipId }, idempotencyKey: 'ordinary send', payload: 'Hello' };
  const lookup = (statement: { query: string }) =>
    /FROM "public"\."messages".*WHERE .*"idempotency_key"/s.test(statement.query);

  statements.length = 0;
  const original = unwrap(await send(plain));
  const ordinaryLookup = statements.find(lookup);
  expect(ordinaryLookup).toBeDefined();
  if (ordinaryLookup === undefined) {
    throw new Error('Normal send did not look up its key');
  }
  await assertIndexedPlan(prisma, ordinaryLookup);

  statements.length = 0;
  const relay = await send({
    ...plain, idempotencyKey: 'relay reply', inReplyTo: original.messageId,
    contentType: CONFIRMATION_RELAY_REPLY_CONTENT_TYPE,
    payload: '{"questionId":"c5276ef6-23ad-472e-9fd5-d43ccda40e18"}',
  });

  expect(relay).toMatchObject({ isOk: false, error: { kind: 'MESSAGE_NOT_FOUND' } });
  expect(statements.some(lookup)).toBe(false);
  const relayTargetLookup = statements.find(({ query }) =>
    /FROM "public"\."messages".*WHERE .*"fleet_id".*"id"/s.test(query));
  if (relayTargetLookup === undefined) {
    throw new Error('Relay reply did not look up its target');
  }
  await assertIndexedPlan(prisma, relayTargetLookup);

  statements.length = 0;
  const ordinaryNote = await send({
    ...plain, idempotencyKey: 'ordinary note-only answer', inReplyTo: original.messageId,
    contentType: 'application/vnd.aeolus.answer+json',
    payload: '{"questionId":"c5276ef6-23ad-472e-9fd5-d43ccda40e18","note":"More context"}',
  });
  expect(ordinaryNote.isOk).toBe(true);
  const replyTargetLookup = statements.find(({ query }) =>
    /FROM "public"\."messages".*WHERE .*"fleet_id".*"id"/s.test(query));
  if (replyTargetLookup === undefined) {
    throw new Error('Answer did not look up its reply target');
  }
  await assertIndexedPlan(prisma, replyTargetLookup);
  statements.length = 0;

  const forgedConfirmation = await send({ ...plain, contentType: OUTSIDE_CONFIRMATION_CONTENT_TYPE });
  expect(forgedConfirmation).toMatchObject({ isOk: false, error: { kind: 'RESERVED_CONTENT_TYPE' } });
  const forgedWithdrawal = await send({ ...plain, contentType: OUTSIDE_CONFIRMATION_WITHDRAWAL_CONTENT_TYPE });
  expect(forgedWithdrawal).toMatchObject({ isOk: false, error: { kind: 'RESERVED_CONTENT_TYPE' } });
  expect(statements.some(({ query }) => /\bnetwork_settings\b/.test(query))).toBe(false);
  expect(statements.some(lookup)).toBe(false);
});

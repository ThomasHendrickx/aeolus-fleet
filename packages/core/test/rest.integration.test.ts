import type { FleetScope, ShipId } from '@aeolus-fleet/common';
import { createIdGenerator, idSchema, meetingsOutputSchema, fleetLimitsOutputSchema, reportLogOutputSchema, requestMicOutputSchema, shipStatusSchema } from '@aeolus-fleet/common';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { aesGcmPayloadSealer } from '../src/adapters/crypto/payload-sealer.js';
import { sha256Hasher } from '../src/adapters/crypto/secrets.js';
import { acceptedConfirmationAnswerStatement } from '../src/adapters/prisma/confirmation-send-keys.js';
import { createResendDelivery } from '../src/domain/messaging/resend-delivery.js';
import { assertIndexedPlan } from './support/assert-indexed-plan.js';
import { createPrismaClient, type PrismaClient } from '../src/adapters/prisma/client.js';
import { createPrismaUnitOfWork } from '../src/adapters/prisma/unit-of-work.js';
import { createChangeOutsideCallDelegation } from '../src/domain/messaging/change-outside-call-delegation.js';
import { createRegisterOutsideCall } from '../src/domain/messaging/register-outside-call.js';
import { SHIP_CALLS } from '../src/adapters/trpc/ship-contract.js';
import { createApp } from '../src/app.js';
import type { ShipCaller } from '../src/domain/shared/caller.js';
import { ok as domainOk } from '../src/domain/shared/result.js';
import { createUseCases } from '../src/wiring.js';
import { applyNetworkRules, everyShipMay, FLEET_URL, operatorCaller, secretOf } from './support/core-fixtures.js';
import { createMigratedDatabase } from '../src/testing/database.js';
import { unwrap } from '../src/testing/result.js';
import { newKey } from '../src/testing/keys.js';
import { aCrewSettings } from './support/crew-fixtures.js';
import { wholeShips } from './support/ships.js';
import { withOperatorLogin } from './support/operator-login.js';

// The ship contract as REST under /api/v1, from plain HTTP requests (as curl
// makes them) to Postgres and back: register with the ship's id and secret,
// then every call with the crew token as a bearer.

const newId = createIdGenerator();


let databaseUrl: string;
let database: PrismaClient;
let argo: ShipCaller;
let server: FastifyInstance;
let address: string;
let shipCount = 0;
let keyCount = 0;

beforeAll(async () => {
  databaseUrl = await createMigratedDatabase();
  database = createPrismaClient(databaseUrl);
  argo = operatorCaller(
    unwrap(await withOperatorLogin(database, createUseCases({ prisma: database }).initialiseFleet({ name: 'home fleet' }))),
  );
  server = createApp({ databaseUrl, publicUrl: FLEET_URL, logger: false });
  address = await server.listen({ host: '127.0.0.1', port: 0 });
});

afterAll(async () => {
  await server.close();
  await database.$disconnect();
});

/** A new agent ship, commissioned by argo: its id, name and the secret its starting prompt holds. */
async function commissioned(): Promise<{ shipId: ShipId; name: string; secret: string }> {
  shipCount += 1;
  const name = `rest-ship-${shipCount}`;
  const { shipId, secret } = unwrap(
    await createUseCases({ prisma: database }).commissionShip(argo, { idempotencyKey: newKey(), name, type: 'reviewer' }),
  );
  return { shipId, name, secret: secretOf(secret) };
}

/** A new ship commissioned by argo with fleet scopes, claimed with its secret: its name and crew token. */
async function crewedWithFleetScopes(fleetScopes: FleetScope[]): Promise<{ name: string; shipId: ShipId; crewToken: string }> {
  shipCount += 1;
  const name = `rest-manager-${shipCount}`;
  const { shipId, secret } = unwrap(
    await createUseCases({ prisma: database }).commissionShip(argo, { idempotencyKey: newKey(), name, type: 'squadron', scopes: fleetScopes }),
  );
  return { name, shipId, crewToken: await register({ shipId, secret: secretOf(secret) }) };
}

/** A new idempotency key: every message gets its own. */
function freshKey(): string {
  keyCount += 1;
  return `key-${keyCount}`;
}

/** A request as curl makes it: a JSON body when there is one, the crew token as a bearer when there is one. */
async function request(
  call: string,
  options: { crewToken?: string; body?: unknown; method?: 'GET' | 'POST' } = {},
): Promise<{ status: number; body: unknown }> {
  const { crewToken, body, method = 'POST' } = options;
  const headers: Record<string, string> = {};
  if (crewToken !== undefined) {
    headers.authorization = `Bearer ${crewToken}`;
  }
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  // A fleet action is named with its route (fleet/list); a ship call by its name alone.
  const response = await fetch(`${address}/api/v1/${call.startsWith('fleet/') ? call : `ship/${call}`}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

/** The answer of a call that must succeed, parsed. */
async function ok<T>(answer: Promise<{ status: number; body: unknown }>, schema: z.ZodType<T>): Promise<T> {
  const { status, body } = await answer;
  expect(status, JSON.stringify(body)).toBe(200);
  return schema.parse(body);
}

async function register(ship: { shipId: ShipId; secret: string }): Promise<string> {
  const { crewToken } = await ok(
    request('register', { body: { shipId: ship.shipId, secret: ship.secret, location: { kind: 'SERVER' }, harness: 'claude-code' } }),
    z.object({ crewToken: z.string() }),
  );
  return crewToken;
}

const deliveriesSchema = z.object({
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
});

/** Register and send a confirmation with its original caller and proxy crewing their ships. */
async function anOpenOutsideConfirmation(askingShip?: Awaited<ReturnType<typeof commissioned>>, callerModel = askingShip === undefined ? 'claude-code' : undefined) {
  const caller = askingShip ?? await commissioned();
  const proxy = await commissioned();
  const callerToken = await register(caller);
  const proxyToken = await register(proxy);
  await ok(request('send', { crewToken: callerToken, body: {
    selector: { kind: 'ship', name: proxy.name }, payload: 'Invoke outside tool', ...(callerModel && { model: callerModel }), idempotencyKey: freshKey(),
  } }), z.object({ messageId: z.string() }));
  const origin = await ok(request('receive', { crewToken: proxyToken }), deliveriesSchema);
  const callId = 'c5276ef6-23ad-472e-9fd5-d43ccda40e31';
  await ok(request('registerOutsideCall', { crewToken: proxyToken, body: {
    callId, deliveryId: origin.deliveries[0]?.deliveryId, callingShipId: caller.shipId,
  } }), z.object({ callId: z.uuid() }));
  const questionId = 'c5276ef6-23ad-472e-9fd5-d43ccda40e32';
  const idempotencyKey = freshKey();
  const deadline = new Date(Date.now() + 60_000);
  const confirmation = await ok(request('sendOutsideConfirmation', { crewToken: proxyToken, body: {
    callId, idempotencyKey, model: 'claude-code', deadline: deadline.toISOString(),
    question: { id: questionId, title: 'Continue?', context: '', options: [{ key: 1, label: 'Yes' }, { key: 4, label: 'Proceed with conditions' }] },
  } }), z.object({ messageId: idSchema('message') }));
  const body = { messageId: confirmation.messageId, questionId, model: 'claude-code' };
  return { caller, callerToken, proxyToken, confirmation, questionId, idempotencyKey, body, callId, deadline };
}

describe('the ship calls at /api/v1', () => {
  it('register a session that states no harness, and its lease keeps none: unknown, never a default (aeolus-fleet#1408)', async () => {
    const { shipId, secret } = await commissioned();

    await ok(request('register', { body: { shipId, secret, location: { kind: 'DEVICE' } } }), z.object({ crewToken: z.string() }));

    await expect(database.lease.findMany({ where: { shipId, endedAt: null }, select: { harness: true } })).resolves.toEqual([{ harness: null }]);
  });

  it('registers an original delivery once across concurrent requests from its recipient', async () => {
    const sender = await commissioned();
    const recipient = await commissioned();
    const senderToken = await register(sender);
    const recipientToken = await register(recipient);
    await ok(request('send', { crewToken: senderToken, body: {
      selector: { kind: 'ship', name: recipient.name }, payload: 'Invoke the outside call', model: 'claude-code', idempotencyKey: freshKey(),
    } }), z.object({ messageId: z.string() }));
    const received = await ok(request('pushReceive', { crewToken: recipientToken }), deliveriesSchema);
    const delivery = received.deliveries[0];
    const originalDeliveryId = idSchema('delivery').parse(delivery?.deliveryId);
    const callId = 'c5276ef6-23ad-472e-9fd5-d43ccda40e18';
    const body = { callId, deliveryId: originalDeliveryId, callingShipId: sender.shipId };

    const wrongRecipient = await request('registerOutsideCall', { crewToken: senderToken, body });
    const wrongSender = await request('registerOutsideCall', {
      crewToken: recipientToken, body: { ...body, callingShipId: recipient.shipId },
    });
    const results = await Promise.all([
      request('registerOutsideCall', { crewToken: recipientToken, body }),
      request('registerOutsideCall', { crewToken: recipientToken, body }),
    ]);

    expect(wrongRecipient.status).toBe(404);
    expect(wrongSender.status).toBe(404);
    expect(results).toEqual([{ status: 200, body: { callId } }, { status: 200, body: { callId } }]);
    expect(await database.outsideCall.count({ where: { fleetId: argo.fleetId, callId } })).toBe(1);
    expect(await database.event.count({ where: { fleetId: argo.fleetId, type: 'OutsideCallRegistered', deliveryId: originalDeliveryId } })).toBe(1);

    const restartedDatabase = createPrismaClient(databaseUrl);
    try {
      const persisted = await restartedDatabase.outsideCall.findUnique({
        where: { fleetId_proxyShipId_callId: { fleetId: argo.fleetId, proxyShipId: recipient.shipId, callId } },
      });
      expect(persisted).toMatchObject(body);
    } finally {
      await restartedDatabase.$disconnect();
    }

    const rolledBackCallId = 'c5276ef6-23ad-472e-9fd5-d43ccda40e19';
    const uow = createPrismaUnitOfWork(database);
    const interruptedRegistration = createRegisterOutsideCall({
      ids: newId,
      clock: { now: () => new Date() },
      uow: {
        run: (work) => uow.run(async (tx) => {
          await work(tx);
          throw new Error('registration interrupted before commit');
        }),
      },
    });
    await expect(interruptedRegistration({
      fleetId: argo.fleetId, shipId: recipient.shipId, kind: 'app', scopes: [], leaseId: newId('lease'),
    }, { ...body, callId: rolledBackCallId })).rejects.toThrow('registration interrupted before commit');
    expect(await database.outsideCall.count({ where: { fleetId: argo.fleetId, callId: rolledBackCallId } })).toBe(0);
    expect(await database.event.count({ where: { fleetId: argo.fleetId, type: 'OutsideCallRegistered', deliveryId: originalDeliveryId } })).toBe(1);

    await ok(request('turn', { crewToken: recipientToken, body: { turn: 'busy', at: new Date().toISOString() } }), z.strictObject({}));
    await ok(request('handed', { crewToken: recipientToken, body: { deliveryId: originalDeliveryId, handOverNumber: 1 } }), z.object({ state: z.string() }));
    await ok(request('ack', { crewToken: recipientToken, body: { deliveryId: originalDeliveryId } }), z.strictObject({}));
    await ok(request('handled', { crewToken: recipientToken, body: { deliveryId: originalDeliveryId } }), z.strictObject({}));

    const handledOrigin = await request('registerOutsideCall', {
      crewToken: recipientToken, body: { ...body, callId: rolledBackCallId },
    });

    expect(handledOrigin).toMatchObject({ status: 404, body: { code: 'DELIVERY_NOT_FOUND' } });
    expect(await database.outsideCall.count({ where: { fleetId: argo.fleetId, callId: rolledBackCallId } })).toBe(0);
  });

  it('refuses registration through REST for a real delivery in another fleet', async () => {
    const recipient = await commissioned();
    const crewToken = await register(recipient);
    const fleetId = newId('fleet');
    const callingShipId = newId('ship');
    const proxyShipId = newId('ship');
    const messageId = newId('message');
    const deliveryId = newId('delivery');
    const createdAt = new Date();
    await database.fleet.create({ data: { id: fleetId, name: 'foreign registration fleet', createdAt } });
    try {
      await database.ship.createMany({ data: [
        { id: callingShipId, fleetId, name: 'foreign-sender', type: 'reviewer', kind: 'agent', scopes: ['messages:send'], createdAt },
        { id: proxyShipId, fleetId, name: 'foreign-proxy', type: 'reviewer', kind: 'app', scopes: ['messages:receive'], createdAt },
      ] });
      await database.message.create({ data: {
        id: messageId, fleetId, senderShipId: callingShipId, selectorKind: 'ship', selectorShipId: proxyShipId,
        payload: 'Invoke the foreign outside call', contentType: 'text/plain', idempotencyKey: freshKey(),
        requestHash: 'foreign registration request', createdAt,
      } });
      await database.delivery.create({ data: {
        id: deliveryId, fleetId, senderShipId: callingShipId, messageId, recipientShipId: proxyShipId, createdAt,
      } });
      const callId = 'c5276ef6-23ad-472e-9fd5-d43ccda40e20';

      const response = await request('registerOutsideCall', { crewToken, body: { callId, deliveryId, callingShipId } });

      expect(response).toMatchObject({ status: 404, body: { code: 'DELIVERY_NOT_FOUND' } });
      expect(await database.outsideCall.findMany({ where: { fleetId: argo.fleetId, callId } })).toEqual([]);
    } finally {
      await database.delivery.deleteMany({ where: { fleetId } });
      await database.message.deleteMany({ where: { fleetId } });
      await database.ship.deleteMany({ where: { fleetId } });
      await database.fleet.delete({ where: { id: fleetId } });
    }
  });

  it('creates a registered outside confirmation once and resolves a seal that beat creation', async () => {
    const caller = await commissioned();
    const proxy = await commissioned();
    const callerToken = await register(caller);
    const proxyToken = await register(proxy);
    await ok(request('send', { crewToken: callerToken, body: {
      selector: { kind: 'ship', name: proxy.name }, payload: 'Invoke outside tool', model: 'claude-code', idempotencyKey: freshKey(),
    } }), z.object({ messageId: z.string() }));
    const origin = await ok(request('receive', { crewToken: proxyToken }), deliveriesSchema);
    const callId = 'c5276ef6-23ad-472e-9fd5-d43ccda40e21';
    await ok(request('registerOutsideCall', { crewToken: proxyToken, body: {
      callId, deliveryId: origin.deliveries[0]?.deliveryId, callingShipId: caller.shipId,
    } }), z.object({ callId: z.uuid() }));
    const questionId = 'c5276ef6-23ad-472e-9fd5-d43ccda40e22';
    const body = {
      callId, idempotencyKey: freshKey(), model: 'claude-code',
      deadline: new Date(Date.now() + 60_000).toISOString(),
      question: { id: questionId, title: 'Continue?', context: '', options: [{ key: 1, label: 'Yes' }] },
    };
    const send = (input: typeof body) => request('sendOutsideConfirmation', { crewToken: proxyToken, body: input });
    const resolve = (idempotencyKey: string) => request('resolveOutsideConfirmation', { crewToken: proxyToken, body: { idempotencyKey } });

    const [sent, concurrentRetry] = await Promise.all([send(body), send(body)]);
    expect(concurrentRetry).toEqual(sent);
    expect(sent.status).toBe(200);
    const { messageId, questionId: storedQuestionId } = z.object({ messageId: idSchema('message'), questionId: z.uuid() }).parse(sent.body);
    expect(storedQuestionId).toBe(questionId);
    expect(await send(body)).toEqual(sent);
    expect(await send({ ...body, question: { ...body.question, title: 'Different question' } })).toMatchObject({ status: 409 });
    expect(await resolve(body.idempotencyKey)).toMatchObject({ status: 200, body: { state: 'stored', questionId, questionState: 'open' } });
    const sealedKey = freshKey();
    expect(await resolve(sealedKey)).toEqual({ status: 200, body: { state: 'sealed' } });
    expect(await send({ ...body, idempotencyKey: sealedKey })).toMatchObject({ status: 409 });

    const received = await ok(request('receive', { crewToken: callerToken }), deliveriesSchema);
    expect(received.deliveries).toHaveLength(1);
    expect(await database.confirmationSendKey.count({ where: { fleetId: argo.fleetId, senderShipId: proxy.shipId } })).toBe(2);
    const unauthorizedAnswer = await request('send', { crewToken: callerToken, body: {
      selector: { kind: 'ship', shipId: proxy.shipId },
      contentType: 'application/vnd.aeolus.answer+json', inReplyTo: messageId,
      payload: JSON.stringify({ questionId, option: 1 }), model: 'claude-code', idempotencyKey: freshKey(),
    } });
    expect(unauthorizedAnswer).toMatchObject({ status: 403 });

    const failedKey = freshKey();
    await database.$executeRaw`
      CREATE FUNCTION fail_confirmation_key_insert() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'interrupted confirmation key write'; END; $$
    `;
    try {
      await database.$executeRaw`
        CREATE TRIGGER fail_confirmation_key_insert BEFORE INSERT ON confirmation_send_keys
        FOR EACH ROW EXECUTE FUNCTION fail_confirmation_key_insert()
      `;
      const failed = await send({ ...body, idempotencyKey: failedKey });
      expect(failed.status).toBe(500);
      expect(await database.message.count({ where: { fleetId: argo.fleetId, senderShipId: proxy.shipId, idempotencyKey: failedKey } })).toBe(0);
    } finally {
      await database.$executeRaw`DROP FUNCTION fail_confirmation_key_insert() CASCADE`;
    }

    unwrap(await createPrismaUnitOfWork(database).run(async (tx) => domainOk(await tx.historyPruner.go(argo.fleetId, {
      messageIds: [messageId],
      removedAt: new Date(),
      eventIds: [], leaseIds: [], credentialIds: [], consoleSessionIds: [], signInTicketHashes: [], reachRefusalIds: [],
      meetingEventIds: [], shipIds: [],
    }))));
    const reconnected = createPrismaClient(databaseUrl);
    try {
      expect(await reconnected.confirmationSendKey.findUnique({ where: {
        fleetId_senderShipId_idempotencyKey: { fleetId: argo.fleetId, senderShipId: proxy.shipId, idempotencyKey: body.idempotencyKey },
      } })).toMatchObject({ messageId, questionId });
    } finally {
      await reconnected.$disconnect();
    }
    expect(await resolve(body.idempotencyKey)).toEqual({ status: 200, body: { state: 'stored', messageId, questionId, questionState: 'open' } });
    expect(await send(body)).toEqual(sent);
    expect(await database.message.count({ where: { fleetId: argo.fleetId, id: messageId } })).toBe(0);

    const racingKey = freshKey();
    const racingQuestionId = 'c5276ef6-23ad-472e-9fd5-d43ccda40e23';
    const [racingSend, racingResolution] = await Promise.all([
      send({ ...body, idempotencyKey: racingKey, question: { ...body.question, id: racingQuestionId } }),
      resolve(racingKey),
    ]);

    expect(racingResolution.status).toBe(200);
    expect([racingSend.status, z.object({ state: z.string() }).parse(racingResolution.body).state]).toEqual(
      racingSend.status === 200 ? [200, 'stored'] : [409, 'sealed'],
    );
  });

  it('refuses ordinary withdrawal of a stored outside-call confirmation', async () => {
    const { caller, callerToken, proxyToken, confirmation, questionId, idempotencyKey } = await anOpenOutsideConfirmation();

    const withdrawal = await request('withdraw', { crewToken: proxyToken, body: {
      selector: { kind: 'ship', name: caller.name },
      target: { kind: 'question', questionId: questionId.toUpperCase() },
      model: 'claude-code',
      idempotencyKey: freshKey(),
    } });

    expect(withdrawal).toEqual({ status: 403, body: {
      code: 'RESERVED_CONTENT_TYPE', message: 'Use withdrawOutsideConfirmation to withdraw an outside-call confirmation',
    } });
    expect(await ok(request('receive', { crewToken: callerToken, body: { max: 10 } }), deliveriesSchema)).toMatchObject({
      deliveries: [{ messageId: confirmation.messageId }],
    });
    expect(await request('resolveOutsideConfirmation', { crewToken: proxyToken, body: { idempotencyKey } })).toMatchObject({
      status: 200, body: { state: 'stored', questionState: 'open' },
    });
  });

  it('confirms the original sender’s withdrawal after a lost receipt and stores it once', async () => {
    const { caller, callerToken, proxyToken, confirmation, questionId, idempotencyKey, body } = await anOpenOutsideConfirmation();

    const otherShip = await request('withdrawOutsideConfirmation', { crewToken: callerToken, body });
    const mismatchedQuestion = await request('withdrawOutsideConfirmation', {
      crewToken: proxyToken, body: { ...body, questionId: 'c5276ef6-23ad-472e-9fd5-d43ccda40e33' },
    });
    await database.$executeRaw`
      CREATE FUNCTION fail_confirmation_withdrawal() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'interrupted confirmation withdrawal'; END; $$
    `;
    try {
      await database.$executeRaw`
        CREATE TRIGGER fail_confirmation_withdrawal BEFORE UPDATE OF withdrawal_message_id ON confirmation_send_keys
        FOR EACH ROW EXECUTE FUNCTION fail_confirmation_withdrawal()
      `;
      const failed = await request('withdrawOutsideConfirmation', { crewToken: proxyToken, body });
      expect(failed.status).toBe(500);
      expect(await database.message.count({ where: { fleetId: argo.fleetId, inReplyToMessageId: confirmation.messageId } })).toBe(0);
      expect(await request('resolveOutsideConfirmation', { crewToken: proxyToken, body: { idempotencyKey } })).toMatchObject({
        status: 200, body: { state: 'stored', questionState: 'open' },
      });
    } finally {
      await database.$executeRaw`DROP FUNCTION fail_confirmation_withdrawal() CASCADE`;
    }
    const [closed, retry] = await Promise.all([
      request('withdrawOutsideConfirmation', { crewToken: proxyToken, body }),
      request('withdrawOutsideConfirmation', { crewToken: proxyToken, body }),
    ]);

    expect(otherShip).toMatchObject({ status: 404 });
    expect(mismatchedQuestion).toMatchObject({ status: 404 });
    expect(closed.status).toBe(200);
    const outcome = z.object({ state: z.literal('withdrawn'), withdrawalMessageId: idSchema('message') }).parse(closed.body);
    expect(retry).toEqual(closed);
    expect(await database.event.findMany({ where: {
      fleetId: argo.fleetId, type: 'OutsideConfirmationWithdrawn',
    }, select: { details: true } })).toEqual([{
      details: { messageId: confirmation.messageId, questionId, withdrawalMessageId: outcome.withdrawalMessageId },
    }]);
    expect(await database.message.count({ where: { fleetId: argo.fleetId, inReplyToMessageId: confirmation.messageId } })).toBe(1);
    expect(await database.delivery.count({ where: { fleetId: argo.fleetId, messageId: outcome.withdrawalMessageId, recipientShipId: caller.shipId } })).toBe(1);
    const resolved = await request('resolveOutsideConfirmation', { crewToken: proxyToken, body: { idempotencyKey } });
    expect(resolved).toEqual({ status: 200, body: { state: 'stored', messageId: confirmation.messageId, questionId, questionState: 'withdrawn' } });

    unwrap(await createPrismaUnitOfWork(database).run(async (tx) => domainOk(await tx.historyPruner.go(argo.fleetId, {
      messageIds: [confirmation.messageId, outcome.withdrawalMessageId],
      removedAt: new Date(), eventIds: [], leaseIds: [], credentialIds: [], consoleSessionIds: [], signInTicketHashes: [], reachRefusalIds: [],
      meetingEventIds: [], shipIds: [],
    }))));
    const restarted = createApp({ databaseUrl, publicUrl: FLEET_URL, logger: false });
    try {
      const restartedAddress = await restarted.listen({ host: '127.0.0.1', port: 0 });
      const receipt = await fetch(`${restartedAddress}/api/v1/ship/withdrawOutsideConfirmation`, {
        method: 'POST',
        headers: { authorization: `Bearer ${proxyToken}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      expect(receipt.status).toBe(200);
      expect(await receipt.json()).toEqual(outcome);
    } finally {
      await restarted.close();
    }
  });

  it('delivers an original sender’s withdrawal after the open confirmation was pruned', async () => {
    const { caller, proxyToken, confirmation, idempotencyKey, body } = await anOpenOutsideConfirmation();
    unwrap(await createPrismaUnitOfWork(database).run(async (tx) => domainOk(await tx.historyPruner.go(argo.fleetId, {
      messageIds: [confirmation.messageId],
      removedAt: new Date(), eventIds: [], leaseIds: [], credentialIds: [], consoleSessionIds: [], signInTicketHashes: [], reachRefusalIds: [],
      meetingEventIds: [], shipIds: [],
    }))));

    const outcome = await ok(request('withdrawOutsideConfirmation', { crewToken: proxyToken, body }),
      z.object({ state: z.literal('withdrawn'), withdrawalMessageId: idSchema('message') }));

    expect(await database.message.count({ where: { fleetId: argo.fleetId, id: confirmation.messageId } })).toBe(0);
    expect(await database.delivery.count({ where: { fleetId: argo.fleetId,
      messageId: outcome.withdrawalMessageId, recipientShipId: caller.shipId } })).toBe(1);
    expect(await request('resolveOutsideConfirmation', {
      crewToken: proxyToken, body: { idempotencyKey },
    })).toMatchObject({ status: 200, body: { questionState: 'withdrawn' } });
  });

  it('lets the original sender withdraw to the saved recipient after live send reach is revoked', async () => {
    const { caller, callerToken, proxyToken, body } = await anOpenOutsideConfirmation();
    const registry = createUseCases({ prisma: database });
    await applyNetworkRules(registry, { by: argo, rules: [everyShipMay('read'), everyShipMay('manage')] });
    try {
      const normalSend = await request('send', { crewToken: proxyToken, body: {
        selector: { kind: 'ship', shipId: caller.shipId }, payload: 'Still reachable?',
        model: 'claude-code', idempotencyKey: freshKey(),
      } });
      expect(normalSend).toMatchObject({ status: 403, body: { code: 'FORBIDDEN' } });
      const otherSender = await request('withdrawOutsideConfirmation', { crewToken: callerToken, body });
      expect(otherSender).toMatchObject({ status: 404 });

      const receipt = await ok(request('withdrawOutsideConfirmation', { crewToken: proxyToken, body }),
        z.object({ state: z.literal('withdrawn'), withdrawalMessageId: idSchema('message') }));

      expect(await database.delivery.count({ where: {
        fleetId: argo.fleetId, messageId: receipt.withdrawalMessageId, recipientShipId: caller.shipId,
      } })).toBe(1);
    } finally {
      await applyNetworkRules(registry, { by: argo, rules: null });
    }
  });

  it.each(['retired', 'missing'])('closes without sending when the confirmation recipient is %s', async (recipient) => {
    const { caller, proxyToken, confirmation, idempotencyKey, body } = await anOpenOutsideConfirmation();
    if (recipient === 'retired') {
      unwrap(await createUseCases({ prisma: database }).retireShip(argo, { shipId: caller.shipId }));
    } else {
      await database.confirmationSendKey.updateMany({
        where: { fleetId: argo.fleetId, messageId: confirmation.messageId },
        data: { recipientShipId: null },
      });
    }

    const receipt = await request('withdrawOutsideConfirmation', { crewToken: proxyToken, body });
    expect(receipt).toEqual({ status: 200, body: { state: 'withdrawn', withdrawalMessageId: null } });
    expect(await request('withdrawOutsideConfirmation', { crewToken: proxyToken, body })).toEqual(receipt);
    expect(await request('resolveOutsideConfirmation', {
      crewToken: proxyToken, body: { idempotencyKey },
    })).toMatchObject({ status: 200, body: { questionState: 'withdrawn' } });
    expect(await database.message.count({ where: { fleetId: argo.fleetId, inReplyToMessageId: confirmation.messageId } })).toBe(0);
    expect(await database.event.findMany({ where: {
      fleetId: argo.fleetId, type: 'OutsideConfirmationWithdrawn', details: { path: ['messageId'], equals: confirmation.messageId },
    }, select: { details: true } })).toEqual([{ details: { messageId: confirmation.messageId, questionId: body.questionId } }]);
  });

  it('stores the next question and closes the previous question once when the gateway advances past an ineligible agent', async () => {
    const useCases = createUseCases({ prisma: database });
    const name = 'relay-responsible-person';
    const owner = unwrap(await useCases.commissionShip(argo, {
      name, type: 'person', kind: 'person', idempotencyKey: newKey(),
    }));
    const caller = await commissioned();
    unwrap(await useCases.setOwner(argo, { shipId: caller.shipId, ownerShipId: owner.shipId }));
    const ownerToken = await register({ shipId: owner.shipId, secret: secretOf(owner.secret) });
    const previous = await anOpenOutsideConfirmation(caller, 'claude-code');
    const questionId = 'c5276ef6-23ad-472e-9fd5-d43ccda40e51';
    const body = {
      previous: { messageId: previous.confirmation.messageId, questionId: previous.questionId },
      recipientShipId: owner.shipId,
      callId: previous.callId, deadline: previous.deadline.toISOString(), idempotencyKey: freshKey(),
      question: { id: questionId, title: 'Continue?', context: '', options: [{ key: 1, label: 'Yes' }] },
      model: 'claude-code',
    };
    const advance = () => request('advanceOutsideConfirmation', { crewToken: previous.proxyToken, body });

    const newOwner = unwrap(await useCases.commissionShip(argo, {
      name: 'relay-replacement-owner', type: 'person', kind: 'person', idempotencyKey: newKey(),
    }));
    unwrap(await useCases.setOwner(argo, { shipId: caller.shipId, ownerShipId: newOwner.shipId }));
    expect(await advance()).toMatchObject({ status: 403 });
    unwrap(await useCases.setOwner(argo, { shipId: caller.shipId, ownerShipId: owner.shipId }));

    await database.$executeRaw`
      CREATE FUNCTION fail_relay_withdrawal() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'interrupted relay withdrawal'; END; $$
    `;
    try {
      await database.$executeRaw`
        CREATE TRIGGER fail_relay_withdrawal BEFORE UPDATE OF next_message_id ON confirmation_send_keys
        FOR EACH ROW EXECUTE FUNCTION fail_relay_withdrawal()
      `;
      expect(await advance()).toMatchObject({ status: 500 });
      expect(await database.message.count({ where: { fleetId: argo.fleetId, idempotencyKey: body.idempotencyKey } })).toBe(0);
    } finally {
      await database.$executeRaw`DROP FUNCTION fail_relay_withdrawal() CASCADE`;
    }

    const [first, retry] = await Promise.all([advance(), advance()]);

    expect(first).toMatchObject({ status: 200, body: { state: 'stored', questionId } });
    expect(retry).toEqual(first);
    const resolved = await request('resolveOutsideConfirmation', {
      crewToken: previous.proxyToken, body: { idempotencyKey: previous.idempotencyKey },
    });
    expect(resolved).toMatchObject({ status: 200, body: { questionState: 'withdrawn', nextQuestion: { questionId } } });
    const restarted = createPrismaClient(databaseUrl);
    try {
      const row = await restarted.confirmationSendKey.findFirst({ where: {
        fleetId: argo.fleetId, messageId: previous.confirmation.messageId,
      } });
      expect(row).toMatchObject({ isWithdrawn: true, nextQuestionId: questionId });
    } finally {
      await restarted.$disconnect();
    }
    const received = await ok(request('receive', { crewToken: ownerToken }), deliveriesSchema);
    expect(received.deliveries).toHaveLength(1);
    expect(received.deliveries[0]?.messageId).toBe(z.object({ messageId: idSchema('message') }).parse(first.body).messageId);
  });

  it.each([false, true])('requires a delegated agent to request relay and records one outcome (race=%s)', async (isRacing) => {
    const useCases = createUseCases({ prisma: database });
    const owner = unwrap(await useCases.commissionShip(argo, {
      name: isRacing ? 'delegated-relay-racing-person' : 'delegated-relay-person', type: 'person', kind: 'person', idempotencyKey: newKey(),
    }));
    const caller = await commissioned();
    unwrap(await useCases.setOwner(argo, { shipId: caller.shipId, ownerShipId: owner.shipId }));
    const ownerToken = await register({ shipId: owner.shipId, secret: secretOf(owner.secret) });
    const previous = await anOpenOutsideConfirmation(caller, 'claude-code');
    const proxy = await ok(request('whoami', { crewToken: previous.proxyToken, method: 'GET' }), z.object({ shipId: idSchema('ship') }));
    await ok(request('grantOutsideCallDelegation', { crewToken: ownerToken, body: {
      callId: previous.callId, proxyShipId: proxy.shipId, agentShipId: caller.shipId,
    } }), z.strictObject({}));
    const body = {
      previous: { messageId: previous.confirmation.messageId, questionId: previous.questionId },
      recipientShipId: owner.shipId, callId: previous.callId, deadline: previous.deadline.toISOString(),
      idempotencyKey: freshKey(), model: 'claude-code',
      question: { id: 'c5276ef6-23ad-472e-9fd5-d43ccda40e52', title: 'Continue?', context: '', options: [{ key: 1, label: 'Yes' }] },
    };
    const advance = (input: typeof body & { relayReplyMessageId?: string }) =>
      request('advanceOutsideConfirmation', { crewToken: previous.proxyToken, body: input });
    const reply = (contentType: string, payload: unknown) => request('send', { crewToken: previous.callerToken, body: {
      selector: { kind: 'ship', shipId: proxy.shipId }, contentType, inReplyTo: previous.confirmation.messageId,
      payload: JSON.stringify(payload), model: 'claude-code', idempotencyKey: freshKey(),
    } });

    expect(await advance(body)).toMatchObject({ status: 403 });
    const relay = await ok(reply('application/vnd.aeolus.confirmation-relay-reply+json', { questionId: previous.questionId }),
      z.object({ messageId: idSchema('message') }));
    const answer = () => reply('application/vnd.aeolus.answer+json', { questionId: previous.questionId, option: 1 });
    const requestedAdvance = () => advance({ ...body, relayReplyMessageId: relay.messageId });
    const [answered, advanced] = isRacing
      ? await Promise.all([answer(), requestedAdvance()])
      : [await answer(), await requestedAdvance()];

    if (answered.status === 200) {
      expect(advanced).toMatchObject({
        status: 200, body: { state: 'answered', answer: { questionId: previous.questionId, option: 1 } },
      });
    } else {
      expect(isRacing).toBe(true);
      expect(answered.status).toBe(404);
      expect(advanced).toMatchObject({ status: 200, body: { state: 'stored', questionId: body.question.id } });
    }
  });

  it('accepts an addressed agent answer only after the responsible person grants delegation for that call', async () => {
    const useCases = createUseCases({ prisma: database });
    const person = unwrap(await useCases.commissionShip(argo, {
      name: 'outside-delegation-person', type: 'person', kind: 'person', idempotencyKey: newKey(),
    }));
    const name = 'outside-delegation-agent';
    const agent = unwrap(await useCases.commissionShip(argo, {
      name, type: 'reviewer', idempotencyKey: newKey(),
    }));
    unwrap(await useCases.setOwner(argo, { shipId: agent.shipId, ownerShipId: person.shipId }));
    const personToken = await register({ shipId: person.shipId, secret: secretOf(person.secret) });
    const { callerToken, proxyToken, confirmation, questionId, callId } = await anOpenOutsideConfirmation({
      shipId: agent.shipId, name, secret: secretOf(agent.secret),
    }, 'claude-code');
    const proxy = await ok(request('whoami', { crewToken: proxyToken, method: 'GET' }), z.object({ shipId: idSchema('ship') }));
    const reply = () => request('send', { crewToken: callerToken, body: {
      selector: { kind: 'ship', shipId: proxy.shipId }, contentType: 'application/vnd.aeolus.answer+json',
      inReplyTo: confirmation.messageId, payload: JSON.stringify({ questionId, option: 1 }),
      idempotencyKey: freshKey(), model: 'claude-code',
    } });

    const delegation = { callId, proxyShipId: proxy.shipId, agentShipId: agent.shipId };
    const grant = (crewToken = personToken) => request('grantOutsideCallDelegation', { crewToken, body: delegation });
    const revoke = () => request('revokeOutsideCallDelegation', { crewToken: personToken, body: delegation });
    const uow = createPrismaUnitOfWork(database);
    const interruptedGrant = createChangeOutsideCallDelegation({
      ids: newId,
      clock: { now: () => new Date() },
      uow: {
        run: (work) => uow.run(async (tx) => {
          await work(tx);
          throw new Error('delegation interrupted before commit');
        }),
      },
    });

    expect(await grant(callerToken)).toMatchObject({ status: 403 });
    await expect(interruptedGrant({
      fleetId: argo.fleetId, shipId: person.shipId, kind: 'person', scopes: [], leaseId: newId('lease'),
    }, { ...delegation, isGranted: true })).rejects.toThrow('delegation interrupted before commit');
    expect(await database.event.count({ where: {
      fleetId: argo.fleetId, shipId: agent.shipId, type: 'OutsideCallDelegationGranted',
    } })).toBe(0);
    expect(await reply()).toMatchObject({ status: 403 });
    const grants = await Promise.all([grant(), grant()]);
    expect(grants.map(({ status }) => status)).toEqual([200, 200]);
    expect(await database.event.count({ where: {
      fleetId: argo.fleetId, shipId: agent.shipId, type: 'OutsideCallDelegationGranted',
    } })).toBe(1);

    const restarted = createPrismaClient(databaseUrl);
    try {
      expect(await restarted.outsideCallDelegation.findUnique({ where: {
        fleetId_proxyShipId_callId_agentShipId_grantorShipId: { fleetId: argo.fleetId, ...delegation, grantorShipId: person.shipId },
      } })).toMatchObject({ grantorShipId: person.shipId });
    } finally {
      await restarted.$disconnect();
    }

    expect(await revoke()).toMatchObject({ status: 200 });
    expect(await reply()).toMatchObject({ status: 403 });
    expect(await grant()).toMatchObject({ status: 200 });
    const [revoked, racedAnswer] = await Promise.all([revoke(), reply()]);
    expect(revoked.status).toBe(200);
    expect([200, 403]).toContain(racedAnswer.status);
    expect(await database.message.count({ where: {
      fleetId: argo.fleetId, inReplyToMessageId: confirmation.messageId,
    } })).toBe(racedAnswer.status === 200 ? 1 : 0);
    if (racedAnswer.status === 403) {
      expect(await grant()).toMatchObject({ status: 200 });
      expect(await reply()).toMatchObject({ status: 200 });
    }
  });

  it.each(['revokeOutsideCallDelegation', 'grantOutsideCallDelegation'])(
    'preserves the original grant when the next responsible person calls %s', async (changeDelegation) => {
      const useCases = createUseCases({ prisma: database });
      const first = unwrap(await useCases.commissionShip(argo, {
        name: `grantor-${changeDelegation.toLowerCase()}`, type: 'person', kind: 'person', idempotencyKey: newKey(),
      }));
      const second = unwrap(await useCases.commissionShip(argo, {
        name: `next-owner-${changeDelegation.toLowerCase()}`, type: 'person', kind: 'person', idempotencyKey: newKey(),
      }));
      const agent = await commissioned();
      const setOwner = async (ownerShipId: ShipId) => {
        unwrap(await useCases.setOwner(argo, { shipId: agent.shipId, ownerShipId }));
      };
      await setOwner(first.shipId);
      const personToken = await register({ shipId: first.shipId, secret: secretOf(first.secret) });
      const { callerToken, proxyToken, confirmation, questionId, callId } = await anOpenOutsideConfirmation(agent, 'claude-code');
      const proxy = await ok(request('whoami', { crewToken: proxyToken, method: 'GET' }), z.object({ shipId: idSchema('ship') }));
      await ok(request('grantOutsideCallDelegation', { crewToken: personToken, body: {
        callId, proxyShipId: proxy.shipId, agentShipId: agent.shipId,
      } }), z.strictObject({}));
      const answer = () => request('send', { crewToken: callerToken, body: {
        selector: { kind: 'ship', shipId: proxy.shipId }, contentType: 'application/vnd.aeolus.answer+json',
        inReplyTo: confirmation.messageId, payload: JSON.stringify({ questionId, option: 1 }),
        idempotencyKey: freshKey(), model: 'claude-code',
      } });

      await setOwner(second.shipId);
      expect(await answer()).toMatchObject({ status: 403 });
      const secondToken = await register({ shipId: second.shipId, secret: secretOf(second.secret) });
      await ok(request(changeDelegation, { crewToken: secondToken, body: {
        callId, proxyShipId: proxy.shipId, agentShipId: agent.shipId,
      } }), z.strictObject({}));
      await setOwner(first.shipId);

      expect(await answer()).toMatchObject({ status: 200 });
    });

  it('stores the first authorized offered answer and returns it when withdrawal loses', async () => {
    const person = unwrap(await createUseCases({ prisma: database }).commissionShip(argo, {
      name: 'outside-answer-person', type: 'person', kind: 'person', idempotencyKey: newKey(),
    }));
    const { callerToken, proxyToken, confirmation, questionId, idempotencyKey, body, callId } = await anOpenOutsideConfirmation({
      shipId: person.shipId, name: 'outside-answer-person', secret: secretOf(person.secret),
    });
    const proxy = await ok(request('whoami', { crewToken: proxyToken, method: 'GET' }), z.object({ shipId: idSchema('ship') }));
    const reply = (payload: unknown, inReplyTo: typeof confirmation.messageId | null = confirmation.messageId) => request('send', { crewToken: callerToken, body: {
      selector: { kind: 'ship', shipId: proxy.shipId }, contentType: 'application/vnd.aeolus.answer+json',
      ...(inReplyTo && { inReplyTo }), payload: JSON.stringify(payload), idempotencyKey: freshKey(),
    } });
    expect(await reply({ questionId, note: 'Need context' })).toMatchObject({ status: 400 });
    expect(await reply({ questionId, option: 2 })).toMatchObject({ status: 400 });
    expect(await reply({ questionId, option: 1 }, null)).toMatchObject({ status: 404 });
    expect(await database.message.count({ where: { fleetId: argo.fleetId, inReplyToMessageId: confirmation.messageId } })).toBe(0);
    const answer = { questionId, option: 1, note: 'Proceed.' };
    await database.$executeRaw`
      CREATE FUNCTION fail_confirmation_answer() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'interrupted confirmation answer'; END; $$
    `;
    try {
      await database.$executeRaw`
        CREATE TRIGGER fail_confirmation_answer BEFORE UPDATE OF answer_message_id ON confirmation_send_keys
        FOR EACH ROW EXECUTE FUNCTION fail_confirmation_answer()
      `;
      expect(await reply(answer)).toMatchObject({ status: 500 });
      expect(await database.message.count({ where: { fleetId: argo.fleetId, inReplyToMessageId: confirmation.messageId } })).toBe(0);
    } finally {
      await database.$executeRaw`DROP FUNCTION fail_confirmation_answer() CASCADE`;
    }

    const [first, second] = await Promise.all([reply(answer), reply(answer)]);
    const accepted = [first, second].find((response) => response.status === 200);
    expect([first.status, second.status].sort()).toEqual([200, 404]);
    const { messageId } = z.object({ messageId: idSchema('message') }).parse(accepted?.body);

    expect(await request('resolveOutsideConfirmation', { crewToken: proxyToken, body: { idempotencyKey } })).toMatchObject({
      status: 200, body: { questionState: 'answered' },
    });
    expect(await request('withdrawOutsideConfirmation', { crewToken: proxyToken, body })).toEqual({
      status: 200, body: { state: 'answered', answer: { messageId, ...answer } },
    });
    expect(await database.message.count({ where: { fleetId: argo.fleetId, inReplyToMessageId: confirmation.messageId } })).toBe(1);
    expect(await database.event.count({ where: {
      fleetId: argo.fleetId, type: 'OutsideConfirmationAnswered', details: { path: ['messageId'], equals: confirmation.messageId },
    } })).toBe(1);
    const answerDelivery = await database.delivery.findFirstOrThrow({ where: { fleetId: argo.fleetId, messageId } });
    await database.delivery.update({
      where: { id: answerDelivery.id },
      data: { state: 'undeliverable', attempts: 5, claimedByLeaseId: null, claimedByShipId: null },
    });
    const resend = await createResendDelivery({
      uow: createPrismaUnitOfWork(database), ids: newId, clock: { now: () => new Date() }, hasher: sha256Hasher,
      readReach: () => Promise.resolve({ kind: 'every' }),
      sealing: { sealer: aesGcmPayloadSealer, dataKeys: { unwrap: () => Promise.resolve(domainOk([])) } },
    })(argo, { deliveryId: idSchema('delivery').parse(answerDelivery.id) });
    expect(resend).toMatchObject({ isOk: false, error: { kind: 'RESERVED_CONTENT_TYPE' } });
    const resendPlan = await assertIndexedPlan(database, acceptedConfirmationAnswerStatement(argo.fleetId, messageId));
    expect(resendPlan).toContain('confirmation_send_keys_answer_message_idx');
    expect(await database.message.count({ where: { fleetId: argo.fleetId, inReplyToMessageId: confirmation.messageId } })).toBe(1);
    const restarted = createApp({ databaseUrl, publicUrl: FLEET_URL, logger: false });
    try {
      const restartedAddress = await restarted.listen({ host: '127.0.0.1', port: 0 });
      const receipt = await fetch(`${restartedAddress}/api/v1/ship/withdrawOutsideConfirmation`, {
        method: 'POST',
        headers: { authorization: `Bearer ${proxyToken}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      expect(receipt.status).toBe(200);
      expect(await receipt.json()).toEqual({ state: 'answered', answer: { messageId, ...answer } });
    } finally {
      await restarted.close();
    }

    const racingQuestionId = 'c5276ef6-23ad-472e-9fd5-d43ccda40e34';
    const racingConfirmation = await ok(request('sendOutsideConfirmation', { crewToken: proxyToken, body: {
      callId, idempotencyKey: freshKey(), model: 'claude-code', deadline: new Date(Date.now() + 60_000).toISOString(),
      question: { id: racingQuestionId, title: 'Continue?', context: '', options: [{ key: 1, label: 'Yes' }] },
    } }), z.object({ messageId: idSchema('message') }));
    const racingBody = { ...body, messageId: racingConfirmation.messageId, questionId: racingQuestionId };
    const [answerRace, withdrawRace] = await Promise.all([
      reply({ ...answer, questionId: racingQuestionId }, racingConfirmation.messageId),
      request('withdrawOutsideConfirmation', { crewToken: proxyToken, body: racingBody }),
    ]);

    expect(withdrawRace.status).toBe(200);
    expect([answerRace.status, z.object({ state: z.string() }).parse(withdrawRace.body).state]).toEqual(
      answerRace.status === 200 ? [200, 'answered'] : [404, 'withdrawn'],
    );
    expect(await database.message.count({ where: {
      fleetId: argo.fleetId, inReplyToMessageId: racingConfirmation.messageId,
    } })).toBe(1);
  });

  it.each([
    { suffix: 'with-note', note: 'Proceed.', wasNoteDeleted: true },
    { suffix: 'without-note', note: undefined, wasNoteDeleted: false },
  ])('replays the picked option after pruning an answer $suffix', async ({ suffix, note, wasNoteDeleted }) => {
    const name = `outside-pruned-answer-${suffix}`;
    const person = unwrap(await createUseCases({ prisma: database }).commissionShip(argo, {
      name, type: 'person', kind: 'person', idempotencyKey: newKey(),
    }));
    const { callerToken, proxyToken, confirmation, questionId, idempotencyKey, body } = await anOpenOutsideConfirmation({
      shipId: person.shipId, name, secret: secretOf(person.secret),
    });
    const proxy = await ok(request('whoami', { crewToken: proxyToken, method: 'GET' }), z.object({ shipId: idSchema('ship') }));
    const answer = await ok(request('send', { crewToken: callerToken, body: {
      selector: { kind: 'ship', shipId: proxy.shipId }, contentType: 'application/vnd.aeolus.answer+json',
      inReplyTo: confirmation.messageId, payload: JSON.stringify({ questionId, option: 4, note }),
      idempotencyKey: freshKey(),
    } }), z.object({ messageId: idSchema('message') }));

    unwrap(await createPrismaUnitOfWork(database).run(async (tx) => domainOk(await tx.historyPruner.go(argo.fleetId, {
      messageIds: [answer.messageId], removedAt: new Date(), eventIds: [], leaseIds: [], credentialIds: [], consoleSessionIds: [],
      signInTicketHashes: [], reachRefusalIds: [], meetingEventIds: [], shipIds: [],
    }))));

    const resolved = await request('resolveOutsideConfirmation', { crewToken: proxyToken, body: { idempotencyKey } });
    expect(resolved).toMatchObject({ status: 200, body: { questionState: 'answered' } });
    const withdrawn = await request('withdrawOutsideConfirmation', { crewToken: proxyToken, body });
    expect(withdrawn).toEqual({ status: 200, body: { state: 'answerPruned', answerMessageId: answer.messageId, option: 4, wasNoteDeleted } });
    expect(await request('withdrawOutsideConfirmation', { crewToken: proxyToken, body })).toEqual(withdrawn);
    expect(await database.event.count({ where: {
      fleetId: argo.fleetId, type: 'OutsideConfirmationWithdrawn', details: { path: ['messageId'], equals: confirmation.messageId },
    } })).toBe(0);
  });

  it('refuses an offered person answer when core time equals the deadline', async () => {
    const name = 'outside-deadline-person';
    const person = unwrap(await createUseCases({ prisma: database }).commissionShip(argo, {
      name, type: 'person', kind: 'person', idempotencyKey: newKey(),
    }));
    const { callerToken, proxyToken, confirmation, questionId, deadline } = await anOpenOutsideConfirmation({
      shipId: person.shipId, name, secret: secretOf(person.secret),
    });
    const proxy = await ok(request('whoami', { crewToken: proxyToken, method: 'GET' }), z.object({ shipId: idSchema('ship') }));
    const atDeadline = createApp({ databaseUrl, publicUrl: FLEET_URL, logger: false, clock: { now: () => deadline } });
    try {
      const deadlineAddress = await atDeadline.listen({ host: '127.0.0.1', port: 0 });

      const rejected = await fetch(`${deadlineAddress}/api/v1/ship/send`, {
        method: 'POST',
        headers: { authorization: `Bearer ${callerToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          selector: { kind: 'ship', shipId: proxy.shipId }, contentType: 'application/vnd.aeolus.answer+json',
          inReplyTo: confirmation.messageId, payload: JSON.stringify({ questionId, option: 1 }), idempotencyKey: freshKey(),
        }),
      });

      expect(rejected.status).toBe(404);
      expect(await database.message.count({ where: { fleetId: argo.fleetId, inReplyToMessageId: confirmation.messageId } })).toBe(0);
    } finally {
      await atDeadline.close();
    }
  });

  it('serve an OpenAPI spec that lists every ship procedure, then the fleet actions, then the put of a media file, then the wake stream and the fleet events stream', async () => {
    const response = await fetch(`${address}/api/v1/openapi.json`);

    const { paths } = z.object({ paths: z.record(z.string(), z.unknown()) }).parse(await response.json());
    expect(response.status).toBe(200);
    expect(JSON.stringify(paths['/ship/meeting'])).toContain('closedCalls');
    expect(JSON.stringify(paths['/ship/meeting'])).toContain('"question":{"type":["string","null"]}');
    expect(JSON.stringify(paths['/ship/meeting'])).toContain('question is null');
    expect(JSON.stringify(paths['/ship/meeting'])).toContain('number');
    expect(Object.keys(paths)).toEqual([
      '/ship/register',
      '/ship/whoami',
      '/ship/isDirectChild',
      '/ship/send',
      '/ship/grantOutsideCallDelegation',
      '/ship/revokeOutsideCallDelegation',
      '/ship/registerOutsideCall',
      '/ship/sendOutsideConfirmation',
      '/ship/resolveOutsideConfirmation',
      '/ship/advanceOutsideConfirmation',
      '/ship/withdrawOutsideConfirmation',
      '/ship/ask',
      '/ship/step',
      '/ship/withdraw',
      '/ship/openCall',
      '/ship/closeCall',
      '/ship/openMeeting',
      '/ship/meeting',
      '/ship/meetings',
      '/ship/requestMic',
      '/ship/withdrawMicRequest',
      '/ship/releaseMic',
      '/ship/giveMic',
      '/ship/takeMic',
      '/ship/setMicPattern',
      '/ship/addToMeeting',
      '/ship/leaveMeeting',
      '/ship/rejoinMeeting',
      '/ship/revokeFromMeeting',
      '/ship/transferMeeting',
      '/ship/nameModerator',
      '/ship/endMeeting',
      '/ship/schedule',
      '/ship/schedules',
      '/ship/readSchedule',
      '/ship/pauseSchedule',
      '/ship/resumeSchedule',
      '/ship/cancelSchedule',
      '/ship/receive',
      '/ship/receiveReply',
      '/ship/pushReceive',
      '/ship/handed',
      '/ship/handled',
      '/ship/notHandled',
      '/ship/ack',
      '/ship/ackUpTo',
      '/ship/ackMeetingUpTo',
      '/ship/pong',
      '/ship/report',
      '/ship/turn',
      '/ship/reportLog',
      '/ship/setStatement',
      '/ship/lookup',
      '/ship/discover',
      '/ship/sentMessage',
      '/ship/delivery',
      '/ship/record',
      '/ship/exchanges',
      '/ship/exchange',
      '/ship/inbox',
      '/ship/deregister',
      '/fleet/callPlugin',
      '/fleet/list',
      '/fleet/ship',
      '/fleet/shipTimeline',
      '/fleet/commission',
      '/fleet/getStartingPrompt',
      '/fleet/release',
      '/fleet/recrew',
      '/fleet/retire',
      '/fleet/schedules',
      '/fleet/pauseSchedule',
      '/fleet/cancelSchedule',
      '/fleet/ping',
      '/fleet/follow',
      '/fleet/crewRequest',
      '/fleet/removeCrewRequest',
      '/fleet/assignCrew',
      '/fleet/explainCrewRequest',
      '/fleet/reportCrewStatus',
      '/fleet/reportActivity',
      '/fleet/confirmCrewRelease',
      '/fleet/giveBackCrewRequest',
      '/fleet/assignedCrewRequests',
      '/fleet/clearWorktree',
      '/fleet/clearRequests',
      '/fleet/confirmWorktreeCleared',
      '/fleet/labels',
      '/fleet/defineLabel',
      '/fleet/changeLabelValues',
      '/fleet/assignLabel',
      '/fleet/unassignLabel',
      '/fleet/deleteLabel',
      '/fleet/findLabelValue',
      '/fleet/networkRules',
      '/fleet/sendReach',
      '/fleet/saveNetworkRulesDraft',
      '/fleet/discardNetworkRulesDraft',
      '/fleet/networkRulesDraftChanges',
      '/fleet/applyNetworkRules',
      '/fleet/exportNetworkRules',
      '/fleet/checkNetworkRulesFile',
      '/fleet/importNetworkRules',
      '/fleet/setBuiltInRule',
      '/fleet/declareNetworkRules',
      '/fleet/declaredNetworkRules',
      '/fleet/scopes',
      '/fleet/declareScopes',
      '/fleet/grantScopes',
      '/fleet/approveCommission',
      '/fleet/withdrawCommissionApproval',
      '/fleet/defineScope',
      '/fleet/describeScope',
      '/fleet/removeScope',
      '/fleet/setVerifiedFacts',
      '/fleet/setExpectations',
      '/fleet/recordPluginRead',
      '/fleet/raiseAlert',
      '/fleet/clearAlert',
      '/fleet/openAlerts',
      '/fleet/checkManage',
      '/fleet/limits',
      '/ship/putMedia',
      '/ship/media',
      '/fleet/media',
      '/ship/wakeups',
      '/fleet/events',
    ]);
  });

  it('check the inbox: how many deliveries wait for the crew, claiming none of them', async () => {
    const harbour = await commissioned();
    const mooring = await commissioned();
    const harbourToken = await register(harbour);
    const mooringToken = await register(mooring);
    await ok(request('inbox', { crewToken: mooringToken }), z.object({ waiting: z.literal(0) }));

    await ok(
      request('send', {
        crewToken: harbourToken,
        body: { selector: { kind: 'ship', name: mooring.name }, payload: 'Moor at berth 4', model: 'claude-opus-5-5', idempotencyKey: freshKey() },
      }),
      z.object({ messageId: z.string() }),
    );

    await expect(ok(request('inbox', { crewToken: mooringToken }), z.object({ waiting: z.number() }))).resolves.toEqual({
      waiting: 1,
    });
    const received = await ok(request('receive', { crewToken: mooringToken }), deliveriesSchema);
    expect(received.deliveries).toHaveLength(1);
  });

  it('refuse an inbox check that asks to wait, as unknown input: no call waits (decision 0072)', async () => {
    const mooring = await commissioned();
    const mooringToken = await register(mooring);

    for (const body of [{ waitSeconds: 1 }, { knownWaiting: 0 }]) {
      const response = await request('inbox', { crewToken: mooringToken, body });
      expect(response.status).toBe(400);
    }
  });

  it('register, send, receive, ack and deregister: two ships exchange a message and its answer', async () => {
    const harbour = await commissioned();
    const mooring = await commissioned();
    const harbourToken = await register(harbour);
    const mooringToken = await register(mooring);

    const whoami = await ok(request('whoami', { crewToken: mooringToken, method: 'GET' }), z.object({ name: z.string() }));
    const { messageId } = await ok(
      request('send', {
        crewToken: harbourToken,
        body: { selector: { kind: 'ship', name: mooring.name }, payload: 'Moor at berth 4', model: 'claude-opus-5-5', idempotencyKey: freshKey() },
      }),
      z.object({ messageId: z.string() }),
    );
    const received = await ok(request('receive', { crewToken: mooringToken, body: { max: 10 } }), deliveriesSchema);
    const [delivery] = received.deliveries;
    await ok(request('ack', { crewToken: mooringToken, body: { deliveryId: delivery?.deliveryId } }), z.strictObject({}));
    const { messageId: answerId } = await ok(
      request('send', {
        crewToken: mooringToken,
        body: {
          selector: { kind: 'ship', name: delivery?.senderName },
          payload: 'Moored',
          model: 'claude-opus-5-5',
          idempotencyKey: freshKey(),
          inReplyTo: delivery?.messageId,
        },
      }),
      z.object({ messageId: z.string() }),
    );
    const answered = await ok(request('receive', { crewToken: harbourToken }), deliveriesSchema);
    const [answer] = answered.deliveries;
    await ok(request('ack', { crewToken: harbourToken, body: { deliveryId: answer?.deliveryId } }), z.strictObject({}));
    await ok(request('deregister', { crewToken: mooringToken }), z.strictObject({}));

    expect(whoami.name).toBe(mooring.name);
    expect(delivery).toMatchObject({ messageId, senderShipId: harbour.shipId, senderName: harbour.name });
    expect(answer).toMatchObject({ messageId: answerId, senderName: mooring.name, inReplyTo: messageId });
    await expect(ok(request('receive', { crewToken: harbourToken }), deliveriesSchema)).resolves.toEqual({ deliveries: [] });
    await expect(request('whoami', { crewToken: mooringToken, method: 'GET' })).resolves.toMatchObject({
      status: 401,
      body: { code: 'LEASE_ENDED', message: 'This ship was released; this session no longer crews it.' },
    });
  });

  it('pushReceive, handed and ack: the computer side receives and hands over, the hook confirms, and the plain receive answers nothing', async () => {
    const harbour = await commissioned();
    const mooring = await commissioned();
    const harbourToken = await register(harbour);
    const mooringToken = await register(mooring);
    await ok(
      request('send', {
        crewToken: harbourToken,
        body: { selector: { kind: 'ship', name: mooring.name }, payload: 'Moor at berth 4', model: 'claude-opus-5-5', idempotencyKey: freshKey() },
      }),
      z.object({ messageId: z.string() }),
    );

    const pushed = await ok(
      request('pushReceive', { crewToken: mooringToken }),
      z.object({ deliveries: z.array(z.object({ deliveryId: z.string(), state: z.string(), handOverNumber: z.null(), attempts: z.literal(0) })) }),
    );
    const [delivery] = pushed.deliveries;
    const handed = await ok(
      request('handed', { crewToken: mooringToken, body: { deliveryId: delivery?.deliveryId, handOverNumber: 1 } }),
      z.object({ state: z.string() }),
    );
    await ok(request('ack', { crewToken: mooringToken, body: { deliveryId: delivery?.deliveryId } }), z.strictObject({}));

    expect(delivery?.state).toBe('received');
    expect(handed).toEqual({ state: 'handed' });
    await expect(database.delivery.findUniqueOrThrow({ where: { id: delivery?.deliveryId } })).resolves.toMatchObject({
      state: 'acknowledged',
      attempts: 1,
      handOverNumber: 1,
    });
    await expect(ok(request('receive', { crewToken: mooringToken }), deliveriesSchema)).resolves.toEqual({ deliveries: [] });
  });

  it('pushReceive with excluding: the computer side takes the next delivery past the ones it holds', async () => {
    const harbour = await commissioned();
    const mooring = await commissioned();
    const harbourToken = await register(harbour);
    const mooringToken = await register(mooring);
    for (const payload of ['Moor at berth 4', 'Then at berth 5']) {
      await ok(
        request('send', {
          crewToken: harbourToken,
          body: { selector: { kind: 'ship', name: mooring.name }, payload, model: 'claude-opus-5-5', idempotencyKey: freshKey() },
        }),
        z.object({ messageId: z.string() }),
      );
    }
    const pushedSchema = z.object({ deliveries: z.array(z.object({ deliveryId: z.string(), payload: z.string() })) });
    const first = await ok(request('pushReceive', { crewToken: mooringToken }), pushedSchema);

    const next = await ok(
      request('pushReceive', { crewToken: mooringToken, body: { excluding: first.deliveries.map((delivery) => delivery.deliveryId) } }),
      pushedSchema,
    );

    expect(next.deliveries.map((delivery) => delivery.payload)).toEqual(['Then at berth 5']);
  });

  it('refuse a pushReceive excluding more than 1000 delivery ids with 400', async () => {
    const skiff = await commissioned();
    const crewToken = await register(skiff);
    const excluding = Array.from({ length: 1001 }, () => newId('delivery'));

    await expect(request('pushReceive', { crewToken, body: { excluding } })).resolves.toMatchObject({ status: 400, body: { code: 'BAD_REQUEST' } });
  });

  it('turn, handed once more, handled and notHandled: the hooks report the turn and how it ended', async () => {
    const harbour = await commissioned();
    const mooring = await commissioned();
    const harbourToken = await register(harbour);
    const mooringToken = await register(mooring);
    const send = async (payload: string) =>
      ok(
        request('send', {
          crewToken: harbourToken,
          body: { selector: { kind: 'ship', name: mooring.name }, payload, model: 'claude-opus-5-5', idempotencyKey: freshKey() },
        }),
        z.object({ messageId: z.string() }),
      );
    await send('Moor at berth 4');
    await send('Then at berth 5');
    const pushed = await ok(
      request('pushReceive', { crewToken: mooringToken, body: { max: 2 } }),
      z.object({ deliveries: z.array(z.object({ deliveryId: z.string() })) }),
    );
    const [first, second] = pushed.deliveries.map((delivery) => delivery.deliveryId);
    const turnAt = new Date(Date.now() - 1_000).toISOString();

    await ok(request('turn', { crewToken: mooringToken, body: { turn: 'busy', at: turnAt } }), z.strictObject({}));
    for (const deliveryId of [first, second]) {
      await ok(request('handed', { crewToken: mooringToken, body: { deliveryId, handOverNumber: 1 } }), z.object({ state: z.string() }));
      await ok(request('ack', { crewToken: mooringToken, body: { deliveryId } }), z.strictObject({}));
    }
    await ok(request('handled', { crewToken: mooringToken, body: { deliveryId: first } }), z.strictObject({}));
    const onceMore = await ok(
      request('handed', { crewToken: mooringToken, body: { deliveryId: second, handOverNumber: 2, isOnceMore: true } }),
      z.object({ state: z.string() }),
    );
    await ok(request('notHandled', { crewToken: mooringToken, body: { deliveryId: second } }), z.strictObject({}));

    expect(onceMore).toEqual({ state: 'acknowledged' });
    await expect(database.delivery.findUniqueOrThrow({ where: { id: first } })).resolves.toMatchObject({ state: 'handled' });
    await expect(database.delivery.findUniqueOrThrow({ where: { id: second } })).resolves.toMatchObject({ state: 'notHandled' });
    await expect(database.lease.findFirstOrThrow({ where: { shipId: mooring.shipId, endedAt: null } })).resolves.toMatchObject({
      turn: 'busy',
      turnAt: new Date(turnAt),
    });
  });

  it('refuse notHandled on a delivery never handed once more with 409', async () => {
    const harbour = await commissioned();
    const mooring = await commissioned();
    const harbourToken = await register(harbour);
    const mooringToken = await register(mooring);
    await ok(
      request('send', {
        crewToken: harbourToken,
        body: { selector: { kind: 'ship', name: mooring.name }, payload: 'Moor at berth 4', model: 'claude-opus-5-5', idempotencyKey: freshKey() },
      }),
      z.object({ messageId: z.string() }),
    );
    const pushed = await ok(request('pushReceive', { crewToken: mooringToken }), z.object({ deliveries: z.array(z.object({ deliveryId: z.string() })) }));
    const deliveryId = pushed.deliveries[0]?.deliveryId;
    await ok(request('ack', { crewToken: mooringToken, body: { deliveryId } }), z.strictObject({}));

    await expect(request('notHandled', { crewToken: mooringToken, body: { deliveryId } })).resolves.toMatchObject({ status: 409 });
  });

  it('refuse a turn that is neither idle nor busy with 400', async () => {
    const skiff = await commissioned();
    const crewToken = await register(skiff);

    await expect(request('turn', { crewToken, body: { turn: 'working', at: new Date().toISOString() } })).resolves.toMatchObject({ status: 400 });
  });

  it('refuse handed with a hand-over number of 0 with 400', async () => {
    const skiff = await commissioned();
    const crewToken = await register(skiff);

    await expect(request('handed', { crewToken, body: { deliveryId: 'dlv_01m4rm7txqv22v2h7znfatqcfw', handOverNumber: 0 } })).resolves.toMatchObject({
      status: 400,
    });
  });

  it('take part in a meeting: open it, request the mic, contribute, read it, release the mic and end it (decision 0061)', async () => {
    const chief = await crewedWithFleetScopes(['meetings:open']);
    const head = await commissioned();
    const headToken = await register(head);
    const changed = z.strictObject({});

    const { meetingId } = await ok(
      request('openMeeting', { crewToken: chief.crewToken, body: { ships: [{ name: head.name }], idempotencyKey: freshKey(), model: 'claude-opus-5-5' } }),
      z.object({ meetingId: z.string() }),
    );
    await ok(request('requestMic', { crewToken: headToken, body: { meetingId } }), requestMicOutputSchema);
    await ok(request('giveMic', { crewToken: chief.crewToken, body: { meetingId, shipId: head.shipId } }), changed);
    const { messageId } = await ok(
      request('send', { crewToken: headToken, body: { selector: { kind: 'meeting', meetingId }, payload: 'Copy is ready', model: 'claude-opus-5-5', idempotencyKey: freshKey() } }),
      z.object({ messageId: z.string() }),
    );
    const read = await ok(request('meeting', { crewToken: chief.crewToken, body: { meetingId } }), z.object({ contributions: z.object({ items: z.array(z.object({ messageId: z.string() })) }) }));
    await ok(request('releaseMic', { crewToken: headToken, body: { meetingId } }), changed);
    await ok(request('endMeeting', { crewToken: chief.crewToken, body: { meetingId } }), changed);

    expect(read.contributions.items).toEqual([{ messageId }]);
    await expect(request('requestMic', { crewToken: headToken, body: { meetingId } })).resolves.toEqual({
      status: 409,
      body: { code: 'CONFLICT', message: `Meeting ${meetingId} ended: its mic no longer changes` },
    });
  });

  it('pong: a ship answers the ping argo sent it, and the ping is acknowledged', async () => {
    const skiff = await commissioned();
    const crewToken = await register(skiff);
    const { messageId } = unwrap(
      await createUseCases({ prisma: database }).pingShip(argo, { shipId: skiff.shipId }),
    );
    const { deliveries } = await ok(request('receive', { crewToken }), deliveriesSchema);
    const [ping] = deliveries;

    await ok(request('pong', { crewToken, body: { deliveryId: ping?.deliveryId } }), z.strictObject({}));

    expect(ping).toMatchObject({ messageId });
    await expect(database.delivery.findFirstOrThrow({ where: { messageId } })).resolves.toMatchObject({
      state: 'acknowledged',
    });
  });

  it('report: a crew says it is working and on what, shown with its ship', async () => {
    const skiff = await commissioned();
    const crewToken = await register(skiff);

    await ok(request('report', { crewToken, body: { state: 'working', note: 'on PR 89' } }), z.strictObject({}));

    const listed = wholeShips((await createUseCases({ prisma: database }).listFleet(argo)).ships);
    expect(listed.find((ship) => ship.id === skiff.shipId)?.report).toMatchObject({ state: 'working', note: 'on PR 89' });
  });

  it('report and reportLog: a crew sets its details, patches them, and reads them back with their version', async () => {
    const skiff = await commissioned();
    const crewToken = await register(skiff);

    await ok(request('report', { crewToken, body: { state: 'working', details: { 'shp_01': { state: 'running' }, kept: ['a'] } } }), z.strictObject({}));
    await ok(request('report', { crewToken, body: { state: 'working', detailsPatch: { kept: null } } }), z.strictObject({}));

    await expect(ok(request('reportLog', { crewToken, method: 'GET' }), reportLogOutputSchema)).resolves.toMatchObject({
      report: { state: 'working', details: { 'shp_01': { state: 'running' } }, detailsVersion: 2 },
      previousCrew: null,
    });
  });

  it('refuse report details over 16 KB with 400, naming their size, the limit and the decision', async () => {
    const skiff = await commissioned();
    const crewToken = await register(skiff);

    const answer = await request('report', { crewToken, body: { state: 'working', details: { x: 'x'.repeat(16 * 1024) } } });

    expect(answer).toEqual({
      status: 400,
      body: { code: 'BAD_REQUEST', message: 'details is 16392 bytes, the limit is 16384 (decision 0028)' },
    });
  });

  it('refuse a second register of a ship a session crews with 409, its code and its message', async () => {
    const scout = await commissioned();
    await register(scout);

    const second = await request('register', {
      body: { shipId: scout.shipId, secret: scout.secret, location: { kind: 'CLOUD' }, harness: 'claude-code' },
    });

    expect(second).toEqual({
      status: 409,
      body: { code: 'CONFLICT', message: `${scout.name} is crewed: a session claims a ship only while it awaits crew` },
    });
  });

  it('refuse a call without a crew token, or with one that is not valid, with 401', async () => {
    const scout = await commissioned();
    const scoutToken = await register(scout);
    const sending = { selector: { kind: 'ship', name: scout.name }, payload: 'Anyone aboard?', model: 'claude-opus-5-5', idempotencyKey: freshKey() };
    const messagesBefore = await database.message.count();

    const refused = { status: 401, body: { code: 'UNAUTHORIZED', message: 'Call with the crew token register gave you' } };
    await expect(request('send', { body: sending })).resolves.toEqual(refused);
    await expect(request('send', { crewToken: 'aeolus_ct_v1_not-a-crew', body: sending })).resolves.toEqual(refused);
    await expect(request('receive', { crewToken: scout.secret })).resolves.toMatchObject({ status: 401 });
    await expect(database.message.count()).resolves.toBe(messagesBefore);
    await expect(request('whoami', { crewToken: scoutToken, method: 'GET' })).resolves.toMatchObject({ status: 200 });
  });
});

describe("the sender's status at /api/v1 (#1714)", () => {
  const statused = z.object({ deliveryId: z.string(), senderShipId: z.string(), senderStatus: shipStatusSchema });

  it('every delivery read answers it: receiveReply, receive, delivery, record and pushReceive', async () => {
    // Given the mooring asked the harbour, which replied; the tender wrote to the mooring, then retired; the harbour wrote to the dock.
    const [harbour, mooring, tender, dock] = [await commissioned(), await commissioned(), await commissioned(), await commissioned()];
    const [harbourToken, mooringToken, tenderToken, dockToken] = [await register(harbour), await register(mooring), await register(tender), await register(dock)];
    const send = (crewToken: string, body: Record<string, unknown>) =>
      ok(request('send', { crewToken, body: { model: 'claude-opus-5-5', idempotencyKey: freshKey(), ...body } }), z.object({ messageId: z.string() }));
    const { messageId: question } = await send(mooringToken, { selector: { kind: 'ship', name: harbour.name }, payload: 'Is berth 4 free?' });
    await send(harbourToken, { selector: { kind: 'ship', name: mooring.name }, payload: 'Berth 4 is free', inReplyTo: question });
    await send(tenderToken, { selector: { kind: 'ship', name: mooring.name }, payload: 'Leaving port' });
    await send(harbourToken, { selector: { kind: 'ship', name: dock.name }, payload: 'Moor at berth 4' });
    const useCases = createUseCases({ prisma: database });
    unwrap(await useCases.retireShip(argo, { shipId: tender.shipId }));

    // When the mooring reads its reply, its next delivery, that delivery again and its record; then the harbour's crew is released and the dock pushes a receive.
    const replied = await ok(request('receiveReply', { crewToken: mooringToken, body: { messageId: question } }), z.object({ deliveries: z.array(statused) }));
    await ok(request('ack', { crewToken: mooringToken, body: { deliveryId: replied.deliveries[0]?.deliveryId } }), z.strictObject({}));
    const received = await ok(request('receive', { crewToken: mooringToken }), z.object({ deliveries: z.array(statused) }));
    const fromTender = received.deliveries[0]?.deliveryId;
    await ok(request('ack', { crewToken: mooringToken, body: { deliveryId: fromTender } }), z.strictObject({}));
    const reread = await ok(request('delivery', { crewToken: mooringToken, body: { deliveryId: fromTender } }), statused);
    const record = await ok(request('record', { crewToken: mooringToken }), z.object({ items: z.array(statused) }));
    unwrap(await useCases.releaseShip(argo, { shipId: harbour.shipId }));
    const pushed = await ok(request('pushReceive', { crewToken: dockToken }), z.object({ deliveries: z.array(statused) }));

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

describe('the exchange call at /api/v1', () => {
  const PRUNED_UP_TO = '2026-10-08T12:00:00.000Z';

  it("answers the reader's own delivery on a message it received (docs/design/exchange-read, section 7)", async () => {
    // Given one ship wrote to another by id.
    const writer = await commissioned();
    const reader = await commissioned();
    const writerToken = await register(writer);
    const readerToken = await register(reader);
    const { messageId } = await ok(
      request('send', { crewToken: writerToken, body: { selector: { kind: 'ship', shipId: reader.shipId }, payload: 'Moor at berth 4', model: 'claude-opus-5-5', idempotencyKey: freshKey() } }),
      z.object({ messageId: z.string() }),
    );

    // When the reader reads its exchange with the writer.
    const page = await ok(
      request('exchange', { crewToken: readerToken, body: { otherShipId: writer.shipId } }),
      z.object({ items: z.array(z.object({ messageId: z.string(), receivedDelivery: z.unknown() })) }),
    );

    // Then the message carries the reader's delivery of it.
    const { id: deliveryId } = await database.delivery.findFirstOrThrow({ where: { messageId }, select: { id: true } });
    expect(page.items).toEqual([{ messageId, receivedDelivery: { deliveryId, state: 'pending' } }]);
  });

  it('answers how far pruning went: null while it removed none, else an ISO time (docs/design/exchange-history)', async () => {
    // Given one ship wrote to another, and pruning marked their exchange.
    const writer = await commissioned();
    const reader = await commissioned();
    const writerToken = await register(writer);
    const readerToken = await register(reader);
    await ok(
      request('send', { crewToken: writerToken, body: { selector: { kind: 'ship', shipId: reader.shipId }, payload: 'Moor at berth 4', model: 'claude-opus-5-5', idempotencyKey: freshKey() } }),
      z.object({ messageId: z.string() }),
    );
    const readPage = () => ok(request('exchange', { crewToken: readerToken, body: { otherShipId: writer.shipId } }), z.object({ prunedUpTo: z.string().nullable() }));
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

describe('the fleet actions at /api/v1/fleet', () => {
  it('let a ship with fleet:read and fleet:manage list the fleet, commission a ship and ping a crewed one', async () => {
    const manager = await crewedWithFleetScopes(['fleet:read', 'fleet:commission', 'fleet:manage']);
    const mooring = await commissioned();
    await register(mooring);

    const { items: listed } = await ok(request('fleet/list', { crewToken: manager.crewToken, method: 'POST' }), z.object({ items: z.array(z.object({ name: z.string() })) }));
    const commission = { name: `${manager.name}-member`, type: 'squadron', idempotencyKey: 'commission-member' };
    const commissionedByManager = await ok(
      request('fleet/commission', { crewToken: manager.crewToken, body: commission }),
      z.object({ shipId: z.string(), prompt: z.string() }),
    );
    const repeated = await ok(
      request('fleet/commission', { crewToken: manager.crewToken, body: commission }),
      z.object({ shipId: z.string(), prompt: z.null(), crewLines: z.null(), secret: z.null(), startingPrompt: z.object({ isClaimed: z.boolean() }) }),
    );
    const pinged = await ok(
      request('fleet/ping', { crewToken: manager.crewToken, body: { shipId: mooring.shipId } }),
      z.object({ messageId: z.string(), isNew: z.boolean() }),
    );

    expect(listed.map((ship) => ship.name)).toEqual(expect.arrayContaining([manager.name, mooring.name]));
    expect(commissionedByManager.prompt).toContain(`Ship id: ${commissionedByManager.shipId}`);
    expect(repeated).toMatchObject({ shipId: commissionedByManager.shipId, startingPrompt: { isClaimed: false } });
    expect(pinged.isNew).toBe(true);
  });

  it("let a ship with fleet:read read its fleet's limits and retention, as the trierarch plugin prunes by it", async () => {
    // Given a fleet that keeps its finished history for 30 days, and a ship with fleet:read
    await database.fleet.update({ where: { id: argo.fleetId }, data: { retentionSet: true, retentionDays: 30 } });
    const reader = await crewedWithFleetScopes(['fleet:read']);

    // When it reads the fleet's limits
    const limits = await ok(request('fleet/limits', { crewToken: reader.crewToken, method: 'GET' }), fleetLimitsOutputSchema);

    // Then it reads the fleet's retention
    expect(limits.retention).toEqual({ days: 30, isSetForFleet: true, keptFrom: null });
  });

  it('follow the fleet: the current number without a position, then the events after it', async () => {
    const reader = await crewedWithFleetScopes(['fleet:read']);
    const followed = z.object({ events: z.array(z.object({ seq: z.number(), type: z.string() })), lastSeq: z.number() });
    const { lastSeq } = await ok(request('fleet/follow', { crewToken: reader.crewToken, body: {} }), followed);
    await commissioned();

    const { events } = await ok(request('fleet/follow', { crewToken: reader.crewToken, body: { afterSeq: lastSeq } }), followed);

    expect(events.map((event) => event.type)).toEqual(['ShipCommissioned', 'OwnerSet', 'StartingPromptIssued']);
  });

  it('serve a ship with fleet:manage a crew request: requested, replaced, read with the ship, and removed', async () => {
    const manager = await crewedWithFleetScopes(['fleet:read', 'fleet:commission', 'fleet:manage']);
    const scout = await commissioned();

    await ok(request('fleet/crewRequest', { crewToken: manager.crewToken, body: { shipId: scout.shipId, settings: aCrewSettings({ harness: 'claude-code' }) } }), z.object({ settingsVersion: z.literal(1) }));
    await ok(request('fleet/crewRequest', { crewToken: manager.crewToken, body: { shipId: scout.shipId, settings: aCrewSettings({ harness: 'codex' }) } }), z.object({ settingsVersion: z.literal(2) }));
    const ship = await ok(request('fleet/ship', { crewToken: manager.crewToken, body: { shipId: scout.shipId } }), z.object({ crewRequest: z.unknown() }));
    await ok(request('fleet/removeCrewRequest', { crewToken: manager.crewToken, body: { shipId: scout.shipId } }), z.strictObject({}));

    expect(ship.crewRequest).toMatchObject({ settings: aCrewSettings({ harness: 'codex' }), settingsVersion: 2 });
    await expect(request('fleet/removeCrewRequest', { crewToken: manager.crewToken, body: { shipId: scout.shipId } })).resolves.toMatchObject({
      status: 404,
      body: { code: 'NOT_FOUND' },
    });
  });

  it('refuse a crew request whose settings no trierarch could take, with the reason, and store nothing (#809)', async () => {
    const manager = await crewedWithFleetScopes(['fleet:read', 'fleet:commission', 'fleet:manage']);
    const scout = await commissioned();

    await expect(
      request('fleet/crewRequest', { crewToken: manager.crewToken, body: { shipId: scout.shipId, settings: aCrewSettings({ firstPrompt: 'x'.repeat(8 * 1024 + 1) }) } }),
    ).resolves.toMatchObject({
      status: 400,
      body: { code: 'BAD_REQUEST', message: 'settings are not valid crew settings: firstPrompt: A first prompt is at most 8192 bytes' },
    });
    await expect(database.crewRequest.count({ where: { shipId: scout.shipId } })).resolves.toBe(0);
  });

  it('refuse a crew request with a machine label that is no label value of the fleet, with the reason, and store nothing (#811)', async () => {
    const manager = await crewedWithFleetScopes(['fleet:read', 'fleet:commission', 'fleet:manage']);
    const scout = await commissioned();
    const unknown = newId('labelValue');

    await expect(
      request('fleet/crewRequest', { crewToken: manager.crewToken, body: { shipId: scout.shipId, settings: aCrewSettings({ machineLabels: [unknown] }) } }),
    ).resolves.toMatchObject({
      status: 400,
      body: { code: 'BAD_REQUEST', message: `settings are not valid crew settings: machineLabels.0: The fleet has no label value ${unknown}` },
    });
    await expect(database.crewRequest.count({ where: { shipId: scout.shipId } })).resolves.toBe(0);
  });

  it('refuse a crew request to a ship without fleet:manage', async () => {
    const reader = await crewedWithFleetScopes(['fleet:read']);
    const scout = await commissioned();

    await expect(request('fleet/crewRequest', { crewToken: reader.crewToken, body: { shipId: scout.shipId, settings: aCrewSettings() } })).resolves.toMatchObject({
      status: 403,
      body: { code: 'FORBIDDEN' },
    });
  });

  it('refuse every fleet route but its own with 403 to a ship with only crew:run', async () => {
    const trierarch = await crewedWithFleetScopes(['crew:run']);
    const others = SHIP_CALLS.filter(
      (each) => each.route.startsWith('/fleet/') && !['/fleet/ship', '/fleet/getStartingPrompt', '/fleet/release', '/fleet/recrew', '/fleet/reportCrewStatus', '/fleet/reportActivity', '/fleet/confirmCrewRelease', '/fleet/giveBackCrewRequest', '/fleet/assignedCrewRequests', '/fleet/clearRequests', '/fleet/confirmWorktreeCleared', '/fleet/checkManage', '/fleet/withdrawCommissionApproval'].includes(each.route),
    );

    const answers = await Promise.all(
      others.map(async (each) => {
        const answer = await request(each.route.slice(1), { crewToken: trierarch.crewToken, method: each.method, ...(each.method === 'POST' && { body: {} }) });
        return [each.route, answer.status];
      }),
    );

    expect(others.length).toBeGreaterThan(0);
    expect(Object.fromEntries(answers)).toEqual(Object.fromEntries(others.map((each) => [each.route, 403])));
  });

  it('refuses stale placement and accepts the current crew request settings version', async () => {
    const plugin = await crewedWithFleetScopes(['crew:assign']);
    const trierarch = await crewedWithFleetScopes(['crew:run']);
    const { shipId } = await commissioned();
    const { requestCrew } = createUseCases({ prisma: database });
    const first = unwrap(await requestCrew(argo, { shipId, settings: aCrewSettings({ harness: 'claude-code' }) }));
    const updated = unwrap(await requestCrew(argo, { shipId, settings: aCrewSettings({ harness: 'codex' }) }));

    const claim = (settingsVersion: number) => request('fleet/assignCrew', { crewToken: plugin.crewToken, body: { shipId, trierarchShipId: trierarch.shipId, settingsVersion } });

    const stale = await claim(first.settingsVersion);

    expect(stale).toMatchObject({ status: 409, body: { code: 'CONFLICT' } });
    expect(z.object({ message: z.string() }).parse(stale.body).message).toContain('read the new settings before assigning');
    await ok(claim(updated.settingsVersion), z.strictObject({}));
  });

  it('serve the plugin with crew:assign and the trierarch with crew:run a crew request: assigned, read, run, released and confirmed', async () => {
    const plugin = await crewedWithFleetScopes(['crew:assign']);
    const trierarch = await crewedWithFleetScopes(['crew:run']);
    const trierarchId = trierarch.shipId;
    const scout = await commissioned();
    unwrap(await createUseCases({ prisma: database }).requestCrew(argo, { shipId: scout.shipId, settings: aCrewSettings({ harness: 'codex' }) }));

    await ok(request('fleet/assignCrew', { crewToken: plugin.crewToken, body: { shipId: scout.shipId, trierarchShipId: trierarchId, settingsVersion: 1 } }), z.strictObject({}));
    const assigned = await ok(
      request('fleet/assignedCrewRequests', { crewToken: trierarch.crewToken, method: 'GET' }),
      z.array(z.object({ shipId: z.string(), settings: z.unknown(), settingsVersion: z.number(), requestedAt: z.iso.datetime(), status: z.unknown(), isFinal: z.unknown() })),
    );
    const read = await ok(request('fleet/ship', { crewToken: trierarch.crewToken, body: { shipId: scout.shipId } }), z.object({ id: z.string() }));
    await ok(request('fleet/getStartingPrompt', { crewToken: trierarch.crewToken, body: { shipId: scout.shipId } }), z.object({ secret: z.string() }));
    await ok(request('fleet/reportCrewStatus', { crewToken: trierarch.crewToken, body: { shipId: scout.shipId, status: 'running' } }), z.strictObject({}));
    unwrap(await createUseCases({ prisma: database }).removeCrewRequest(argo, { shipId: scout.shipId }));
    await ok(request('fleet/confirmCrewRelease', { crewToken: trierarch.crewToken, body: { shipId: scout.shipId } }), z.strictObject({}));

    expect(assigned).toMatchObject([{ shipId: scout.shipId, settings: aCrewSettings({ harness: 'codex' }), settingsVersion: 1, status: null, isFinal: false }]);
    expect(assigned).toHaveLength(1);
    expect(read.id).toBe(scout.shipId);
    await expect(database.crewRequest.count({ where: { shipId: scout.shipId } })).resolves.toBe(0);
  });

  it.each([
    {
      worktree: 'a dirty worktree stores its modified and untracked file',
      files: [
        { path: 'src/a.ts', change: 'modified' as const },
        { path: 'notes.md', change: 'untracked' as const },
      ],
    },
    { worktree: 'a clean worktree stores an empty report', files: [] },
  ])(
    'serve the trierarch its release report through its own calls: release ends the lease, the request stays releasing, and confirmCrewRelease keeps the report (#2141): $worktree',
    async ({ files }) => {
      // Given a ship its trierarch crews, whose requester removed its crew request.
      const plugin = await crewedWithFleetScopes(['crew:assign']);
      const trierarch = await crewedWithFleetScopes(['crew:run']);
      const scout = await commissioned();
      const useCases = createUseCases({ prisma: database });
      unwrap(await useCases.requestCrew(argo, { shipId: scout.shipId, settings: aCrewSettings({ harness: 'claude-code' }) }));
      await ok(request('fleet/assignCrew', { crewToken: plugin.crewToken, body: { shipId: scout.shipId, trierarchShipId: trierarch.shipId, settingsVersion: 1 } }), z.strictObject({}));
      const { secret } = await ok(request('fleet/getStartingPrompt', { crewToken: trierarch.crewToken, body: { shipId: scout.shipId } }), z.object({ secret: z.string() }));
      await register({ shipId: scout.shipId, secret });
      await ok(request('fleet/reportCrewStatus', { crewToken: trierarch.crewToken, body: { shipId: scout.shipId, status: 'running' } }), z.strictObject({}));
      unwrap(await useCases.removeCrewRequest(argo, { shipId: scout.shipId }));
      const releaseReport = { state: 'listed' as const, repositories: [{ repository: 'aeolus-fleet', files, total: files.length, isCut: false }] };

      // When the trierarch ends the lease, lists the worktree and confirms the release with its report.
      await ok(request('fleet/release', { crewToken: trierarch.crewToken, body: { shipId: scout.shipId } }), z.strictObject({}));
      await ok(request('fleet/confirmCrewRelease', { crewToken: trierarch.crewToken, body: { shipId: scout.shipId, releaseReport } }), z.strictObject({}));

      // Then the report is kept with the release, and the request and the lease are gone.
      const ship = unwrap(await useCases.getShip(argo, { shipId: scout.shipId }));
      expect(ship).toMatchObject({ crewRequest: null, currentLease: null, releaseReport });
    },
  );

  it('serve a clear request: asked with fleet:manage, read with fleet:read and by its trierarch, confirmed by it (decision 0032)', async () => {
    const manager = await crewedWithFleetScopes(['fleet:read', 'fleet:commission', 'fleet:manage']);
    shipCount += 1;
    const machine = unwrap(
      await createUseCases({ prisma: database }).commissionShip(argo, { idempotencyKey: newKey(), name: `rest-trierarch-${shipCount}`, type: 'trierarch', scopes: ['crew:run'] }),
    );
    const trierarchToken = await register({ shipId: machine.shipId, secret: secretOf(machine.secret) });
    const scout = await commissioned();
    const worktree = { shipId: scout.shipId, repository: 'aeolus-fleet' };
    const listed = z.array(z.object({ trierarchShipId: z.string(), shipId: z.string(), repository: z.string(), requestedBy: z.string(), requestedAt: z.iso.datetime() }));

    await ok(request('fleet/clearWorktree', { crewToken: manager.crewToken, body: { trierarchShipId: machine.shipId, ...worktree } }), z.strictObject({}));
    const read = await ok(request('fleet/clearRequests', { crewToken: manager.crewToken, method: 'GET' }), listed);
    const own = await ok(request('fleet/clearRequests', { crewToken: trierarchToken, method: 'GET' }), listed);
    await ok(request('fleet/confirmWorktreeCleared', { crewToken: trierarchToken, body: { ...worktree, outcome: 'not-kept' } }), z.strictObject({}));

    expect(read).toContainEqual(expect.objectContaining({ trierarchShipId: machine.shipId, ...worktree, requestedBy: manager.shipId }));
    expect(own).toEqual([expect.objectContaining({ trierarchShipId: machine.shipId, ...worktree })]);
    await expect(database.worktreeClearRequest.count({ where: { trierarchShipId: machine.shipId } })).resolves.toBe(0);
  });

  it('refuse a clear request to a ship that is no trierarch, with 400', async () => {
    const manager = await crewedWithFleetScopes(['fleet:manage']);
    const scout = await commissioned();

    await expect(
      request('fleet/clearWorktree', { crewToken: manager.crewToken, body: { trierarchShipId: scout.shipId, shipId: scout.shipId, repository: 'aeolus-fleet' } }),
    ).resolves.toMatchObject({ status: 400, body: { code: 'BAD_REQUEST', message: `${scout.name} is no trierarch: only a trierarch clears a worktree it kept` } });
  });

  it('re-crew a ship for the trierarch its crew request is assigned to, with only crew:run: the request stays, the lost crew ends and the new secret registers', async () => {
    // Given a ship its trierarch crews, a message in flight with that crew.
    const plugin = await crewedWithFleetScopes(['crew:assign']);
    const trierarch = await crewedWithFleetScopes(['crew:run']);
    const scout = await commissioned();
    const useCases = createUseCases({ prisma: database });
    unwrap(await useCases.requestCrew(argo, { shipId: scout.shipId, settings: aCrewSettings({ harness: 'claude-code' }) }));
    await ok(request('fleet/assignCrew', { crewToken: plugin.crewToken, body: { shipId: scout.shipId, trierarchShipId: trierarch.shipId, settingsVersion: 1 } }), z.strictObject({}));
    const issuedSchema = z.object({ shipId: z.string(), prompt: z.string(), crewLines: z.array(z.object({ harness: z.string(), line: z.string() })), secret: z.string() });
    const first = await ok(request('fleet/getStartingPrompt', { crewToken: trierarch.crewToken, body: { shipId: scout.shipId } }), issuedSchema);
    const lostToken = await register({ shipId: scout.shipId, secret: first.secret });
    await ok(request('fleet/reportCrewStatus', { crewToken: trierarch.crewToken, body: { shipId: scout.shipId, status: 'running' } }), z.strictObject({}));
    await ok(request('send', { crewToken: plugin.crewToken, body: { selector: { kind: 'ship', name: scout.name }, payload: 'Review', model: 'claude-code', idempotencyKey: freshKey() } }), z.object({ messageId: z.string() }));
    const held = await ok(request('receive', { crewToken: lostToken }), deliveriesSchema);

    // When the trierarch re-crews it.
    const issued = await ok(request('fleet/recrew', { crewToken: trierarch.crewToken, body: { shipId: scout.shipId } }), issuedSchema);

    // Then the crew request stands, still assigned to it, and the lost crew's token and secret are ended.
    expect(issued.shipId).toBe(scout.shipId);
    await expect(database.crewRequest.findUniqueOrThrow({ where: { shipId: scout.shipId } })).resolves.toMatchObject({ assignedTo: trierarch.shipId, status: 'running', settingsVersion: 1 });
    await expect(request('receive', { crewToken: lostToken })).resolves.toMatchObject({ status: 401, body: { code: 'LEASE_ENDED' } });
    await expect(request('register', { body: { shipId: scout.shipId, secret: first.secret, location: { kind: 'CLOUD' }, harness: 'claude-code' } })).resolves.toMatchObject({ status: 401 });
    // And what it held is pending again, for the crew the new secret registers, crewed by the trierarch.
    expect(held.deliveries).toHaveLength(1);
    await expect(database.delivery.findUniqueOrThrow({ where: { id: held.deliveries[0]?.deliveryId ?? '' }, select: { state: true } })).resolves.toEqual({ state: 'pending' });
    const nextToken = await register({ shipId: scout.shipId, secret: issued.secret });
    const received = await ok(request('receive', { crewToken: nextToken }), deliveriesSchema);
    expect(received.deliveries.map((delivery) => delivery.deliveryId)).toEqual(held.deliveries.map((delivery) => delivery.deliveryId));
    expect(unwrap(await useCases.getShip(argo, { shipId: scout.shipId }))).toMatchObject({ crewRequest: { crewedBy: { id: trierarch.shipId } } });
  });

  it('refuse a trierarch with only crew:run to re-crew a crewed ship not assigned to it, with 403, and leave its crew', async () => {
    const trierarch = await crewedWithFleetScopes(['crew:run']);
    const scout = await commissioned();
    const crewToken = await register(scout);

    await expect(request('fleet/recrew', { crewToken: trierarch.crewToken, body: { shipId: scout.shipId } })).resolves.toEqual({
      status: 403,
      body: { code: 'FORBIDDEN', message: `${scout.name}'s crew request is not assigned to your ship` },
    });
    await expect(request('whoami', { crewToken, method: 'GET' })).resolves.toMatchObject({ status: 200 });
  });

  it('refuse a ship with crew:run a ship not assigned to it, with 403', async () => {
    const trierarch = await crewedWithFleetScopes(['crew:run']);
    const scout = await commissioned();

    await expect(request('fleet/getStartingPrompt', { crewToken: trierarch.crewToken, body: { shipId: scout.shipId } })).resolves.toMatchObject({
      status: 403,
      body: { code: 'FORBIDDEN' },
    });
  });

  it('refuse the fleet list with 403 to a ship without fleet:read', async () => {
    const agent = await commissioned();
    const crewToken = await register(agent);

    await expect(request('fleet/list', { crewToken, method: 'POST' })).resolves.toEqual({
      status: 403,
      body: { code: 'FORBIDDEN', message: 'This call needs the fleet:read scope' },
    });
  });
});

describe('the API reference page', () => {
  it('is served at /api/v1/docs, as HTML', async () => {
    const response = await fetch(`${address}/api/v1/docs`);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/^text\/html/);
  });
});


describe('a person ship rediscovers its meetings', () => {
  it('reads its own meeting list end to end with its crew token', async () => {
    // Given a person ship invited to a meeting by argo.
    const useCases = createUseCases({ prisma: database });
    const person = unwrap(await useCases.commissionShip(argo, { name: 'meeting-list-person', type: 'person', kind: 'person', idempotencyKey: newKey() }));
    const crewToken = await register({ shipId: person.shipId, secret: secretOf(person.secret) });
    const meeting = unwrap(await useCases.openMeeting(argo, { ships: [{ shipId: person.shipId }], title: 'Planning', idempotencyKey: newKey() }));

    // When the person reads its list through REST and the real composition.
    const page = await ok(request('meetings', { crewToken, body: {} }), meetingsOutputSchema);

    // Then the invitation is discoverable without retaining its notice or meeting id.
    expect(page.items).toMatchObject([{ meetingId: meeting.meetingId, title: 'Planning', participantState: 'present', owner: { id: argo.shipId, name: 'argo' } }]);
    expect(page.nextCursor).toBeNull();
  });
});

it('REST commission selects requester ownership and rejects ownership without a requester', async () => {
  // Given a crewed commissioner that may act on behalf of its requester.
  const commissioner = await crewedWithFleetScopes(['fleet:commission', 'fleet:on-behalf']);
  const requester = await commissioned();
  const body = { name: 'rest-requester-helper', type: 'reviewer', idempotencyKey: freshKey(), ownerOf: requester.shipId, ownership: 'requester' };

  // When commission and its retry pass through REST.
  const first = await ok(request('fleet/commission', { crewToken: commissioner.crewToken, body }), z.object({ shipId: z.string(), secret: z.string() }));
  const replay = await ok(request('fleet/commission', { crewToken: commissioner.crewToken, body }), z.object({ shipId: z.string(), secret: z.null(), prompt: z.null(), crewLines: z.null() }));
  const refused = await request('fleet/commission', { crewToken: commissioner.crewToken, body: { name: 'invalid-owner-mode', type: 'reviewer', idempotencyKey: freshKey(), ownership: 'requester' } });

  // Then the selected requester owns the single ship and invalid input writes nothing.
  expect(replay.shipId).toBe(first.shipId);
  expect(refused.status).toBe(400);
  await expect(database.ship.findUniqueOrThrow({ where: { id: first.shipId } })).resolves.toMatchObject({ ownerShipId: requester.shipId });
  await expect(database.ship.count({ where: { fleetId: argo.fleetId, name: 'invalid-owner-mode' } })).resolves.toBe(0);
});


it('carries ruleSet and guard through REST and publishes guard and refused in OpenAPI (#2070)', async () => {
  const manager = await crewedWithFleetScopes(['fleet:manage', 'fleet:read', 'crew:assign', 'crew:run']);
  const scout = await commissioned();
  const settings = aCrewSettings({ ruleSet: 'no-push' });
  const guard = { sets: [{ name: 'no-push', repository: 'company/rules', commit: '8d41e07', floor: false }], refusals: 0, recent: [] };
  await ok(request('fleet/crewRequest', { crewToken: manager.crewToken, body: { shipId: scout.shipId, settings } }), z.object({ settingsVersion: z.literal(1) }));
  await ok(request('fleet/assignCrew', { crewToken: manager.crewToken, body: { shipId: scout.shipId, trierarchShipId: manager.shipId, settingsVersion: 1 } }), z.strictObject({}));

  await ok(request('fleet/reportCrewStatus', { crewToken: manager.crewToken, body: { shipId: scout.shipId, status: 'running', guard } }), z.strictObject({}));

  const read = await request('fleet/ship', { crewToken: manager.crewToken, body: { shipId: scout.shipId } });
  expect(read).toMatchObject({ status: 200, body: { crewRequest: { settings, guard } } });
  const { paths } = z.object({ paths: z.record(z.string(), z.unknown()) }).parse(await (await fetch(`${address}/api/v1/openapi.json`)).json());
  expect(JSON.stringify(paths['/fleet/reportCrewStatus'])).toContain('guard');
  expect(JSON.stringify(paths['/fleet/reportActivity'])).toContain('refused');
});

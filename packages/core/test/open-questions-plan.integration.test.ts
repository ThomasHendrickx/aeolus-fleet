import { ANSWER_CONTENT_TYPE, QUESTION_CONTENT_TYPE, type FleetId, type ShipId } from '@aeolus-fleet/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaShipHistory, shipOpenQuestionsStatement } from '../src/adapters/prisma/history.js';
import { createPrismaMetadataFillIndexes } from '../src/adapters/prisma/message-metadata-fill.js';
import { openQuestionsStatement } from '../src/adapters/prisma/messaging.js';
import { assertIndexedPlan } from './support/assert-indexed-plan.js';
import { createPostgresCore, type PostgresCore } from './support/postgres-core.js';
import { unwrap } from '../src/testing/result.js';
import { newKey } from '../src/testing/keys.js';
import { withOperatorLogin } from './support/operator-login.js';
import { operatorCaller } from './support/core-fixtures.js';

// A retiring ship's open questions (#1632) are selected in the query, along
// the index of the questions each ship asked, each checked for its answer and
// its withdrawal by index, one page at a time: never every question and reply
// the ship sent, read and matched in memory. The plan is asserted, not a
// time, which would flake under load.

const MESSAGES = 50_000;
/** One message in this many is a question scout asked argo; every other question argo answered. */
const QUESTION_EVERY = 5;

let core: PostgresCore;
let fleetId: FleetId;
let argoId: ShipId;
let scoutId: ShipId;

beforeAll(async () => {
  core = await createPostgresCore();
  const fleet = unwrap(await withOperatorLogin(core.prisma, core.useCases.initialiseFleet({ name: 'home fleet' })));
  ({ fleetId, operatorShipId: argoId } = fleet);
  ({ shipId: scoutId } = unwrap(await core.useCases.commissionShip(operatorCaller(fleet), { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' })));
  await core.prisma.$executeRaw`
    INSERT INTO messages (id, fleet_id, payload, asked_question_id, content_type, idempotency_key, created_at, request_hash, selector_kind, selector_ship_id, sender_ship_id)
    SELECT 'msg_seed' || lpad(i::text, 22, '0'), ${fleetId},
           CASE WHEN i % ${QUESTION_EVERY}::int = 0 THEN '{"id":"' || md5(i::text)::uuid || '"}' ELSE 'Slice ' || i || ' done' END,
           CASE WHEN i % ${QUESTION_EVERY}::int = 0 THEN md5(i::text)::uuid::text END,
           CASE WHEN i % ${QUESTION_EVERY}::int = 0 THEN ${QUESTION_CONTENT_TYPE} ELSE 'text/plain' END,
           'seed-' || i, now() - interval '30 days' + i * interval '1 minute', 'h', 'ship',
           CASE WHEN i % 2 = 0 THEN ${argoId} ELSE ${scoutId} END,
           CASE WHEN i % 2 = 0 THEN ${scoutId} ELSE ${argoId} END
    FROM generate_series(1, ${MESSAGES}::int) i`;
  await core.prisma.$executeRaw`
    INSERT INTO messages (id, fleet_id, payload, answered_question_id, content_type, idempotency_key, created_at, request_hash, selector_kind, selector_ship_id, sender_ship_id, in_reply_to_message_id)
    SELECT 'msg_answer' || substr(id, 9), fleet_id, '{"questionId":"' || asked_question_id || '","option":1}', asked_question_id, ${ANSWER_CONTENT_TYPE},
           'answer-' || id, created_at + interval '1 second', 'h', 'ship', ${scoutId}, ${argoId}, id
    FROM messages WHERE fleet_id = ${fleetId} AND asked_question_id IS NOT NULL AND right(id, 1) IN ('0', '2', '4', '6', '8') AND sender_ship_id = ${scoutId}`;
  // As core serves once the metadata fill built its indexes after start.
  await createPrismaMetadataFillIndexes(core.databaseUrl).build();
  await core.prisma.$executeRaw`ANALYZE`;
}, 120_000);

afterAll(async () => {
  await core.close();
});

describe("the open questions of a ship with a long question history", () => {
  it('are selected along the index of the questions it asked, each answer and withdrawal looked up by index, one page at a time', async () => {
    const statement = openQuestionsStatement(fleetId, { shipId: scoutId, limit: 100 });
    const plan = await assertIndexedPlan(core.prisma, statement);

    expect(plan).toContain('messages_fleet_id_sender_ship_id_id_asked_idx');
    // A plain question the fill has not reached yet is read along its own partial index.
    expect(plan).toContain('messages_unfilled_questions_idx');
    expect(plan).toContain('Limit');
    expect(plan).not.toMatch(/Seq Scan on messages/);
  });

  it('are read for its page along the same indexes, each with when it was asked and the name of the ship it asked', async () => {
    const statement = shipOpenQuestionsStatement(fleetId, { shipId: scoutId, limit: 20 });
    const plan = await assertIndexedPlan(core.prisma, statement);

    expect(plan).toContain('messages_fleet_id_sender_ship_id_id_asked_idx');
    expect(plan).toContain('Limit');
    expect(plan).not.toMatch(/Seq Scan on messages/);
  });

  it('are read a page at a time, oldest first, each page starting after the cursor of the one before', async () => {
    // Given the questions argo asked scout, none of them answered
    const history = createPrismaShipHistory(core.prisma);

    const first = await history.openQuestions(fleetId, { shipId: argoId, limit: 20 });
    const next = await history.openQuestions(fleetId, { shipId: argoId, limit: 20, ...(first?.nextCursor == null ? {} : { cursor: first.nextCursor }) });

    const read = [...(first?.items ?? []), ...(next?.items ?? [])];
    expect([first?.items.length, next?.items.length]).toEqual([20, 20]);
    expect(first?.nextCursor).toBe(first?.items.at(-1)?.messageId);
    expect(read.every(({ asked }) => asked.id === scoutId && asked.name === 'scout')).toBe(true);
    expect(read.map(({ messageId }) => messageId)).toEqual([...new Set(read.map(({ messageId }) => messageId))].toSorted());
  });
});

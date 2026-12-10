import { idSchema, PING_CONTENT_TYPE, type DeliveryId, type FleetId, type MessageId, type ShipId } from '@aeolus-fleet/common';
import { z } from 'zod';

import { isInExchange } from '../../domain/messaging/exchange.js';
import type { Delivery, Message } from '../../domain/messaging/message.js';
import type { ClaimableDeliveries, DeliveryRepository, MessageRepository } from '../../domain/messaging/ports.js';
import type { Db } from './client.js';
import { answeredQuestionIdIn, askedQuestionIdIn, isAnswerContentType, isAskingContentType } from './content-type-sql.js';
import { addChangedDelivery, type ExchangeRollups } from './exchange-rollups.js';
import { Prisma } from './generated/client.js';
import { payloadColumnsOf, toDeliveryFromSql, toMessage } from './rows.js';
import { pageWithMessages } from './page-with-messages.js';
import { plainBytesOf } from '../../domain/messaging/sealed-payload.js';
import { pageOf } from '../../domain/shared/page.js';

export interface BufferedMessageRepository extends MessageRepository {
  /** Adds the stored messages to their fleets' days. The unit of work's last step before commit, after the events are numbered. */
  flush(): Promise<void>;
}

/** A stored message as its fleet's day counts it. */
interface CountedMessage {
  fleetId: FleetId;
  /** Its UTC day, as YYYY-MM-DD. */
  day: string;
  payloadBytes: number;
}

/**
 * Messages on Postgres. Each message stored is counted on its fleet's row for
 * the UTC day it was stored (performance design, decision 1), in the same
 * transaction, as its last statements: the row lock on a busy day is then
 * held only until commit, and always after the fleet's lock for its event
 * numbers, so the two locks are taken in one order and never deadlock.
 */
/**
 * The ship's open questions (#1632, decision 0038), by message id from after
 * the cursor, at most limit: along messages_fleet_id_sender_ship_id_id_asked_idx,
 * each question's answer looked up by the replies index and its withdrawal or
 * replacement by the question id index, by the uuids stored at send, so a
 * sealed fleet's are found too. Until the after-start fill visits a plain
 * question or answer, its payload supplies that uuid through an indexed
 * sender range or a reply lookup. Only an answer from
 * the asked ship, and a withdrawal or replacement from the ship itself to it,
 * settles a question; a ship that is retired is never asked again.
 */
export function openQuestionsStatement(fleetId: FleetId, { shipId, after, limit, askedShipIds }: { shipId: ShipId; after?: MessageId; limit?: number; askedShipIds?: ReadonlySet<ShipId> }): Prisma.Sql {
  return Prisma.sql`
    SELECT q.id AS "messageId", q.selector_ship_id AS "askedShipId", q.effective_question_id AS "questionId"
    FROM (
      SELECT m.*, m.asked_question_id AS effective_question_id FROM messages m
      WHERE m.fleet_id = ${fleetId} AND m.sender_ship_id = ${shipId} AND m.asked_question_id IS NOT NULL
      UNION ALL
      SELECT m.*, ${askedQuestionIdIn('m.payload')} AS effective_question_id FROM messages m
      WHERE m.fleet_id = ${fleetId} AND m.sender_ship_id = ${shipId}
        AND m.asked_question_id IS NULL AND m.payload IS NOT NULL
        AND ${isAskingContentType('m.content_type')}
    ) q
    JOIN ships s ON s.fleet_id = q.fleet_id AND s.id = q.selector_ship_id
    WHERE q.fleet_id = ${fleetId}
      AND q.sender_ship_id = ${shipId}
      AND q.effective_question_id IS NOT NULL
      AND q.selector_kind = 'ship'
      AND q.selector_ship_id <> ${shipId}
      ${askedShipIds === undefined ? Prisma.empty : Prisma.sql`AND q.selector_ship_id = ANY(${[...askedShipIds]}::text[])`}
      AND s.retired_at IS NULL
      ${after === undefined ? Prisma.empty : Prisma.sql`AND q.id > ${after}`}
      AND NOT EXISTS (
        SELECT 1 FROM messages a
        WHERE a.fleet_id = q.fleet_id
          AND a.in_reply_to_message_id = q.id
          AND a.sender_ship_id = q.selector_ship_id
          AND COALESCE(a.answered_question_id,
            CASE WHEN ${isAnswerContentType('a.content_type')}
              THEN ${answeredQuestionIdIn('a.payload')} END) = q.effective_question_id)
      AND NOT EXISTS (
        SELECT 1 FROM messages w
        WHERE w.fleet_id = q.fleet_id
          AND w.question_id = q.effective_question_id
          AND w.sender_ship_id = q.sender_ship_id
          AND w.selector_kind = 'ship'
          AND w.selector_ship_id = q.selector_ship_id)
    ORDER BY q.id ASC
    ${limit === undefined ? Prisma.empty : Prisma.sql`LIMIT ${limit}`}`;
}

export function createPrismaMessageRepository(db: Db): BufferedMessageRepository {
  const counted: CountedMessage[] = [];

  return {
    lockDailyCount: async (fleetId) => {
      // A transaction-level advisory lock on the fleet's daily message count, released at commit or rollback.
      await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('daily-messages'), hashtext(${fleetId}))`;
    },
    countStoredOn: async (fleetId, day) => {
      const row = await db.messageDay.findUnique({ where: { fleetId_day: { fleetId, day } }, select: { messages: true } });
      return row?.messages ?? 0;
    },
    flush: async () => {
      for (const { fleetId, day, messages, payloadBytes } of countedDays(counted)) {
        await db.$executeRaw`
          INSERT INTO message_days (fleet_id, day, messages, payload_bytes)
          VALUES (${fleetId}, ${day}::date, ${messages}, ${payloadBytes})
          ON CONFLICT (fleet_id, day) DO UPDATE
          SET messages = message_days.messages + EXCLUDED.messages, payload_bytes = message_days.payload_bytes + EXCLUDED.payload_bytes`;
      }
      counted.length = 0;
    },
    create: async (message) => {
      const { selector } = message;
      await db.message.create({
        data: {
          id: message.id,
          fleetId: message.fleetId,
          senderShipId: message.senderShipId,
          senderLeaseId: message.senderLeaseId,
          selectorKind: selector.kind,
          selectorShipId: selector.kind === 'ship' ? selector.shipId : null,
          selectorType: selector.kind === 'type' ? selector.type : null,
          selectorValueIds: selector.kind === 'label' ? [...selector.valueIds] : [],
          ...payloadColumnsOf(message.payload),
          questionId: message.questionId,
          askedQuestionId: message.askedQuestionId,
          answeredQuestionId: message.answeredQuestionId,
          contentType: message.contentType,
          model: message.model,
          idempotencyKey: message.idempotencyKey,
          requestHash: message.requestHash,
          inReplyToMessageId: message.inReplyToMessageId,
          resendOfMessageId: message.resendOfMessageId,
          meetingId: message.meetingId,
          callId: message.callId ?? null,
          isLate: message.isLate ?? false,
          scheduleId: message.scheduleId,
          sendTime: message.sendTime,
          createdAt: message.createdAt,
        },
      });
      counted.push({ fleetId: message.fleetId, day: message.createdAt.toISOString().slice(0, 10), payloadBytes: plainBytesOf(message.payload) });
    },
    lockIdempotencyKey: async ({ senderShipId, idempotencyKey }) => {
      // A transaction-level advisory lock on the sender and its key, released at
      // commit or rollback. Read committed: once the holder commits, the next
      // one's lookup sees the message it stored. Ship ids are unique across
      // fleets, so the sender alone keeps fleets apart.
      await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${senderShipId}), hashtext(${idempotencyKey}))`;
    },
    findByIdempotencyKey: async ({ fleetId, senderShipId, idempotencyKey }) => {
      const row = await db.message.findFirst({ where: { fleetId, senderShipId, idempotencyKey } });
      return row ? toMessage(row) : undefined;
    },
    findMany: async (fleetId, messageIds) => (await db.message.findMany({ where: { fleetId, id: { in: [...messageIds] } } })).map(toMessage),
    find: async (fleetId, messageId) => {
      const row = await db.message.findFirst({ where: { fleetId, id: messageId } });
      return row ? toMessage(row) : undefined;
    },
    listOpenQuestionsOf: async (fleetId, query) =>
      z
        .array(z.object({ messageId: idSchema('message'), askedShipId: idSchema('ship'), questionId: z.string() }))
        .parse(await db.$queryRaw(openQuestionsStatement(fleetId, query))),
  };
}

/** The counted messages summed per fleet and day, in one order, so concurrent units of work lock the rows alike. */
function countedDays(counted: readonly CountedMessage[]): { fleetId: FleetId; day: string; messages: number; payloadBytes: number }[] {
  const days = new Map<string, { fleetId: FleetId; day: string; messages: number; payloadBytes: number }>();
  for (const { fleetId, day, payloadBytes } of counted) {
    const key = `${fleetId} ${day}`;
    const sum = days.get(key) ?? { fleetId, day, messages: 0, payloadBytes: 0 };
    days.set(key, { ...sum, messages: sum.messages + 1, payloadBytes: sum.payloadBytes + payloadBytes });
  }
  return [...days.entries()].toSorted(([a], [b]) => a.localeCompare(b)).map(([, sum]) => sum);
}

/** The columns a delivery is read back with. */
const DELIVERY_COLUMNS = Prisma.sql`id, fleet_id, message_id, recipient_ship_id, recipient_type, state::text AS state,
  claimed_by_ship_id, claimed_by_lease_id, attempts, hand_over_number, handed_once_more_at, is_forced, created_at`;

/** Each delivery with its message, in the deliveries' order. */
async function withMessages(db: Db, { fleetId, deliveries }: { fleetId: FleetId; deliveries: readonly Delivery[] }): Promise<{ delivery: Delivery; message: Message }[]> {
  const messages = await db.message.findMany({ where: { fleetId, id: { in: deliveries.map((delivery) => delivery.messageId) } } });
  const byId = new Map(messages.map((row) => [row.id, toMessage(row)]));
  return deliveries.map((delivery) => {
    const message = byId.get(delivery.messageId);
    if (!message) {
      // The foreign key keeps every delivery's message in its fleet.
      throw new Error(`Delivery ${delivery.id} has no message ${delivery.messageId}`);
    }
    return { delivery, message };
  });
}

/**
 * SKIP LOCKED: a delivery another receive holds is passed over, never
 * waited for, so two receivers never get the same one (ADR 0003). The
 * limit counts the rows locked, not the rows scanned. Read committed: a
 * row another receive claimed and committed meanwhile is checked again
 * and no longer matches. One statement for the order: forced first
 * (decision 0040), then the crew's own in flight, then pending, each
 * oldest first. With inReplyTo, only deliveries of replies to that
 * message, found through the messages' (fleet_id, in_reply_to_message_id) index.
 */
export function claimableStatement({ fleetId, shipId, type, leaseId, limit, excluding, inReplyTo, shouldSkipHanded }: ClaimableDeliveries): Prisma.Sql {
  return Prisma.sql`
        SELECT id, fleet_id, message_id, recipient_ship_id, recipient_type, state::text AS state,
               claimed_by_ship_id, claimed_by_lease_id, attempts, hand_over_number, handed_once_more_at, is_forced, created_at
        FROM deliveries
        WHERE fleet_id = ${fleetId}
          AND ((state IN ('received', 'handed') AND claimed_by_lease_id = ${leaseId} AND id <> ALL(${[...excluding]}::text[]))
               OR (state = 'pending'
                   AND (recipient_ship_id = ${shipId}
                        OR (recipient_type = ${type} AND (cardinality(reachable_ship_ids) = 0 OR ${shipId} = ANY(reachable_ship_ids))))))
          AND (${shouldSkipHanded ?? false} = false OR state <> 'handed')
          AND (${inReplyTo ?? null}::text IS NULL
               OR message_id IN (SELECT id FROM messages WHERE fleet_id = ${fleetId} AND in_reply_to_message_id = ${inReplyTo ?? null}))
        ORDER BY is_forced DESC, state = 'pending', created_at, id
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED`;
}


/**
 * One page of an exchange: two halves, each read along the exchange index
 * from the cursor and cut at the page: the other ship's deliveries that
 * reached the ship, and the ship's that reached the other. A delivery is in
 * one half only.
 */
export function exchangePageStatement({
  fleetId,
  shipId,
  otherShipId,
  toward,
  from,
  isFromIncluded,
  limit,
}: {
  fleetId: FleetId;
  shipId: ShipId;
  otherShipId: ShipId;
  toward: 'older' | 'newer';
  from?: DeliveryId | undefined;
  isFromIncluded?: boolean | undefined;
  limit: number;
}): Prisma.Sql {
  const bound =
    from === undefined
      ? Prisma.empty
      : toward === 'older'
        ? isFromIncluded === true
          ? Prisma.sql`AND id <= ${from}`
          : Prisma.sql`AND id < ${from}`
        : Prisma.sql`AND id > ${from}`;
  const order = toward === 'older' ? Prisma.sql`DESC` : Prisma.sql`ASC`;
  const half = (reachedShipId: ShipId, senderShipId: ShipId) => Prisma.sql`
    (SELECT ${DELIVERY_COLUMNS}
     FROM deliveries
     WHERE fleet_id = ${fleetId} AND is_in_exchange AND reached_ship_id = ${reachedShipId} AND sender_ship_id = ${senderShipId} ${bound}
     ORDER BY id ${order}
     LIMIT ${limit})`;
  return Prisma.sql`
    SELECT * FROM (${half(shipId, otherShipId)} UNION ALL ${half(otherShipId, shipId)}) AS exchange
    ORDER BY id ${order}
    LIMIT ${limit}`;
}

/**
 * What the other ship sent the ship that is still open, up to a delivery,
 * locked in id order. Found along the indexes of what is open: the ship's own
 * on (fleet_id, recipient_ship_id, state), and those of a type it claimed, in
 * flight, on deliveries_in_flight_claimed_idx. Waits for a row another unit of
 * work holds; once it is free its state is read again, so one acknowledged
 * meanwhile is left out.
 */
export function unacknowledgedUpToStatement({ fleetId, shipId, otherShipId, upTo }: { fleetId: FleetId; shipId: ShipId; otherShipId: ShipId; upTo: DeliveryId }): Prisma.Sql {
  return Prisma.sql`
    SELECT ${DELIVERY_COLUMNS}
    FROM deliveries
    WHERE fleet_id = ${fleetId} AND state IN ('pending', 'received', 'handed')
      AND id IN (
        SELECT id FROM deliveries
        WHERE fleet_id = ${fleetId} AND recipient_ship_id = ${shipId} AND state IN ('pending', 'received', 'handed')
          AND sender_ship_id = ${otherShipId} AND is_in_exchange AND id <= ${upTo}
        UNION ALL
        SELECT id FROM deliveries
        WHERE fleet_id = ${fleetId} AND claimed_by_ship_id = ${shipId} AND recipient_type IS NOT NULL AND state IN ('received', 'handed')
          AND sender_ship_id = ${otherShipId} AND is_in_exchange AND id <= ${upTo}
      )
    ORDER BY id
    FOR UPDATE`;
}

export function createPrismaDeliveryRepository(db: Db, rollups: ExchangeRollups): DeliveryRepository {
  return {
    create: async (delivery, message) => {
      const { recipient } = delivery;
      if (isInExchange(message)) {
        rollups.add(delivery.fleetId, {
          after: {
            messageId: delivery.messageId,
            contentType: message.contentType,
            senderShipId: message.senderShipId,
            reachedShipId: recipient.kind === 'ship' ? recipient.shipId : delivery.claimedByShipId,
            state: delivery.state,
          },
        });
      }
      await db.delivery.create({
        data: {
          id: delivery.id,
          fleetId: delivery.fleetId,
          messageId: delivery.messageId,
          senderShipId: message.senderShipId,
          isInExchange: isInExchange(message),
          recipientShipId: recipient.kind === 'ship' ? recipient.shipId : null,
          recipientType: recipient.kind === 'type' ? recipient.type : null,
          state: delivery.state,
          claimedByShipId: delivery.claimedByShipId,
          claimedByLeaseId: delivery.claimedByLeaseId,
          attempts: delivery.attempts,
          handOverNumber: delivery.handOverNumber,
          handedOnceMoreAt: delivery.handedOnceMoreAt,
          isForced: delivery.isForced,
          reachableShipIds: delivery.reachableShipIds ? [...delivery.reachableShipIds] : [],
          createdAt: delivery.createdAt,
        },
      });
    },
    countReceivable: async ({ fleetId, shipId, type, leaseId }) => {
      const pending = {
        state: 'pending' as const,
        OR: [{ recipientShipId: shipId }, { recipientType: type, OR: [{ reachableShipIds: { isEmpty: true } }, { reachableShipIds: { has: shipId } }] }],
      };
      const [waiting, forced] = await Promise.all([
        db.delivery.count({ where: { fleetId, OR: [{ state: { in: ['received', 'handed'] }, claimedByLeaseId: leaseId }, pending] } }),
        // Forced and not handed over yet (decision 0040): one handed is the session's to confirm.
        db.delivery.count({ where: { fleetId, isForced: true, OR: [{ state: 'received', claimedByLeaseId: leaseId }, pending] } }),
      ]);
      return { waiting, forced };
    },
    findClaimableForUpdate: async ({ fleetId, shipId, type, leaseId, limit, excluding, inReplyTo, shouldSkipHanded }) => {
      const rows = await db.$queryRaw<unknown[]>(claimableStatement({ fleetId, shipId, type, leaseId, limit, excluding, inReplyTo, shouldSkipHanded }));
      const deliveries = rows.map(toDeliveryFromSql);

      const messages = await db.message.findMany({
        where: { fleetId, id: { in: deliveries.map((delivery) => delivery.messageId) } },
      });
      const byId = new Map(messages.map((row) => [row.id, toMessage(row)]));
      return deliveries.map((delivery) => {
        const message = byId.get(delivery.messageId);
        if (!message) {
          // The foreign key keeps every delivery's message in its fleet.
          throw new Error(`Delivery ${delivery.id} has no message ${delivery.messageId}`);
        }
        return { delivery, message };
      });
    },
    findExchangePage: async (query) => {
      const rows = await pageWithMessages(db, {
        statement: exchangePageStatement(query),
        messageId: Prisma.sql`page.message_id`,
        order: Prisma.sql`page.id DESC`,
      });
      return rows.map(({ row, message }) => ({ delivery: toDeliveryFromSql(row), message }));
    },
    acknowledgeMeetingContributionsUpTo: (input) => db.$executeRaw(Prisma.sql`
      WITH contributions AS MATERIALIZED (
        SELECT d.id FROM messages m
        JOIN deliveries d ON d.fleet_id = m.fleet_id AND d.message_id = m.id
        WHERE m.fleet_id = ${input.fleetId} AND m.meeting_id = ${input.meetingId} AND m.id <= ${input.upTo}
          AND m.selector_kind = 'meeting' AND m.content_type <> 'application/vnd.aeolus.meeting.call+json'
          AND d.recipient_ship_id = ${input.shipId} AND d.state IN ('pending', 'received', 'handed')
        ORDER BY d.id FOR UPDATE OF d
      )
      UPDATE deliveries d SET state = 'acknowledged', acknowledged_by_event_id = ${input.eventId},
        claimed_by_ship_id = CASE WHEN d.state = 'pending' THEN ${input.shipId} ELSE d.claimed_by_ship_id END,
        claimed_by_lease_id = CASE WHEN d.state = 'pending' THEN ${input.leaseId} ELSE d.claimed_by_lease_id END
      FROM contributions c WHERE d.fleet_id = ${input.fleetId} AND d.id = c.id`),
    findUnacknowledgedUpToForUpdate: async (query) => {
      const rows = await db.$queryRaw<unknown[]>(unacknowledgedUpToStatement(query));
      return withMessages(db, { fleetId: query.fleetId, deliveries: rows.map(toDeliveryFromSql) });
    },
    findRecordPage: async ({ fleetId, shipId, cursor, limit }) => {
      // Two halves, each read newest first along its own index and cut at one
      // past the page: the deliveries to the ship (fleet_id, recipient_ship_id,
      // id), and those of its type it claimed (the partial record index). A
      // delivery is in one half only, so the merged page holds no repeat.
      const after = cursor === undefined ? Prisma.empty : Prisma.sql`AND id < ${cursor}`;
      const statement = Prisma.sql`
        SELECT * FROM (
          (SELECT id, fleet_id, message_id, recipient_ship_id, recipient_type, state::text AS state,
                  claimed_by_ship_id, claimed_by_lease_id, attempts, hand_over_number, handed_once_more_at, is_forced, created_at
           FROM deliveries
           WHERE fleet_id = ${fleetId} AND recipient_ship_id = ${shipId} ${after}
           ORDER BY id DESC
           LIMIT ${limit + 1})
          UNION ALL
          (SELECT id, fleet_id, message_id, recipient_ship_id, recipient_type, state::text AS state,
                  claimed_by_ship_id, claimed_by_lease_id, attempts, hand_over_number, handed_once_more_at, is_forced, created_at
           FROM deliveries
           WHERE fleet_id = ${fleetId} AND claimed_by_ship_id = ${shipId} AND recipient_type IS NOT NULL ${after}
           ORDER BY id DESC
           LIMIT ${limit + 1})
        ) AS record
        ORDER BY id DESC
        LIMIT ${limit + 1}`;
      const rows = await pageWithMessages(db, { statement, messageId: Prisma.sql`page.message_id`, order: Prisma.sql`page.id DESC` });
      const recorded = rows.map(({ row, message }) => ({ delivery: toDeliveryFromSql(row), message }));
      return pageOf(recorded, { limit, cursorOf: (row) => row.delivery.id });
    },
    findForUpdate: async (fleetId, deliveryId) => {
      const [row] = await db.$queryRaw<unknown[]>`
        SELECT id, fleet_id, message_id, recipient_ship_id, recipient_type, state::text AS state,
               claimed_by_ship_id, claimed_by_lease_id, attempts, hand_over_number, handed_once_more_at, is_forced, created_at
        FROM deliveries
        WHERE fleet_id = ${fleetId} AND id = ${deliveryId}
        FOR UPDATE`;
      return row ? toDeliveryFromSql(row) : undefined;
    },
    find: async (fleetId, deliveryId) => {
      const [row] = await db.$queryRaw<unknown[]>`
        SELECT id, fleet_id, message_id, recipient_ship_id, recipient_type, state::text AS state,
               claimed_by_ship_id, claimed_by_lease_id, attempts, hand_over_number, handed_once_more_at, is_forced, created_at
        FROM deliveries
        WHERE fleet_id = ${fleetId} AND id = ${deliveryId}`;
      return row ? toDeliveryFromSql(row) : undefined;
    },
    hasDeliveryInReadReach: async (fleetId, { messageId, shipIds, types }) => {
      const row = await db.delivery.findFirst({ where: { fleetId, messageId, OR: [
        { recipientShipId: { in: [...shipIds] } },
        { claimedByShipId: { in: [...shipIds] } },
        { recipientType: { in: [...types] }, claimedByShipId: null },
      ] }, select: { id: true } });
      return row !== null;
    },
    findOfMessageReaching: async (fleetId, { messageId, shipId }) => {
      const [row] = await db.$queryRaw<unknown[]>`
        SELECT id, fleet_id, message_id, recipient_ship_id, recipient_type, state::text AS state,
               claimed_by_ship_id, claimed_by_lease_id, attempts, hand_over_number, handed_once_more_at, is_forced, created_at
        FROM deliveries
        WHERE fleet_id = ${fleetId} AND message_id = ${messageId} AND (recipient_ship_id = ${shipId} OR claimed_by_ship_id = ${shipId})
        LIMIT 1`;
      return row ? toDeliveryFromSql(row) : undefined;
    },
    findOpenPing: async (fleetId, shipId) => {
      const row = await db.message.findFirst({
        where: {
          fleetId,
          contentType: PING_CONTENT_TYPE,
          deliveries: { some: { fleetId, recipientShipId: shipId, state: { in: ['pending', 'received', 'handed'] } } },
        },
        orderBy: { createdAt: 'desc' },
      });
      return row ? toMessage(row) : undefined;
    },
    update: async (delivery) => {
      // The row as it was, locked, so the rollup learns what the change takes
      // and adds: the reached ship follows the claim (exchange-rollups.ts).
      const rows = await db.$queryRaw<unknown[]>`
        WITH before AS (
          SELECT id, state::text AS state, reached_ship_id FROM deliveries
          WHERE fleet_id = ${delivery.fleetId} AND id = ${delivery.id}
          FOR UPDATE
        )
        UPDATE deliveries d
        SET state = ${delivery.state}::delivery_state, claimed_by_ship_id = ${delivery.claimedByShipId}::text,
            claimed_by_lease_id = ${delivery.claimedByLeaseId}::text, attempts = ${delivery.attempts}::int,
            hand_over_number = ${delivery.handOverNumber}::int, handed_once_more_at = ${delivery.handedOnceMoreAt}::timestamptz
        FROM before
        WHERE d.fleet_id = ${delivery.fleetId} AND d.id = before.id
        RETURNING d.fleet_id, d.message_id, d.sender_ship_id, d.is_in_exchange,
                  (SELECT m.content_type FROM messages m WHERE m.fleet_id = d.fleet_id AND m.id = d.message_id) AS content_type, before.state AS before_state,
                  before.reached_ship_id AS before_reached_ship_id, d.state::text AS after_state, d.reached_ship_id AS after_reached_ship_id`;
      for (const row of rows) {
        addChangedDelivery(rollups, row);
      }
    },
    markRead: async ({ fleetId, deliveryId, at }) => {
      await db.delivery.updateMany({ where: { fleetId, id: deliveryId, readAt: null }, data: { readAt: at } });
    },
    markUnread: async ({ fleetId, deliveryId }) => {
      await db.delivery.updateMany({ where: { fleetId, id: deliveryId }, data: { readAt: null } });
    },
  };
}

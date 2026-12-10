/**
 * The history reads on Postgres (core/shared/history.ts): a ship's timeline
 * from the event log, its messages and one message's delivery history. Each
 * read takes a few queries and names every party in one more, by the ships'
 * current names, so a renamed ship goes by its new name.
 */
import {
  crewStatusSchema,
  EVENT_TYPES,
  PING_CONTENT_TYPE,
  DELIVERY_HISTORY_TYPES,
  DELIVERY_STATES,
  deliveryStateSchema,
  idSchema,
  leaseEndReasonSchema,
  locationKindSchema,
  turnStateSchema,
  leaseWakerSchema,
  type DeliveryId,
  type EventId,
  type FleetId,
  type LabelValueId,
  type LeaseId,
  type MessageId,
  type ShipId,
} from '@aeolus-fleet/common';
import { emptyTimelineCounts, TIMELINE_CATEGORIES, timelineCategoryOf } from '@aeolus-fleet/common/rules';
import { z } from 'zod';

import { deliverySinceOf, deliveryStepOf, type DeliveryStateStep, type StandingOverdue, type WayCrew, type WayLease } from '../../domain/shared/delivery-way.js';
import type { StoredPayload } from '../../domain/messaging/sealed-payload.js';
import {
  isDeliveryChangeType,
  isKeptBy,
  type HistoryMessage,
  type HistoryParty,
  type HistoryRecipient,
  type InboxEntry,
  type ShipHistory,
  type TimelineQuery,
} from '../../domain/shared/history.js';
import { RULES_EVENTS } from '../../domain/registry/public.js';
import type { Message } from '../../domain/messaging/message.js';
import type { Addressee } from '../../domain/shared/selector.js';
import { pageOf, type PageQuery } from '../../domain/shared/page.js';
import type { Db } from './client.js';
import { Prisma } from './generated/client.js';
import { openQuestionsStatement } from './messaging.js';
import { storedPayloadOf, toMessage, toSequencedEvent, toShipReport } from './rows.js';

/** What argo was told is overdue, as the clocks stored it (overdue.ts). */
const overdueRow = z.object({
  deliveryId: idSchema('delivery'),
  shipId: idSchema('ship'),
  state: z.enum(['pending', 'received', 'handed']),
  clock: z.enum(['notConfirmed', 'idle', 'busy']),
  minutes: z.number().int(),
  toldAt: z.date(),
});

const deliveryRow = z.object({
  id: idSchema('delivery'),
  state: deliveryStateSchema,
  attempts: z.number().int(),
  claimedByShipId: idSchema('ship').nullable(),
  handOverNumber: z.number().int().nullable(),
});

type DeliveryNow = z.infer<typeof deliveryRow>;

/** Every ship the reads name, by id, read in one query. */
async function partiesOf(db: Db, of: { fleetId: FleetId; shipIds: Iterable<ShipId> }): Promise<(id: ShipId) => HistoryParty> {
  const ships = await db.ship.findMany({
    where: { fleetId: of.fleetId, id: { in: [...new Set(of.shipIds)] } },
    select: { id: true, name: true },
  });
  const names = new Map(ships.map((ship) => [ship.id, ship.name]));
  return (id) => {
    const name = names.get(id);
    if (name === undefined) {
      throw new Error(`No ship ${id} in fleet ${of.fleetId}`);
    }
    return { id, name };
  };
}

function shipsNamedBy(message: Message): ShipId[] {
  return message.selector.kind === 'ship' ? [message.senderShipId, message.selector.shipId] : [message.senderShipId];
}

/** The texts of every label value the messages' selections name, read in one query. */
type LabelTexts = ReadonlyMap<LabelValueId, { key: string; value: string }>;

async function labelTextsOf(db: Db, of: { fleetId: FleetId; messages: Iterable<Message> }): Promise<LabelTexts> {
  const valueIds = [...new Set([...of.messages].flatMap((message) => (message.selector.kind === 'label' ? message.selector.valueIds : [])))];
  if (valueIds.length === 0) {
    return new Map();
  }
  const values = await db.labelValue.findMany({ where: { fleetId: of.fleetId, id: { in: valueIds } }, select: { id: true, value: true, label: { select: { key: true } } } });
  return new Map(values.map((row) => [idSchema('labelValue').parse(row.id), { key: row.label.key, value: row.value }]));
}

/** Who a message went to, its ship by name and a label selection by its texts; a value its label no longer has by its id alone. */
function recipientOf(selector: Addressee, names: { party: (id: ShipId) => HistoryParty; labelTexts: LabelTexts }): HistoryRecipient {
  switch (selector.kind) {
    case 'ship':
      return { kind: 'ship', ship: names.party(selector.shipId) };
    case 'label':
      return { kind: 'label', values: selector.valueIds.map((valueId) => ({ valueId, key: null, value: null, ...names.labelTexts.get(valueId) })) };
    case 'type':
    case 'meeting':
      return selector;
  }
}

function historyMessageOf(
  found: { message: Message; delivery: DeliveryNow },
  names: { party: (id: ShipId) => HistoryParty; labelTexts: LabelTexts },
): HistoryMessage<StoredPayload> {
  const { message, delivery } = found;
  const { party } = names;
  return {
    id: message.id,
    sender: party(message.senderShipId),
    senderLeaseId: message.senderLeaseId,
    recipient: recipientOf(message.selector, names),
    inReplyTo: message.inReplyToMessageId,
    sentAt: message.createdAt,
    contentType: message.contentType,
    model: message.model,
    payload: message.payload,
    delivery: {
      id: delivery.id,
      state: delivery.state,
      attempts: delivery.attempts,
      claimedBy: delivery.claimedByShipId === null ? null : party(delivery.claimedByShipId),
      handOverNumber: delivery.handOverNumber,
    },
  };
}

/** A message's first delivery by id: its only one, but for a send to a label (decision 0065), whose deliveries the read orders by id. */
function onlyDelivery(row: { id: string; deliveries: unknown[] }): DeliveryNow {
  const [delivery] = row.deliveries;
  if (delivery === undefined) {
    throw new Error(`Message ${row.id} has no delivery`);
  }
  return deliveryRow.parse(delivery);
}

const DELIVERY_SELECT = { id: true, state: true, attempts: true, claimedByShipId: true, handOverNumber: true } as const;

/** One indexed delivery lookup per message, in delivery id order. */
export function firstDeliveriesStatement(fleetId: FleetId, messageIds: readonly MessageId[]): Prisma.Sql {
  return Prisma.sql`
    SELECT first.id FROM unnest(ARRAY[${Prisma.join(messageIds)}]::text[]) AS requested(message_id)
    CROSS JOIN LATERAL (
      SELECT d.id FROM deliveries d
      WHERE d.fleet_id = ${fleetId} AND d.message_id = requested.message_id
      ORDER BY d.id ASC LIMIT 1
    ) first`;
}

async function firstDeliveryIds(db: Db, { fleetId, messageIds }: { fleetId: FleetId; messageIds: readonly MessageId[] }): Promise<DeliveryId[]> {
  if (messageIds.length === 0) return [];
  const rows = z.array(z.object({ id: idSchema('delivery') })).parse(await db.$queryRaw(firstDeliveriesStatement(fleetId, messageIds)));
  return rows.map((row) => row.id);
}

/**
 * The deliveries to the ship of the messages that withdraw or replace the
 * question, oldest first: one more than the page. Read through
 * messages_fleet_id_question_id_idx, by the question id each stored at send
 * (decision 0068, B18), so a sealed fleet's are found too.
 */
export function inboxWithdrawalsStatement(fleetId: FleetId, { shipId, questionId, cursor, limit }: { shipId: ShipId; questionId: string } & PageQuery<DeliveryId>): Prisma.Sql {
  return Prisma.sql`
    SELECT d.id FROM messages m
    JOIN deliveries d ON d.fleet_id = m.fleet_id AND d.message_id = m.id
    WHERE m.fleet_id = ${fleetId}
      AND m.question_id = ${questionId}
      AND d.recipient_ship_id = ${shipId}
      ${cursor === undefined ? Prisma.empty : Prisma.sql`AND d.id > ${cursor}`}
    ORDER BY d.id ASC
    LIMIT ${limit + 1}`;
}

/**
 * The questions the ship asked another ship that wait for their answer, by
 * message id from after the cursor, one more than the page: the open
 * questions as a retire selects them (#1632), each with when it was asked and
 * the name of the ship it asked, looked up by their ids. No payload is read,
 * so a sealed fleet's are found the same.
 */
export function shipOpenQuestionsStatement(fleetId: FleetId, { shipId, cursor, limit }: { shipId: ShipId } & PageQuery<MessageId>): Prisma.Sql {
  return Prisma.sql`
    SELECT waiting."messageId", waiting."questionId", waiting."askedShipId", asked.name AS "askedName", asking.created_at AS "askedAt"
    FROM (${openQuestionsStatement(fleetId, { shipId, ...(cursor === undefined ? {} : { after: cursor }), limit: limit + 1 })}) waiting
    JOIN messages asking ON asking.fleet_id = ${fleetId} AND asking.id = waiting."messageId"
    JOIN ships asked ON asked.fleet_id = ${fleetId} AND asked.id = waiting."askedShipId"
    ORDER BY waiting."messageId" ASC`;
}

const shipOpenQuestionRows = z.array(z.object({ messageId: idSchema('message'), questionId: z.string(), askedShipId: idSchema('ship'), askedName: z.string(), askedAt: z.date() }));

/** Count ordinary plain questions in SQL. The payload rule merely selects possible approvals:
 * an escaped JSON key may contain a unicode escape, and a sealed payload may contain anything.
 * The domain checks the actual question convention for these candidates after unsealing. */
export function shipQuestionSummaryStatement(fleetId: FleetId, query: { shipId: ShipId; askedShipIds?: ReadonlySet<ShipId> }): Prisma.Sql {
  return Prisma.sql`
    WITH unresolved AS (
      SELECT waiting."messageId", waiting."questionId", waiting."askedShipId", asked.name AS "askedName", asking.created_at AS "askedAt",
        asking.content_type AS "contentType", asking.payload, asking.sealed_data_key_id AS "sealedDataKeyId", asking.sealed_nonce AS "sealedNonce",
        asking.sealed_ciphertext AS "sealedCiphertext", asking.sealed_payload_bytes AS "sealedPayloadBytes",
        (asking.payload IS NULL OR position('approval' IN asking.payload) > 0 OR position(chr(92) || 'u' IN asking.payload) > 0) AS "isCandidate"
      FROM (${openQuestionsStatement(fleetId, query)}) waiting
      JOIN messages asking ON asking.fleet_id = ${fleetId} AND asking.id = waiting."messageId"
      JOIN ships asked ON asked.fleet_id = ${fleetId} AND asked.id = waiting."askedShipId"
    ), known AS (
      SELECT count(*)::int AS total, min("messageId") AS oldest_id, count(DISTINCT "askedShipId") = 1 AS "isOneShip"
      FROM unresolved WHERE NOT "isCandidate"
    )
    SELECT 'known' AS kind, known.total, known."isOneShip", q."messageId", q."questionId", q."askedShipId", q."askedName", q."askedAt",
      NULL::text AS "contentType", NULL::text AS payload, NULL::text AS "sealedDataKeyId", NULL::bytea AS "sealedNonce", NULL::bytea AS "sealedCiphertext", NULL::int AS "sealedPayloadBytes"
    FROM known LEFT JOIN unresolved q ON q."messageId" = known.oldest_id
    UNION ALL
    SELECT 'candidate', NULL, NULL, q."messageId", q."questionId", q."askedShipId", q."askedName", q."askedAt",
      q."contentType", q.payload, q."sealedDataKeyId", q."sealedNonce", q."sealedCiphertext", q."sealedPayloadBytes"
    FROM unresolved q WHERE q."isCandidate"`;
}

const questionSummaryRows = z.array(z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('known'), total: z.int().nonnegative(), isOneShip: z.boolean(), messageId: idSchema('message').nullable(), questionId: z.string().nullable(), askedShipId: idSchema('ship').nullable(), askedName: z.string().nullable(), askedAt: z.date().nullable() }),
  shipOpenQuestionRows.element.extend({ kind: z.literal('candidate'), contentType: z.string(), payload: z.unknown(), sealedDataKeyId: z.unknown(), sealedNonce: z.unknown(), sealedCiphertext: z.unknown(), sealedPayloadBytes: z.unknown() }),
]));

/** What the inbox reads of a delivery to list it. */
const INBOX_ROW = { id: true, state: true, readAt: true, message: true } as const;

/**
 * Deliveries to the ship itself as its inbox lists them, in their order:
 * when each was done and by which reply (its last DeliveryAcknowledged), and
 * the ship's own replies to each, oldest first.
 */
async function inboxEntriesOf(
  db: Db,
  { fleetId, shipId, rows }: { fleetId: FleetId; shipId: ShipId; rows: Prisma.DeliveryGetPayload<{ select: typeof INBOX_ROW }>[] },
): Promise<InboxEntry<StoredPayload>[]> {
  const events = await deliveryHistory(db, { fleetId, deliveryIds: rows.map((row) => idSchema('delivery').parse(row.id)) });
  const acknowledged = new Map(events.filter((event) => event.type === 'DeliveryAcknowledged').toReversed().map((event) => [event.deliveryId, event]));
  const found = rows.map((row) => ({ row, message: toMessage(row.message) }));
  const party = await partiesOf(db, { fleetId, shipIds: found.map(({ message }) => message.senderShipId) });
  const replies = (
    await db.message.findMany({
      where: { fleetId, senderShipId: shipId, inReplyToMessageId: { in: found.map(({ message }) => message.id) } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    })
  ).map(toMessage);
  return found.map(({ row, message }) => {
    const deliveryId = idSchema('delivery').parse(row.id);
    const done = acknowledged.get(deliveryId);
    const reply = done?.details.reply;
    return {
      deliveryId,
      state: deliveryStateSchema.parse(row.state),
      readAt: row.readAt,
      doneAt: done?.occurredAt ?? null,
      repliedWith: typeof reply === 'string' ? idSchema('message').parse(reply) : null,
      replies: replies
        .filter((held) => held.inReplyToMessageId === message.id)
        .map((held) => ({ id: held.id, senderLeaseId: held.senderLeaseId, contentType: held.contentType, payload: held.payload, sentAt: held.createdAt })),
      message: {
        id: message.id,
        sender: party(message.senderShipId),
        senderLeaseId: message.senderLeaseId,
        inReplyTo: message.inReplyToMessageId,
        sentAt: message.createdAt,
        contentType: message.contentType,
        model: message.model,
        payload: message.payload,
      },
    };
  });
}

async function shipExists(db: Db, at: { fleetId: FleetId; shipId: ShipId }): Promise<boolean> {
  return (await db.ship.count({ where: { fleetId: at.fleetId, id: at.shipId } })) === 1;
}

/** Delivery history projects the single meeting read event through its exact changed set. */
async function deliveryHistory(db: Db, input: { fleetId: FleetId; deliveryIds: readonly DeliveryId[] }) {
  const { fleetId, deliveryIds } = input;
  const ordinary = await db.event.findMany({ where: { fleetId, deliveryId: { in: [...deliveryIds] }, type: { in: [...DELIVERY_HISTORY_TYPES] } }, orderBy: { seq: 'desc' } });
  const changed = await db.delivery.findMany({ where: { fleetId, id: { in: [...deliveryIds] }, acknowledgedByEventId: { not: null } }, select: { id: true, messageId: true, acknowledgedByEventId: true } });
  const eventIds = changed.flatMap((delivery) => delivery.acknowledgedByEventId === null ? [] : [delivery.acknowledgedByEventId]);
  const bulk = eventIds.length === 0 ? [] : await db.event.findMany({ where: { fleetId, id: { in: eventIds }, type: 'MeetingReadUpTo' } });
  const projected = bulk.flatMap((row) => changed.filter((delivery) => delivery.acknowledgedByEventId === row.id).map((delivery) => ({ ...toSequencedEvent(row), type: 'DeliveryAcknowledged' as const, deliveryId: idSchema('delivery').parse(delivery.id), messageId: idSchema('message').parse(delivery.messageId) })));
  return [...ordinary.map(toSequencedEvent), ...projected].toSorted((first, second) => second.seq - first.seq);
}

/** Each claim uses its own preceding starting prompt, not the ship's current crew request or lease. */
export function claimTrierarchsStatement(fleetId: FleetId, claimIds: readonly EventId[]): Prisma.Sql {
  return Prisma.sql`
    SELECT claim.id, CASE WHEN claimed.kind = 'trierarch' THEN claimed.name
                         WHEN issuer.kind = 'trierarch' THEN issuer.name END AS name
    FROM events claim
    JOIN ships claimed ON claimed.fleet_id = claim.fleet_id AND claimed.id = claim.ship_id
    LEFT JOIN LATERAL (
      SELECT prompt.actor_ship_id
      FROM events prompt
      WHERE prompt.fleet_id = claim.fleet_id AND prompt.ship_id = claim.ship_id
        AND prompt.type = 'StartingPromptIssued' AND prompt.seq < claim.seq
      ORDER BY prompt.seq DESC LIMIT 1
    ) issued ON true
    LEFT JOIN ships issuer ON issuer.fleet_id = claim.fleet_id AND issuer.id = issued.actor_ship_id
    WHERE claim.fleet_id = ${fleetId} AND claim.id IN (${Prisma.join(claimIds)}) AND claim.type = 'ShipClaimed'`;
}

async function claimTrierarchs(db: Db, of: { fleetId: FleetId; claimIds: readonly EventId[] }): Promise<ReadonlyMap<EventId, string | null>> {
  if (of.claimIds.length === 0) return new Map();
  const rows = z.array(z.object({ id: idSchema('event'), name: z.string().nullable() })).parse(
    await db.$queryRaw(claimTrierarchsStatement(of.fleetId, of.claimIds)),
  );
  return new Map(rows.map((row) => [row.id, row.name]));
}

/** The same parties as readsEvent, before either the page or its totals are read. */
function timelineReachWhere(reach: TimelineQuery['reach']): Prisma.Sql {
  if (reach === undefined || reach.kind === 'every') return Prisma.sql`TRUE`;
  const ships = [...reach.shipIds];
  return Prisma.sql`(m.id IS NULL AND (e.ship_id IS NULL OR e.ship_id = ANY(${ships}::text[]) OR e.type = ANY(${[...RULES_EVENTS]}::text[])))
    OR m.sender_ship_id = ANY(${ships}::text[])
    OR (m.selector_kind = 'ship' AND m.selector_ship_id = ANY(${ships}::text[]))
    OR (m.selector_kind IN ('type', 'meeting', 'label') AND e.ship_id = ANY(${ships}::text[]))
    OR (m.selector_kind = 'type' AND e.ship_id IS NULL AND m.selector_type = ANY(${[...reach.types]}::text[]))`;
}

const timelineCategorySchema = z.enum(TIMELINE_CATEGORIES.map(({ key }) => key));
const timelineWindowRows = z.array(z.object({
  ids: z.array(idSchema('event')),
  counts: z.array(z.object({ category: timelineCategorySchema, total: z.int().nonnegative() })),
  ships: z.array(idSchema('ship')),
  crewStatusChangedAt: z.date().nullable(),
}));

/** One indexed history window: With and reach affect the summary; Show and the cursor affect only the page. */
export function timelineWindowStatement(fleetId: FleetId, query: TimelineQuery & { before?: bigint }): Prisma.Sql {
  const { shipId, withShipId, categories, limit, before } = query;
  const classification = TIMELINE_CATEGORIES.map(({ key }) => Prisma.sql`WHEN e.type = ANY(${EVENT_TYPES.filter((type) => timelineCategoryOf(type) === key)}::text[]) THEN ${key}`);
  const withFilter = withShipId === undefined ? Prisma.sql`TRUE` : withShipId === shipId ? Prisma.sql`FALSE` : Prisma.sql`${withShipId} = ANY(parties)`;
  const showFilter = !categories?.length ? Prisma.sql`TRUE` : Prisma.sql`(category = ANY(${categories}::text[]) OR (is_claim AND 'messages' = ANY(${categories}::text[])))`;
  const cursorFilter = before === undefined ? Prisma.sql`TRUE` : Prisma.sql`seq < ${before}`;
  return Prisma.sql`
    WITH relevant AS (
      SELECT id, seq, type, occurred_at, ship_id, actor_ship_id, message_id FROM events WHERE fleet_id = ${fleetId} AND ship_id = ${shipId}
      UNION ALL
      SELECT id, seq, type, occurred_at, ship_id, actor_ship_id, message_id FROM events WHERE fleet_id = ${fleetId} AND actor_ship_id = ${shipId} AND ship_id IS DISTINCT FROM ${shipId}
    ), visible AS (
      SELECT e.id, e.seq, e.type, e.occurred_at, m.id AS message_id, m.in_reply_to_message_id AS parent_id,
        CASE ${Prisma.join(classification, ' ')} END AS category,
        ARRAY[e.ship_id, e.actor_ship_id, m.sender_ship_id, m.selector_ship_id] AS parties,
        COALESCE(e.type = 'MessageAccepted' AND lower(btrim(split_part(m.content_type, ';', 1))) <> ${PING_CONTENT_TYPE}, FALSE) AS is_accept,
        COALESCE(e.type = 'DeliveryHanded' AND e.ship_id = ${shipId} AND m.selector_kind = 'type' AND lower(btrim(split_part(m.content_type, ';', 1))) <> ${PING_CONTENT_TYPE}, FALSE) AS is_claim
      FROM relevant e LEFT JOIN messages m ON m.fleet_id = ${fleetId} AND m.id = e.message_id
      WHERE ${timelineReachWhere(query.reach)}
    ), matching AS (
      SELECT * FROM visible WHERE ${withFilter}
    ), cards AS (
      SELECT DISTINCT message_id, parent_id FROM matching WHERE is_accept OR is_claim
    ), row_counts AS (
      SELECT category, count(*) AS total FROM matching WHERE NOT is_accept GROUP BY category
      UNION ALL
      SELECT 'messages', count(*) FROM cards c WHERE NOT EXISTS (SELECT 1 FROM cards parent WHERE parent.message_id = c.parent_id)
    ), totals AS (
      SELECT category, sum(total)::int AS total FROM row_counts GROUP BY category
    )
    SELECT ARRAY(SELECT id FROM matching WHERE ${showFilter} AND ${cursorFilter} ORDER BY seq DESC LIMIT ${limit + 1}) AS ids,
      COALESCE((SELECT json_agg(totals) FROM totals), '[]'::json) AS counts,
      ARRAY(SELECT DISTINCT party FROM visible CROSS JOIN LATERAL unnest(parties) AS party WHERE party IS NOT NULL AND party <> ${shipId}) AS ships,
      (SELECT occurred_at FROM visible WHERE type = 'CrewStatusChanged' ORDER BY seq DESC LIMIT 1) AS "crewStatusChangedAt"`;
}

export function createPrismaShipHistory(db: Db): ShipHistory {
  return {
    timeline: async (fleetId, query) => {
      const { shipId, cursor, limit } = query;
      if (!(await shipExists(db, { fleetId, shipId }))) {
        return undefined;
      }
      const before = cursor === undefined ? undefined : (await db.event.findFirst({ where: { fleetId, id: cursor }, select: { seq: true } }))?.seq;
      // An unknown or pruned cursor begins no page, but does not erase the history's totals.
      const upper = cursor !== undefined && before === undefined ? 0n : before;
      const [window] = timelineWindowRows.parse(await db.$queryRaw(timelineWindowStatement(fleetId, { ...query, before: upper })));
      const counts = emptyTimelineCounts();
      for (const count of window?.counts ?? []) counts[count.category] = count.total;
      const newestFirst = await db.event.findMany({ where: { fleetId, id: { in: window?.ids ?? [] } }, orderBy: { seq: 'desc' } });
      const { items: rows, nextCursor } = pageOf(newestFirst, { limit, cursorOf: (row) => idSchema('event').parse(row.id) });
      const events = rows.map(toSequencedEvent);
      const messageIds = [...new Set(events.flatMap((event) => (event.messageId === undefined ? [] : [event.messageId])))];
      const [messageRows, trierarchs] = await Promise.all([
        db.message.findMany({ where: { fleetId, id: { in: messageIds } } }),
        claimTrierarchs(db, { fleetId, claimIds: events.filter((event) => event.type === 'ShipClaimed').map((event) => event.id) }),
      ]);
      const messages = new Map(
        messageRows
          .map(toMessage)
          .map((message) => [message.id, message]),
      );
      const party = await partiesOf(db, {
        fleetId,
        shipIds: [
          ...(window?.ships ?? []),
          ...events.flatMap((event) => [
            ...(event.actor.kind === 'ship' ? [event.actor.shipId] : []),
            ...(event.shipId === undefined ? [] : [event.shipId]),
          ]),
          ...[...messages.values()].flatMap(shipsNamedBy),
        ],
      });
      const labelTexts = await labelTextsOf(db, { fleetId, messages: messages.values() });
      const entries = events.map((event) => {
        const message = event.messageId === undefined ? undefined : messages.get(event.messageId);
        const trierarchName = trierarchs.get(event.id);
        return {
          seq: event.seq,
          id: event.id,
          type: event.type,
          occurredAt: event.occurredAt,
          actor: event.actor.kind === 'ship' ? party(event.actor.shipId) : null,
          signedInAccountId: event.actor.kind === 'ship' ? (event.actor.signedInAccountId ?? null) : null,
          ship: event.shipId === undefined ? null : party(event.shipId),
          message: message
            ? {
                id: message.id,
                sender: party(message.senderShipId),
                recipient: recipientOf(message.selector, { party, labelTexts }),
                contentType: message.contentType,
                model: message.model,
              }
            : null,
          details: trierarchName == null ? event.details : { ...event.details, trierarchName },
        };
      });
      return { items: entries, nextCursor, counts, ships: (window?.ships ?? []).map(party).sort((first, second) => first.name.localeCompare(second.name)), crewStatusChangedAt: window?.crewStatusChangedAt ?? null };
    },

    messages: async (fleetId, { shipId, cursor, limit }) => {
      if (!(await shipExists(db, { fleetId, shipId }))) {
        return undefined;
      }
      // The messages it sent, those sent to it and those it claimed as a ship
      // of their type, each read newest first through its own index, then
      // merged: an OR would read every message of the ship to sort them. A
      // message to a type shows on the page of each ship that claimed it,
      // which only the event log remembers once another ship holds it. A
      // contribution to a meeting is left out: the meeting's read shows it,
      // with a delivery for each participant (decision 0061).
      const before = cursor === undefined ? {} : { lt: cursor };
      const [sent, sentTo, claimed] = await Promise.all([
        db.message.findMany({ where: { fleetId, senderShipId: shipId, selectorKind: { not: 'meeting' }, id: before }, select: { id: true }, orderBy: { id: 'desc' }, take: limit + 1 }),
        db.message.findMany({ where: { fleetId, selectorShipId: shipId, id: before }, select: { id: true }, orderBy: { id: 'desc' }, take: limit + 1 }),
        db.$queryRaw`
          SELECT DISTINCT message_id AS id FROM events
          WHERE fleet_id = ${fleetId} AND type = 'DeliveryHanded' AND ship_id = ${shipId}
            AND (${cursor ?? null}::text IS NULL OR message_id < ${cursor ?? null})
          ORDER BY message_id DESC
          LIMIT ${limit + 1}`.then((claimedRows) => z.array(z.object({ id: idSchema('message') })).parse(claimedRows)),
      ]);
      const newestFirst = [...new Set([...sent, ...sentTo, ...claimed].map((row) => idSchema('message').parse(row.id)))].sort().reverse();
      const page = pageOf(newestFirst, { limit, cursorOf: (id) => id });
      const rows = await db.message.findMany({
        where: { fleetId, id: { in: page.items }, selectorKind: { not: 'meeting' } },
        orderBy: { id: 'desc' },
      });
      const deliveryIds = await firstDeliveryIds(db, { fleetId, messageIds: page.items });
      const deliveries = await db.delivery.findMany({ where: { fleetId, id: { in: deliveryIds } }, select: { ...DELIVERY_SELECT, messageId: true } });
      const byMessage = new Map(deliveries.map((delivery) => [delivery.messageId, delivery]));
      const found = rows.map((row) => ({ message: toMessage(row), delivery: onlyDelivery({ id: row.id, deliveries: [byMessage.get(row.id)] }) }));
      const party = await partiesOf(db, {
        fleetId,
        shipIds: found.flatMap(({ message, delivery }) => [
          ...shipsNamedBy(message),
          ...(delivery.claimedByShipId === null ? [] : [delivery.claimedByShipId]),
        ]),
      });
      const labelTexts = await labelTextsOf(db, { fleetId, messages: found.map(({ message }) => message) });
      return { items: found.map((each) => historyMessageOf(each, { party, labelTexts })), nextCursor: page.nextCursor };
    },

    openQuestions: async (fleetId, query) => {
      if (!(await shipExists(db, { fleetId, shipId: query.shipId }))) {
        return undefined;
      }
      const rows = shipOpenQuestionRows.parse(await db.$queryRaw(shipOpenQuestionsStatement(fleetId, query)));
      const page = pageOf(rows, { limit: query.limit, cursorOf: (row) => row.messageId });
      return {
        items: page.items.map(({ messageId, questionId, askedShipId, askedName, askedAt }) => ({ messageId, questionId, asked: { id: askedShipId, name: askedName }, askedAt })),
        nextCursor: page.nextCursor,
      };
    },

    openQuestionSummary: async (fleetId, query) => {
      if (!(await shipExists(db, { fleetId, shipId: query.shipId }))) return undefined;
      const rows = questionSummaryRows.parse(await db.$queryRaw(shipQuestionSummaryStatement(fleetId, query)));
      const known = rows.find((row) => row.kind === 'known');
      const oldest = known?.messageId != null && known.questionId !== null && known.askedShipId !== null && known.askedName !== null && known.askedAt !== null
        ? { messageId: known.messageId, questionId: known.questionId, asked: { id: known.askedShipId, name: known.askedName }, askedAt: known.askedAt } : null;
      return {
        knownQuestions: { count: known?.total ?? 0, oldest, isOneShip: known?.isOneShip ?? false },
        candidates: rows.flatMap((row) => row.kind === 'candidate' ? [{ id: row.messageId, messageId: row.messageId, questionId: row.questionId, asked: { id: row.askedShipId, name: row.askedName }, askedAt: row.askedAt, contentType: row.contentType, payload: storedPayloadOf(row) }] : []),
      };
    },

    messageCards: async (fleetId, messageIds) => {
      if (messageIds.length === 0) return [];
      const [rows, deliveryIds, counts] = await Promise.all([
        db.message.findMany({ where: { fleetId, id: { in: [...messageIds] } } }),
        firstDeliveryIds(db, { fleetId, messageIds }),
        db.delivery.groupBy({ by: ['messageId'], where: { fleetId, messageId: { in: [...messageIds] } }, _count: { _all: true } }),
      ]);
      const [deliveries, events] = await Promise.all([
        db.delivery.findMany({ where: { fleetId, id: { in: deliveryIds } }, select: { ...DELIVERY_SELECT, messageId: true } }),
        deliveryHistory(db, { fleetId, deliveryIds }),
      ]);
      const byMessage = new Map(deliveries.map((row) => [row.messageId, row]));
      const countsByMessage = new Map(counts.map((row) => [row.messageId, row._count._all]));
      const byId = new Map(rows.map((row) => [row.id, toMessage(row)]));
      const found = messageIds.flatMap((id) => {
        const message = byId.get(id);
        const delivery = byMessage.get(id);
        return message === undefined || delivery === undefined ? [] : [{ message, delivery: deliveryRow.parse(delivery) }];
      });
      const [party, labelTexts] = await Promise.all([
        partiesOf(db, { fleetId, shipIds: found.flatMap(({ message, delivery }) => [...shipsNamedBy(message), ...(delivery.claimedByShipId === null ? [] : [delivery.claimedByShipId])]) }),
        labelTextsOf(db, { fleetId, messages: found.map(({ message }) => message) }),
      ]);
      const stepsByDelivery = new Map<DeliveryId, DeliveryStateStep[]>();
      for (const event of events) {
        if (event.deliveryId === undefined || !isDeliveryChangeType(event.type)) continue;
        const steps = stepsByDelivery.get(event.deliveryId) ?? [];
        steps.push({ type: event.type, occurredAt: event.occurredAt, isAgain: event.details.again === true, isOnceMore: event.details.onceMore === true });
        stepsByDelivery.set(event.deliveryId, steps);
      }
      return found.map(({ message, delivery }) => {
        const card = historyMessageOf({ message, delivery }, { party, labelTexts });
        return { ...card, deliveryCount: countsByMessage.get(message.id) ?? 0, delivery: { ...card.delivery, since: deliverySinceOf(stepsByDelivery.get(delivery.id) ?? []) } };
      });
    },

    message: async (fleetId, messageId) => {
      const [row, deliveryCount] = await Promise.all([
        db.message.findFirst({
          where: { fleetId, id: messageId },
          include: { deliveries: { select: { ...DELIVERY_SELECT, claimedByLeaseId: true, recipientShipId: true }, orderBy: { id: 'asc' }, take: 1 } },
        }),
        db.delivery.count({ where: { fleetId, messageId } }),
      ]);
      if (!row) {
        return undefined;
      }
      const message = toMessage(row);
      const delivery = onlyDelivery(row);
      const events = await deliveryHistory(db, { fleetId, deliveryIds: [delivery.id] });
      const leaseId = await leaseOfDelivery(db, { fleetId, delivery: deliveryLeaseRow.parse(row.deliveries[0]) });
      const leases = await wayLeases(db, {
        fleetId,
        leaseIds: [
          ...events.flatMap((event) => (typeof event.details.leaseId === 'string' ? [event.details.leaseId] : [])),
          ...(leaseId === null ? [] : [leaseId]),
        ],
      });
      const replies = (
        await db.message.findMany({ where: { fleetId, inReplyToMessageId: message.id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })
      ).map(toMessage);
      const party = await partiesOf(db, {
        fleetId,
        shipIds: [
          ...shipsNamedBy(message),
          ...(delivery.claimedByShipId === null ? [] : [delivery.claimedByShipId]),
          ...events.flatMap((event) => (event.shipId === undefined ? [] : [event.shipId])),
          ...replies.map((reply) => reply.senderShipId),
          ...[...leases.values()].flatMap(({ trierarch }) => (trierarch ? [trierarch.id] : [])),
        ],
      });
      const labelTexts = await labelTextsOf(db, { fleetId, messages: [message] });
      return {
        ...historyMessageOf({ message, delivery }, { party, labelTexts }),
        history: events.flatMap((event) => deliveryStepOf(event, { party, leases })),
        deliveryCount,
        replies: replies.map((reply) => ({ id: reply.id, sender: party(reply.senderShipId), sentAt: reply.createdAt })),
        lease: (leaseId === null ? undefined : leases.get(leaseId)) ?? null,
        overdue: await standingOverdue(db, { fleetId, deliveryId: delivery.id }),
        crew: leaseId === null ? null : await crewOfLease(db, { fleetId, leaseId }),
      };
    },

    messageDeliveries: async (fleetId, { messageId, cursor, limit }) => {
      // Through deliveries_fleet_id_message_id_id_idx: a page costs the same however many ships a label reached.
      const page = pageOf(
        await db.delivery.findMany({
          where: { fleetId, messageId, ...(cursor === undefined ? {} : { id: { gt: cursor } }) },
          select: { id: true, state: true, recipientShipId: true, claimedByShipId: true },
          orderBy: { id: 'asc' },
          take: limit + 1,
        }),
        { limit, cursorOf: (row) => idSchema('delivery').parse(row.id) },
      );
      const rows = page.items.map((row) => ({ id: idSchema('delivery').parse(row.id), state: deliveryStateSchema.parse(row.state), shipId: idSchema('ship').nullable().parse(row.recipientShipId ?? row.claimedByShipId) }));
      const [events, party, reports] = await Promise.all([
        deliveryHistory(db, { fleetId, deliveryIds: rows.map((row) => row.id) }),
        partiesOf(db, { fleetId, shipIds: rows.flatMap((row) => (row.shipId === null ? [] : [row.shipId])) }),
        db.$queryRaw<unknown[]>`SELECT ship_id, report_state, report_note, reported_at, report_changed_at,
          report_task, report_step_at, report_step_of, NULL::jsonb AS report_details, 0 AS report_details_version
          FROM leases WHERE fleet_id = ${fleetId} AND ended_at IS NULL
          AND ship_id IN (${Prisma.join(['', ...rows.flatMap((row) => row.shipId === null ? [] : [row.shipId])])})`,
      ]);
      const reportByShip = new Map(reports.map((row) => [z.object({ ship_id: idSchema('ship') }).parse(row).ship_id, toShipReport(row)]));
      const steps = events;
      return {
        items: rows.map((row) => ({
          id: row.id,
          ship: row.shipId === null ? null : party(row.shipId),
          state: row.state,
          report: row.shipId === null ? null : reportByShip.get(row.shipId) ?? null,
          steps: steps.flatMap(({ deliveryId, type, occurredAt, details }) =>
            deliveryId === row.id && isDeliveryChangeType(type) ? [{ type, occurredAt, isAgain: details.again === true, isOnceMore: details.onceMore === true }] : [],
          ),
        })),
        nextCursor: page.nextCursor,
      };
    },

    messageParties: async (fleetId, messageIds) => {
      const deliveryIds = await firstDeliveryIds(db, { fleetId, messageIds });
      const rows = await db.delivery.findMany({
        where: { fleetId, id: { in: deliveryIds } },
        select: { messageId: true, recipientShipId: true, recipientType: true, claimedByShipId: true, message: { select: { senderShipId: true } } },
      });
      return new Map(
        rows.map((row) => [
          idSchema('message').parse(row.messageId),
          {
            senderId: idSchema('ship').parse(row.message.senderShipId),
            recipient: row.recipientShipId === null ? { kind: 'type', type: z.string().parse(row.recipientType) } : { kind: 'ship', shipId: idSchema('ship').parse(row.recipientShipId) },
            claimedBy: row.claimedByShipId === null ? null : idSchema('ship').parse(row.claimedByShipId),
          },
        ]),
      );
    },

    openInboxCount: (fleetId, { shipId, senderIds }) =>
      db.delivery.count({
        where: {
          fleetId,
          recipientShipId: shipId,
          state: { in: DELIVERY_STATES.filter((state) => isKeptBy('open', state)) },
          ...(senderIds === undefined ? {} : { message: { senderShipId: { in: [...senderIds] } } }),
        },
      }),

    inbox: async (fleetId, { shipId, filter, cursor, limit }) => {
      const page = pageOf(
        await db.delivery.findMany({
          where: {
            fleetId,
            recipientShipId: shipId,
            state: { in: DELIVERY_STATES.filter((state) => isKeptBy(filter, state)) },
            ...(cursor === undefined ? {} : { id: { lt: cursor } }),
          },
          select: INBOX_ROW,
          orderBy: { id: 'desc' },
          take: limit + 1,
        }),
        { limit, cursorOf: (row) => idSchema('delivery').parse(row.id) },
      );
      return { items: await inboxEntriesOf(db, { fleetId, shipId, rows: page.items }), nextCursor: page.nextCursor };
    },

    inboxMessage: async (fleetId, { shipId, deliveryId }) => {
      const row = await db.delivery.findFirst({ where: { fleetId, id: deliveryId, recipientShipId: shipId }, select: INBOX_ROW });
      return row ? (await inboxEntriesOf(db, { fleetId, shipId, rows: [row] }))[0] : undefined;
    },

    inboxWithdrawals: async (fleetId, { shipId, questionId, cursor, limit }) => {
      const ids = z.array(z.object({ id: idSchema('delivery') })).parse(await db.$queryRaw(inboxWithdrawalsStatement(fleetId, { shipId, questionId, cursor, limit })));
      const page = pageOf(ids, { limit, cursorOf: (row) => row.id });
      const rows = await db.delivery.findMany({ where: { fleetId, id: { in: page.items.map((row) => row.id) } }, select: INBOX_ROW, orderBy: { id: 'asc' } });
      const entries = await inboxEntriesOf(db, { fleetId, shipId, rows });
      return { items: entries, nextCursor: page.nextCursor };
    },

    needsAttention: async (fleetId, { shipId, state, cursor, limit }) => {
      // Ordered by since when, each delivery's last DeliveryUndeliverable or
      // DeliveryNotHandled, whose place in the stream also places the cursor:
      // a cursor dismissed meanwhile keeps its event. A delivery the fleet
      // never listed starts no page: nothing comes after it.
      const after =
        cursor === undefined
          ? null
          : ((
              await db.event.findFirst({
                where: { fleetId, deliveryId: cursor, type: { in: ['DeliveryUndeliverable', 'DeliveryNotHandled'] } },
                orderBy: { seq: 'desc' },
                select: { seq: true },
              })
            )?.seq ?? null);
      if (cursor !== undefined && after === null) {
        return { items: [], nextCursor: null };
      }
      const pageIds = z.array(z.object({ id: idSchema('delivery') })).parse(
        await db.$queryRaw`
          SELECT d.id FROM deliveries d
          CROSS JOIN LATERAL (
            SELECT e.seq, e.ship_id FROM events e
            WHERE e.fleet_id = d.fleet_id AND e.delivery_id = d.id AND e.type IN ('DeliveryUndeliverable', 'DeliveryNotHandled')
            ORDER BY e.seq DESC LIMIT 1) since
          WHERE d.fleet_id = ${fleetId} AND d.state IN ('undeliverable', 'notHandled')
            AND (${state ?? null}::text IS NULL OR d.state::text = ${state ?? null})
            AND (${shipId ?? null}::text IS NULL OR since.ship_id = ${shipId ?? null})
            AND (${after}::bigint IS NULL OR since.seq > ${after})
          ORDER BY since.seq
          LIMIT ${limit + 1}`,
      );
      const page = pageOf(pageIds, { limit, cursorOf: (row) => row.id });
      const rows = await db.delivery.findMany({
        where: { fleetId, id: { in: page.items.map((row) => row.id) } },
        select: { id: true, state: true, attempts: true, handOverNumber: true, message: true },
      });
      // Since when each needs attention: its last DeliveryUndeliverable or
      // DeliveryNotHandled, whose place in the stream also orders the list,
      // oldest first.
      const events = (
        await db.event.findMany({
          where: { fleetId, type: { in: ['DeliveryUndeliverable', 'DeliveryNotHandled'] }, deliveryId: { in: rows.map((row) => row.id) } },
          orderBy: { seq: 'asc' },
        })
      ).map(toSequencedEvent);
      const since = new Map(events.map((event) => [event.deliveryId, event]));
      const found = rows.map((row) => {
        const deliveryId = idSchema('delivery').parse(row.id);
        const event = since.get(deliveryId);
        if (!event?.shipId || (row.state !== 'undeliverable' && row.state !== 'notHandled')) {
          throw new Error(`Delivery ${deliveryId} in Needs attention has no DeliveryUndeliverable or DeliveryNotHandled by a ship`);
        }
        return { deliveryId, state: row.state, attempts: row.attempts, isPushed: row.handOverNumber !== null, message: toMessage(row.message), event, shipId: event.shipId };
      });
      const party = await partiesOf(db, { fleetId, shipIds: found.flatMap(({ message, shipId }) => [...shipsNamedBy(message), shipId]) });
      const labelTexts = await labelTextsOf(db, { fleetId, messages: found.map(({ message }) => message) });
      const items = found
        .sort((first, second) => first.event.seq - second.event.seq)
        .map(({ deliveryId, state, attempts, isPushed, message, event, shipId: sinceShipId }) => ({
          deliveryId,
          state,
          attempts,
          isPushed,
          since: event.occurredAt,
          reason: typeof event.details.reason === 'string' ? event.details.reason : null,
          ship: party(sinceShipId),
          message: {
            id: message.id,
            sender: party(message.senderShipId),
            senderLeaseId: message.senderLeaseId,
            recipient: recipientOf(message.selector, { party, labelTexts }),
            inReplyTo: message.inReplyToMessageId,
            sentAt: message.createdAt,
            contentType: message.contentType,
            model: message.model,
            payload: message.payload,
          },
        }));
      return { items, nextCursor: page.nextCursor };
    },

    shipWay: async (fleetId, shipId) => {
      const ship = await db.ship.findFirst({ where: { fleetId, id: shipId }, select: { id: true } });
      if (!ship) {
        return undefined;
      }
      const open = await db.lease.findFirst({ where: { fleetId, shipId, endedAt: null }, select: { id: true } });
      if (!open) {
        return { lease: null, waiting: [] };
      }
      const leaseId = idSchema('lease').parse(open.id);
      // What waits for it as the clocks count it (overdue.ts): in flight with
      // its open lease, or pending for it or, reachable, for its type.
      const waiting = z.array(z.object({ messageId: idSchema('message') })).parse(
        await db.$queryRaw`
          SELECT d.message_id AS "messageId"
          FROM deliveries d
          JOIN ships s ON s.fleet_id = d.fleet_id AND s.id = ${shipId}
          WHERE d.fleet_id = ${fleetId} AND (
            (d.state IN ('received', 'handed') AND d.claimed_by_lease_id = ${leaseId})
            OR (d.state = 'pending' AND (
              d.recipient_ship_id = s.id
              OR (d.recipient_type = s.type AND (cardinality(d.reachable_ship_ids) = 0 OR s.id = ANY(d.reachable_ship_ids))))))
          ORDER BY d.created_at, d.message_id`,
      );
      const lease = (await wayLeases(db, { fleetId, leaseIds: [leaseId] })).get(leaseId) ?? null;
      return { lease, waiting: waiting.map((row) => row.messageId) };
    },
  };
}

/** What a message read takes of its delivery to find its lease. */
const deliveryLeaseRow = z.object({
  id: idSchema('delivery'),
  state: deliveryStateSchema,
  claimedByLeaseId: idSchema('lease').nullable(),
  recipientShipId: idSchema('ship').nullable(),
});

/** The lease that holds the delivery, or the open lease of the one ship a pending delivery waits for. */
async function leaseOfDelivery(db: Db, of: { fleetId: FleetId; delivery: z.infer<typeof deliveryLeaseRow> }): Promise<LeaseId | null> {
  const { fleetId, delivery } = of;
  if (delivery.claimedByLeaseId !== null) {
    return delivery.claimedByLeaseId;
  }
  if (delivery.state !== 'pending' || delivery.recipientShipId === null) {
    return null;
  }
  const open = await db.lease.findFirst({ where: { fleetId, shipId: delivery.recipientShipId, endedAt: null }, select: { id: true } });
  return open ? idSchema('lease').parse(open.id) : null;
}

const wayLeaseRow = z.object({
  id: idSchema('lease'),
  location: locationKindSchema,
  locationDescription: z.string().nullable(),
  harness: z.string().nullable(),
  isPushed: z.boolean(),
  waker: leaseWakerSchema.nullable(),
  isEnded: z.boolean(),
  turn: turnStateSchema.nullable(),
  turnAt: z.date().nullable(),
  crewedById: idSchema('ship').nullable(),
  crewedByName: z.string().nullable(),
  crewedByKind: z.string().nullable(),
  endReason: z.string().nullable(),
});

/**
 * The leases a delivery's way names: where each session ran, its trierarch
 * (the ship other than argo whose starting prompt its crew claimed with),
 * whether it was pushed, its turn, and why it ended.
 */
async function wayLeases(db: Db, of: { fleetId: FleetId; leaseIds: string[] }): Promise<Map<string, WayLease>> {
  const leaseIds = [...new Set(of.leaseIds)];
  if (leaseIds.length === 0) {
    return new Map();
  }
  const rows = z.array(wayLeaseRow).parse(
    await db.$queryRaw`
      SELECT l.id, l.location::text AS location, l.location_description AS "locationDescription", l.harness,
             l.pushed_at IS NOT NULL AS "isPushed", l.waker::text AS waker, l.ended_at IS NOT NULL AS "isEnded",
             l.turn::text AS turn, l.turn_at AS "turnAt",
             cb.id AS "crewedById", cb.name AS "crewedByName", cb.kind AS "crewedByKind",
             (SELECT r.details->>'reason' FROM events r
              WHERE r.fleet_id = l.fleet_id AND r.ship_id = l.ship_id AND r.type = 'LeaseRevoked' AND r.details->>'leaseId' = l.id
              ORDER BY r.seq DESC LIMIT 1) AS "endReason"
      FROM leases l
      LEFT JOIN LATERAL (
        SELECT a.id, a.name, a.kind::text AS kind
        FROM events e
        JOIN ships a ON a.fleet_id = e.fleet_id AND a.id = e.actor_ship_id
        WHERE e.fleet_id = l.fleet_id AND e.ship_id = l.ship_id
          AND e.type = 'StartingPromptIssued' AND e.occurred_at <= l.started_at
        ORDER BY e.seq DESC
        LIMIT 1) cb ON true
      WHERE l.fleet_id = ${of.fleetId} AND l.id IN (${Prisma.join(leaseIds)})`,
  );
  return new Map(
    rows.map((row): [string, WayLease] => [
      row.id,
      {
        location: { kind: row.location, description: row.locationDescription },
        harness: row.harness,
        trierarch:
          row.crewedById !== null && row.crewedByName !== null && row.crewedByKind !== 'operator' ? { id: row.crewedById, name: row.crewedByName } : null,
        isPushed: row.isPushed,
        waker: row.waker,
        isEnded: row.isEnded,
        endReason: leaseEndReasonSchema.nullable().catch(null).parse(row.endReason),
        turn: row.turn !== null && row.turnAt !== null ? { state: row.turn, at: row.turnAt } : null,
      },
    ]),
  );
}

/** The newest overdue clock argo was told of that still stands for the delivery: still in that state, on that open lease. */
async function standingOverdue(db: Db, of: { fleetId: FleetId; deliveryId: string }): Promise<StandingOverdue | null> {
  const told = await db.overdueDelivery.findMany({
    where: { fleetId: of.fleetId, deliveryId: of.deliveryId, lease: { endedAt: null } },
    include: { delivery: { select: { state: true, claimedByLeaseId: true } } },
    orderBy: { toldAt: 'desc' },
  });
  const standing = told.find((row) => row.delivery.state === row.state && (row.state === 'pending' || row.delivery.claimedByLeaseId === row.leaseId));
  if (!standing) {
    return null;
  }
  const { clock, minutes, toldAt } = overdueRow.parse(standing);
  return { clock, minutes, toldAt };
}

/** How the trierarch says the crew of the lease's ship stands, once it says. */
async function crewOfLease(db: Db, of: { fleetId: FleetId; leaseId: LeaseId }): Promise<WayCrew | null> {
  const lease = await db.lease.findFirst({ where: { fleetId: of.fleetId, id: of.leaseId }, select: { shipId: true } });
  const request = lease && (await db.crewRequest.findFirst({ where: { fleetId: of.fleetId, shipId: lease.shipId } }));
  return request?.status ? { status: crewStatusSchema.parse(request.status), attempt: request.attempt, startedAt: request.sessionStartedAt } : null;
}

/**
 * The ship history reads on a fleet with a long history (holding scale, H3):
 * each request path's statements on messages, deliveries and events, by plan.
 */
import { idSchema } from '@aeolus-fleet/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaShipHistory, timelineWindowStatement } from '../src/adapters/prisma/history.js';
import { readsEvent, type ReadReach } from '../src/domain/registry/read-reach.js';
import { partiesOf } from '../src/domain/shared/history.js';
import { assertIndexedPlan } from './support/assert-indexed-plan.js';
import { createPostgresCore, type PostgresCore } from './support/postgres-core.js';
import { SCALE_MESSAGES, seedScaleHistory, type ScaleHistory } from './support/scale-history.js';
import { plansOf, scansIn } from './support/statement-plans.js';

let core: PostgresCore;
let scale: ScaleHistory;

beforeAll(async () => {
  core = await createPostgresCore();
  scale = await seedScaleHistory(core);
}, 600_000);

afterAll(async () => {
  await core.close();
});

/** The statements `read` runs on the history tables that scan one of them, by table. */
async function scansOf(read: (history: ReturnType<typeof createPrismaShipHistory>) => Promise<unknown>): Promise<string[]> {
  const plans = await plansOf(core, ({ client }) => read(createPrismaShipHistory(client)));
  expect(plans.length).toBeGreaterThan(0);
  return scansIn(plans).flatMap(({ tables }) => tables);
}

describe('the ship history reads on a fleet with 120,000 messages', () => {
  const ship = () => scale.shipId(42);
  const message = () => idSchema('message').parse(scale.messageId(SCALE_MESSAGES / 2));
  const delivery = () => idSchema('delivery').parse(scale.deliveryId(SCALE_MESSAGES / 2));

  it('fleet.shipTimeline pages a ship\'s events through its indexes', async () => {
    expect(await scansOf((history) => history.timeline(scale.fleetId, { shipId: ship(), limit: 20 }))).toEqual([]);
  });

  it('filters the timeline and counts its retained history through indexed event and message reads', async () => {
    const query = { shipId: ship(), categories: ['messages'] as const, limit: 20 };
    await assertIndexedPlan(core.prisma, timelineWindowStatement(scale.fleetId, query));
    const history = createPrismaShipHistory(core.prisma);
    const first = await history.timeline(scale.fleetId, query);
    expect(first?.items.every((entry) => entry.type === 'MessageAccepted' || entry.type === 'DeliveryHanded')).toBe(true);
    expect(first?.counts.messages).toBeGreaterThanOrEqual(first?.items.length ?? 0);
    const older = await history.timeline(scale.fleetId, { ...query, cursor: first?.nextCursor ?? undefined });
    expect(older?.counts).toEqual(first?.counts);

    const reach: ReadReach = { kind: 'some', shipIds: new Set([ship()]), types: new Set() };
    const restricted = { ...query, reach };
    await assertIndexedPlan(core.prisma, timelineWindowStatement(scale.fleetId, restricted));
    const readable = await history.timeline(scale.fleetId, restricted);
    expect(readable?.items.every((entry) => readsEvent(reach, { type: entry.type, shipId: entry.ship?.id ?? null, message: entry.message && partiesOf(entry.message, entry.ship) }))).toBe(true);
  });

  it('fleet.shipMessages pages a ship\'s messages through its indexes', async () => {
    expect(await scansOf((history) => history.messages(scale.fleetId, { shipId: ship(), limit: 20 }))).toEqual([]);
  });

  it('fleet.shipOpenQuestions pages a ship\'s open questions through their indexes', async () => {
    expect(await scansOf((history) => history.openQuestions(scale.fleetId, { shipId: ship(), limit: 20 }))).toEqual([]);
  });

  it('fleet.message, fleet.messageDeliveries, ship.sentMessage and fleet.shipWay read one message through its indexes', async () => {
    expect(await scansOf((history) => history.message(scale.fleetId, message()))).toEqual([]);
  });

  it('reads a page of distinct message cards through indexed batch reads', async () => {
    const ids = Array.from({ length: 20 }, (_, offset) => idSchema('message').parse(scale.messageId(SCALE_MESSAGES / 2 + offset)));
    const one = await plansOf(core, ({ client }) => createPrismaShipHistory(client).messageCards(scale.fleetId, ids.slice(0, 1)));
    const page = await plansOf(core, ({ client }) => createPrismaShipHistory(client).messageCards(scale.fleetId, ids));
    expect(scansIn(page)).toEqual([]);
    expect(page).toHaveLength(one.length);
    const cards = await createPrismaShipHistory(core.prisma).messageCards(scale.fleetId, ids);
    expect(cards.map((card) => card.id)).toEqual(ids);
  });

  it('fleet.messageDeliveries pages a message\'s deliveries through its indexes', async () => {
    expect(await scansOf((history) => history.messageDeliveries(scale.fleetId, { messageId: message(), limit: 20 }))).toEqual([]);
  });

  it('fleet.events, fleet.follow and the report tasks read a page\'s message parties through their indexes', async () => {
    expect(await scansOf((history) => history.messageParties(scale.fleetId, [message()]))).toEqual([]);
  });

  it('fleet.inboxCount counts a ship\'s open inbox through its indexes', async () => {
    expect(await scansOf((history) => history.openInboxCount(scale.fleetId, { shipId: ship(), senderIds: new Set([scale.shipId(35)]) }))).toEqual([]);
  });

  it.each(['open', 'done', 'all'] as const)('fleet.inbox pages the %s inbox of a ship through its indexes', async (filter) => {
    expect(await scansOf((history) => history.inbox(scale.fleetId, { shipId: ship(), filter, limit: 20 }))).toEqual([]);
  });

  it('fleet.inboxMessage reads one inbox entry through its indexes', async () => {
    expect(await scansOf((history) => history.inboxMessage(scale.fleetId, { shipId: scale.shipId(1 + ((SCALE_MESSAGES / 2 + 7) % 2_999)), deliveryId: delivery() }))).toEqual([]);
  });

  it('fleet.inboxWithdrawals pages a question\'s withdrawals through its indexes', async () => {
    expect(await scansOf((history) => history.inboxWithdrawals(scale.fleetId, { shipId: ship(), questionId: 'a-question', limit: 20 }))).toEqual([]);
  });

  it('fleet.needsAttention pages the fleet\'s deliveries that need attention through their indexes', async () => {
    expect(await scansOf((history) => history.needsAttention(scale.fleetId, { limit: 20 }))).toEqual([]);
  });

  it('fleet.needsAttention pages one ship\'s deliveries that need attention through their indexes', async () => {
    expect(await scansOf((history) => history.needsAttention(scale.fleetId, { shipId: ship(), state: 'undeliverable', limit: 20 }))).toEqual([]);
  });

  it('fleet.shipWay reads a ship\'s waiting deliveries through their indexes', async () => {
    expect(await scansOf((history) => history.shipWay(scale.fleetId, ship()))).toEqual([]);
  });
});

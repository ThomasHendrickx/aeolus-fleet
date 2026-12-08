import { createIdGenerator, SCOPES, type FleetId, type MessageId, type ShipId } from '@aeolus-fleet/common';
import { createTRPCClient, httpBatchLink, TRPCClientError, type TRPCClient } from '@trpc/client';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createPrismaClient, type PrismaClient } from '../src/adapters/prisma/client.js';
import { Prisma } from '../src/adapters/prisma/generated/client.js';
import { createApp } from '../src/app.js';
import type { ShipCaller } from '../src/domain/shared/caller.js';
import type { AppRouter } from '../src/index.js';
import { createUseCases, type UseCases } from '../src/wiring.js';
import { FLEET_URL } from './support/core-fixtures.js';
import { createMigratedDatabase } from '../src/testing/database.js';
import { OPERATOR } from '../src/testing/fleet.js';
import { newKey } from '../src/testing/keys.js';
import { createTestClock } from './support/postgres-core.js';
import { unwrap } from '../src/testing/result.js';
import { aCrewSettings } from './support/crew-fixtures.js';
import { withOperatorLogin } from './support/operator-login.js';

// The installation API from HTTP to Postgres and back: a hosting service such
// as the account app creates, describes and deletes fleets with the installation token.

const INSTALLATION_TOKEN = 'aeolus_installation_test_0123456789abcdef';
const clock = createTestClock('2026-10-04T12:00:00.000Z');

let databaseUrl: string;
let database: PrismaClient;
let core: UseCases;
let hosting: FastifyInstance;
let selfHosted: FastifyInstance;
let hostingAddress: string;
let selfHostedAddress: string;
let homeFleet: FleetId;

beforeAll(async () => {
  databaseUrl = await createMigratedDatabase();
  database = createPrismaClient(databaseUrl);
  core = createUseCases({ prisma: database, clock });
  ({ fleetId: homeFleet } = unwrap(await withOperatorLogin(database, core.initialiseFleet({ name: 'home fleet' }))));
  hosting = createApp({ databaseUrl, publicUrl: FLEET_URL, clock, logger: false, installationToken: INSTALLATION_TOKEN });
  hostingAddress = await hosting.listen({ host: '127.0.0.1', port: 0 });
  selfHosted = createApp({ databaseUrl, publicUrl: FLEET_URL, clock, logger: false });
  selfHostedAddress = await selfHosted.listen({ host: '127.0.0.1', port: 0 });
});

afterAll(async () => {
  await hosting.close();
  await selfHosted.close();
  await database.$disconnect();
});

function client(address: string, token?: string): TRPCClient<AppRouter> {
  const headers: Record<string, string> = token === undefined ? {} : { 'x-aeolus-installation-token': token };
  return createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: `${address}/trpc`, headers })] });
}

const installation = () => client(hostingAddress, INSTALLATION_TOKEN).installation.fleets;

/** The tRPC error code a call fails with; undefined when it succeeds. */
async function codeOf(call: Promise<unknown>): Promise<string | undefined> {
  try {
    await call;
  } catch (error) {
    if (error instanceof TRPCClientError) {
      return z.object({ code: z.string() }).safeParse(error.data).data?.code;
    }
    throw error;
  }
  return undefined;
}

/** argo of a fleet as the caller, as its console session makes it. */
function argoOf(fleet: { fleetId: FleetId; operatorShipId: ShipId }): ShipCaller {
  return { fleetId: fleet.fleetId, shipId: fleet.operatorShipId, kind: 'operator', scopes: [...SCOPES] };
}

/** As many messages as the demo fleet that could no longer be deleted had (#331), each with its delivery and five events. */
const SEEDED_MESSAGES = 7_500;
const EVENTS_PER_MESSAGE = 5;

/**
 * A fleet's long history, written straight into its tables: copies of one
 * message the fleet sent, each with a copy of its delivery and its events,
 * as thousands of sends would leave them.
 */
async function seedTraffic({ fleetId, from, copies }: { fleetId: FleetId; from: MessageId; copies: number }): Promise<void> {
  // Ids in the format of common/src/ids, numbered past any the generator gives.
  const idOf = (prefix: string) => Prisma.sql`${prefix} || '_7zzzz' || lpad(n::text, 21, '0')`;
  await database.$executeRaw`
    INSERT INTO messages (id, fleet_id, sender_ship_id, selector_kind, selector_ship_id, selector_type, payload, content_type, model,
                          idempotency_key, request_hash, created_at)
    SELECT ${idOf('msg')}, m.fleet_id, m.sender_ship_id, m.selector_kind, m.selector_ship_id, m.selector_type, m.payload, m.content_type, m.model,
           'seeded-' || n, m.request_hash, m.created_at
    FROM messages m, generate_series(1, ${copies}) AS n
    WHERE m.fleet_id = ${fleetId} AND m.id = ${from}`;
  await database.$executeRaw`
    INSERT INTO deliveries (id, fleet_id, message_id, sender_ship_id, recipient_ship_id, recipient_type, state, attempts, created_at)
    SELECT ${idOf('dlv')}, d.fleet_id, ${idOf('msg')}, d.sender_ship_id, d.recipient_ship_id, d.recipient_type, d.state, d.attempts, d.created_at
    FROM deliveries d, generate_series(1, ${copies}) AS n
    WHERE d.fleet_id = ${fleetId} AND d.message_id = ${from}`;
  // Thousands of rows in one statement leave the planner's statistics behind,
  // so the events' foreign key checks would plan for tiny tables; autovacuum
  // analyzes a real fleet's tables as they grow.
  await database.$executeRaw`ANALYZE messages, deliveries`;
  await database.$executeRaw`
    INSERT INTO events (id, fleet_id, type, occurred_at, actor_kind, actor_ship_id, ship_id, message_id, delivery_id, details, seq)
    SELECT 'evt_7zzz' || lpad((n * ${EVENTS_PER_MESSAGE} + e)::text, 22, '0'), m.fleet_id, 'MessageAccepted', m.created_at,
           'ship', m.sender_ship_id, m.selector_ship_id, ${idOf('msg')}, ${idOf('dlv')}, '{}'::jsonb, 1000000 + n * ${EVENTS_PER_MESSAGE} + e
    FROM messages m, generate_series(1, ${copies}) AS n, generate_series(0, ${EVENTS_PER_MESSAGE - 1}) AS e
    WHERE m.fleet_id = ${fleetId} AND m.id = ${from}`;
}

/** How many rows every table holds for the fleet: each table with a fleet_id column, and the fleet itself. */
async function rowsOf(fleetId: FleetId): Promise<Record<string, number>> {
  const tables = z
    .array(z.object({ table_name: z.string() }))
    .parse(await database.$queryRaw`SELECT table_name FROM information_schema.columns WHERE table_schema = current_schema() AND column_name = 'fleet_id' ORDER BY table_name`);
  const counts: Record<string, number> = {};
  for (const { table_name: table } of tables) {
    const [row] = z.array(z.object({ count: z.bigint() })).parse(await database.$queryRawUnsafe(`SELECT count(*) AS count FROM "${table}" WHERE fleet_id = $1`, fleetId));
    counts[table] = Number(row?.count ?? 0n);
  }
  const [fleet] = z.array(z.object({ count: z.bigint() })).parse(await database.$queryRaw`SELECT count(*) AS count FROM fleets WHERE id = ${fleetId}`);
  counts.fleets = Number(fleet?.count ?? 0n);
  return counts;
}

/** How long a call's transaction may run, and a bulk operation's, such as a fleet delete, before it is rolled back. */
const CALL_TRANSACTION_SECONDS = 5;
const BULK_TRANSACTION_SECONDS = 30;

/** Runs the call while every fleet delete holds its transaction for the given seconds, as a large or loaded one does. */
async function whileFleetDeleteHeld<T>(seconds: number, call: () => Promise<T>): Promise<T> {
  await database.$executeRawUnsafe(
    `CREATE FUNCTION hold_fleet_delete() RETURNS trigger AS $$ BEGIN PERFORM pg_sleep(${seconds}); RETURN OLD; END $$ LANGUAGE plpgsql`,
  );
  await database.$executeRawUnsafe('CREATE TRIGGER hold_fleet_delete BEFORE DELETE ON fleets FOR EACH ROW EXECUTE FUNCTION hold_fleet_delete()');
  try {
    return await call();
  } finally {
    await database.$executeRawUnsafe('DROP TRIGGER hold_fleet_delete ON fleets');
    await database.$executeRawUnsafe('DROP FUNCTION hold_fleet_delete()');
  }
}

describe('the installation procedures on a server without an installation token', () => {
  it('are not there: every one answers NOT_FOUND, even with a token', async () => {
    const fleets = client(selfHostedAddress, INSTALLATION_TOKEN).installation.fleets;

    await expect(codeOf(fleets.list.query())).resolves.toBe('NOT_FOUND');
    await expect(codeOf(fleets.get.query({ fleetId: homeFleet }))).resolves.toBe('NOT_FOUND');
    await expect(codeOf(fleets.create.mutate({ requestId: newKey(), name: 'helix', operatorEmail: 'nobody@example.com' }))).resolves.toBe('NOT_FOUND');
    await expect(codeOf(fleets.delete.mutate({ requestId: newKey(), fleetId: homeFleet }))).resolves.toBe('NOT_FOUND');
    await expect(database.fleet.count()).resolves.toBe(1);
  });
});

describe('the installation procedures on a hosting server', () => {
  it('refuse a missing or wrong installation token', async () => {
    await expect(codeOf(client(hostingAddress).installation.fleets.list.query())).resolves.toBe('UNAUTHORIZED');
    await expect(codeOf(client(hostingAddress, `${INSTALLATION_TOKEN}x`).installation.fleets.list.query())).resolves.toBe('UNAUTHORIZED');
  });

  it('create a fleet that works: its argo commissions a ship on Postgres', async () => {
    const created = await installation().create.mutate({ requestId: newKey(), name: 'helix', operatorEmail: 'lena@example.com' });

    const commissioned = unwrap(await core.commissionShip(argoOf(created), { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' }));

    await expect(database.ship.findFirst({ where: { fleetId: created.fleetId, id: commissioned.shipId } })).resolves.toMatchObject({ name: 'scout' });
    await expect(database.operator.findFirst({ where: { fleetId: created.fleetId } })).resolves.toMatchObject({ email: 'lena@example.com', passwordHash: null });
  });

  it('answer a create replayed under its request id with the same fleet, and refuse its request id for another request', async () => {
    const request = { requestId: newKey(), name: 'replayed', operatorEmail: 'replay@example.com' };
    const first = await installation().create.mutate(request);

    await expect(installation().create.mutate(request)).resolves.toEqual(first);
    await expect(codeOf(installation().create.mutate({ ...request, name: 'another' }))).resolves.toBe('CONFLICT');
  });

  it('create a second fleet under the operator email of a fleet it created, and both fleets work on Postgres', async () => {
    const first = await installation().create.mutate({ requestId: newKey(), name: 'acme', operatorEmail: 'ines@example.com' });

    const second = await installation().create.mutate({ requestId: newKey(), name: 'acme labs', operatorEmail: 'Ines@Example.com' });

    for (const created of [first, second]) {
      const commissioned = unwrap(await core.commissionShip(argoOf(created), { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' }));
      await expect(database.ship.findFirst({ where: { fleetId: created.fleetId, id: commissioned.shipId } })).resolves.toMatchObject({ name: 'scout' });
      await expect(installation().get.query({ fleetId: created.fleetId })).resolves.toMatchObject({ operatorEmail: 'ines@example.com' });
    }
  });

  it("refuse the email argo of a fleet made before signs in with on its own, which still signs in", async () => {
    await expect(codeOf(installation().create.mutate({ requestId: newKey(), name: 'taken', operatorEmail: OPERATOR.email }))).resolves.toBe('CONFLICT');

    await expect(core.signIn({ email: OPERATOR.email, password: OPERATOR.password })).resolves.toMatchObject({ isOk: true, value: { caller: { fleetId: homeFleet } } });
  });

  it('describe a fleet: its operator, measures, messages today and per UTC day, and the limits that apply', async () => {
    const created = await installation().create.mutate({ requestId: newKey(), name: 'busy', operatorEmail: 'busy@example.com' });
    const argo = argoOf(created);
    const { shipId } = unwrap(await core.commissionShip(argo, { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' }));
    unwrap(await core.sendMessage(argo, { selector: { kind: 'ship', shipId }, payload: 'Review the pull request', idempotencyKey: newKey() }));

    const described = await installation().get.query({ fleetId: created.fleetId });
    const { health, journey, ...measured } = described;
    expect(journey?.milestones.find((milestone) => milestone.key === 'fleet-ready')).toMatchObject({ state: 'reached', occurredAt: clock.now().toISOString() });

    expect(measured).toEqual({
      fleetId: created.fleetId,
      name: 'busy',
      operatorEmail: 'busy@example.com',
      createdAt: clock.now().toISOString(),
      shipCount: 2,
      messagesLast7Days: 1,
      lastActivityAt: clock.now().toISOString(),
      // The UTF-8 bytes of its one payload: "Review the pull request".
      storage: 23,
      mediaBytes: 0,
      messagesToday: 1,
      messagesPerDay: ['2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04'].map((date) => ({ date, count: date === '2026-10-04' ? 1 : 0 })),
      limits: {
        ships: { setting: { kind: 'default' }, applies: null },
        dailyMessages: { setting: { kind: 'default' }, applies: null },
        schedulesPerShip: { setting: { kind: 'default' }, applies: null },
        minimumScheduleInterval: { setting: { kind: 'default' }, applies: null },
        mediaStorage: { setting: { kind: 'default' }, applies: null },
        retention: { setting: { kind: 'default' }, applies: null },
      },
      featureFlags: [{ flag: 'sealing', isOn: false, canTurnOff: true }],
    });
    // Its one message waits pending for scout, which awaits crew.
    expect(health).toMatchObject({
      oldestPendingAt: clock.now().toISOString(),
      oldestInFlightAt: null,
      noShipCanTake: 0,
      needsAttention: 0,
      overdue: 0,
      stuck: [{ cause: 'waitingForCrew', place: { kind: 'ship', ship: { id: shipId, name: 'scout' }, machine: null }, count: 1, oldestSince: clock.now().toISOString() }],
    });
    const { journey: listedJourney, ...listed } = described;
    expect(listedJourney).toBeDefined();
    await expect(installation().list.query()).resolves.toContainEqual(listed);
  });

  it("answer each fleet's media bytes, the plain bytes of the media files it holds, when one is read and when all are listed (decision 0076)", async () => {
    // Given a fleet that holds 2 media files of 3 MB together, and one that holds none.
    const holding = await installation().create.mutate({ requestId: newKey(), name: 'holds-media', operatorEmail: 'holds-media@example.com' });
    const empty = await installation().create.mutate({ requestId: newKey(), name: 'holds-no-media', operatorEmail: 'holds-no-media@example.com' });
    await database.$executeRaw`INSERT INTO media_usage (fleet_id, files, bytes) VALUES (${holding.fleetId}, 2, ${3 * 1024 ** 2})`;

    // When the installation reads the one and lists them all.
    const described = await installation().get.query({ fleetId: holding.fleetId });
    const listed = await installation().list.query();

    // Then each fleet answers its own bytes.
    expect(described.mediaBytes).toBe(3 * 1024 ** 2);
    expect(listed.find((fleet) => fleet.fleetId === holding.fleetId)?.mediaBytes).toBe(3 * 1024 ** 2);
    expect(listed.find((fleet) => fleet.fleetId === empty.fleetId)?.mediaBytes).toBe(0);
  });

  it('answer storage and messages per UTC day from the days counted, not from the stored messages', async () => {
    const created = await installation().create.mutate({ requestId: newKey(), name: 'counted', operatorEmail: 'counted@example.com' });
    // Days counted as sends add to them, with no message rows behind them.
    await database.$executeRaw`
      INSERT INTO message_days (fleet_id, day, messages, payload_bytes)
      VALUES (${created.fleetId}, '2026-08-01', 2, 50), (${created.fleetId}, '2026-10-02', 5, 1000)`;

    const described = await installation().get.query({ fleetId: created.fleetId });

    expect(described).toMatchObject({
      storage: 1050,
      messagesToday: 0,
      messagesPerDay: ['2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04'].map((date) => ({ date, count: date === '2026-10-02' ? 5 : 0 })),
    });
  });

  it('describe a fleet\'s health: its oldest pending and in flight, the deliveries no ship can take, needing attention and overdue, and where its deliveries are stuck', async () => {
    const created = await installation().create.mutate({ requestId: newKey(), name: 'stalled', operatorEmail: 'stalled@example.com' });
    const argo = argoOf(created);
    const scout = unwrap(await core.commissionShip(argo, { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' }));
    const builder = unwrap(await core.commissionShip(argo, { idempotencyKey: newKey(), name: 'builder', type: 'builder' }));
    const sentAt = clock.now();
    unwrap(await core.sendMessage(argo, { selector: { kind: 'type', type: 'builder' }, payload: 'Build', idempotencyKey: newKey() }));
    // The last ship of the type retires: the type's delivery stays pending.
    unwrap(await core.retireShip(argo, { shipId: builder.shipId }));
    clock.advance(60_000);
    const { crewToken } = unwrap(await core.claimShip({ shipId: scout.shipId, secret: scout.secret ?? '', location: { kind: 'CLOUD' }, harness: 'claude-code' }));
    const crew = unwrap(await core.authenticate.byCrewToken(crewToken));
    const asked = unwrap(await core.sendMessage(argo, { selector: { kind: 'ship', shipId: scout.shipId }, payload: 'Review', idempotencyKey: newKey() }));
    clock.advance(60_000);
    const handedAt = clock.now();
    unwrap(await core.receiveDeliveries(crew, { max: 1 }));
    // Two deliveries the operator must resend or dismiss, and one argo was told is overdue.
    for (const state of ['undeliverable', 'notHandled'] as const) {
      const stuck = unwrap(await core.sendMessage(argo, { selector: { kind: 'ship', shipId: scout.shipId }, payload: 'Stuck', idempotencyKey: newKey() }));
      await database.$executeRaw`UPDATE deliveries SET state = ${state}::delivery_state WHERE fleet_id = ${created.fleetId} AND message_id = ${stuck.messageId}`;
    }
    await database.$executeRaw`
      INSERT INTO overdue_deliveries (fleet_id, lease_id, delivery_id, ship_id, state, clock, minutes, told_at)
      SELECT fleet_id, claimed_by_lease_id, id, claimed_by_ship_id, state, 'notConfirmed', 10, now()
      FROM deliveries WHERE fleet_id = ${created.fleetId} AND message_id = ${asked.messageId}`;

    const described = await installation().get.query({ fleetId: created.fleetId });

    // Not handled is execution, so only the undeliverable one needs attention.
    expect(described.health).toMatchObject({ oldestPendingAt: sentAt.toISOString(), oldestInFlightAt: handedAt.toISOString(), noShipCanTake: 1, needsAttention: 1, overdue: 1 });
    expect(described.health.stuck).toMatchObject([{ cause: 'noShipCanTake', place: { kind: 'type', type: 'builder' }, count: 1, oldestSince: sentAt.toISOString() }]);
    expect(described.health.stuckPerHour.at(-1)).toEqual({ at: clock.now().toISOString(), count: 1 });
    expect(described.health.acknowledged).toMatchObject({ count: 0, medianMs: null });
    const { journey: listedJourney, ...listed } = described;
    expect(listedJourney).toBeDefined();
    await expect(installation().list.query()).resolves.toContainEqual(listed);
  });

  it('delete a busy fleet and leave no row with its fleet_id, and every other fleet as it was', async () => {
    const created = await installation().create.mutate({ requestId: newKey(), name: 'doomed', operatorEmail: 'doomed@example.com' });
    const argo = argoOf(created);
    const scout = unwrap(await core.commissionShip(argo, { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' }));
    unwrap(await core.requestCrew(argo, { shipId: scout.shipId, settings: aCrewSettings({ harness: 'claude-code' }) }));
    const machine = unwrap(await core.commissionShip(argo, { idempotencyKey: newKey(), name: 'mac-host-1', type: 'trierarch', scopes: ['crew:run'] }));
    unwrap(await core.requestWorktreeClear(argo, { trierarchShipId: machine.shipId, shipId: scout.shipId, repository: 'aeolus-fleet' }));
    const os = unwrap(await core.defineLabel(argo, { key: 'os', values: ['macos'] }));
    unwrap(await core.assignLabel(argo, { shipId: scout.shipId, valueId: os.values[0]?.id ?? createIdGenerator()('labelValue') }));
    const { crewToken } = unwrap(await core.claimShip({ shipId: scout.shipId, secret: scout.secret ?? '', location: { kind: 'CLOUD' }, harness: 'claude-code' }));
    const crew = unwrap(await core.authenticate.byCrewToken(crewToken));
    const asked = unwrap(await core.sendMessage(argo, { selector: { kind: 'ship', shipId: scout.shipId }, payload: 'Review', idempotencyKey: newKey() }));
    unwrap(await core.receiveDeliveries(crew, {}));
    // argo was told the delivery is overdue, as the 10 and 60 minute clocks store it.
    await database.$executeRaw`
      INSERT INTO overdue_deliveries (fleet_id, lease_id, delivery_id, ship_id, state, clock, minutes, told_at)
      SELECT fleet_id, claimed_by_lease_id, id, claimed_by_ship_id, state, 'notConfirmed', 10, now()
      FROM deliveries WHERE fleet_id = ${created.fleetId} AND message_id = ${asked.messageId}`;
    unwrap(await core.sendMessage(crew, { selector: { kind: 'ship', name: 'argo' }, payload: 'On it', model: 'claude-opus-5-5', inReplyTo: asked.messageId, idempotencyKey: newKey() }));
    // Its operator signed in with a ticket, so a console session, argo's lease and a used ticket exist too.
    const { ticket } = await client(hostingAddress, INSTALLATION_TOKEN).installation.operators.issueSignInTicket.mutate({ fleetId: created.fleetId });
    unwrap(await core.redeemSignInTicket({ ticket }));
    // An account signed in to its console dismissed a notice and moved on in the guide, kept by its id.
    await database.accountNoticeDismissal.create({ data: { fleetId: created.fleetId, accountId: 'acc-mathilde', noticeId: 'teams', dismissedAt: clock.now() } });
    await database.accountGuideProgress.create({ data: { fleetId: created.fleetId, accountId: 'acc-mathilde', step: 1, state: 'open', recordedAt: clock.now() } });
    // It was sealed, so it keeps a data key, only wrapped (decision 0068).
    await database.$executeRaw`
      INSERT INTO data_keys (id, fleet_id, wrapped_by_company_key, check_value, created_at, is_current)
      VALUES (${createIdGenerator()('dataKey')}, ${created.fleetId}, ${Buffer.from('wrapped')}, ${Buffer.alloc(32)}, now(), true)`;
    await expect(rowsOf(created.fleetId)).resolves.toMatchObject({ account_notice_dismissals: 1, account_guide_progress: 1, data_keys: 1 });
    const homeBefore = await rowsOf(homeFleet);

    await expect(installation().delete.mutate({ requestId: 'delete-doomed', fleetId: created.fleetId })).resolves.toEqual({});

    await core.removeDeletedFleets();
    expect(Object.entries(await rowsOf(created.fleetId)).filter(([, count]) => count > 0)).toEqual([]);
    await expect(rowsOf(homeFleet)).resolves.toEqual(homeBefore);
    await expect(codeOf(installation().get.query({ fleetId: created.fleetId }))).resolves.toBe('NOT_FOUND');
    await expect(installation().delete.mutate({ requestId: 'delete-doomed', fleetId: created.fleetId })).resolves.toEqual({});
    await expect(codeOf(installation().delete.mutate({ requestId: newKey(), fleetId: created.fleetId }))).resolves.toBe('NOT_FOUND');
  });

  describe('a fleet of thousands of messages, deliveries and events', () => {
    let fleetId: FleetId;

    beforeAll(async () => {
      const created = await installation().create.mutate({ requestId: newKey(), name: 'long-lived', operatorEmail: 'long-lived@example.com' });
      fleetId = created.fleetId;
      const argo = argoOf(created);
      const { shipId } = unwrap(await core.commissionShip(argo, { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' }));
      const { messageId } = unwrap(await core.sendMessage(argo, { selector: { kind: 'ship', shipId }, payload: 'Review', idempotencyKey: newKey() }));
      await seedTraffic({ fleetId, from: messageId, copies: SEEDED_MESSAGES });
      await expect(rowsOf(fleetId)).resolves.toMatchObject({ messages: SEEDED_MESSAGES + 1, deliveries: SEEDED_MESSAGES + 1 });
    }, 60_000);

    // Removal takes many transactions, each allowed the bulk transaction time.
    it('deletes every row of the fleet', { timeout: 60_000 }, async () => {
      await expect(installation().delete.mutate({ requestId: newKey(), fleetId })).resolves.toEqual({});

      await core.removeDeletedFleets();
      expect(Object.entries(await rowsOf(fleetId)).filter(([, count]) => count > 0)).toEqual([]);
    });
  });

  it('delete a fleet whose delete runs past a call\'s transaction time, within the bulk transaction time', { timeout: 60_000 }, async () => {
    const created = await installation().create.mutate({ requestId: newKey(), name: 'slow-to-delete', operatorEmail: 'slow-to-delete@example.com' });

    const deleted = await installation().delete.mutate({ requestId: newKey(), fleetId: created.fleetId });
    await whileFleetDeleteHeld(CALL_TRANSACTION_SECONDS + 1, () => core.removeDeletedFleets());

    expect(deleted).toEqual({});
    expect(Object.entries(await rowsOf(created.fleetId)).filter(([, count]) => count > 0)).toEqual([]);
  });

  it('takes up a removal again when its last step runs past the bulk transaction time', { timeout: 90_000 }, async () => {
    const created = await installation().create.mutate({ requestId: newKey(), name: 'too-slow-to-delete', operatorEmail: 'too-slow@example.com' });
    await installation().delete.mutate({ requestId: newKey(), fleetId: created.fleetId });
    const failures: unknown[] = [];

    await whileFleetDeleteHeld(BULK_TRANSACTION_SECONDS + 1, () => core.removeDeletedFleets((_fleetId, error) => failures.push(error)));

    expect(failures).toHaveLength(1);
    expect(await database.fleet.count({ where: { id: created.fleetId, deletedAt: { not: null } } })).toBe(1);
    await core.removeDeletedFleets();
    expect(Object.entries(await rowsOf(created.fleetId)).filter(([, count]) => count > 0)).toEqual([]);
  });

  it('are not served as REST', async () => {
    const response = await fetch(`${hostingAddress}/api/v1/installation/fleets/list`, { headers: { 'x-aeolus-installation-token': INSTALLATION_TOKEN } });

    expect(response.status).toBe(404);
  });
});

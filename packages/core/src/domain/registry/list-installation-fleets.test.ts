import { SCOPES, type FleetId, type ShipId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { addAgentShip, crewAboard, deliveryInFlight, initialiseFleet, OPERATOR, registryUseCases, withInstallationSettings } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { newKey } from '../../testing/keys.js';
import { unwrap } from '../../testing/result.js';
import type { DeliveryState } from '@aeolus-fleet/common';
import type { ShipCaller } from '../shared/caller.js';
import { createCreateFleet } from './create-fleet.js';
import { createListInstallationFleets, type ListInstallationFleets } from './list-installation-fleets.js';
import { FOLLOWING_DEFAULTS } from './limits.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const MB = 1024 ** 2;
const GB = 1024 ** 3;

let core: InMemoryCore;
let listFleets: ListInstallationFleets;
let first: FleetId;
let helix: FleetId;
let helixArgo: ShipId;

beforeEach(async () => {
  core = createInMemoryCore('2026-10-01T12:00:00.000Z');
  listFleets = createListInstallationFleets({ fleets: core.installationFleets, settings: core.installationSettings, health: core.health, snapshots: core.healthSnapshots, clock: core.clock });
  ({ fleetId: first } = await initialiseFleet(core));
  core.clock.advance(DAY_MS);
  ({ fleetId: helix, operatorShipId: helixArgo } = unwrap(
    await createCreateFleet({ uow: core.uow, clock: core.clock, ids: core.ids, hasher: core.hasher })({ requestId: 'signup-1', name: 'helix', operatorEmail: 'lena@example.com' }),
  ));
});

/** A message stored in the fleet at the given time, with its delivery in flight with a crewed ship. */
function messageAt(fleetId: FleetId, at: Date): void {
  const ship = addAgentShip(core, { fleetId });
  const crew = crewAboard(core, { fleetId, shipId: ship.shipId });
  const now = core.clock.now();
  core.clock.set(at);
  deliveryInFlight(core, { fleetId, shipId: ship.shipId, leaseId: crew.leaseId });
  core.clock.set(now);
}

describe('listing the fleets of the installation', () => {
  it('describes every fleet, oldest first: its id, name, operator email and when it was created', async () => {
    await expect(listFleets()).resolves.toMatchObject([
      { fleetId: first, name: 'test fleet', operatorEmail: OPERATOR.email, createdAt: new Date('2026-10-01T12:00:00.000Z') },
      { fleetId: helix, name: 'helix', operatorEmail: 'lena@example.com', createdAt: new Date('2026-10-02T12:00:00.000Z') },
    ]);
  });

  it('counts the ships that are not retired, argo included', async () => {
    addAgentShip(core, { fleetId: helix });
    addAgentShip(core, { fleetId: helix, retiredAt: core.clock.now() });

    const listed = await listFleets();

    expect(listed.find((fleet) => fleet.fleetId === helix)?.shipCount).toBe(2);
  });

  it('counts every message stored in the last 7 days, from 7 days ago on, and none older', async () => {
    const now = core.clock.now().getTime();
    messageAt(helix, new Date(now - 7 * DAY_MS));
    messageAt(helix, new Date(now - 60_000));
    messageAt(helix, new Date(now - 7 * DAY_MS - 1));
    messageAt(first, new Date(now - 60_000));

    const listed = await listFleets();

    expect(listed.find((fleet) => fleet.fleetId === helix)?.messagesLast7Days).toBe(2);
  });

  it('gives its storage: the UTF-8 bytes of every payload it ever stored, however old', async () => {
    messageAt(helix, new Date(core.clock.now().getTime() - 30 * DAY_MS));
    messageAt(first, core.clock.now());
    for (const message of core.state.messages) {
      // Two bytes each for ü and ß, four for the ship: 12 bytes in 8 characters.
      message.payload = message.fleetId === helix ? 'Grüße 🚢' : 'elsewhere';
    }

    const listed = await listFleets();

    expect(listed.map((fleet) => fleet.storage)).toEqual([9, 12]);
  });

  it('gives its messages today, and per UTC day of the last 7 days, today last and none where it stored none', async () => {
    // Now is 2026-10-02T12:00Z: today began at 00:00Z, and the first of the 7 days is 2026-09-26.
    messageAt(helix, new Date('2026-10-02T00:00:00.000Z'));
    messageAt(helix, new Date('2026-10-02T11:00:00.000Z'));
    messageAt(helix, new Date('2026-09-30T23:59:59.999Z'));
    messageAt(helix, new Date('2026-09-26T00:00:00.000Z'));
    messageAt(helix, new Date('2026-09-25T23:59:59.999Z'));

    const fleet = (await listFleets()).find((each) => each.fleetId === helix);

    expect(fleet?.messagesToday).toBe(2);
    expect(fleet?.messagesPerDay).toEqual([
      { date: '2026-09-26', count: 1 },
      { date: '2026-09-27', count: 0 },
      { date: '2026-09-28', count: 0 },
      { date: '2026-09-29', count: 0 },
      { date: '2026-09-30', count: 1 },
      { date: '2026-10-01', count: 0 },
      { date: '2026-10-02', count: 2 },
    ]);
  });

  it('gives the limits that apply to it: each following the installation default or set for the fleet', async () => {
    withInstallationSettings(core, { defaultShipLimit: 10, defaultDailyMessageLimit: 1000, defaultMediaStorageLimit: 5 * GB, defaultRetentionDays: 30 });
    core.state.fleetLimitSettings.push({ ...FOLLOWING_DEFAULTS, fleetId: helix, ships: { kind: 'fleet', limit: 25 }, dailyMessages: { kind: 'default' }, retention: { kind: 'fleet', days: 7 } });

    const fleet = (await listFleets()).find((each) => each.fleetId === helix);

    expect(fleet?.limits).toEqual({
      ships: { setting: { kind: 'fleet', limit: 25 }, applies: 25 },
      dailyMessages: { setting: { kind: 'default' }, applies: 1000 },
      schedulesPerShip: { setting: { kind: 'default' }, applies: null },
      minimumScheduleInterval: { setting: { kind: 'default' }, applies: null },
      mediaStorage: { setting: { kind: 'default' }, applies: 5 * GB },
      retention: { setting: { kind: 'fleet', days: 7 }, applies: 7 },
    });
  });

  it('gives the plain bytes of the media files it holds as its media bytes, so it can be priced (decision 0076)', async () => {
    // Given a fleet that holds 2 media files of 3 MB together, and one that holds none.
    core.state.mediaUsage.push({ fleetId: helix, files: 2, bytes: 3 * MB });

    // When the installation lists its fleets.
    const listed = await listFleets();

    // Then each fleet answers its own bytes.
    expect(listed.map((fleet) => [fleet.fleetId, fleet.mediaBytes])).toEqual([
      [first, 0],
      [helix, 3 * MB],
    ]);
  });

  it("gives the time of the fleet's newest event as its last activity", async () => {
    core.clock.advance(DAY_MS);
    const argo: ShipCaller = { fleetId: helix, shipId: helixArgo, kind: 'operator', scopes: [...SCOPES] };
    unwrap(await registryUseCases(core).commissionShip(argo, { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' }));

    const listed = await listFleets();

    expect(listed.map((fleet) => fleet.lastActivityAt)).toEqual([new Date('2026-10-01T12:00:00.000Z'), new Date('2026-10-03T12:00:00.000Z')]);
  });
});

/** A message stored now in the fleet, its delivery to the recipient in the given state, held by a crewed ship when in flight. */
function deliveryIn(fleetId: FleetId, held: { state: DeliveryState; recipient?: { kind: 'type'; type: string }; reachableShipIds?: ShipId[] }): { shipId: ShipId; leaseId: ReturnType<typeof crewAboard>['leaseId']; deliveryId: ReturnType<typeof deliveryInFlight>['deliveryId'] } {
  const ship = addAgentShip(core, { fleetId });
  const crew = crewAboard(core, { fleetId, shipId: ship.shipId });
  const { deliveryId } = deliveryInFlight(core, { fleetId, shipId: ship.shipId, leaseId: crew.leaseId, ...(held.recipient && { recipient: held.recipient }) });
  const isInFlight = held.state === 'received' || held.state === 'handed';
  core.state.deliveries = core.state.deliveries.map((delivery) =>
    delivery.id === deliveryId
      ? {
          ...delivery,
          state: held.state,
          claimedByShipId: isInFlight ? ship.shipId : null,
          claimedByLeaseId: isInFlight ? crew.leaseId : null,
          ...(held.reachableShipIds && { reachableShipIds: held.reachableShipIds }),
        }
      : delivery,
  );
  return { shipId: ship.shipId, leaseId: crew.leaseId, deliveryId };
}

async function healthOf(fleetId: FleetId): Promise<unknown> {
  return (await listFleets()).find((fleet) => fleet.fleetId === fleetId)?.health;
}

describe('the health of each fleet of the installation', () => {
  it('gives a fleet with nothing waiting nothing pending, nothing in flight and nothing to count', async () => {
    await expect(healthOf(helix)).resolves.toMatchObject({
      oldestPendingAt: null,
      oldestInFlightAt: null,
      noShipCanTake: 0,
      needsAttention: 0,
      overdue: 0,
      stuck: [],
      acknowledged: { count: 0, medianMs: null },
    });
  });

  it('gives when its oldest pending delivery was sent', async () => {
    const oldest = core.clock.now();
    deliveryIn(helix, { state: 'pending' });
    core.clock.advance(60_000);
    deliveryIn(helix, { state: 'pending' });

    await expect(healthOf(helix)).resolves.toMatchObject({ oldestPendingAt: oldest });
  });

  it('gives since when its oldest delivery in flight, received or handed, is in its state', async () => {
    const oldest = core.clock.now();
    deliveryIn(helix, { state: 'received' });
    core.clock.advance(60_000);
    deliveryIn(helix, { state: 'handed' });
    deliveryIn(helix, { state: 'acknowledged' });

    await expect(healthOf(helix)).resolves.toMatchObject({ oldestInFlightAt: oldest });
  });

  it('counts the pending deliveries to a type no active ship has as ones no ship can take', async () => {
    addAgentShip(core, { fleetId: helix, type: 'gone', retiredAt: core.clock.now() });
    deliveryIn(helix, { state: 'pending', recipient: { kind: 'type', type: 'gone' } });
    deliveryIn(helix, { state: 'pending', recipient: { kind: 'type', type: 'reviewer' } });

    await expect(healthOf(helix)).resolves.toMatchObject({ noShipCanTake: 1 });
  });

  it('counts a pending type delivery whose reachable ships are all retired as one no ship can take', async () => {
    const reachable = addAgentShip(core, { fleetId: helix, type: 'reviewer', retiredAt: core.clock.now() });
    deliveryIn(helix, { state: 'pending', recipient: { kind: 'type', type: 'reviewer' }, reachableShipIds: [reachable.shipId] });

    await expect(healthOf(helix)).resolves.toMatchObject({ noShipCanTake: 1 });
  });

  it('counts the undeliverable deliveries as needing attention, and no not handled or dismissed one: not handled is execution', async () => {
    deliveryIn(helix, { state: 'undeliverable' });
    deliveryIn(helix, { state: 'notHandled' });
    deliveryIn(helix, { state: 'dismissed' });

    await expect(healthOf(helix)).resolves.toMatchObject({ needsAttention: 1 });
  });

  it('describes where its deliveries are stuck, by cause and place, and how many were stuck at each hour', async () => {
    addAgentShip(core, { fleetId: helix, type: 'gone', retiredAt: core.clock.now() });
    const sentAt = core.clock.now();
    deliveryIn(helix, { state: 'pending', recipient: { kind: 'type', type: 'gone' } });
    // Stored without its events, so read as a fleet before its first snapshot is: replayed from its records.
    core.state.healthSnapshots.length = 0;

    const health = (await listFleets()).find((fleet) => fleet.fleetId === helix)?.health;

    expect(health?.stuck).toMatchObject([{ cause: 'noShipCanTake', place: { kind: 'type', type: 'gone' }, count: 1, oldestSince: sentAt }]);
    expect(health?.stuckPerHour).toHaveLength(168);
    expect(health?.stuckPerHour.at(-1)).toEqual({ at: core.clock.now(), count: 1 });
  });

  it('reads the stuck deliveries of each fleet from its own records only', async () => {
    addAgentShip(core, { fleetId: first, type: 'gone', retiredAt: core.clock.now() });
    deliveryIn(first, { state: 'pending', recipient: { kind: 'type', type: 'gone' } });

    await expect(healthOf(helix)).resolves.toMatchObject({ stuck: [] });
  });

  it('counts the overdue deliveries argo was told of that still stand, and none that left the state it was told in', async () => {
    const standing = deliveryIn(helix, { state: 'handed' });
    const moved = deliveryIn(helix, { state: 'acknowledged' });
    for (const told of [standing, moved]) {
      core.state.overdueDeliveries.push({ fleetId: helix, shipId: told.shipId, leaseId: told.leaseId, deliveryId: told.deliveryId, state: 'handed', clock: 'notConfirmed', minutes: 10, at: core.clock.now() });
    }

    await expect(healthOf(helix)).resolves.toMatchObject({ overdue: 1 });
  });

  it('reads each fleet from its own deliveries only', async () => {
    deliveryIn(first, { state: 'undeliverable' });

    await expect(healthOf(helix)).resolves.toMatchObject({ needsAttention: 0 });
  });
});

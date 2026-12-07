import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { ShipCaller } from '../src/domain/shared/caller.js';
import { operatorCaller, secretOf } from './support/core-fixtures.js';
import { createPostgresCore, type PostgresCore } from './support/postgres-core.js';
import { unwrap } from '../src/testing/result.js';
import { newKey } from '../src/testing/keys.js';
import { aCrewSettings } from './support/crew-fixtures.js';
import { wholeShips } from './support/ships.js';
import { withOperatorLogin } from './support/operator-login.js';

// Lease activity on a real Postgres (docs/design/monitoring, 4.3): written by
// the assigned trierarch, stored with the open lease, read with the ship, and
// none for the ship's next crew.

let core: PostgresCore;
let argo: ShipCaller;
let trierarch: ShipCaller;
let scoutId: ShipCaller['shipId'];
let strayId: ShipCaller['shipId'];

/** Commissions a ship with a crew request, assigned to the trierarch when given, then crews it. */
async function commissionedAndCrewed(name: string, assign?: (shipId: ShipCaller['shipId']) => Promise<void>): Promise<ShipCaller['shipId']> {
  const { shipId, secret } = unwrap(await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name, type: 'reviewer' }));
  unwrap(await core.useCases.requestCrew(argo, { shipId, settings: aCrewSettings({ harness: 'claude-code' }) }));
  await assign?.(shipId);
  unwrap(await core.useCases.claimShip({ shipId, secret: secretOf(secret), location: { kind: 'DEVICE' }, harness: 'claude-code' }));
  return shipId;
}

beforeEach(async () => {
  core = await createPostgresCore();
  argo = operatorCaller(unwrap(await withOperatorLogin(core.prisma, core.useCases.initialiseFleet({ name: 'home fleet' }))));
  const { shipId: pluginId } = unwrap(await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'trierarch-plugin', type: 'plugin', scopes: ['crew:assign'] }));
  const { shipId: trierarchId } = unwrap(await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'mac-host-1', type: 'trierarch', scopes: ['crew:run'] }));
  const plugin: ShipCaller = { fleetId: argo.fleetId, shipId: pluginId, kind: 'agent', scopes: ['messages:send', 'messages:receive', 'crew:assign'] };
  trierarch = { fleetId: argo.fleetId, shipId: trierarchId, kind: 'agent', scopes: ['messages:send', 'messages:receive', 'crew:run'] };
  scoutId = await commissionedAndCrewed('scout', async (shipId) => {
    unwrap(await core.useCases.assignCrew(plugin, { shipId, trierarchShipId: trierarchId, settingsVersion: 1 }));
  });
  strayId = await commissionedAndCrewed('stray');
  core.clock.advance(60_000);
});

afterEach(async () => {
  await core.close();
});

async function activityOf(shipId: ShipCaller['shipId']) {
  return wholeShips((await core.useCases.listFleet(argo)).ships).find((ship) => ship.id === shipId)?.activity;
}

describe('lease activity on Postgres', () => {
  it.each(['asked', 'answered'] as const)('stores %s with the tool name and reads it back with the ship (#2122)', async (kind) => {
    unwrap(await core.useCases.reportActivity(trierarch, { intervalSeconds: 30, activities: [{ shipId: scoutId, at: '2026-10-31T08:59:50.000Z', kind, tool: 'Bash' }] }));

    await expect(activityOf(scoutId)).resolves.toMatchObject({ kind, tool: 'Bash' });
  });

  it('refuses an unassigned ship and takes the rest, stored with the open lease and read with the ship', async () => {
    const written = unwrap(
      await core.useCases.reportActivity(trierarch, {
        intervalSeconds: 30,
        activities: [
          { shipId: strayId, at: '2026-10-31T08:59:50.000Z', kind: 'tool', tool: 'Bash' },
          { shipId: scoutId, at: '2026-10-31T08:59:50.000Z', kind: 'tool', tool: 'Bash' },
        ],
      }),
    );

    expect(written.refused.map(({ shipId, error }) => ({ shipId, kind: error.kind }))).toEqual([{ shipId: strayId, kind: 'CREW_REQUEST_NOT_ASSIGNED_TO_CALLER' }]);
    const expected = { at: new Date('2026-10-31T08:59:50.000Z'), kind: 'tool', tool: 'Bash', reportedAt: core.clock.now(), intervalSeconds: 30 };
    await expect(activityOf(scoutId)).resolves.toEqual(expected);
    await expect(activityOf(strayId)).resolves.toBeNull();
    await expect(core.useCases.getShip(argo, { shipId: scoutId })).resolves.toMatchObject({ isOk: true, value: { activity: expected } });
    const { id: leaseId } = await core.prisma.lease.findFirstOrThrow({ where: { fleetId: argo.fleetId, shipId: scoutId, endedAt: null } });
    await expect(core.prisma.event.findMany({ where: { fleetId: argo.fleetId, type: 'ToolCallObserved' }, select: { shipId: true, details: true } }))
      .resolves.toEqual([{ shipId: scoutId, details: { leaseId, tool: 'Bash', outcome: 'allowed' } }]);
  });

  it("goes with the lease: the ship's next crew starts with none", async () => {
    unwrap(await core.useCases.reportActivity(trierarch, { intervalSeconds: 30, activities: [{ shipId: scoutId, at: '2026-10-31T08:59:50.000Z', kind: 'text' }] }));

    unwrap(await core.useCases.releaseShip(trierarch, { shipId: scoutId }));

    await expect(activityOf(scoutId)).resolves.toBeNull();
    await expect(core.prisma.lease.findFirstOrThrow({ where: { shipId: scoutId } })).resolves.toMatchObject({ activityKind: 'text', endedAt: core.clock.now() });
  });
});

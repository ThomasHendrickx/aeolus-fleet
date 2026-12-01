import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createPrismaClientTellingStatements } from '../src/adapters/prisma/client.js';
import { createPrismaReleaseReportRepository } from '../src/adapters/prisma/release-reports.js';
import { createPrismaFleetListing } from '../src/adapters/prisma/registry.js';
import { createPrismaUnitOfWork } from '../src/adapters/prisma/unit-of-work.js';
import { createConfirmCrewRelease } from '../src/domain/registry/confirm-crew-release.js';
import type { ShipCaller } from '../src/domain/shared/caller.js';
import { assertIndexedPlan } from './support/assert-indexed-plan.js';
import { operatorCaller } from './support/core-fixtures.js';
import { aCrewSettings } from './support/crew-fixtures.js';
import { withOperatorLogin } from './support/operator-login.js';
import { createPostgresCore, type PostgresCore } from './support/postgres-core.js';
import { createIdGenerator } from '@aeolus-fleet/common';
import { newKey } from '../src/testing/keys.js';
import { unwrap } from '../src/testing/result.js';

// The release report on a real Postgres (docs/design/guard, section 8): kept
// on the ship in the transaction that removes its crew request, with
// CrewRequestRemoved, one per ship, read with the ship.

let core: PostgresCore;
let argo: ShipCaller;
let trierarch: ShipCaller;
let scoutId: ShipCaller['shipId'];

const listed = {
  state: 'listed' as const,
  repositories: [{ repository: 'aeolus-fleet', files: [{ path: 'src/a.ts', change: 'modified' as const }], total: 1, isCut: false }],
};

beforeEach(async () => {
  core = await createPostgresCore();
  argo = operatorCaller(unwrap(await withOperatorLogin(core.prisma, core.useCases.initialiseFleet({ name: 'home fleet' }))));
  ({ shipId: scoutId } = unwrap(await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' })));
  const { shipId } = unwrap(await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'computer', type: 'trierarch', scopes: ['crew:run'] }));
  trierarch = { fleetId: argo.fleetId, shipId, kind: 'agent', scopes: ['crew:run'] };
  unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings() }));
  unwrap(await core.useCases.assignCrew(argo, { shipId: scoutId, trierarchShipId: shipId, settingsVersion: 1 }));
  unwrap(await core.useCases.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running' }));
  unwrap(await core.useCases.removeCrewRequest(argo, { shipId: scoutId }));
  core.clock.advance(60_000);
});

afterEach(async () => {
  await core.close();
});

async function releaseReportRead() {
  const ship = unwrap(await core.useCases.getShip(argo, { shipId: scoutId }));
  return 'releaseReport' in ship ? ship.releaseReport : 'not read';
}

describe('the release report on Postgres', () => {
  it('is kept on the ship with CrewRequestRemoved carrying its counts, in the write that removes the request', async () => {
    unwrap(await core.useCases.confirmCrewRelease(trierarch, { shipId: scoutId, releaseReport: listed }));

    await expect(core.prisma.crewRequest.count({ where: { shipId: scoutId } })).resolves.toBe(0);
    await expect(releaseReportRead()).resolves.toEqual({ ...listed, at: core.clock.now() });
    await expect(core.prisma.event.findFirst({ where: { shipId: scoutId, type: 'CrewRequestRemoved' }, select: { details: true } })).resolves.toEqual({
      details: { releaseReport: 'listed', repositories: 1, files: 1 },
    });
  });

  it('is replaced by the next removal, one per ship', async () => {
    unwrap(await core.useCases.confirmCrewRelease(trierarch, { shipId: scoutId, releaseReport: listed }));
    core.clock.advance(1_000);
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings() }));

    unwrap(await core.useCases.retireShip(argo, { shipId: scoutId }));

    await expect(releaseReportRead()).resolves.toEqual({ state: 'notReported', how: 'retired', at: core.clock.now() });
    await expect(core.prisma.releaseReport.count({ where: { shipId: scoutId } })).resolves.toBe(1);
  });

  it('stores nothing when the transaction fails after it: the request stays releasing', async () => {
    const uow = createPrismaUnitOfWork(core.prisma);
    const failing = createConfirmCrewRelease({
      uow: { run: (work) => uow.run((tx) => work({ ...tx, events: { ...tx.events, append: () => Promise.reject(new Error('forced failure')) } })) },
      clock: core.clock,
      ids: createIdGenerator(),
    });

    await expect(failing(trierarch, { shipId: scoutId, releaseReport: listed })).rejects.toThrow('forced failure');

    await expect(core.prisma.crewRequest.findFirst({ where: { shipId: scoutId }, select: { status: true } })).resolves.toEqual({ status: 'releasing' });
    await expect(core.prisma.releaseReport.count()).resolves.toBe(0);
    await expect(releaseReportRead()).resolves.toBeNull();
  });

  it('writes and reads it through an index scoped by the fleet', async () => {
    const statements: { query: string; params: string }[] = [];
    const client = createPrismaClientTellingStatements(core.databaseUrl, (query, params) => statements.push({ query, params }));
    try {
      await createPrismaReleaseReportRepository(client).save({ fleetId: argo.fleetId, shipId: scoutId, at: core.clock.now(), outcome: listed });
      await createPrismaFleetListing(client).releaseReportOn(argo.fleetId, scoutId);

      expect(statements.length).toBeGreaterThan(0);
      for (const statement of statements) {
        const plan = await assertIndexedPlan(core.prisma, statement);
        expect(statement.query).toContain('fleet_id');
        expect(plan).not.toContain('Seq Scan');
      }
    } finally {
      await client.$disconnect();
    }
  });
});

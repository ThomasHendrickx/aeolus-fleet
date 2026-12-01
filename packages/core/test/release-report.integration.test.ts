import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createPrismaClientTellingStatements, type PrismaClient } from '../src/adapters/prisma/client.js';
import { createPrismaFleetRemoval } from '../src/adapters/prisma/fleet-removal.js';
import { createPrismaReleaseReportRepository } from '../src/adapters/prisma/release-reports.js';
import { createPrismaFleetListing } from '../src/adapters/prisma/registry.js';
import { createPrismaHistoryPruner } from '../src/adapters/prisma/history-pruner.js';
import { createPrismaUnitOfWork } from '../src/adapters/prisma/unit-of-work.js';
import { createConfirmCrewRelease } from '../src/domain/registry/confirm-crew-release.js';
import { createReleaseShip } from '../src/domain/registry/release-ship.js';
import { createRemoveCrewRequest } from '../src/domain/registry/remove-crew-request.js';
import { createRetireShip } from '../src/domain/registry/retire-ship.js';
import { sha256Hasher } from '../src/adapters/crypto/secrets.js';
import type { ShipCaller } from '../src/domain/shared/caller.js';
import { assertIndexedPlan } from './support/assert-indexed-plan.js';
import { operatorCaller } from './support/core-fixtures.js';
import { aCrewSettings } from './support/crew-fixtures.js';
import { withOperatorLogin } from './support/operator-login.js';
import { unsealedFleetsOnly } from './support/sealing.js';
import { createPostgresCore, type PostgresCore } from './support/postgres-core.js';
import { createIdGenerator } from '@aeolus-fleet/common';
import { newKey } from '../src/testing/keys.js';
import { unwrap } from '../src/testing/result.js';

// The release report on a real Postgres (docs/design/guard, section 8): kept
// on the ship in the transaction that removes its crew request, with
// CrewRequestRemoved, one per ship, read with the ship.

class RolledBack extends Error {}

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

  /** The statements on release_reports that `run` sends through its own client. */
  async function releaseReportStatements(run: (client: PrismaClient) => Promise<unknown>) {
    const statements: { query: string; params: string }[] = [];
    const client = createPrismaClientTellingStatements(core.databaseUrl, (query, params) => {
      if (query.includes('release_reports')) {
        statements.push({ query, params });
      }
    });
    try {
      await run(client);
    } finally {
      await client.$disconnect();
    }
    return statements;
  }

  async function expectIndexedByFleet(statements: { query: string; params: string }[]) {
    expect(statements.length).toBeGreaterThan(0);
    for (const statement of statements) {
      await assertIndexedPlan(core.prisma, statement);
      expect(statement.query).toContain('fleet_id');
    }
  }

  it('is written through its index by a release, a removal of an unassigned request and a retire', async () => {
    const ids = createIdGenerator();
    unwrap(await core.useCases.confirmCrewRelease(trierarch, { shipId: scoutId }));
    const { shipId: handId } = unwrap(await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'hand', type: 'reviewer' }));
    const { shipId: crewedId } = unwrap(await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'crewed', type: 'reviewer' }));
    unwrap(await core.useCases.requestCrew(argo, { shipId: handId, settings: {} }));
    unwrap(await core.useCases.requestCrew(argo, { shipId: crewedId, settings: {} }));
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings() }));
    const { secret } = unwrap(await core.useCases.getStartingPrompt(argo, { shipId: crewedId }));
    unwrap(await core.useCases.claimShip({ shipId: crewedId, secret, location: { kind: 'DEVICE' }, harness: 'claude-code' }));

    const statements = await releaseReportStatements(async (client) => {
      const deps = { uow: createPrismaUnitOfWork(client), clock: core.clock, ids };
      unwrap(await createRemoveCrewRequest(deps)(argo, { shipId: handId }));
      unwrap(await createReleaseShip(deps)(argo, { shipId: crewedId }));
      unwrap(await createRetireShip({ ...deps, hasher: sha256Hasher, sealing: unsealedFleetsOnly })(argo, { shipId: scoutId }));
    });

    await expectIndexedByFleet(statements);
  });

  it('goes with its ship when the pruning pass removes the retired ship to a remnant', async () => {
    unwrap(await core.useCases.confirmCrewRelease(trierarch, { shipId: scoutId, releaseReport: listed }));
    unwrap(await core.useCases.retireShip(argo, { shipId: scoutId }));
    await core.prisma.$executeRaw`UPDATE fleets SET retention_set = true, retention_days = 30 WHERE id = ${argo.fleetId}`;
    core.clock.advance(31 * 24 * 60 * 60 * 1000);
    await core.useCases.closeHealthSnapshots();

    await core.useCases.pruneHistory();

    expect((await core.prisma.ship.findUniqueOrThrow({ where: { id: scoutId } })).removedAt).toEqual(core.clock.now());
    await expect(core.prisma.releaseReport.count({ where: { shipId: scoutId } })).resolves.toBe(0);
    await expect(releaseReportRead()).resolves.toBeNull();
  });

  it('goes with its removed ship through the index, scoped by the fleet', async () => {
    unwrap(await core.useCases.confirmCrewRelease(trierarch, { shipId: scoutId, releaseReport: listed }));
    const removing = { eventIds: [], leaseIds: [], credentialIds: [], consoleSessionIds: [], signInTicketHashes: [], reachRefusalIds: [], messageIds: [], meetingEventIds: [], shipIds: [scoutId], removedAt: core.clock.now() };

    const statements = await releaseReportStatements((client) => createPrismaHistoryPruner(client).go(argo.fleetId, removing));

    await expectIndexedByFleet(statements);
    await expect(core.prisma.releaseReport.count({ where: { shipId: scoutId } })).resolves.toBe(0);
  });

  it('goes with its fleet through the index, in the removal batches', async () => {
    unwrap(await core.useCases.confirmCrewRelease(trierarch, { shipId: scoutId, releaseReport: listed }));

    const before = await core.prisma.releaseReport.count();

    // Rolled back: the batches before release_reports take the fleet's other records first.
    const statements = await releaseReportStatements(async (client) => {
      await expect(
        client.$transaction(async (tx) => {
          const removal = createPrismaFleetRemoval(tx);
          while ((await tx.releaseReport.count({ where: { fleetId: argo.fleetId } })) > 0) {
            await removal.removeRecordsBatch(argo.fleetId, 500);
          }
          throw new RolledBack('roll back');
        }),
      ).rejects.toThrow(RolledBack);
    });

    await expectIndexedByFleet(statements.filter(({ query }) => query.includes('DELETE FROM release_reports')));
    await expect(core.prisma.releaseReport.count()).resolves.toBe(before);
  });
});

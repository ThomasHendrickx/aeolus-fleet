import { readFile } from 'node:fs/promises';

import { createIdGenerator } from '@aeolus-fleet/common';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createPrismaClientTellingStatements } from '../src/adapters/prisma/client.js';
import { cryptoRandomTokens, sha256Hasher } from '../src/adapters/crypto/secrets.js';
import { createPrismaCrewRequestRepository } from '../src/adapters/prisma/registry.js';
import { assertIndexedPlan } from './support/assert-indexed-plan.js';
import { createPrismaUnitOfWork } from '../src/adapters/prisma/unit-of-work.js';
import { createAssignCrew } from '../src/domain/registry/assign-crew.js';
import { createRequestCrew } from '../src/domain/registry/request-crew.js';
import { createRecrewShip } from '../src/domain/registry/recrew-ship.js';
import { createReportCrewStatus } from '../src/domain/registry/report-crew-status.js';
import { createChangeLabelValues } from '../src/domain/registry/change-label-values.js';
import type { ShipCaller } from '../src/domain/shared/caller.js';
import { operatorCaller, secretOf } from './support/core-fixtures.js';
import { createPostgresCore, heldUnitOfWork, type PostgresCore } from './support/postgres-core.js';
import { OPERATOR } from '../src/testing/fleet.js';
import { unwrap } from '../src/testing/result.js';
import { newKey } from '../src/testing/keys.js';
import { aCrewSettings } from './support/crew-fixtures.js';
import { wholeShips } from './support/ships.js';
import { withOperatorLogin } from './support/operator-login.js';

// Crew requests on a real Postgres: one per ship, replaced in place, removed
// by its requester or with a retire, each change with its event.

const newId = createIdGenerator();

let core: PostgresCore;
let argo: ShipCaller;
let scoutId: ShipCaller['shipId'];

beforeEach(async () => {
  core = await createPostgresCore();
  argo = operatorCaller(unwrap(await withOperatorLogin(core.prisma, core.useCases.initialiseFleet({ name: 'home fleet' }))));
  ({ shipId: scoutId } = unwrap(await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' })));
  core.clock.advance(60_000);
});

afterEach(async () => {
  await core.close();
});

async function crewRequests() {
  return core.prisma.crewRequest.findMany({ where: { shipId: scoutId } });
}

describe('a crew request on Postgres', () => {
  it('stores the applied guard with its status event and reads it on the ship (#2070)', async () => {
    const guard = { sets: [{ name: 'no-push', repository: 'company/rules', commit: '8d41e07', floor: true }], refusals: 0, recent: [] };
    const { shipId } = unwrap(await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'guarded-computer', type: 'trierarch', scopes: ['crew:run'] }));
    const trierarch: ShipCaller = { fleetId: argo.fleetId, shipId, kind: 'trierarch', scopes: ['crew:run'] };
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ ruleSet: 'no-push' }) }));
    unwrap(await core.useCases.assignCrew(argo, { shipId: scoutId, trierarchShipId: shipId, settingsVersion: 1 }));

    unwrap(await core.useCases.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', guard }));

    await expect(crewRequests()).resolves.toEqual([expect.objectContaining({ guard })]);
    await expect(core.prisma.event.count({ where: { shipId: scoutId, type: 'CrewStatusChanged' } })).resolves.toBe(1);
    await expect(core.useCases.getShip(argo, { shipId: scoutId })).resolves.toMatchObject({ value: { crewRequest: { guard } } });
    await expect(core.useCases.listFleet(argo).then((page) => page.ships).then(wholeShips).then((ships) => ships.find((ship) => ship.id === scoutId)?.crewRequest)).resolves.toMatchObject({ guard });
  });

  it('stores the approvals with the status and reads them on the ship and the fleet list (#2122)', async () => {
    const approvals = { open: 1, recent: [{ at: '2026-12-01T10:00:00.000Z', action: 'Bash: rm -rf build', trigger: { kind: 'harness-permission' as const }, outcome: 'denied' as const, decidedBy: { kind: 'agent' as const, name: 'lead' }, chain: ['scout', 'lead'] }] };
    const { shipId } = unwrap(await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'approving-computer', type: 'trierarch', scopes: ['crew:run'] }));
    const trierarch: ShipCaller = { fleetId: argo.fleetId, shipId, kind: 'trierarch', scopes: ['crew:run'] };
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings() }));
    unwrap(await core.useCases.assignCrew(argo, { shipId: scoutId, trierarchShipId: shipId, settingsVersion: 1 }));

    unwrap(await core.useCases.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', approvals }));

    await expect(crewRequests()).resolves.toEqual([expect.objectContaining({ approvals })]);
    await expect(core.useCases.getShip(argo, { shipId: scoutId })).resolves.toMatchObject({ value: { crewRequest: { approvals } } });
    await expect(core.useCases.listFleet(argo).then((page) => page.ships).then(wholeShips).then((ships) => ships.find((ship) => ship.id === scoutId)?.crewRequest)).resolves.toMatchObject({ approvals });
  });

  it('stores the approval problems inside the approvals and reads them on the ship and the fleet list, an omitted list as none (#2144)', async () => {
    const problems = [
      { kind: 'answer-not-counted' as const, at: '2026-12-02T10:05:00.000Z', firstAt: '2026-12-02T10:05:00.000Z', count: 1, action: 'Bash: git push origin main', trigger: { kind: 'guard-ask' as const, rule: 'ask.commands git push', set: 'no-push', commit: '8d41e07' }, cause: 'owner' as const, messageId: 'msg_01m8vc45a920c40h6kd9ex6p84' as const },
      { kind: 'asking-failed' as const, at: '2026-12-02T10:04:00.000Z', firstAt: '2026-12-02T10:00:00.000Z', count: 4, action: 'Bash: rm -rf build', trigger: { kind: 'harness-permission' as const }, cause: 'The fleet did not answer whoami.' },
    ];
    const { shipId } = unwrap(await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'troubled-computer', type: 'trierarch', scopes: ['crew:run'] }));
    const trierarch: ShipCaller = { fleetId: argo.fleetId, shipId, kind: 'trierarch', scopes: ['crew:run'] };
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings() }));
    unwrap(await core.useCases.assignCrew(argo, { shipId: scoutId, trierarchShipId: shipId, settingsVersion: 1 }));
    const crewRequestOnTheFleetList = () => core.useCases.listFleet(argo).then((page) => page.ships).then(wholeShips).then((ships) => ships.find((ship) => ship.id === scoutId)?.crewRequest);

    unwrap(await core.useCases.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', approvals: { open: 1, recent: [], problems } }));

    await expect(crewRequests()).resolves.toEqual([expect.objectContaining({ approvals: { open: 1, recent: [], problems } })]);
    await expect(core.useCases.getShip(argo, { shipId: scoutId })).resolves.toMatchObject({ value: { crewRequest: { approvals: { open: 1, recent: [], problems } } } });
    await expect(crewRequestOnTheFleetList()).resolves.toMatchObject({ approvals: { open: 1, recent: [], problems } });

    unwrap(await core.useCases.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', approvals: { open: 0, recent: [] } }));

    await expect(crewRequests()).resolves.toEqual([expect.objectContaining({ approvals: { open: 0, recent: [] } })]);
    await expect(core.useCases.getShip(argo, { shipId: scoutId })).resolves.toMatchObject({ value: { crewRequest: { approvals: { open: 0, recent: [], problems: [] } } } });
    await expect(crewRequestOnTheFleetList()).resolves.toMatchObject({ approvals: { open: 0, recent: [], problems: [] } });
  });

  it('is stored once per ship, its settings as JSON, replaced in place with the next settings version', async () => {
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ harness: 'claude-code' }) }));
    core.clock.advance(60_000);

    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ harness: 'codex', options: { sandbox: true } }) }));

    await expect(crewRequests()).resolves.toEqual([
      expect.objectContaining({
        shipId: scoutId,
        settings: aCrewSettings({ harness: 'codex', options: { sandbox: true } }),
        settingsVersion: 2,
        requestedAt: core.clock.now(),
      }),
    ]);
    await expect(core.prisma.event.count({ where: { type: 'CrewRequested', shipId: scoutId } })).resolves.toBe(2);
  });

  it('continues the settings version after the crew request is removed and recreated', async () => {
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings() }));
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings() }));
    unwrap(await core.useCases.removeCrewRequest(argo, { shipId: scoutId }));
    await expect(crewRequests()).resolves.toEqual([]);

    const recreated = unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ harness: 'codex' }) }));

    expect(recreated.settingsVersion).toBe(3);
    await expect(crewRequests()).resolves.toEqual([expect.objectContaining({ settingsVersion: 3, assignedTo: null })]);
  });

  it('preserves previously issued versions when upgrading a ship whose request was removed', async () => {
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings() }));
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings() }));
    unwrap(await core.useCases.removeCrewRequest(argo, { shipId: scoutId }));
    const migration = await readFile(new URL('../src/adapters/prisma/migrations/20261125100000_crew_settings_version/migration.sql', import.meta.url), 'utf8');
    await core.prisma.$executeRaw`ALTER TABLE ships DROP COLUMN last_crew_settings_version`;

    await core.prisma.$executeRawUnsafe(migration);

    await expect(core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings() })).resolves.toMatchObject({ value: { settingsVersion: 3 } });
  });

  it('reads and records the last settings version through a fleet-scoped ship lookup', async () => {
    const statements: { query: string; params: string }[] = [];
    const client = createPrismaClientTellingStatements(core.databaseUrl, (query, params) => statements.push({ query, params }));
    try {
      const repository = createPrismaCrewRequestRepository(client);

      await repository.lastSettingsVersion(argo.fleetId, scoutId);
      await repository.recordSettingsVersion(argo.fleetId, { shipId: scoutId, settingsVersion: 1 });

      expect(statements).toHaveLength(2);
      for (const statement of statements) {
        const plan = await assertIndexedPlan(core.prisma, statement);
        expect(plan).toContain('Index');
        expect(plan).toContain('fleet_id');
      }
    } finally {
      await client.$disconnect();
    }
  });

  it('finds the crew request through its fleet and ship index when requesting and assigning', async () => {
    const statements: { query: string; params: string }[] = [];
    const client = createPrismaClientTellingStatements(core.databaseUrl, (query, params) => statements.push({ query, params }));
    const { shipId: trierarchShipId } = unwrap(await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'computer', type: 'trierarch' }));
    const deps = { uow: createPrismaUnitOfWork(client), clock: core.clock, ids: newId };
    try {
      const { settingsVersion } = unwrap(await createRequestCrew(deps)(argo, { shipId: scoutId, settings: aCrewSettings() }));
      unwrap(await createAssignCrew(deps)(argo, { shipId: scoutId, trierarchShipId, settingsVersion }));

      const reads = statements.filter(({ query }) => query.startsWith('SELECT') && query.includes('FROM "public"."crew_requests"'));
      expect(reads).toHaveLength(2);
      for (const read of reads) {
        const plan = await assertIndexedPlan(core.prisma, read);
        expect(plan).toContain('Index');
        expect(plan).toContain('fleet_id');
      }
    } finally {
      await client.$disconnect();
    }
  });

  it('is found through its fleet and ship index when its trierarch re-crews the ship, and stays', async () => {
    // Given a ship crewed by the trierarch its crew request is assigned to.
    const { shipId } = unwrap(await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'computer', type: 'trierarch', scopes: ['crew:run'] }));
    const trierarch: ShipCaller = { fleetId: argo.fleetId, shipId, kind: 'trierarch', scopes: ['crew:run'] };
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings() }));
    unwrap(await core.useCases.assignCrew(argo, { shipId: scoutId, trierarchShipId: shipId, settingsVersion: 1 }));
    const { secret } = unwrap(await core.useCases.getStartingPrompt(trierarch, { shipId: scoutId }));
    unwrap(await core.useCases.claimShip({ shipId: scoutId, secret: secretOf(secret), location: { kind: 'CLOUD' }, harness: 'claude-code' }));
    const before = await crewRequests();
    const statements: { query: string; params: string }[] = [];
    const client = createPrismaClientTellingStatements(core.databaseUrl, (query, params) => statements.push({ query, params }));
    const recrewShip = createRecrewShip({ uow: createPrismaUnitOfWork(client), clock: core.clock, ids: newId, secrets: { hasher: sha256Hasher, random: cryptoRandomTokens } });
    try {
      // When that trierarch re-crews it.
      unwrap(await recrewShip(trierarch, { shipId: scoutId }));

      // Then the request is read once, by its index, and stays as it was.
      const reads = statements.filter(({ query }) => query.startsWith('SELECT') && query.includes('FROM "public"."crew_requests"'));
      expect(reads).toHaveLength(1);
      for (const read of reads) {
        const plan = await assertIndexedPlan(core.prisma, read);
        expect(plan).toContain('Index');
        expect(plan).toContain('fleet_id');
      }
      expect(before).toMatchObject([{ assignedTo: shipId }]);
      await expect(crewRequests()).resolves.toEqual(before);
    } finally {
      await client.$disconnect();
    }
  });

  it('is read with the ship: its settings version in the fleet list, its settings with the one ship', async () => {
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ harness: 'codex' }) }));

    const listed = wholeShips((await core.useCases.listFleet(argo)).ships).find((ship) => ship.id === scoutId);
    expect(listed?.crewRequest).toEqual({ settingsVersion: 1, requestedAt: core.clock.now(), assignedTo: null, requestedBy: { id: argo.shipId, name: 'argo' }, status: null, reason: null, crewedBy: null, attempt: 0, sessionStartedAt: null, guard: null, approvals: null, givenBack: [] });
    await expect(core.useCases.getShip(argo, { shipId: scoutId })).resolves.toMatchObject({
      value: { crewRequest: { settings: aCrewSettings({ harness: 'codex' }), settingsVersion: 1, requestedAt: core.clock.now() } },
    });
  });

  it('records its requester, replaced by the ship that requests it next (R2)', async () => {
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ harness: 'claude-code' }) }));
    const { shipId: plannerId } = unwrap(await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'planner', type: 'planner', scopes: ['fleet:manage'] }));
    const planner: ShipCaller = { fleetId: argo.fleetId, shipId: plannerId, kind: 'agent', scopes: ['fleet:manage'] };

    unwrap(await core.useCases.requestCrew(planner, { shipId: scoutId, settings: aCrewSettings({ harness: 'codex' }) }));

    await expect(crewRequests()).resolves.toEqual([expect.objectContaining({ requestedBy: plannerId })]);
    const listed = wholeShips((await core.useCases.listFleet(argo)).ships).find((ship) => ship.id === scoutId);
    expect(listed?.crewRequest?.requestedBy).toEqual({ id: plannerId, name: 'planner' });
    await expect(core.useCases.getShip(argo, { shipId: scoutId })).resolves.toMatchObject({ value: { crewRequest: { requestedBy: { id: plannerId, name: 'planner' } } } });
  });

  it("records the session's ship as the requester of a request made in the console (R2)", async () => {
    const { token } = unwrap(await core.useCases.signIn(OPERATOR));
    const session = await core.useCases.authenticate.byConsoleSession(token);
    if (!session) {
      throw new Error('The sign-in started no console session');
    }

    unwrap(await core.useCases.requestCrew(session.caller, { shipId: scoutId, settings: aCrewSettings({ harness: 'codex' }) }));

    const listed = wholeShips((await core.useCases.listFleet(argo)).ships).find((ship) => ship.id === scoutId);
    expect(listed?.crewRequest?.requestedBy).toEqual({ id: argo.shipId, name: 'argo' });
  });

  it('is refused with settings that are not crew settings, storing no request and no event, and keeps the request the ship holds (#809)', async () => {
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ harness: 'codex' }) }));

    await expect(core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ firstPrompt: 'x'.repeat(8 * 1024 + 1) }) })).resolves.toEqual({
      isOk: false,
      error: { kind: 'CREW_REQUEST_SETTINGS_INVALID', message: 'settings are not valid crew settings: firstPrompt: A first prompt is at most 8192 bytes' },
    });
    await expect(crewRequests()).resolves.toEqual([expect.objectContaining({ settings: aCrewSettings({ harness: 'codex' }), settingsVersion: 1 })]);
    await expect(core.prisma.event.count({ where: { type: 'CrewRequested', shipId: scoutId } })).resolves.toBe(1);
  });

  it('takes machine labels that are label values of the fleet (#811)', async () => {
    const os = unwrap(await core.useCases.defineLabel(argo, { key: 'os', values: ['macos', 'linux'] }));
    const machineLabels = os.values.map((value) => value.id);

    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ machineLabels }) }));

    await expect(crewRequests()).resolves.toEqual([expect.objectContaining({ settings: aCrewSettings({ machineLabels }) })]);
  });

  it('is refused with a machine label that is no label value of the fleet, storing no request and no event (#811)', async () => {
    const unknown = newId('labelValue');

    await expect(core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ machineLabels: [unknown] }) })).resolves.toEqual({
      isOk: false,
      error: { kind: 'CREW_REQUEST_SETTINGS_INVALID', message: `settings are not valid crew settings: machineLabels.0: The fleet has no label value ${unknown}` },
    });
    await expect(crewRequests()).resolves.toEqual([]);
    await expect(core.prisma.event.count({ where: { type: 'CrewRequested', shipId: scoutId } })).resolves.toBe(0);
  });

  it('waits for a change of values that locked the label first, then is refused: the value is gone (#811)', async () => {
    const os = unwrap(await core.useCases.defineLabel(argo, { key: 'os', values: ['macos', 'linux'] }));
    const linux = os.values[1]?.id ?? newId('labelValue');
    const { uow, reached } = heldUnitOfWork(core.prisma, (tx, hold) => ({
      ...tx,
      labels: {
        ...tx.labels,
        carriersOf: async (fleetId, labelId) => {
          await hold();
          return tx.labels.carriersOf(fleetId, labelId);
        },
      },
    }));
    const change = createChangeLabelValues({ uow, clock: core.clock, ids: newId })(argo, { labelId: os.labelId, values: ['macos'] });
    await reached;

    const request = core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ machineLabels: [linux] }) });

    await expect(change).resolves.toMatchObject({ isOk: true });
    await expect(request).resolves.toMatchObject({ isOk: false, error: { kind: 'CREW_REQUEST_SETTINGS_INVALID' } });
    await expect(crewRequests()).resolves.toEqual([]);
  });

  it('is removed by its requester, with CrewRequestRemoved', async () => {
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings() }));

    unwrap(await core.useCases.removeCrewRequest(argo, { shipId: scoutId }));

    await expect(crewRequests()).resolves.toEqual([]);
    await expect(core.prisma.event.count({ where: { type: 'CrewRequestRemoved', shipId: scoutId } })).resolves.toBe(1);
  });

  it('goes with a retire', async () => {
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings() }));

    unwrap(await core.useCases.retireShip(argo, { shipId: scoutId }));

    await expect(crewRequests()).resolves.toEqual([]);
  });

  it('is assigned to a trierarch, takes its status, is released through it and is read by it as assigned', async () => {
    const { shipId: pluginId } = unwrap(
      await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'trierarch-plugin', type: 'plugin', scopes: ['crew:assign'] }),
    );
    const { shipId: trierarchId } = unwrap(
      await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'mac-host-1', type: 'trierarch', scopes: ['crew:run'] }),
    );
    const plugin: ShipCaller = { fleetId: argo.fleetId, shipId: pluginId, kind: 'agent', scopes: ['messages:send', 'messages:receive', 'crew:assign'] };
    const trierarch: ShipCaller = { fleetId: argo.fleetId, shipId: trierarchId, kind: 'agent', scopes: ['messages:send', 'messages:receive', 'crew:run'] };
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ harness: 'codex' }) }));

    unwrap(await core.useCases.assignCrew(plugin, { shipId: scoutId, trierarchShipId: trierarchId, settingsVersion: 1 }));
    await expect(core.useCases.assignCrew(plugin, { shipId: scoutId, trierarchShipId: trierarchId, settingsVersion: 1 })).resolves.toMatchObject({
      isOk: false,
      error: { kind: 'CREW_REQUEST_ALREADY_ASSIGNED' },
    });
    unwrap(await core.useCases.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', attempt: 1, startedAt: '2026-10-06T17:00:30.000Z' }));

    await expect(core.useCases.listFleet(argo).then((page) => page.ships).then(wholeShips).then((ships) => ships.find((ship) => ship.id === scoutId)?.crewRequest)).resolves.toMatchObject({
      attempt: 1,
      sessionStartedAt: new Date('2026-10-06T17:00:30.000Z'),
    });
    await expect(core.useCases.readAssignedCrewRequests(trierarch)).resolves.toEqual([
      { shipId: scoutId, settings: aCrewSettings({ harness: 'codex' }), settingsVersion: 1, requestedAt: core.clock.now(), status: 'running', isFinal: true, ownerShipId: argo.shipId, ownerName: 'argo' },
    ]);
    await expect(core.useCases.getShip(trierarch, { shipId: scoutId })).resolves.toMatchObject({
      value: { crewRequest: { assignedTo: { id: trierarchId, name: 'mac-host-1' }, status: 'running' } },
    });

    unwrap(await core.useCases.removeCrewRequest(argo, { shipId: scoutId }));
    await expect(crewRequests()).resolves.toEqual([expect.objectContaining({ assignedTo: trierarchId, status: 'releasing' })]);
    unwrap(await core.useCases.confirmCrewRelease(trierarch, { shipId: scoutId }));

    await expect(crewRequests()).resolves.toEqual([]);
    await expect(
      core.prisma.event.findMany({ where: { shipId: scoutId, type: { in: ['CrewAssigned', 'CrewStatusChanged', 'CrewRequestRemoved'] } }, orderBy: { seq: 'asc' }, select: { type: true } }),
    ).resolves.toEqual([{ type: 'CrewAssigned' }, { type: 'CrewStatusChanged' }, { type: 'CrewStatusChanged' }, { type: 'CrewRequestRemoved' }]);
  });

  it('keeps the reason the assigner writes until assignment, and shows who crewed the ship from the prompt it claimed with', async () => {
    const { shipId: pluginId } = unwrap(
      await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'navarch', type: 'navarch', scopes: ['crew:assign'] }),
    );
    const plugin: ShipCaller = { fleetId: argo.fleetId, shipId: pluginId, kind: 'agent', scopes: ['messages:send', 'messages:receive', 'crew:assign'] };
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ harness: 'codex' }) }));

    unwrap(await core.useCases.explainCrewRequest(plugin, { shipId: scoutId, reason: 'no trierarch offers codex' }));
    const { secret } = unwrap(await core.useCases.getStartingPrompt(argo, { shipId: scoutId }));
    core.clock.advance(1_000);
    unwrap(await core.useCases.claimShip({ shipId: scoutId, secret, location: { kind: 'DEVICE' }, harness: 'claude-code' }));

    const listed = wholeShips((await core.useCases.listFleet(argo)).ships).find((ship) => ship.id === scoutId);
    expect(listed?.crewRequest).toMatchObject({ reason: 'no trierarch offers codex', crewedBy: { id: argo.shipId, name: 'argo' } });
    await expect(core.prisma.event.count({ where: { shipId: scoutId, type: 'CrewRequestExplained' } })).resolves.toBe(1);
  });

  it('is given back by its trierarch before its crew is final: unassigned, its lease ended, the trierarch kept until the next settings version (#382)', async () => {
    const { shipId: pluginId } = unwrap(
      await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'trierarch-plugin', type: 'plugin', scopes: ['crew:assign'] }),
    );
    const { shipId: trierarchId } = unwrap(
      await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'mac-host-1', type: 'trierarch', scopes: ['crew:run'] }),
    );
    const plugin: ShipCaller = { fleetId: argo.fleetId, shipId: pluginId, kind: 'agent', scopes: ['messages:send', 'messages:receive', 'crew:assign'] };
    const trierarch: ShipCaller = { fleetId: argo.fleetId, shipId: trierarchId, kind: 'agent', scopes: ['messages:send', 'messages:receive', 'crew:run'] };
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ harness: 'claude-code', options: { model: 'claude-opus-5-5' } }) }));
    unwrap(await core.useCases.assignCrew(plugin, { shipId: scoutId, trierarchShipId: trierarchId, settingsVersion: 1 }));
    unwrap(await core.useCases.reportCrewStatus(trierarch, { shipId: scoutId, status: 'crewing' }));
    const { secret } = unwrap(await core.useCases.getStartingPrompt(trierarch, { shipId: scoutId }));
    unwrap(await core.useCases.claimShip({ shipId: scoutId, secret, location: { kind: 'DEVICE' }, harness: 'claude-code' }));
    core.clock.advance(60_000);
    const reason = 'mac-host-1: claude-code 2.1.293 refused claude-opus-5-5';

    unwrap(await core.useCases.giveBackCrewRequest(trierarch, { shipId: scoutId, settingsVersion: 1, reason }));

    const listed = wholeShips((await core.useCases.listFleet(argo)).ships).find((ship) => ship.id === scoutId);
    expect(listed).toMatchObject({ status: 'awaitingCrew' });
    expect(listed?.crewRequest).toMatchObject({
      assignedTo: null,
      status: null,
      givenBack: [{ trierarch: { id: trierarchId, name: 'mac-host-1' }, settingsVersion: 1, reason, givenBackAt: core.clock.now() }],
    });
    await expect(core.prisma.event.count({ where: { shipId: scoutId, type: 'CrewRequestGivenBack' } })).resolves.toBe(1);
    await expect(core.useCases.giveBackCrewRequest(trierarch, { shipId: scoutId, settingsVersion: 1, reason })).resolves.toEqual({ isOk: true, value: undefined });

    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ harness: 'claude-code' }) }));
    await expect(core.useCases.listFleet(argo).then((page) => page.ships).then(wholeShips).then((ships) => ships.find((ship) => ship.id === scoutId)?.crewRequest?.givenBack)).resolves.toEqual([]);
  });
  it('keeps its crew final once its trierarch saw it working, so a give-back is refused after a crewing status (#472)', async () => {
    const { shipId: pluginId } = unwrap(
      await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'trierarch-plugin', type: 'plugin', scopes: ['crew:assign'] }),
    );
    const { shipId: trierarchId } = unwrap(
      await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'mac-host-1', type: 'trierarch', scopes: ['crew:run'] }),
    );
    const plugin: ShipCaller = { fleetId: argo.fleetId, shipId: pluginId, kind: 'agent', scopes: ['messages:send', 'messages:receive', 'crew:assign'] };
    const trierarch: ShipCaller = { fleetId: argo.fleetId, shipId: trierarchId, kind: 'agent', scopes: ['messages:send', 'messages:receive', 'crew:run'] };
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ harness: 'claude-code' }) }));
    unwrap(await core.useCases.assignCrew(plugin, { shipId: scoutId, trierarchShipId: trierarchId, settingsVersion: 1 }));
    unwrap(await core.useCases.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running' }));

    unwrap(await core.useCases.reportCrewStatus(trierarch, { shipId: scoutId, status: 'crewing' }));

    await expect(core.useCases.giveBackCrewRequest(trierarch, { shipId: scoutId, settingsVersion: 1, reason: 'mac-host-1: nothing on screen within a minute' })).resolves.toMatchObject({
      isOk: false,
      error: { kind: 'CREW_REQUEST_FINAL' },
    });
    await expect(crewRequests()).resolves.toEqual([expect.objectContaining({ assignedTo: trierarchId, status: 'crewing' })]);
  });

  it('is read by its trierarch as final once it saw its crew working, and not final again after a new settings version (#477)', async () => {
    const { shipId: pluginId } = unwrap(
      await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'trierarch-plugin', type: 'plugin', scopes: ['crew:assign'] }),
    );
    const { shipId: trierarchId } = unwrap(
      await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'mac-host-1', type: 'trierarch', scopes: ['crew:run'] }),
    );
    const plugin: ShipCaller = { fleetId: argo.fleetId, shipId: pluginId, kind: 'agent', scopes: ['messages:send', 'messages:receive', 'crew:assign'] };
    const trierarch: ShipCaller = { fleetId: argo.fleetId, shipId: trierarchId, kind: 'agent', scopes: ['messages:send', 'messages:receive', 'crew:run'] };
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ harness: 'claude-code' }) }));
    unwrap(await core.useCases.assignCrew(plugin, { shipId: scoutId, trierarchShipId: trierarchId, settingsVersion: 1 }));
    unwrap(await core.useCases.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running' }));
    unwrap(await core.useCases.reportCrewStatus(trierarch, { shipId: scoutId, status: 'crewing' }));

    await expect(core.useCases.readAssignedCrewRequests(trierarch)).resolves.toMatchObject([{ shipId: scoutId, status: 'crewing', isFinal: true }]);
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ harness: 'codex' }) }));
    await expect(core.useCases.readAssignedCrewRequests(trierarch)).resolves.toMatchObject([{ shipId: scoutId, settingsVersion: 2, isFinal: false }]);
  });
});

describe('the repositories workspace migration on Postgres (#1760)', () => {
  it('rewrites a stored worktree workspace as repositories, that repository as main with its ref and no sub-repositories', async () => {
    const { shipId: plannerId } = unwrap(await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'planner', type: 'planner' }));
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings() }));
    unwrap(await core.useCases.requestCrew(argo, { shipId: plannerId, settings: aCrewSettings() }));
    // The settings as a request made before the migration holds them: raw, since the fleet now refuses a worktree workspace.
    await core.prisma.crewRequest.update({ where: { shipId: scoutId }, data: { settings: { harness: 'codex', workspace: { kind: 'worktree', repository: 'aeolus-fleet', ref: 'next' }, options: { model: 'gpt-6' } } } });
    await core.prisma.crewRequest.update({ where: { shipId: plannerId }, data: { settings: { workspace: { kind: 'worktree', repository: 'helix' }, options: {} } } });
    const migration = await readFile(new URL('../src/adapters/prisma/migrations/20261112100000_crew_request_repositories/migration.sql', import.meta.url), 'utf8');

    await core.prisma.$executeRawUnsafe(migration);

    const settingsOf = async (shipId: ShipCaller['shipId']) => (await core.prisma.crewRequest.findUnique({ where: { shipId } }))?.settings;
    await expect(settingsOf(scoutId)).resolves.toEqual({ harness: 'codex', workspace: { kind: 'repositories', main: { repository: 'aeolus-fleet', ref: 'next' }, subRepositories: [] }, options: { model: 'gpt-6' } });
    await expect(settingsOf(plannerId)).resolves.toEqual({ workspace: { kind: 'repositories', main: { repository: 'helix' }, subRepositories: [] }, options: {} });
  });

  it('leaves a folder workspace as it is', async () => {
    unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings() }));
    const migration = await readFile(new URL('../src/adapters/prisma/migrations/20261112100000_crew_request_repositories/migration.sql', import.meta.url), 'utf8');

    await core.prisma.$executeRawUnsafe(migration);

    await expect(crewRequests()).resolves.toEqual([expect.objectContaining({ settings: aCrewSettings() })]);
  });
});


it('rolls back the applied guard when its status event cannot be written (#2070)', async () => {
  const { shipId } = unwrap(await core.useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'guarded-computer', type: 'trierarch', scopes: ['crew:run'] }));
  const trierarch: ShipCaller = { fleetId: argo.fleetId, shipId, kind: 'trierarch', scopes: ['crew:run'] };
  unwrap(await core.useCases.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ ruleSet: 'no-push' }) }));
  unwrap(await core.useCases.assignCrew(argo, { shipId: scoutId, trierarchShipId: shipId, settingsVersion: 1 }));
  const uow = createPrismaUnitOfWork(core.prisma);
  const report = createReportCrewStatus({
    clock: core.clock,
    ids: newId,
    uow: { run: (work) => uow.run((tx) => work({ ...tx, events: { append: () => Promise.reject(new Error('event unavailable')) } })) },
  });

  await expect(report(trierarch, { shipId: scoutId, status: 'running', guard: { sets: [], refusals: 0, recent: [] } })).rejects.toThrow('event unavailable');

  await expect(crewRequests()).resolves.toEqual([expect.objectContaining({ status: null, guard: null })]);
  await expect(core.prisma.event.count({ where: { shipId: scoutId, type: 'CrewStatusChanged' } })).resolves.toBe(0);
});

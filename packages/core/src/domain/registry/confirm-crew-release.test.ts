import type { FleetId, ShipId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { crewShip, initialiseFleet, operatorCaller, registryUseCases } from '../../../test/support/core-fixtures.js';
import { aCrewSettings, shipWithScopes } from '../../../test/support/crew-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { unwrap } from '../../testing/result.js';
import type { ShipCaller } from '../shared/caller.js';
import { newKey } from '../../testing/keys.js';

let core: InMemoryCore;
let registry: ReturnType<typeof registryUseCases>;
let fleetId: FleetId;
let argo: ShipCaller;
let trierarch: ShipCaller;
let scoutId: ShipId;

beforeEach(async () => {
  core = createInMemoryCore('2026-10-06T17:00:00.000Z');
  const fleet = await initialiseFleet(core);
  ({ fleetId } = fleet);
  argo = operatorCaller(fleet);
  registry = registryUseCases(core);
  const plugin = await shipWithScopes({ registry, argo }, { name: 'trierarch-plugin', type: 'plugin', scopes: ['crew:assign'] });
  trierarch = await shipWithScopes({ registry, argo }, { name: 'mac-host-1', type: 'trierarch', scopes: ['crew:run'] });
  ({ shipId: scoutId } = unwrap(await registry.commissionShip(argo, { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' })));
  unwrap(await registry.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ harness: 'claude-code' }) }));
  unwrap(await registry.assignCrew(plugin, { shipId: scoutId, trierarchShipId: trierarch.shipId, settingsVersion: 1 }));
  unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running' }));
  core.clock.advance(60_000);
  core.state.events.length = 0;
});

function crewRequestOf(shipId: ShipId) {
  return core.state.crewRequests.find((request) => request.fleetId === fleetId && request.shipId === shipId);
}

describe('removing an assigned crew request', () => {
  it('marks it releasing and keeps it, with CrewStatusChanged caused by the requester', async () => {
    await expect(registry.removeCrewRequest(argo, { shipId: scoutId })).resolves.toEqual({ isOk: true, value: undefined });

    expect(crewRequestOf(scoutId)).toMatchObject({ assignedTo: trierarch.shipId, status: 'releasing' });
    expect(core.state.events).toEqual([
      expect.objectContaining({ type: 'CrewStatusChanged', actor: { kind: 'ship', shipId: argo.shipId }, shipId: scoutId, details: { status: 'releasing' } }),
    ]);
  });

  it('is an OK with no event when it is releasing already', async () => {
    unwrap(await registry.removeCrewRequest(argo, { shipId: scoutId }));
    core.state.events.length = 0;

    await expect(registry.removeCrewRequest(argo, { shipId: scoutId })).resolves.toEqual({ isOk: true, value: undefined });
    expect(core.state.events).toEqual([]);
  });

  it('refuses new settings while it is releasing: request again after the trierarch confirms', async () => {
    unwrap(await registry.removeCrewRequest(argo, { shipId: scoutId }));

    await expect(registry.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings() })).resolves.toMatchObject({ isOk: false, error: { kind: 'CREW_REQUEST_RELEASING' } });
  });
});

describe('the trierarch confirming a release', () => {
  beforeEach(async () => {
    unwrap(await registry.removeCrewRequest(argo, { shipId: scoutId }));
    core.state.events.length = 0;
  });

  it('removes the request, with CrewRequestRemoved caused by the trierarch', async () => {
    await expect(registry.confirmCrewRelease(trierarch, { shipId: scoutId })).resolves.toEqual({ isOk: true, value: undefined });

    expect(crewRequestOf(scoutId)).toBeUndefined();
    expect(core.state.events).toEqual([
      expect.objectContaining({ type: 'CrewRequestRemoved', actor: { kind: 'ship', shipId: trierarch.shipId }, shipId: scoutId }),
    ]);
  });

  it('refuses a trierarch the request is not assigned to', async () => {
    const other = await shipWithScopes({ registry, argo }, { name: 'linux-box', type: 'trierarch', scopes: ['crew:run'] });

    await expect(registry.confirmCrewRelease(other, { shipId: scoutId })).resolves.toMatchObject({
      isOk: false,
      error: { kind: 'CREW_REQUEST_NOT_ASSIGNED_TO_CALLER' },
    });
  });
});

describe('a confirm refused before the release', () => {
  it('refuses a request that is not releasing', async () => {
    const before = structuredClone(core.state);

    await expect(registry.confirmCrewRelease(trierarch, { shipId: scoutId })).resolves.toMatchObject({ isOk: false, error: { kind: 'CREW_REQUEST_NOT_RELEASING' } });
    expect(core.state).toEqual(before);
  });
});

describe('the release report (docs/design/guard, section 8)', () => {
  const listed = {
    state: 'listed' as const,
    repositories: [
      { repository: 'aeolus-fleet', files: [{ path: 'src/a.ts', change: 'modified' as const }, { path: 'notes.md', change: 'untracked' as const }], total: 2, isCut: false },
      { repository: 'skills', files: [], total: 0, isCut: false },
    ],
  };

  async function releaseReportOf(shipId: ShipId) {
    const ship = unwrap(await registry.getShip(argo, { shipId }));
    return 'releaseReport' in ship ? ship.releaseReport : 'not read';
  }

  async function confirmed(releaseReport?: Parameters<typeof registry.confirmCrewRelease>[1]['releaseReport']) {
    unwrap(await registry.removeCrewRequest(argo, { shipId: scoutId }));
    core.state.events.length = 0;
    unwrap(await registry.confirmCrewRelease(trierarch, { shipId: scoutId, ...(releaseReport ? { releaseReport } : {}) }));
  }

  async function requestedAndRunningAgain() {
    unwrap(await registry.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ harness: 'claude-code' }) }));
    const plugin = core.state.ships.find((ship) => ship.fleetId === fleetId && ship.name === 'trierarch-plugin');
    unwrap(await registry.assignCrew({ ...argo, shipId: plugin?.id ?? argo.shipId, scopes: ['crew:assign'] }, { shipId: scoutId, trierarchShipId: trierarch.shipId, settingsVersion: 2 }));
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running' }));
  }

  it('reads none for a ship whose request never went', async () => {
    await expect(releaseReportOf(scoutId)).resolves.toBeNull();
  });

  it('keeps the report on the ship in the write that removes the request, read with the ship', async () => {
    await confirmed(listed);

    expect(crewRequestOf(scoutId)).toBeUndefined();
    await expect(releaseReportOf(scoutId)).resolves.toEqual({ ...listed, at: core.clock.now() });
  });

  it('carries the counts on CrewRequestRemoved, never the files', async () => {
    await confirmed(listed);

    expect(core.state.events).toEqual([
      expect.objectContaining({
        type: 'CrewRequestRemoved',
        details: { releaseReport: 'listed', repositories: 2, files: 2 },
      }),
    ]);
  });

  it('keeps a report that could not list, with its reason, and the release goes on', async () => {
    await confirmed({ state: 'notListed', reason: 'report refused: repositories.0.files' });

    expect(crewRequestOf(scoutId)).toBeUndefined();
    await expect(releaseReportOf(scoutId)).resolves.toEqual({ state: 'notListed', reason: 'report refused: repositories.0.files', at: core.clock.now() });
    expect(core.state.events).toEqual([expect.objectContaining({ type: 'CrewRequestRemoved', details: { releaseReport: 'notListed' } })]);
  });

  it('reads not reported, released without report, when the trierarch states none', async () => {
    await confirmed();

    await expect(releaseReportOf(scoutId)).resolves.toEqual({ state: 'notReported', how: 'releasedWithoutReport', at: core.clock.now() });
    expect(core.state.events).toEqual([
      expect.objectContaining({ type: 'CrewRequestRemoved', details: { releaseReport: 'notReported', how: 'releasedWithoutReport' } }),
    ]);
  });

  it('is replaced by the next release of the same ship', async () => {
    await confirmed(listed);
    await requestedAndRunningAgain();
    core.clock.advance(60_000);

    await confirmed({ state: 'notListed', reason: 'git missing' });

    await expect(releaseReportOf(scoutId)).resolves.toEqual({ state: 'notListed', reason: 'git missing', at: core.clock.now() });
  });

  it('keeps the first report when the confirmation repeats after a lost answer', async () => {
    await confirmed(listed);
    const first = await releaseReportOf(scoutId);

    await expect(registry.confirmCrewRelease(trierarch, { shipId: scoutId, releaseReport: { state: 'notListed', reason: 'again' } })).resolves.toMatchObject({
      isOk: false,
      error: { kind: 'CREW_REQUEST_NOT_FOUND' },
    });
    await expect(releaseReportOf(scoutId)).resolves.toEqual(first);
  });

  it('keeps nothing when the confirmation is refused', async () => {
    await expect(registry.confirmCrewRelease(trierarch, { shipId: scoutId, releaseReport: listed })).resolves.toMatchObject({ isOk: false });

    await expect(releaseReportOf(scoutId)).resolves.toBeNull();
  });

  it('reads not reported, retired, when the ship retires with its request', async () => {
    await confirmed(listed);
    await requestedAndRunningAgain();
    core.state.events.length = 0;

    unwrap(await registry.retireShip(argo, { shipId: scoutId }));

    await expect(releaseReportOf(scoutId)).resolves.toEqual({ state: 'notReported', how: 'retired', at: core.clock.now() });
    expect(core.state.events).toContainEqual(
      expect.objectContaining({ type: 'CrewRequestRemoved', details: { releaseReport: 'notReported', how: 'retired' } }),
    );
  });

  it('keeps a releasing request through its trierarch\'s release of the lease, so the report it confirms after is kept (#2141)', async () => {
    // Given a crewed ship whose requester removed its assigned request.
    crewShip(core, { fleetId, shipId: scoutId });
    unwrap(await registry.removeCrewRequest(argo, { shipId: scoutId }));

    // When its trierarch ends the lease, then confirms the release with its report.
    unwrap(await registry.releaseShip(trierarch, { shipId: scoutId }));
    const kept = crewRequestOf(scoutId)?.status;
    unwrap(await registry.confirmCrewRelease(trierarch, { shipId: scoutId, releaseReport: listed }));

    // Then the request stayed releasing until the confirmation, which kept the report.
    expect(kept).toBe('releasing');
    expect(crewRequestOf(scoutId)).toBeUndefined();
    await expect(releaseReportOf(scoutId)).resolves.toEqual({ ...listed, at: core.clock.now() });
  });

  it('reads not reported, released without report, when a release of the ship removes its request', async () => {
    crewShip(core, { fleetId, shipId: scoutId });

    unwrap(await registry.releaseShip(argo, { shipId: scoutId }));

    await expect(releaseReportOf(scoutId)).resolves.toEqual({ state: 'notReported', how: 'releasedWithoutReport', at: core.clock.now() });
  });

  it('reads not reported, released without report, when its requester removes an unassigned request', async () => {
    const { shipId } = unwrap(await registry.commissionShip(argo, { idempotencyKey: newKey(), name: 'hand', type: 'reviewer' }));
    unwrap(await registry.requestCrew(argo, { shipId, settings: {} }));

    unwrap(await registry.removeCrewRequest(argo, { shipId }));

    await expect(releaseReportOf(shipId)).resolves.toEqual({ state: 'notReported', how: 'releasedWithoutReport', at: core.clock.now() });
  });

  it('is read only by fleet:read with read reach, never by the trierarch through crew:run', async () => {
    const ship = unwrap(await registry.getShip(trierarch, { shipId: scoutId }));

    expect(ship).not.toHaveProperty('releaseReport');
  });
});

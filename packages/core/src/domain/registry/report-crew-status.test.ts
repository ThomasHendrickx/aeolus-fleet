import type { FleetId, ShipId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { initialiseFleet, operatorCaller, registryUseCases } from '../../../test/support/core-fixtures.js';
import { aCrewSettings, shipWithScopes } from '../../../test/support/crew-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { unwrap } from '../../testing/result.js';
import { wholeShips } from '../../../test/support/ships.js';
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
  core.clock.advance(60_000);
  core.state.events.length = 0;
});

function statusOf(shipId: ShipId) {
  return core.state.crewRequests.find((request) => request.fleetId === fleetId && request.shipId === shipId)?.status;
}

describe("the assigned trierarch's status", () => {
  it.each(['crewing', 'running', 'restarting', 'crashed', 'releasing'] as const)('is %s when the trierarch writes it', async (status) => {
    await expect(registry.reportCrewStatus(trierarch, { shipId: scoutId, status })).resolves.toEqual({ isOk: true, value: undefined });

    expect(statusOf(scoutId)).toBe(status);
  });

  it('writes CrewStatusChanged, caused by the trierarch, with the status', async () => {
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'crewing' }));

    expect(core.state.events).toEqual([
      expect.objectContaining({
        type: 'CrewStatusChanged',
        occurredAt: core.clock.now(),
        actor: { kind: 'ship', shipId: trierarch.shipId },
        shipId: scoutId,
        details: { status: 'crewing', attempt: 0 },
      }),
    ]);
  });

  it('keeps the restart attempt and when the session started, with the status (#332)', async () => {
    const startedAt = '2026-10-06T17:00:30.000Z';

    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'restarting', attempt: 2, startedAt }));

    expect(core.state.crewRequests.find((request) => request.shipId === scoutId)).toMatchObject({ status: 'restarting', attempt: 2, sessionStartedAt: new Date(startedAt) });
  });

  it('counts a status without them as the first start, with no session running', async () => {
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'restarting', attempt: 2, startedAt: '2026-10-06T17:00:30.000Z' }));

    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'crewing' }));

    expect(core.state.crewRequests.find((request) => request.shipId === scoutId)).toMatchObject({ status: 'crewing', attempt: 0, sessionStartedAt: null });
  });

  it('writes CrewStatusChanged when only the attempt moves, with the attempt', async () => {
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'restarting', attempt: 1 }));
    core.state.events.length = 0;

    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'restarting', attempt: 2 }));

    expect(core.state.events).toEqual([expect.objectContaining({ type: 'CrewStatusChanged', details: { status: 'restarting', attempt: 2 } })]);
  });

  it('writes no event when the status stays the same', async () => {
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running' }));
    core.state.events.length = 0;

    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running' }));

    expect(core.state.events).toEqual([]);
  });
});

describe('a status refused', () => {
  async function expectRefused({ caller, input }: { caller: ShipCaller; input: Parameters<typeof registry.reportCrewStatus>[1] }, kind: string): Promise<void> {
    const before = structuredClone(core.state);

    await expect(registry.reportCrewStatus(caller, input)).resolves.toMatchObject({ isOk: false, error: { kind } });

    expect(core.state).toEqual(before);
  }

  it('refuses a trierarch the request is not assigned to', async () => {
    const other = await shipWithScopes({ registry, argo }, { name: 'linux-box', type: 'trierarch', scopes: ['crew:run'] });
    core.state.events.length = 0;

    await expectRefused({ caller: other, input: { shipId: scoutId, status: 'running' } }, 'CREW_REQUEST_NOT_ASSIGNED_TO_CALLER');
  });

  it('refuses any status but releasing once the request is releasing', async () => {
    unwrap(await registry.removeCrewRequest(argo, { shipId: scoutId }));
    core.state.events.length = 0;

    await expectRefused({ caller: trierarch, input: { shipId: scoutId, status: 'running' } }, 'CREW_REQUEST_RELEASING');
  });

  it('refuses a ship without a crew request', async () => {
    unwrap(await registry.retireShip(argo, { shipId: scoutId }));
    core.state.events.length = 0;

    await expectRefused({ caller: trierarch, input: { shipId: scoutId, status: 'running' } }, 'CREW_REQUEST_NOT_FOUND');
  });
});


const guard = {
  sets: [{ name: 'no-push', repository: 'company/rules', commit: '8d41e07', floor: true }],
  refusals: 3,
  recent: [{ at: '2026-10-06T17:00:30.000Z', tool: 'Bash', rule: 'git.deny push', set: 'no-push', commit: '8d41e07' }],
};

describe('guard status follows the applied settings (#2070)', () => {
  it('stores guard status and records a change when only refusals change', async () => {
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', guard: { ...guard, refusals: 0, recent: [] } }));
    core.state.events.length = 0;

    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', guard }));

    expect(core.state.crewRequests.find((request) => request.shipId === scoutId)).toMatchObject({ guard });
    expect(core.state.events).toEqual([expect.objectContaining({ type: 'CrewStatusChanged' })]);
    await expect(registry.getShip(argo, { shipId: scoutId })).resolves.toMatchObject({ value: { crewRequest: { guard } } });
  });

  it('an omitted guard is unknown, never the last applied guard', async () => {
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', guard }));
    core.state.events.length = 0;

    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running' }));

    expect(core.state.crewRequests.find((request) => request.shipId === scoutId)).toMatchObject({ guard: null });
    expect(core.state.events).toEqual([expect.objectContaining({ type: 'CrewStatusChanged' })]);
  });

  it('a new settings version clears the applied guard', async () => {
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', guard }));

    unwrap(await registry.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings({ ruleSet: 'no-push' }) }));

    expect(core.state.crewRequests.find((request) => request.shipId === scoutId)).toMatchObject({ settingsVersion: 2, guard: null });
  });

  it('releasing clears the applied guard', async () => {
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', guard }));

    unwrap(await registry.removeCrewRequest(argo, { shipId: scoutId }));

    expect(core.state.crewRequests.find((request) => request.shipId === scoutId)).toMatchObject({ status: 'releasing', guard: null });
  });

  it('give-back and a new assignment clear the applied guard', async () => {
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'crewing', guard }));

    unwrap(await registry.giveBackCrewRequest(trierarch, { shipId: scoutId, settingsVersion: 1, reason: 'guard failed' }));

    expect(core.state.crewRequests.find((request) => request.shipId === scoutId)).toMatchObject({ assignedTo: null, guard: null });
    unwrap(await registry.assignCrew(argo, { shipId: scoutId, trierarchShipId: trierarch.shipId, settingsVersion: 1 }));
    expect(core.state.crewRequests.find((request) => request.shipId === scoutId)).toMatchObject({ assignedTo: trierarch.shipId, guard: null });
  });
});

const approvals = {
  open: 1,
  recent: [
    {
      at: '2026-10-06T17:00:30.000Z',
      action: 'Bash: rm -rf build',
      trigger: { kind: 'guard-ask' as const, rule: 'ask.commands rm -rf', set: 'no-destructive', commit: '8d41e07' },
      outcome: 'allowed-once' as const,
      decidedBy: { kind: 'person' as const },
      chain: ['scout'],
    },
  ],
};

describe('approvals are stored with the status and never acted on (#2122)', () => {
  it('stores them, reads them back on the ship and records a change when only they change', async () => {
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', approvals: { open: 0, recent: [] } }));
    core.state.events.length = 0;

    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', approvals }));

    expect(core.state.crewRequests.find((request) => request.shipId === scoutId)).toMatchObject({ approvals });
    expect(core.state.events).toEqual([expect.objectContaining({ type: 'CrewStatusChanged' })]);
    await expect(registry.getShip(argo, { shipId: scoutId })).resolves.toMatchObject({ value: { crewRequest: { approvals } } });
  });

  it('an omitted approvals is unknown, never the last reported', async () => {
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', approvals }));

    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running' }));

    expect(core.state.crewRequests.find((request) => request.shipId === scoutId)).toMatchObject({ approvals: null });
  });

  it('a new settings version, releasing and a give-back clear them', async () => {
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'crewing', approvals }));
    unwrap(await registry.giveBackCrewRequest(trierarch, { shipId: scoutId, settingsVersion: 1, reason: 'failed' }));
    expect(core.state.crewRequests.find((request) => request.shipId === scoutId)).toMatchObject({ approvals: null });

    unwrap(await registry.assignCrew(argo, { shipId: scoutId, trierarchShipId: trierarch.shipId, settingsVersion: 1 }));
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', approvals }));
    unwrap(await registry.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings() }));
    expect(core.state.crewRequests.find((request) => request.shipId === scoutId)).toMatchObject({ approvals: null });

    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', approvals }));
    unwrap(await registry.removeCrewRequest(argo, { shipId: scoutId }));
    expect(core.state.crewRequests.find((request) => request.shipId === scoutId)).toMatchObject({ status: 'releasing', approvals: null });
  });

  it('stores approvals reported with releasing and reads them back', async () => {
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', approvals: { open: 1, recent: [] } }));
    unwrap(await registry.removeCrewRequest(argo, { shipId: scoutId }));

    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'releasing', approvals }));

    expect(core.state.crewRequests.find((request) => request.shipId === scoutId)).toMatchObject({ status: 'releasing', approvals });
    await expect(registry.getShip(argo, { shipId: scoutId })).resolves.toMatchObject({ value: { crewRequest: { approvals } } });
  });
});

const problems = [
  {
    kind: 'answer-not-counted' as const,
    at: '2026-10-06T17:00:40.000Z',
    firstAt: '2026-10-06T17:00:40.000Z',
    count: 1,
    action: 'Bash: git push origin main',
    trigger: { kind: 'guard-ask' as const, rule: 'ask.commands git push', set: 'no-push', commit: '8d41e07' },
    cause: 'owner' as const,
    messageId: 'msg_01m8vc45a920c40h6kd9ex6p84' as const,
  },
  {
    kind: 'asking-failed' as const,
    at: '2026-10-06T17:00:30.000Z',
    firstAt: '2026-10-06T17:00:10.000Z',
    count: 4,
    action: 'Bash: rm -rf build',
    trigger: { kind: 'harness-permission' as const },
    cause: 'The fleet did not answer whoami.',
  },
];

describe('approval problems are stored with the approvals and never acted on (#2144)', () => {
  it('clears stale approval problems on assignment even if the unassigned request holds them', async () => {
    unwrap(await registry.giveBackCrewRequest(trierarch, { shipId: scoutId, settingsVersion: 1, reason: 'failed' }));
    const request = await core.crewRequests.find(fleetId, scoutId);
    expect(request).toBeDefined();
    if (request === undefined) return;
    await core.crewRequests.save({ ...request, approvals: { open: 1, recent: [], problems } });

    unwrap(await registry.assignCrew(argo, { shipId: scoutId, trierarchShipId: trierarch.shipId, settingsVersion: 1 }));

    await expect(registry.getShip(argo, { shipId: scoutId })).resolves.toMatchObject({ value: { crewRequest: { approvals: null } } });
  });

  it('clears nonempty approval problems at the transition to releasing', async () => {
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', approvals: { open: 1, recent: [], problems } }));

    unwrap(await registry.removeCrewRequest(argo, { shipId: scoutId }));

    await expect(registry.getShip(argo, { shipId: scoutId })).resolves.toMatchObject({ value: { crewRequest: { status: 'releasing', approvals: null } } });
  });

  it('stores them, reads them back on the ship and records a change when only they change', async () => {
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', approvals: { open: 1, recent: [], problems: [] } }));
    core.state.events.length = 0;

    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', approvals: { open: 1, recent: [], problems } }));

    expect(core.state.crewRequests.find((request) => request.shipId === scoutId)).toMatchObject({ approvals: { open: 1, recent: [], problems } });
    expect(core.state.events).toEqual([expect.objectContaining({ type: 'CrewStatusChanged' })]);
    await expect(registry.getShip(argo, { shipId: scoutId })).resolves.toMatchObject({ value: { crewRequest: { approvals: { open: 1, recent: [], problems } } } });
    await expect(registry.listFleet(argo).then((page) => page.ships).then(wholeShips).then((ships) => ships.find((ship) => ship.id === scoutId)?.crewRequest?.approvals)).resolves.toEqual({ open: 1, recent: [], problems });
  });

  it('records no change when the same problems come again', async () => {
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', approvals: { open: 1, recent: [], problems } }));
    core.state.events.length = 0;

    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', approvals: { open: 1, recent: [], problems } }));

    expect(core.state.events).toEqual([]);
  });

  it('keeps an omitted list omitted and reads it back as none', async () => {
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', approvals: { open: 0, recent: [] } }));

    expect(core.state.crewRequests.find((request) => request.shipId === scoutId)?.approvals).toEqual({ open: 0, recent: [] });
    await expect(registry.getShip(argo, { shipId: scoutId })).resolves.toMatchObject({ value: { crewRequest: { approvals: { open: 0, recent: [], problems: [] } } } });
    await expect(registry.listFleet(argo).then((page) => page.ships).then(wholeShips).then((ships) => ships.find((ship) => ship.id === scoutId)?.crewRequest?.approvals)).resolves.toEqual({ open: 0, recent: [], problems: [] });
  });

  it('clears them with the approvals on a give-back and a new settings version', async () => {
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'crewing', approvals: { open: 1, recent: [], problems } }));
    unwrap(await registry.giveBackCrewRequest(trierarch, { shipId: scoutId, settingsVersion: 1, reason: 'failed' }));
    expect(core.state.crewRequests.find((request) => request.shipId === scoutId)).toMatchObject({ approvals: null });

    unwrap(await registry.assignCrew(argo, { shipId: scoutId, trierarchShipId: trierarch.shipId, settingsVersion: 1 }));
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: scoutId, status: 'running', approvals: { open: 1, recent: [], problems } }));
    unwrap(await registry.requestCrew(argo, { shipId: scoutId, settings: aCrewSettings() }));
    expect(core.state.crewRequests.find((request) => request.shipId === scoutId)).toMatchObject({ approvals: null });
  });
});

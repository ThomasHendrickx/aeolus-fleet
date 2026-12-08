import type { ShipId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { initialiseFleet, operatorCaller, registryUseCases } from '../../../test/support/core-fixtures.js';
import { shipWithScopes } from '../../../test/support/crew-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { newKey } from '../../testing/keys.js';
import { readReachScenario } from '../../../test/support/read-reach-scenario.js';
import { unwrap } from '../../testing/result.js';
import type { ShipCaller } from '../shared/caller.js';

let core: InMemoryCore;
let registry: ReturnType<typeof registryUseCases>;
let argo: ShipCaller;
let macHost1: ShipCaller;
let macStudio: ShipCaller;
let scoutId: ShipId;

beforeEach(async () => {
  core = createInMemoryCore('2026-10-07T15:00:00.000Z');
  const fleet = await initialiseFleet(core);
  argo = operatorCaller(fleet);
  registry = registryUseCases(core);
  macHost1 = await shipWithScopes({ registry, argo }, { name: 'mac-host-1', type: 'trierarch', scopes: ['crew:run'] });
  macStudio = await shipWithScopes({ registry, argo }, { name: 'mac-studio', type: 'trierarch', scopes: ['crew:run'] });
  ({ shipId: scoutId } = unwrap(await registry.commissionShip(argo, { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' })));
  unwrap(await registry.requestWorktreeClear(argo, { trierarchShipId: macHost1.shipId, shipId: scoutId, repository: 'aeolus-fleet' }));
  unwrap(await registry.requestWorktreeClear(argo, { trierarchShipId: macStudio.shipId, shipId: scoutId, repository: 'helix' }));
});

describe('reading the pending clear requests (decision 0032)', () => {
  it('answers every trierarch\'s to a ship with fleet:read, so the console shows them clearing', async () => {
    const read = await registry.readClearRequests(argo);

    expect(read.map(({ trierarchShipId, repository }) => [trierarchShipId, repository])).toEqual(
      [
        [macHost1.shipId, 'aeolus-fleet'],
        [macStudio.shipId, 'helix'],
      ].sort(([first = ''], [second = '']) => first.localeCompare(second)),
    );
    expect(read[0]).toMatchObject({ shipId: scoutId, requestedBy: argo.shipId, requestedAt: core.clock.now() });
  });

  it('answers a trierarch with crew:run only its own', async () => {
    await expect(registry.readClearRequests(macHost1)).resolves.toEqual([
      { trierarchShipId: macHost1.shipId, shipId: scoutId, repository: 'aeolus-fleet', requestedBy: argo.shipId, requestedAt: core.clock.now() },
    ]);
  });
});

describe('reading the pending clear requests within read reach (decision 0034)', () => {
  it('answers fleet:read only the requests for the ships it reads', async () => {
    const fleet = await readReachScenario();
    await fleet.readRulesApply();
    const trierarch = await shipWithScopes({ registry: fleet.registry, argo: fleet.argo }, { name: 'mac-host-1', type: 'trierarch', scopes: ['crew:run'] });
    for (const ship of [fleet.near, fleet.far]) {
      unwrap(await fleet.registry.requestWorktreeClear(fleet.argo, { trierarchShipId: trierarch.shipId, shipId: ship.shipId, repository: 'aeolus-fleet' }));
    }

    const read = await fleet.registry.readClearRequests(fleet.reader);

    expect(read.map(({ shipId }) => shipId)).toEqual([fleet.near.shipId]);
  });
});

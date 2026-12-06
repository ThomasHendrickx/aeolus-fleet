import type { ShipId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { addViewerShip, initialiseFleet, operatorCaller, registryUseCases } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { newKey } from '../../testing/keys.js';
import { unwrap } from '../../testing/result.js';
import type { ShipCaller } from '../shared/caller.js';
import { createIsDirectChild } from './is-direct-child.js';

let core: InMemoryCore;
let argo: ShipCaller;
let registry: ReturnType<typeof registryUseCases>;

beforeEach(async () => {
  core = createInMemoryCore();
  argo = operatorCaller(await initialiseFleet(core));
  registry = registryUseCases(core);
});

async function commission(name: string, kind: 'agent' | 'app' | 'person' = 'agent') {
  const { shipId } = unwrap(await registry.commissionShip(argo, { name, type: 'worker', kind, idempotencyKey: newKey() }));
  return { fleetId: argo.fleetId, shipId, kind, scopes: [] } satisfies ShipCaller;
}

async function check(caller: ShipCaller, shipId: ShipId) {
  return unwrap(await createIsDirectChild({ ships: core.ships })(caller, { shipId }));
}

describe('current direct child', () => {
  it.each(['agent', 'app'] as const)('answers only for the immediate active child of an %s owner', async (kind) => {
    const owner = await commission('owner', kind);
    const child = await commission('child');
    const grandchild = await commission('grandchild');
    const unrelated = await commission('unrelated');
    unwrap(await registry.setOwner(argo, { shipId: child.shipId, ownerShipId: owner.shipId }));
    unwrap(await registry.setOwner(argo, { shipId: grandchild.shipId, ownerShipId: child.shipId }));

    expect(await check(owner, child.shipId)).toEqual({ isDirectChild: true });
    expect(await check(owner, grandchild.shipId)).toEqual({ isDirectChild: false });
    expect(await check(owner, unrelated.shipId)).toEqual({ isDirectChild: false });
    expect(await check(owner, core.ids('ship'))).toEqual({ isDirectChild: false });
    expect(await check(owner, owner.shipId)).toEqual({ isDirectChild: false });
    expect(await check(argo, owner.shipId)).toEqual({ isDirectChild: true });
    expect(await check(argo, child.shipId)).toEqual({ isDirectChild: false });
  });

  it('reads ownership changes, retirement and replacement afresh', async () => {
    const first = await commission('first');
    const second = await commission('second');
    const child = await commission('child');
    unwrap(await registry.setOwner(argo, { shipId: child.shipId, ownerShipId: first.shipId }));
    expect(await check(first, child.shipId)).toEqual({ isDirectChild: true });

    unwrap(await registry.setOwner(argo, { shipId: child.shipId, ownerShipId: second.shipId }));

    expect(await check(first, child.shipId)).toEqual({ isDirectChild: false });
    expect(await check(second, child.shipId)).toEqual({ isDirectChild: true });
    unwrap(await registry.retireShip(argo, { shipId: child.shipId }));
    const replacement = await commission('child');
    unwrap(await registry.setOwner(argo, { shipId: replacement.shipId, ownerShipId: second.shipId }));
    expect(await check(second, child.shipId)).toEqual({ isDirectChild: false });
    expect(await check(second, replacement.shipId)).toEqual({ isDirectChild: true });
  });

  it('excludes self-owned person roots and targets outside the caller fleet', async () => {
    const person = await commission('person', 'person');
    const child = await commission('child');
    const foreign = { ...argo, fleetId: core.ids('fleet') };

    expect(await check(person, person.shipId)).toEqual({ isDirectChild: false });
    expect(await check(argo, child.shipId)).toEqual({ isDirectChild: true });
    expect(await check(foreign, child.shipId)).toEqual({ isDirectChild: false });
  });

  it('returns false for a removed ship and a viewer without children', async () => {
    const child = await commission('child');
    const viewer = addViewerShip(core, { fleetId: argo.fleetId });
    unwrap(await registry.retireShip(argo, { shipId: child.shipId }));
    const retired = core.state.ships.find((ship) => ship.id === child.shipId);
    expect(retired).toBeDefined();
    if (retired !== undefined) retired.removedAt = core.clock.now();

    expect(await check(argo, child.shipId)).toEqual({ isDirectChild: false });
    expect(await check({ ...viewer, fleetId: argo.fleetId, kind: 'viewer', scopes: ['fleet:read'] }, child.shipId)).toEqual({ isDirectChild: false });
  });
});

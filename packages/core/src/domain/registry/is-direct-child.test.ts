import type { ShipId } from '@aeolus-fleet/common';
import { describe, expect, it } from 'vitest';

import { initialiseFleet, operatorCaller, registryUseCases } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore } from '../../../test/support/in-memory.js';
import { newKey } from '../../testing/keys.js';
import { unwrap } from '../../testing/result.js';
import type { ShipCaller } from '../shared/caller.js';
import { createIsDirectChild } from './is-direct-child.js';

async function scenario(kind: 'agent' | 'app' | 'person') {
  const core = createInMemoryCore();
  const argo = operatorCaller(await initialiseFleet(core));
  const registry = registryUseCases(core);
  const { shipId: ownerId } = unwrap(await registry.commissionShip(argo, { idempotencyKey: newKey(), name: 'owner', type: 'owner', kind }));
  const owner: ShipCaller = { fleetId: argo.fleetId, shipId: ownerId, kind, scopes: [] };
  async function commission(name: string, ownerShipId: ShipId) {
    const { shipId } = unwrap(await registry.commissionShip(argo, { idempotencyKey: newKey(), name, type: 'worker' }));
    unwrap(await registry.setOwner(argo, { shipId, ownerShipId }));
    return shipId;
  }
  const child = await commission('child', ownerId);
  return { core, argo, registry, owner, child, commission, check: createIsDirectChild({ ships: core.ships }) };
}

describe('current direct ownership', () => {
  it.each(['agent', 'app', 'person'] as const)('answers yes to an uncrewed direct child of a %s', async (kind) => {
    const { owner, child, check, core } = await scenario(kind);
    const before = structuredClone(core.state);

    await expect(check(owner, { shipId: child })).resolves.toEqual({ isOk: true, value: { isDirectChild: true } });

    expect(core.state).toEqual(before);
  });

  it('answers the identical negative for every target that is not an active direct child', async () => {
    const { core, argo, registry, owner, child, commission, check } = await scenario('person');
    const grandchild = await commission('grandchild', child);
    const unrelated = await commission('unrelated', argo.shipId);
    const retired = await commission('retired', owner.shipId);
    unwrap(await registry.retireShip(argo, { shipId: retired }));
    const foreign = operatorCaller(await initialiseFleet(createInMemoryCore()));
    const unknown = core.ids('ship');

    for (const shipId of [grandchild, unrelated, retired, owner.shipId, foreign.shipId, unknown]) {
      await expect(check(owner, { shipId })).resolves.toEqual({ isOk: true, value: { isDirectChild: false } });
    }
  });

  it('reads committed reassignment and retirement on each call', async () => {
    const { argo, registry, owner, child, check } = await scenario('agent');
    expect(unwrap(await check(owner, { shipId: child }))).toEqual({ isDirectChild: true });

    unwrap(await registry.setOwner(argo, { shipId: child, ownerShipId: argo.shipId }));

    expect(unwrap(await check(owner, { shipId: child }))).toEqual({ isDirectChild: false });
    expect(unwrap(await check(argo, { shipId: child }))).toEqual({ isDirectChild: true });

    unwrap(await registry.retireShip(argo, { shipId: child }));

    expect(unwrap(await check(argo, { shipId: child }))).toEqual({ isDirectChild: false });
  });
});

import { expect, it } from 'vitest';

import { initialiseFleet, operatorCaller, registryUseCases } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore } from '../../../test/support/in-memory.js';
import { newKey } from '../../testing/keys.js';
import { unwrap } from '../../testing/result.js';
import { findResponsiblePerson } from './responsible-person.js';

it('uses the calling ship’s current person owner through intervening agent owners', async () => {
  const core = createInMemoryCore();
  const fleet = await initialiseFleet(core);
  const argo = operatorCaller(fleet);
  const registry = registryUseCases(core);
  const first = unwrap(await registry.commissionShip(argo, { idempotencyKey: newKey(), name: 'first-person', kind: 'person', type: 'person' }));
  const second = unwrap(await registry.commissionShip(argo, { idempotencyKey: newKey(), name: 'second-person', kind: 'person', type: 'person' }));
  const parent = unwrap(await registry.commissionShip(argo, { idempotencyKey: newKey(), name: 'parent', type: 'builder' }));
  const child = unwrap(await registry.commissionShip(argo, { idempotencyKey: newKey(), name: 'child', type: 'builder' }));
  const read = () => findResponsiblePerson(core.ships, { fleetId: fleet.fleetId, shipId: child.shipId });

  expect(await read()).toBeUndefined();
  unwrap(await registry.setOwner(argo, { shipId: child.shipId, ownerShipId: parent.shipId }));
  unwrap(await registry.setOwner(argo, { shipId: parent.shipId, ownerShipId: first.shipId }));
  expect(await read()).toBe(first.shipId);

  unwrap(await registry.setOwner(argo, { shipId: parent.shipId, ownerShipId: second.shipId }));
  expect(await read()).toBe(second.shipId);
});

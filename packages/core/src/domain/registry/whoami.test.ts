import type { FleetId, ShipId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { addViewerShip, initialiseFleet, operatorCaller, registryUseCases } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { unwrap } from '../../testing/result.js';
import type { ShipCaller } from '../shared/caller.js';
import { newKey } from '../../testing/keys.js';

let core: InMemoryCore;
let useCases: ReturnType<typeof registryUseCases>;
let fleetId: FleetId;
let argoId: ShipId;
let argo: ShipCaller;

beforeEach(async () => {
  core = createInMemoryCore();
  const fleet = await initialiseFleet(core);
  ({ fleetId, operatorShipId: argoId } = fleet);
  argo = operatorCaller(fleet);
  useCases = registryUseCases(core);
});

describe('who am I', () => {
  it('tells a crewed ship its id, fleet, name, type and owner (decision 0045)', async () => {
    const { shipId } = unwrap(await useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' }));
    const scout: ShipCaller = { shipId, fleetId, kind: 'agent', scopes: ['messages:send', 'messages:receive'] };

    await expect(useCases.whoami(scout)).resolves.toEqual({
      isOk: true,
      value: { shipId, fleetId, name: 'scout', type: 'reviewer', ownerShipId: argoId, ownerName: 'argo', ownerRoot: 'argo', ownerKind: 'argo' },
    });
  });

  it('tells argo who it is', async () => {
    await expect(useCases.whoami(argo)).resolves.toEqual({
      isOk: true,
      value: { shipId: argoId, fleetId, name: 'argo', type: 'operator', ownerShipId: null, ownerName: null, ownerRoot: 'argo', ownerKind: null },
    });
  });

  it('tells a person ship that it owns itself and roots its own chain', async () => {
    const { shipId } = unwrap(await useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'thomas', type: 'person', kind: 'person' }));
    const person: ShipCaller = { shipId, fleetId, kind: 'person', scopes: [] };

    await expect(useCases.whoami(person)).resolves.toEqual({
      isOk: true,
      value: { shipId, fleetId, name: 'thomas', type: 'person', ownerShipId: shipId, ownerName: 'thomas', ownerRoot: 'person', ownerKind: 'person' },
    });
  });

  it('tells the viewer it has no direct owner or owner root', async () => {
    const { shipId } = addViewerShip(core, { fleetId });
    const viewer: ShipCaller = { shipId, fleetId, kind: 'viewer', scopes: ['fleet:read'] };

    await expect(useCases.whoami(viewer)).resolves.toEqual({
      isOk: true,
      value: { shipId, fleetId, name: 'viewer', type: 'viewer', ownerShipId: null, ownerName: null, ownerRoot: null, ownerKind: null },
    });
  });

  it('reads the new direct owner after a ship changes owner from argo to a person', async () => {
    const { shipId } = unwrap(await useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' }));
    const { shipId: personId } = unwrap(await useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'thomas', type: 'person', kind: 'person' }));
    const scout: ShipCaller = { shipId, fleetId, kind: 'agent', scopes: [] };
    const before = unwrap(await useCases.whoami(scout));

    unwrap(await useCases.setOwner(argo, { shipId, ownerShipId: personId }));

    expect(before).toMatchObject({ ownerRoot: 'argo', ownerKind: 'argo' });
    await expect(useCases.whoami(scout)).resolves.toEqual({
      isOk: true,
      value: { shipId, fleetId, name: 'scout', type: 'reviewer', ownerShipId: personId, ownerName: 'thomas', ownerRoot: 'person', ownerKind: 'person' },
    });
  });

  it.each(['agent', 'app'] as const)('reads both root changes through a direct %s owner', async (kind) => {
    const { shipId: personId } = unwrap(await useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'thomas', type: 'person', kind: 'person' }));
    const { shipId: ownerId } = unwrap(await useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'lookout', type: 'reviewer', kind }));
    const { shipId } = unwrap(await useCases.commissionShip(argo, { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' }));
    unwrap(await useCases.setOwner(argo, { shipId, ownerShipId: ownerId }));
    const scout: ShipCaller = { shipId, fleetId, kind: 'agent', scopes: [] };
    const before = unwrap(await useCases.whoami(scout));

    unwrap(await useCases.setOwner(argo, { shipId: ownerId, ownerShipId: personId }));
    const underPerson = unwrap(await useCases.whoami(scout));
    unwrap(await useCases.setOwner(argo, { shipId: ownerId, ownerShipId: argoId }));
    const underArgo = unwrap(await useCases.whoami(scout));

    const identity = { shipId, fleetId, name: 'scout', type: 'reviewer', ownerShipId: ownerId, ownerName: 'lookout', ownerKind: kind };
    expect(before).toEqual({ ...identity, ownerRoot: 'argo' });
    expect(underPerson).toEqual({ ...identity, ownerRoot: 'person' });
    expect(underArgo).toEqual({ ...identity, ownerRoot: 'argo' });
  });

  it("refuses a ship the caller's fleet does not have", async () => {
    const stranger: ShipCaller = { ...argo, fleetId: core.ids('fleet') };

    await expect(useCases.whoami(stranger)).resolves.toMatchObject({ isOk: false, error: { kind: 'SHIP_NOT_FOUND' } });
  });
});

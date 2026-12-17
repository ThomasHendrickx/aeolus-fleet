import { expect, it } from 'vitest';

import { crewAboard, initialiseFleet, operatorCaller, registryUseCases } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore } from '../../../test/support/in-memory.js';
import { newKey } from '../../testing/keys.js';
import { unwrap } from '../../testing/result.js';
import { createChangeOutsideCallDelegation } from './change-outside-call-delegation.js';

it('lets the calling ship’s responsible person grant and revoke an agent’s authority for the registered call', async () => {
  const core = createInMemoryCore();
  const fleet = await initialiseFleet(core);
  const argo = operatorCaller(fleet);
  const registry = registryUseCases(core);
  const owner = unwrap(await registry.commissionShip(argo, {
    idempotencyKey: newKey(), name: 'responsible-person', kind: 'person', type: 'person',
  }));
  const nextOwner = unwrap(await registry.commissionShip(argo, {
    idempotencyKey: newKey(), name: 'next-responsible-person', kind: 'person', type: 'person',
  }));
  const agent = unwrap(await registry.commissionShip(argo, {
    idempotencyKey: newKey(), name: 'calling-agent', type: 'builder',
  }));
  unwrap(await registry.setOwner(argo, { shipId: agent.shipId, ownerShipId: owner.shipId }));
  const person = { ...crewAboard(core, { fleetId: fleet.fleetId, shipId: owner.shipId }), kind: 'person' as const };
  const call = {
    fleetId: fleet.fleetId, proxyShipId: core.ids('ship'), callingShipId: agent.shipId,
    callId: '4a76a47f-cc4f-4dcf-abe9-189c3fc11dbe', deliveryId: core.ids('delivery'),
  };
  const delegation = { callId: call.callId, proxyShipId: call.proxyShipId, agentShipId: agent.shipId };
  const grants = new Map<string, typeof owner.shipId>();
  const change = createChangeOutsideCallDelegation({
    clock: core.clock,
    ids: core.ids,
    uow: {
      run: (work) => core.uow.run((tx) => work({
        ...tx,
        outsideCalls: { find: () => Promise.resolve(call) },
        outsideCallDelegations: {
          findGrantor: (fleetId, key) => Promise.resolve(grants.get(JSON.stringify({ fleetId, ...key }))),
          grant: (fleetId, { grantorShipId, ...key }) => {
            grants.set(JSON.stringify({ fleetId, ...key }), grantorShipId);
            return Promise.resolve();
          },
          revoke: (fleetId, key) => {
            grants.delete(JSON.stringify({ fleetId, ...key }));
            return Promise.resolve();
          },
        },
      })),
    },
  });

  expect(await change({ ...argo, leaseId: core.ids('lease') }, { ...delegation, isGranted: true })).toMatchObject({ isOk: false, error: { kind: 'FORBIDDEN' } });
  unwrap(await change(person, { ...delegation, isGranted: true }));
  expect([...grants.values()]).toEqual([owner.shipId]);
  unwrap(await change(person, { ...delegation, isGranted: false }));

  expect(grants.size).toBe(0);

  unwrap(await registry.setOwner(argo, { shipId: agent.shipId, ownerShipId: nextOwner.shipId }));
  expect(await change(person, { ...delegation, isGranted: true })).toMatchObject({ isOk: false, error: { kind: 'FORBIDDEN' } });
  expect(grants.size).toBe(0);
});

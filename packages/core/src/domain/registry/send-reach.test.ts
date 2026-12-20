import { expect, it } from 'vitest';

import { applyNetworkRules, crewAboard, everyShipMay, initialiseFleet, operatorCaller, registryUseCases } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore } from '../../../test/support/in-memory.js';
import { newKey } from '../../testing/keys.js';
import { unwrap } from '../../testing/result.js';
import { createSendReach } from './send-reach.js';

it('checks current subscriber-to-party reach without a subscriber lease', async () => {
  const core = createInMemoryCore();
  const fleet = await initialiseFleet(core);
  const registry = registryUseCases(core);
  const argo = operatorCaller(fleet);
  const gateway = unwrap(await registry.commissionShip(argo, { name: 'gateway', type: 'gateway', kind: 'app', scopes: ['fleet:read', 'fleet:on-behalf'], idempotencyKey: newKey() }));
  const subscriber = unwrap(await registry.commissionShip(argo, { name: 'subscriber', type: 'agent', idempotencyKey: newKey() }));
  const party = unwrap(await registry.commissionShip(argo, { name: 'calendar', type: 'calendar', kind: 'app', idempotencyKey: newKey() }));
  const caller = { ...crewAboard(core, { fleetId: fleet.fleetId, shipId: gateway.shipId }), kind: 'app' as const, scopes: ['fleet:read', 'fleet:on-behalf'] as const };
  const sendReach = createSendReach({ uow: core.uow });
  const input = { senderShipId: subscriber.shipId, recipientShipId: party.shipId };

  const before = unwrap(await sendReach(caller, input));
  await applyNetworkRules(registry, { by: argo, rules: [everyShipMay('read'), everyShipMay('manage')] });
  const after = unwrap(await sendReach(caller, input));

  expect(before).toEqual({ isReachable: true });
  expect(after).toEqual({ isReachable: false });
});

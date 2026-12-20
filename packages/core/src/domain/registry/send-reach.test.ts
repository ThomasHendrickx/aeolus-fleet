import { expect, it } from 'vitest';

import { applyNetworkRules, crewAboard, everyShipMay, initialiseFleet, operatorCaller, registryUseCases } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore } from '../../../test/support/in-memory.js';
import { newKey } from '../../testing/keys.js';
import { unwrap } from '../../testing/result.js';
import { createSendReach } from './send-reach.js';

async function aSubscription() {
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

  return { core, registry, argo, caller, sendReach, input };
}

it('checks current subscriber-to-party reach without a subscriber lease', async () => {
  const { registry, argo, caller, sendReach, input } = await aSubscription();
  const before = unwrap(await sendReach(caller, input));
  await applyNetworkRules(registry, { by: argo, rules: [everyShipMay('read'), everyShipMay('manage')] });
  const after = unwrap(await sendReach(caller, input));

  expect(before).toEqual({ isReachable: true });
  expect(after).toEqual({ isReachable: false });
});

it.each([
  ['retired subscriber', 'senderShipId', { retiredAt: new Date() }],
  ['removed subscriber', 'senderShipId', { removedAt: new Date() }],
  ['retired party ship', 'recipientShipId', { retiredAt: new Date() }],
  ['subscriber without messages:send', 'senderShipId', { scopes: [] }],
] as const)('reports no send reach for a %s', async (_scenario, subject, state) => {
  const { core, caller, input, sendReach } = await aSubscription();
  const ship = core.state.ships.find(({ id }) => id === input[subject]);
  if (ship === undefined) throw new Error('Expected the commissioned ship');
  Object.assign(ship, state);

  expect(unwrap(await sendReach(caller, input))).toEqual({ isReachable: false });
});

it('reports no send reach for a subscriber ship id from another fleet', async () => {
  const { core, caller, input, sendReach } = await aSubscription();
  const subscriber = core.state.ships.find(({ id }) => id === input.senderShipId);
  if (subscriber === undefined) throw new Error('Expected the commissioned subscriber');
  const foreign = { ...subscriber, id: core.ids('ship'), fleetId: core.ids('fleet') };
  core.state.ships.push(foreign);

  expect(unwrap(await sendReach(caller, { ...input, senderShipId: foreign.id }))).toEqual({ isReachable: false });
});

it.each([
  ['an agent', 'agent', ['fleet:read', 'fleet:on-behalf']],
  ['an app without fleet:read', 'app', ['fleet:on-behalf']],
  ['an app without fleet:on-behalf', 'app', ['fleet:read']],
] as const)('refuses %s with SCOPE_NOT_HELD', async (_scenario, kind, scopes) => {
  const { caller, input, sendReach } = await aSubscription();

  expect(await sendReach({ ...caller, kind, scopes }, input)).toMatchObject({
    isOk: false,
    error: { kind: 'SCOPE_NOT_HELD' },
  });
});

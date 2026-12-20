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
  { scenario: 'retired subscriber', subject: 'senderShipId', state: { retiredAt: new Date(0) } },
  { scenario: 'removed subscriber', subject: 'senderShipId', state: { removedAt: new Date(0) } },
  { scenario: 'retired party ship', subject: 'recipientShipId', state: { retiredAt: new Date(0) } },
  { scenario: 'subscriber without messages:send', subject: 'senderShipId', state: { scopes: [] } },
] as const)('reports no send reach for a $scenario', async ({ subject, state }) => {
  const { core, caller, input, sendReach } = await aSubscription();
  const ships = core.state.ships.filter(({ id }) => id === input[subject]);
  expect(ships).toHaveLength(1);
  ships.forEach((ship) => Object.assign(ship, state));

  expect(unwrap(await sendReach(caller, input))).toEqual({ isReachable: false });
});

it('reports no send reach for a subscriber ship id from another fleet', async () => {
  const { core, caller, input, sendReach } = await aSubscription();
  const senderShipId = core.ids('ship');
  const fleetId = core.ids('fleet');
  const foreign = core.state.ships.filter(({ id }) => id === input.senderShipId).map((ship) => ({ ...ship, id: senderShipId, fleetId }));
  expect(foreign).toHaveLength(1);
  core.state.ships.push(...foreign);

  expect(unwrap(await sendReach(caller, { ...input, senderShipId }))).toEqual({ isReachable: false });
});

it.each([
  { scenario: 'an agent', kind: 'agent', scopes: ['fleet:read', 'fleet:on-behalf'] },
  { scenario: 'an app without fleet:read', kind: 'app', scopes: ['fleet:on-behalf'] },
  { scenario: 'an app without fleet:on-behalf', kind: 'app', scopes: ['fleet:read'] },
] as const)('refuses $scenario with SCOPE_NOT_HELD', async ({ kind, scopes }) => {
  const { caller, input, sendReach } = await aSubscription();

  expect(await sendReach({ ...caller, kind, scopes }, input)).toMatchObject({
    isOk: false,
    error: { kind: 'SCOPE_NOT_HELD' },
  });
});

it('reports operator send reach even when network rules grant no send reach', async () => {
  const { registry, argo, caller, sendReach, input } = await aSubscription();
  await applyNetworkRules(registry, { by: argo, rules: [everyShipMay('read'), everyShipMay('manage')] });

  const result = await sendReach(caller, { ...input, senderShipId: argo.shipId });

  expect(unwrap(result)).toEqual({ isReachable: true });
});

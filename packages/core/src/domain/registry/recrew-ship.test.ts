import { accountIdSchema, type FleetId, type ShipId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  applyNetworkRules,
  crewAboard,
  crewOfToken,
  deliveryIdOf,
  everyShipMay,
  initialiseFleet,
  messagingUseCases,
  operatorCaller,
  registryUseCases,
  secretOf,
} from '../../../test/support/core-fixtures.js';
import { aCrewSettings, shipWithScopes } from '../../../test/support/crew-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { unwrap } from '../../testing/result.js';
import type { AccountCaller, ShipCaller, Crew } from '../shared/caller.js';
import { newKey } from '../../testing/keys.js';

let core: InMemoryCore;
let registry: ReturnType<typeof registryUseCases>;
let messaging: ReturnType<typeof messagingUseCases>;
let fleetId: FleetId;
let argo: ShipCaller;
let scoutId: ShipId;
let firstSecret: string;
let scout: Crew;

beforeEach(async () => {
  core = createInMemoryCore('2026-10-01T14:00:00.000Z');
  const fleet = await initialiseFleet(core);
  fleetId = fleet.fleetId;
  argo = operatorCaller(fleet);
  registry = registryUseCases(core);
  messaging = messagingUseCases(core);
  const commissioned = unwrap(await registry.commissionShip(argo, { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' }));
  scoutId = commissioned.shipId;
  firstSecret = secretOf(commissioned.secret);
  scout = crewAboard(core, { fleetId, shipId: scoutId });
  core.clock.advance(60_000);
});

describe('re-crewing a ship', () => {
  it('releases the crewed ship and issues a new secret, all at once', async () => {
    const { messageId } = unwrap(
      await messaging.sendMessage(argo, { selector: { kind: 'ship', shipId: scoutId }, payload: 'Review', idempotencyKey: 'k1' }),
    );
    unwrap(await messaging.receiveDeliveries(scout, {}));

    const issued = unwrap(await registry.recrewShip(argo, { shipId: scoutId }));

    expect(issued.shipId).toBe(scoutId);
    expect(issued.secret).toMatch(/^aeolus_sk_v1_./);
    await expect(messaging.receiveDeliveries(scout, {})).resolves.toMatchObject({ isOk: false, error: { kind: 'LEASE_ENDED' } });
    expect(core.state.deliveries.find((held) => held.id === deliveryIdOf(core, messageId))).toMatchObject({ state: 'pending' });
    expect(core.state.events.map((event) => event.type).slice(-4)).toEqual([
      'CredentialRevoked',
      'LeaseRevoked',
      'DeliveryReturned',
      'StartingPromptIssued',
    ]);
  });

  it('lets the new secret claim the ship, and never the old one', async () => {
    const issued = unwrap(await registry.recrewShip(argo, { shipId: scoutId }));

    await expect(registry.claimShip({ shipId: scoutId, secret: firstSecret, location: { kind: 'CLOUD' }, harness: 'claude-code' })).resolves.toMatchObject({
      isOk: false,
    });
    await expect(
      registry.claimShip({ shipId: scoutId, secret: secretOf(issued.secret), location: { kind: 'CLOUD' }, harness: 'claude-code' }),
    ).resolves.toMatchObject({ isOk: true });
  });

  it('refuses a ship awaiting crew: it gets a new starting prompt instead', async () => {
    unwrap(await registry.releaseShip(argo, { shipId: scoutId }));

    await expect(registry.recrewShip(argo, { shipId: scoutId })).resolves.toMatchObject({
      isOk: false,
      error: { kind: 'SHIP_NOT_CREWED' },
    });
  });

  it('refuses argo, which is permanent', async () => {
    await expect(registry.recrewShip(argo, { shipId: argo.shipId })).resolves.toMatchObject({
      isOk: false,
      error: { kind: 'OPERATOR_SHIP_IS_PERMANENT' },
    });
  });
});

describe('the trierarch a crew request is assigned to re-crews its ship (decision 0029)', () => {
  let plugin: ShipCaller;
  let trierarch: ShipCaller;
  let otherTrierarch: ShipCaller;
  let keeperId: ShipId;
  let keeper: Crew;
  let keeperSecret: string;

  /** A session registering the keeper with the secret: its crew. */
  async function registered(secret: string): Promise<Crew> {
    const { crewToken } = unwrap(await registry.claimShip({ shipId: keeperId, secret, location: { kind: 'CLOUD' }, harness: 'claude-code' }));
    return crewOfToken(core, crewToken);
  }

  beforeEach(async () => {
    plugin = await shipWithScopes({ registry, argo }, { name: 'trierarch-plugin', type: 'plugin', scopes: ['crew:assign'] });
    trierarch = await shipWithScopes({ registry, argo }, { name: 'mac-host-1', type: 'trierarch', scopes: ['crew:run'] });
    otherTrierarch = await shipWithScopes({ registry, argo }, { name: 'mac-host-2', type: 'trierarch', scopes: ['crew:run'] });
    ({ shipId: keeperId } = unwrap(await registry.commissionShip(argo, { idempotencyKey: newKey(), name: 'keeper', type: 'writer' })));
    unwrap(await registry.requestCrew(argo, { shipId: keeperId, settings: aCrewSettings() }));
    unwrap(await registry.assignCrew(plugin, { shipId: keeperId, trierarchShipId: trierarch.shipId, settingsVersion: 1 }));
    keeperSecret = secretOf(unwrap(await registry.getStartingPrompt(trierarch, { shipId: keeperId })).secret);
    keeper = await registered(keeperSecret);
    unwrap(await registry.reportCrewStatus(trierarch, { shipId: keeperId, status: 'running' }));
    // No rule lets a trierarch manage a ship: the assignment alone reaches it.
    await applyNetworkRules(registry, { by: argo, rules: [everyShipMay('send')] });
  });

  it('keeps the crew request assigned to it, ends the lost crew, returns what it held in flight to pending, and the new secret registers', async () => {
    // Given a message in flight with the crew that is lost.
    const { messageId } = unwrap(
      await messaging.sendMessage(argo, { selector: { kind: 'ship', shipId: keeperId }, payload: 'Write', idempotencyKey: 'k1' }),
    );
    unwrap(await messaging.receiveDeliveries(keeper, {}));
    const requestBefore = structuredClone(core.state.crewRequests.find((request) => request.shipId === keeperId));

    // When its trierarch re-crews the ship.
    const issued = unwrap(await registry.recrewShip(trierarch, { shipId: keeperId }));

    // Then the request stands as it was, assigned to that trierarch.
    expect(requestBefore).toMatchObject({ assignedTo: trierarch.shipId, status: 'running', settingsVersion: 1 });
    expect(core.state.crewRequests.find((request) => request.shipId === keeperId)).toEqual(requestBefore);
    // And the lost crew's lease, crew token and secret are ended, its message pending again.
    expect(core.state.leases.find((lease) => lease.id === keeper.leaseId)?.endedAt).toEqual(core.clock.now());
    await expect(messaging.receiveDeliveries(keeper, {})).resolves.toMatchObject({ isOk: false, error: { kind: 'LEASE_ENDED' } });
    await expect(
      registry.claimShip({ shipId: keeperId, secret: keeperSecret, location: { kind: 'CLOUD' }, harness: 'claude-code' }),
    ).resolves.toMatchObject({ isOk: false, error: { kind: 'WRONG_SHIP_ID_OR_SECRET' } });
    const deliveryId = deliveryIdOf(core, messageId);
    expect(core.state.deliveries.find((held) => held.id === deliveryId)).toMatchObject({ state: 'pending' });
    // And the new secret registers a crew that gets the message.
    const next = await registered(secretOf(issued.secret));
    expect(unwrap(await messaging.receiveDeliveries(next, {})).deliveries).toMatchObject([{ deliveryId, attempts: 2 }]);
  });

  it('re-crews a running ship whose request was written again with another ref: the request stands as written again, the crew before ends and the new secret registers', async () => {
    // Given the running ship's request written again with another ref.
    const withAnotherRef = aCrewSettings({ workspace: { kind: 'repositories', main: { repository: 'notes', ref: 'next' }, subRepositories: [] } });
    unwrap(await registry.requestCrew(argo, { shipId: keeperId, settings: withAnotherRef }));

    // When its trierarch re-crews the ship.
    const issued = unwrap(await registry.recrewShip(trierarch, { shipId: keeperId }));

    // Then the request stands as written again, assigned to that trierarch.
    expect(core.state.crewRequests.find((request) => request.shipId === keeperId)).toMatchObject({
      settings: withAnotherRef,
      settingsVersion: 2,
      assignedTo: trierarch.shipId,
      status: 'running',
    });
    // And the crew before is ended, and the new secret registers the next.
    expect(core.state.leases.find((lease) => lease.id === keeper.leaseId)?.endedAt).toEqual(core.clock.now());
    await expect(registered(secretOf(issued.secret))).resolves.toMatchObject({ shipId: keeperId });
  });

  it('is refused to a trierarch the crew request is not assigned to, and nothing changes', async () => {
    const before = structuredClone(core.state);

    await expect(registry.recrewShip(otherTrierarch, { shipId: keeperId })).resolves.toMatchObject({
      isOk: false,
      error: { kind: 'CREW_REQUEST_NOT_ASSIGNED_TO_CALLER' },
    });
    expect(core.state).toEqual(before);
  });

  it('is refused for a crewed ship without a crew request, and nothing changes', async () => {
    const before = structuredClone(core.state);

    await expect(registry.recrewShip(trierarch, { shipId: scoutId })).resolves.toMatchObject({
      isOk: false,
      error: { kind: 'CREW_REQUEST_NOT_ASSIGNED_TO_CALLER' },
    });
    expect(core.state).toEqual(before);
  });

  it('is refused to a ship without crew:run that the crew request is assigned to, when no rule lets it manage the ship, and only the refusal is recorded', async () => {
    // Given a crewed ship whose crew request is assigned to a ship that holds fleet:manage and not crew:run.
    const manager = await shipWithScopes({ registry, argo }, { name: 'manager-1', type: 'manager', scopes: ['fleet:manage'] });
    const { shipId: ledgerId } = unwrap(await registry.commissionShip(argo, { idempotencyKey: newKey(), name: 'ledger', type: 'writer' }));
    unwrap(await registry.requestCrew(argo, { shipId: ledgerId, settings: aCrewSettings() }));
    unwrap(await registry.assignCrew(plugin, { shipId: ledgerId, trierarchShipId: manager.shipId, settingsVersion: 1 }));
    crewAboard(core, { fleetId, shipId: ledgerId });
    const before = structuredClone(core.state);

    // When it re-crews the ship, which no rule lets it manage.
    const answer = await registry.recrewShip(manager, { shipId: ledgerId });

    // Then its manage reach refuses it: the assignment reaches the ship only with crew:run.
    expect(answer).toMatchObject({ isOk: false, error: { kind: 'NOT_REACHABLE' } });
    expect(core.state.reachRefusals).toHaveLength(before.reachRefusals.length + 1);
    expect({ ...core.state, reachRefusals: before.reachRefusals }).toEqual(before);
  });
});

describe("an account's own person ship (decision 0052)", () => {
  const MATHILDE = accountIdSchema.parse('acc-mathilde');

  /** A person ship crewed by a session, as the gateway crews it. */
  async function aCrewedPersonShip(name: string): Promise<{ shipId: ShipId; crew: Crew }> {
    const { shipId } = unwrap(await registry.commissionShip(argo, { idempotencyKey: newKey(), name, type: 'person', kind: 'person' }));
    return { shipId, crew: crewAboard(core, { fleetId, shipId }) };
  }

  /** Mathilde with crew:run and no rule that lets her manage a ship. */
  function mathildeWith(personShipId: ShipId): AccountCaller {
    return { kind: 'account', accountId: MATHILDE, fleetId, scopes: ['crew:run'], groupValues: [], personShipId, throughShipId: null };
  }

  it('re-crews it with no manage reach over it: its crew ends and the new secret registers', async () => {
    const own = await aCrewedPersonShip('person-mathilde');

    const issued = unwrap(await registry.recrewShip(mathildeWith(own.shipId), { shipId: own.shipId }));

    expect(issued.shipId).toBe(own.shipId);
    expect(core.state.leases.find((lease) => lease.id === own.crew.leaseId)?.endedAt).toEqual(core.clock.now());
    await expect(
      registry.claimShip({ shipId: own.shipId, secret: secretOf(issued.secret), location: { kind: 'CLOUD' }, harness: 'claude-code' }),
    ).resolves.toMatchObject({ isOk: true });
  });

  it('is refused for a person ship not its own, and nothing changes', async () => {
    const own = await aCrewedPersonShip('person-mathilde');
    const other = await aCrewedPersonShip('person-burak');
    const before = structuredClone(core.state);

    await expect(registry.recrewShip(mathildeWith(own.shipId), { shipId: other.shipId })).resolves.toMatchObject({
      isOk: false,
      error: { kind: 'CREW_REQUEST_NOT_ASSIGNED_TO_CALLER' },
    });
    expect(core.state).toEqual(before);
  });
});

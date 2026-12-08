import { beforeEach, describe, expect, it } from 'vitest';

import type { MessageId } from '@aeolus-fleet/common';

import { crewAboard, crewOfToken, deliveryIdOf } from '../../../test/support/core-fixtures.js';
import { aCrewSettings, shipWithScopes } from '../../../test/support/crew-fixtures.js';
import { historyScenario, type HistoryScenario } from '../../../test/support/history-scenario.js';
import { valueIdOf } from '../../../test/support/label-fixtures.js';
import { newKey } from '../../testing/keys.js';
import { refusalOf, unwrap } from '../../testing/result.js';
import type { ShipCaller, Crew } from './caller.js';
import { readReachScenario, type ReadReachScenario } from '../../../test/support/read-reach-scenario.js';

let scene: HistoryScenario;

beforeEach(async () => {
  scene = await historyScenario();
});

describe('reading one message', () => {
  it('gives the envelope, the whole payload and the delivery with its history, newest first', async () => {
    const payload = '{"pr":48}';
    const messageId = await scene.send(scene.planner, { to: { kind: 'ship', shipId: scene.scout.shipId }, payload });
    const sentAt = scene.core.clock.now();
    await scene.receive(scene.scout);
    await scene.ack(scene.scout, messageId);

    const message = unwrap(await scene.history.readMessage(scene.argo, { messageId }));

    expect(message).toMatchObject({
      id: messageId,
      sender: { name: 'planner' },
      recipient: { kind: 'ship', ship: { name: 'scout' } },
      sentAt,
      contentType: 'text/plain',
      model: 'claude-opus-5-5',
      payload,
      delivery: { state: 'acknowledged', attempts: 1, claimedBy: { name: 'scout' } },
    });
    expect(message.delivery.history).toMatchObject([
      { type: 'DeliveryAcknowledged', ship: { name: 'scout' }, location: null, harness: null },
      { type: 'DeliveryHanded', ship: { name: 'scout' }, location: { kind: 'DEVICE', description: null }, harness: 'claude-code', attempts: 1 },
      { type: 'MessageAccepted', ship: null, location: null, harness: null, attempts: null },
    ]);
  });

  it("keeps a type delivery's claims and its return to the queue when the claiming ship was released", async () => {
    const messageId = await scene.send(scene.planner, { to: { kind: 'type', type: 'reviewer' } });
    await scene.receive(scene.scout);
    unwrap(await scene.registry.releaseShip(scene.argo, { shipId: scene.scout.shipId }));
    await scene.receive(scene.lookout);

    const message = unwrap(await scene.history.readMessage(scene.argo, { messageId }));

    expect(message.delivery.history.map((entry) => [entry.type, entry.ship?.name ?? null, entry.attempts])).toEqual([
      ['DeliveryHanded', 'lookout', 2],
      ['DeliveryReturned', 'scout', 1],
      ['DeliveryHanded', 'scout', 1],
      ['MessageAccepted', null, null],
    ]);
  });

  it('knows no message of another fleet', async () => {
    const messageId = await scene.send(scene.planner, { to: { kind: 'ship', shipId: scene.scout.shipId } });
    const elsewhere = { ...scene.argo, fleetId: scene.core.ids('fleet') };

    await expect(scene.history.readMessage(elsewhere, { messageId })).resolves.toMatchObject({
      isOk: false,
      error: { kind: 'MESSAGE_NOT_FOUND' },
    });
  });

  it('counts its one delivery for a message to one ship', async () => {
    const messageId = await scene.send(scene.planner, { to: { kind: 'ship', shipId: scene.scout.shipId } });

    expect(unwrap(await scene.history.readMessage(scene.argo, { messageId })).deliveryCount).toBe(1);
  });

  it('names the selection of a send to a label by the key and value texts of each value (decision 0065)', async () => {
    unwrap(await scene.registry.defineLabel(scene.argo, { key: 'team', values: ['a'] }));
    unwrap(await scene.registry.defineLabel(scene.argo, { key: 'site', values: ['north'] }));
    const teamA = valueIdOf(scene.core, { key: 'team', value: 'a' });
    const siteNorth = valueIdOf(scene.core, { key: 'site', value: 'north' });
    for (const valueId of [teamA, siteNorth]) {
      unwrap(await scene.registry.assignLabel(scene.argo, { shipId: scene.scout.shipId, valueId }));
    }
    const messageId = await scene.send(scene.argo, { to: { kind: 'label', valueIds: [teamA, siteNorth] } });

    expect(unwrap(await scene.history.readMessage(scene.argo, { messageId })).recipient).toEqual({
      kind: 'label',
      values: [
        { valueId: teamA, key: 'team', value: 'a' },
        { valueId: siteNorth, key: 'site', value: 'north' },
      ],
    });
  });

  it('names a value its label no longer has by its id alone', async () => {
    const { labelId } = unwrap(await scene.registry.defineLabel(scene.argo, { key: 'team', values: ['a', 'b'] }));
    const teamA = valueIdOf(scene.core, { key: 'team', value: 'a' });
    unwrap(await scene.registry.assignLabel(scene.argo, { shipId: scene.scout.shipId, valueId: teamA }));
    const messageId = await scene.send(scene.argo, { to: { kind: 'label', valueIds: [teamA] } });
    unwrap(await scene.registry.unassignLabel(scene.argo, { shipId: scene.scout.shipId, valueId: teamA }));
    unwrap(await scene.registry.changeLabelValues(scene.argo, { labelId, values: ['b'] }));

    expect(unwrap(await scene.history.readMessage(scene.argo, { messageId })).recipient).toEqual({ kind: 'label', values: [{ valueId: teamA, key: null, value: null }] });
  });

  it('counts every delivery of a send to a label, one per ship (decision 0065)', async () => {
    unwrap(await scene.registry.defineLabel(scene.argo, { key: 'team', values: ['a'] }));
    const teamA = valueIdOf(scene.core, { key: 'team', value: 'a' });
    for (const crew of [scene.scout, scene.lookout, scene.planner]) {
      unwrap(await scene.registry.assignLabel(scene.argo, { shipId: crew.shipId, valueId: teamA }));
    }
    const messageId = await scene.send(scene.argo, { to: { kind: 'label', valueIds: [teamA] } });

    expect(unwrap(await scene.history.readMessage(scene.argo, { messageId })).deliveryCount).toBe(3);
  });
});

describe("reading a message's way through", () => {
  const TEN_MINUTES = 10 * 60_000;

  const read = async (messageId: MessageId) => unwrap(await scene.history.readMessage(scene.argo, { messageId }));
  const deliveryOf = (messageId: MessageId) => deliveryIdOf(scene.core, messageId);
  const pushReceive = async (crew: Crew) => {
    scene.core.clock.advance(1_000);
    unwrap(await scene.messaging.pushReceiveDeliveries(crew, {}));
  };
  const handOver = async (crew: Crew, handing: { messageId: MessageId; handOverNumber: number; isOnceMore?: boolean }) => {
    scene.core.clock.advance(1_000);
    const { messageId, handOverNumber, isOnceMore = false } = handing;
    unwrap(await scene.messaging.handOverDelivery(crew, { deliveryId: deliveryOf(messageId), handOverNumber, isOnceMore }));
  };
  const toScout = () => scene.send(scene.planner, { to: { kind: 'ship', shipId: scene.scout.shipId } });

  /** The trierarch on mac-host-1, and builder crewed by it from the starting prompt it got. */
  async function crewedByTrierarch(): Promise<{ trierarch: ShipCaller; builder: Crew }> {
    const { registry, argo, core } = scene;
    const plugin = await shipWithScopes({ registry, argo }, { name: 'trierarch-plugin', type: 'plugin', scopes: ['crew:assign'] });
    const trierarch = await shipWithScopes({ registry, argo }, { name: 'mac-host-1', type: 'trierarch', scopes: ['crew:run'] });
    const { shipId } = unwrap(await registry.commissionShip(argo, { idempotencyKey: newKey(), name: 'builder', type: 'builder' }));
    unwrap(await registry.requestCrew(argo, { shipId, settings: aCrewSettings({ harness: 'claude-code' }) }));
    unwrap(await registry.assignCrew(plugin, { shipId, trierarchShipId: trierarch.shipId, settingsVersion: 1 }));
    const { secret } = unwrap(await registry.getStartingPrompt(trierarch, { shipId }));
    core.clock.advance(1_000);
    const { crewToken } = unwrap(await registry.claimShip({ shipId, secret, location: { kind: 'DEVICE' }, harness: 'claude-code' }));
    const builder = await crewOfToken(core, crewToken);
    return { trierarch, builder };
  }

  it('names the plugin watcher that received it and handed it over on a session crewed by hand, each step with its number', async () => {
    const messageId = await toScout();
    await pushReceive(scene.scout);
    await pushReceive(scene.scout);
    await handOver(scene.scout, { messageId, handOverNumber: 1 });
    await scene.ack(scene.scout, messageId);
    unwrap(await scene.messaging.reportHandled(scene.scout, { deliveryId: deliveryOf(messageId) }));

    const { delivery } = await read(messageId);

    expect(delivery.history.map((step) => [step.type, step.by?.kind ?? null, step.handOverNumber, step.isAgain])).toEqual([
      ['DeliveryHandled', null, null, false],
      ['DeliveryAcknowledged', null, null, false],
      ['DeliveryHanded', 'pluginWatcher', 1, false],
      ['DeliveryReceived', 'pluginWatcher', null, false],
      ['MessageAccepted', null, null, false],
    ]);
    expect(delivery.way).toMatchObject({ holder: null, isPulled: false, lease: { by: { kind: 'pluginWatcher' }, isEnded: false } });
  });

  it('names the channel each hand-over went through, and the gateway its lease stated as its waker', async () => {
    const messageId = await toScout();
    scene.core.clock.advance(1_000);
    unwrap(await scene.messaging.pushReceiveDeliveries(scene.scout, { waker: 'gateway' }));
    scene.core.clock.advance(1_000);
    unwrap(await scene.messaging.handOverDelivery(scene.scout, { deliveryId: deliveryOf(messageId), handOverNumber: 1, channel: 'tools/call' }));

    const { delivery } = await read(messageId);

    expect(delivery.history.map((step) => [step.type, step.by?.kind ?? null, step.channel])).toEqual([
      ['DeliveryHanded', 'gateway', 'tools/call'],
      ['DeliveryReceived', 'gateway', null],
      ['MessageAccepted', null, null],
    ]);
  });

  it('holds a received delivery with the trierarch on its computer that received it', async () => {
    const { builder } = await crewedByTrierarch();
    const messageId = await scene.send(scene.planner, { to: { kind: 'ship', shipId: builder.shipId } });
    await pushReceive(builder);

    const { delivery } = await read(messageId);

    expect(delivery.way.holder).toMatchObject({ kind: 'trierarch', trierarch: { name: 'mac-host-1' } });
    expect(delivery.history[0]).toMatchObject({ type: 'DeliveryReceived', by: { kind: 'trierarch', trierarch: { name: 'mac-host-1' } } });
  });

  it('gives the crew its trierarch runs, restarting with its restart', async () => {
    const { trierarch, builder } = await crewedByTrierarch();
    const messageId = await scene.send(scene.planner, { to: { kind: 'ship', shipId: builder.shipId } });
    await pushReceive(builder);
    unwrap(await scene.registry.reportCrewStatus(trierarch, { shipId: builder.shipId, status: 'restarting', attempt: 2 }));

    const { delivery } = await read(messageId);

    expect(delivery.way.crew).toEqual({ status: 'restarting', attempt: 2, startedAt: null });
  });

  it('gives no crew for a session crewed by hand', async () => {
    const messageId = await toScout();
    await pushReceive(scene.scout);

    expect((await read(messageId)).delivery.way.crew).toBeNull();
  });

  it('gives the turn of the pushed lease a pending delivery waits for', async () => {
    await pushReceive(scene.scout);
    const busyAt = scene.core.clock.now();
    unwrap(await scene.registry.reportTurn(scene.scout, { turn: 'busy', at: busyAt }));
    const messageId = await toScout();

    const { delivery } = await read(messageId);

    expect(delivery.way).toMatchObject({ holder: { kind: 'fleet' }, lease: { by: { kind: 'pluginWatcher' }, turn: { state: 'busy', at: busyAt } } });
  });

  it('waits for no lease when it is to a type', async () => {
    const messageId = await scene.send(scene.planner, { to: { kind: 'type', type: 'reviewer' } });

    expect((await read(messageId)).delivery.way).toMatchObject({ holder: { kind: 'fleet' }, lease: null });
  });

  it('gives the overdue clock argo was told of while it stands, and the step it was told at', async () => {
    const messageId = await toScout();
    await pushReceive(scene.scout);
    await handOver(scene.scout, { messageId, handOverNumber: 1 });
    scene.core.clock.advance(TEN_MINUTES);
    await scene.messaging.tellOverdueDeliveries();

    const { delivery } = await read(messageId);

    expect(delivery.way.overdue).toEqual({ clock: 'notConfirmed', minutes: 10, toldAt: scene.core.clock.now() });
    expect(delivery.history[0]).toMatchObject({ type: 'DeliveryOverdue', overdue: { clock: 'notConfirmed', minutes: 10 } });
  });

  it('gives no overdue clock once the delivery moved on', async () => {
    const messageId = await toScout();
    await pushReceive(scene.scout);
    await handOver(scene.scout, { messageId, handOverNumber: 1 });
    scene.core.clock.advance(TEN_MINUTES);
    await scene.messaging.tellOverdueDeliveries();
    await scene.ack(scene.scout, messageId);

    expect((await read(messageId)).delivery.way.overdue).toBeNull();
  });

  it('tells a delivery a plain receive handed, pulled, on a lease with no computer side', async () => {
    const messageId = await toScout();
    await scene.receive(scene.scout);
    await scene.ack(scene.scout, messageId);

    expect((await read(messageId)).delivery.way).toMatchObject({ holder: { kind: 'agent' }, isPulled: true, lease: { by: null } });
  });

  it('tells an acknowledged delivery whose lease ended', async () => {
    const messageId = await toScout();
    await pushReceive(scene.scout);
    await handOver(scene.scout, { messageId, handOverNumber: 1 });
    await scene.ack(scene.scout, messageId);
    unwrap(await scene.registry.releaseShip(scene.argo, { shipId: scene.scout.shipId }));

    expect((await read(messageId)).delivery.way).toMatchObject({ holder: { kind: 'agent' }, lease: { isEnded: true } });
  });

  it('names why the lease ended when the delivery went back to pending', async () => {
    const messageId = await toScout();
    await pushReceive(scene.scout);
    unwrap(await scene.registry.releaseShip(scene.argo, { shipId: scene.scout.shipId }));

    const { delivery } = await read(messageId);

    expect(delivery.history[0]).toMatchObject({ type: 'DeliveryReturned', leaseEnd: 'released' });
    expect(delivery.way.holder).toEqual({ kind: 'fleet' });
  });

  it('tells the hand-over once more after its turn died, and not handled after a second death', async () => {
    const messageId = await toScout();
    await pushReceive(scene.scout);
    await handOver(scene.scout, { messageId, handOverNumber: 1 });
    await scene.ack(scene.scout, messageId);
    await handOver(scene.scout, { messageId, handOverNumber: 2, isOnceMore: true });
    unwrap(await scene.messaging.reportNotHandled(scene.scout, { deliveryId: deliveryOf(messageId) }));

    const { delivery } = await read(messageId);

    expect(delivery.history.slice(0, 2)).toMatchObject([
      { type: 'DeliveryNotHandled', ship: { name: 'scout' } },
      { type: 'DeliveryHanded', handOverNumber: 2, isOnceMore: true, by: { kind: 'pluginWatcher' } },
    ]);
    expect(delivery.way.holder).toBeNull();
  });

  it('gives the replies to it, oldest first', async () => {
    const messageId = await toScout();
    await scene.send(scene.scout, { to: { kind: 'ship', shipId: scene.planner.shipId }, inReplyTo: messageId });
    await scene.send(scene.lookout, { to: { kind: 'ship', shipId: scene.planner.shipId }, inReplyTo: messageId });

    const { replies } = await read(messageId);

    expect(replies.map((reply) => reply.sender.name)).toEqual(['scout', 'lookout']);
  });
});

describe('reading one message within read reach (decision 0034)', () => {
  let fleet: ReadReachScenario;

  beforeEach(async () => {
    fleet = await readReachScenario();
    await fleet.readRulesApply();
  });

  it('reads a message through its sender and one through its recipient', async () => {
    const fromNear = await fleet.send(fleet.near, { kind: 'ship', shipId: fleet.far.shipId });
    const toNear = await fleet.send(fleet.far, { kind: 'ship', shipId: fleet.near.shipId });

    const read = [unwrap(await fleet.history.readMessage(fleet.reader, { messageId: fromNear })), unwrap(await fleet.history.readMessage(fleet.reader, { messageId: toNear }))];

    expect(read.map((message) => message.id)).toEqual([fromNear, toNear]);
  });

  it('answers a message between ships outside its read reach as no message, so its existence does not show', async () => {
    const messageId = await fleet.send(fleet.far, { kind: 'ship', shipId: fleet.argo.shipId });

    expect(refusalOf(await fleet.history.readMessage(fleet.reader, { messageId }))).toEqual({ kind: 'MESSAGE_NOT_FOUND', message: `No message ${messageId} in this fleet, or it is no longer kept` });
  });
});


it('keeps sending lease L1 across replacement and redelivery while the current ship evidence is L2 (#1993)', async () => {
  // Given
  const person = unwrap(await scene.registry.commissionShip(scene.argo, { name: 'reader', type: 'person', kind: 'person', idempotencyKey: newKey() }));
  scene.scout = { ...crewAboard(scene.core, { fleetId: scene.fleetId, shipId: person.shipId }), kind: 'person' };
  const messageId = await scene.send(scene.planner, { to: { kind: 'ship', shipId: scene.scout.shipId }, payload: 'Instructions accepted' });
  const first = scene.planner.leaseId;
  const received = unwrap(await scene.messaging.receiveDeliveries(scene.scout, {}));
  unwrap(await scene.registry.releaseShip(scene.argo, { shipId: scene.planner.shipId }));
  const replacement = crewAboard(scene.core, scene.planner);

  // When
  const redelivered = unwrap(await scene.messaging.receiveDeliveries(scene.scout, {}));
  const read = unwrap(await scene.history.readMessage(scene.argo, { messageId }));
  const current = unwrap(await scene.registry.getShip(scene.argo, { shipId: scene.planner.shipId }));
  const exchange = unwrap(await scene.messaging.readExchange(scene.scout, { otherShipId: scene.planner.shipId }));
  const exchanges = unwrap(await scene.messaging.readExchanges(scene.scout, {}));
  const record = unwrap(await scene.messaging.readRecord(scene.scout, {}));
  const deliveryId = deliveryIdOf(scene.core, messageId);
  unwrap(await scene.messaging.acknowledgeDelivery(scene.scout, { deliveryId }));
  const reread = unwrap(await scene.messaging.readDelivery(scene.scout, { deliveryId }));

  // Then
  for (const message of [received.deliveries[0], redelivered.deliveries[0], read, exchange.items[0], exchanges.items[0]?.newestMessage, record.items[0], reread]) {
    expect(message).toHaveProperty('senderLeaseId', first);
  }
  expect(current).toHaveProperty('currentLease', { id: replacement.leaseId, startedAt: scene.core.clock.now() });
  expect(replacement.leaseId).not.toBe(first);
});

it('returns null evidence for a message without an authenticated sending crew (#1993)', async () => {
  // Given
  const messageId = await scene.send(scene.argo, { to: { kind: 'ship', shipId: scene.scout.shipId } });

  // When
  const message = unwrap(await scene.history.readMessage(scene.argo, { messageId }));

  // Then
  expect(message).toHaveProperty('senderLeaseId', null);
});

it('keeps sending evidence on the full Needs attention message (#1993)', async () => {
  // Given
  const messageId = await scene.send(scene.planner, { to: { kind: 'ship', shipId: scene.scout.shipId } });
  for (let attempt = 0; attempt < 5; attempt += 1) unwrap(await scene.messaging.receiveDeliveries(scene.scout, {}));

  // When
  const page = unwrap(await scene.history.readNeedsAttention(scene.argo, { shipId: scene.scout.shipId }));

  // Then
  expect(page.items[0]?.message).toMatchObject({ id: messageId, senderLeaseId: scene.planner.leaseId });
});

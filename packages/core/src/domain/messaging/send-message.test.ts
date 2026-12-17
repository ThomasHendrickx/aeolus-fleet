import { aQuestion, aStep } from '../../../test/support/formatted-message-fixtures.js';
import type { FleetId, MessageId, ShipId } from '@aeolus-fleet/common';
import { assert, beforeEach, describe, expect, it } from 'vitest';

import {
  addAgentShip,
  crewAboard,
  addViewerShip,
  agentCaller,
  initialiseFleet,
  messagingUseCases,
  operatorCaller,
  registryUseCases,
} from '../../../test/support/core-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { refusalOf, unwrap } from '../../testing/result.js';
import type { ShipCaller } from '../shared/caller.js';
import { checkedSend, type SendMessage } from './send-message.js';
import { newKey } from '../../testing/keys.js';

let core: InMemoryCore;
let sendMessage: SendMessage;
let fleetId: FleetId;
let argoId: ShipId;
let argo: ShipCaller;
let scoutId: ShipId;
let scout: ShipCaller;

beforeEach(async () => {
  core = createInMemoryCore('2026-09-29T12:00:00.000Z');
  const fleet = await initialiseFleet(core);
  ({ fleetId, operatorShipId: argoId } = fleet);
  argo = operatorCaller(fleet);
  ({ shipId: scoutId } = unwrap(
    await registryUseCases(core).commissionShip(argo, { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' }),
  ));
  scout = agentCaller({ fleetId, shipId: scoutId });
  sendMessage = messagingUseCases(core).sendMessage;
  core.clock.advance(60_000);
  core.state.events.length = 0;
});

/** A message to review a pull request, as JSON, with a key of its own unless told otherwise. */
function aReview(overrides: Partial<Parameters<SendMessage>[1]> = {}): Parameters<SendMessage>[1] {
  return {
    selector: { kind: 'ship', shipId: scoutId },
    payload: '{"review":"https://github.com/ThomasHendrickx/aeolus-fleet/pull/22"}',
    contentType: 'application/json',
    idempotencyKey: `review-${core.ids('message')}`,
    ...overrides,
  };
}

/** The model the scout's session runs, as it states it on every send. */
const SCOUT_MODEL = 'claude-opus-5-5';

async function sent(caller: ShipCaller, input: Parameters<SendMessage>[1]): Promise<MessageId> {
  return unwrap(await sendMessage(caller, input)).messageId;
}

describe('sending an outside confirmation relay reply', () => {
  it.each([
    { payload: '{}', kind: 'INVALID_FORMATTED_MESSAGE' },
    { payload: '{"questionId":"c5276ef6-23ad-472e-9fd5-d43ccda40e18"}', kind: 'MESSAGE_NOT_FOUND' },
  ])('refuses $kind before storing a relay reply to an ordinary message', async ({ payload, kind }) => {
    const original = await sent(argo, aReview());

    const reply = await sendMessage(scout, aReview({
      selector: { kind: 'ship', shipId: argoId },
      contentType: 'application/vnd.aeolus.confirmation-relay-reply+json; charset=utf-8',
      inReplyTo: original,
      model: SCOUT_MODEL,
      payload,
    }));

    expect(refusalOf(reply).kind).toBe(kind);
    expect(core.state.messages.map((message) => message.id)).toEqual([original]);
    expect(core.state.deliveries.map((delivery) => delivery.messageId)).toEqual([original]);
  });
});

describe('sending a message to a ship', () => {
  it('stores the message from the calling ship with one pending delivery to the ship, and returns its id', async () => {
    const input = aReview();

    const messageId = await sent(argo, input);

    expect(messageId).toMatch(/^msg_/);
    const [message] = core.state.messages;
    expect(message?.requestHash).toMatch(/^sha256\(/);
    expect(core.state.messages).toEqual([
      {
        id: messageId,
        fleetId,
        senderShipId: argoId,
        senderLeaseId: null,
        selector: { kind: 'ship', shipId: scoutId },
        payload: input.payload,
        contentType: 'application/json',
        idempotencyKey: input.idempotencyKey,
        requestHash: message?.requestHash,
        questionId: null,
        askedQuestionId: null,
        answeredQuestionId: null,
        model: null,
        inReplyToMessageId: null,
        resendOfMessageId: null,
        meetingId: null,
        scheduleId: null,
        sendTime: null,
        createdAt: core.clock.now(),
      },
    ]);
    const [delivery] = core.state.deliveries;
    expect(delivery?.id).toMatch(/^dlv_/);
    expect(core.state.deliveries).toEqual([
      {
        id: delivery?.id,
        fleetId,
        messageId,
        recipient: { kind: 'ship', shipId: scoutId },
        state: 'pending',
        claimedByShipId: null,
        claimedByLeaseId: null,
        attempts: 0,
        handOverNumber: null,
        handedOnceMoreAt: null,
        isForced: false,
        createdAt: core.clock.now(),
      },
    ]);
  });

  it("resolves a name to the ship's id at send time: a ship that takes the name later never gets the message", async () => {
    const messageId = await sent(argo, aReview({ selector: { kind: 'ship', name: 'scout' } }));
    const retired = core.state.ships.find((ship) => ship.id === scoutId);
    if (retired) {
      retired.retiredAt = core.clock.now();
    }
    const { shipId: newScoutId } = unwrap(
      await registryUseCases(core).commissionShip(argo, { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' }),
    );

    const laterId = await sent(argo, aReview({ selector: { kind: 'ship', name: 'scout' } }));

    expect(core.state.messages.map((message) => [message.id, message.selector])).toEqual([
      [messageId, { kind: 'ship', shipId: scoutId }],
      [laterId, { kind: 'ship', shipId: newScoutId }],
    ]);
    expect(core.state.deliveries.map((delivery) => delivery.recipient)).toEqual([
      { kind: 'ship', shipId: scoutId },
      { kind: 'ship', shipId: newScoutId },
    ]);
  });

  it('reaches argo from an agent ship, by name and by id', async () => {
    await sent(scout, aReview({ selector: { kind: 'ship', name: 'argo' }, model: SCOUT_MODEL }));
    await sent(scout, aReview({ selector: { kind: 'ship', shipId: argoId }, model: SCOUT_MODEL }));

    expect(core.state.deliveries.map((delivery) => delivery.recipient)).toEqual([
      { kind: 'ship', shipId: argoId },
      { kind: 'ship', shipId: argoId },
    ]);
    expect(core.state.messages.map((message) => message.senderShipId)).toEqual([scoutId, scoutId]);
  });

  it('takes the payload exactly as sent, whatever its content type says: it is never parsed', async () => {
    await sent(argo, aReview({ payload: '  {not json ', contentType: 'application/json' }));
    await sent(argo, aReview({ payload: '', contentType: 'text/plain' }));

    expect(core.state.messages.map((message) => [message.payload, message.contentType])).toEqual([
      ['  {not json ', 'application/json'],
      ['', 'text/plain'],
    ]);
  });

  it('stores text/plain when the sender gives no content type', async () => {
    await sent(argo, aReview({ contentType: undefined }));

    expect(core.state.messages.map((message) => message.contentType)).toEqual(['text/plain']);
  });

  it('stores the content type exactly as sent, whatever media type it names', async () => {
    const contentType = 'Application/Vnd.Aeolus.Review+JSON; version="2"';

    await sent(argo, aReview({ contentType }));

    expect(core.state.messages.map((message) => message.contentType)).toEqual([contentType]);
  });

  it.each([
    { label: 'one-byte characters', payload: 'a'.repeat(262_144) },
    { label: 'two-byte characters', payload: 'é'.repeat(131_072) },
  ])('accepts a payload of exactly 256 KB in $label', async ({ payload }) => {
    await sent(argo, aReview({ payload }));

    expect(core.state.messages.map((message) => message.payload)).toEqual([payload]);
  });

  it("writes MessageAccepted, caused by the sender, on the recipient's timeline", async () => {
    const messageId = await sent(argo, aReview());

    const [event] = core.state.events;
    expect(event?.id).toMatch(/^evt_/);
    expect(core.state.events).toEqual([
      {
        id: event?.id,
        fleetId,
        type: 'MessageAccepted',
        occurredAt: core.clock.now(),
        actor: { kind: 'ship', shipId: argoId },
        shipId: scoutId,
        messageId,
        deliveryId: core.state.deliveries[0]?.id,
        details: { selector: 'ship', recipientType: null, model: null, senderLeaseId: null },
      },
    ]);
  });

  it('wakes the receivers of the delivery: one notice, sent with the transaction', async () => {
    await sent(argo, aReview());

    expect(core.state.notices).toEqual([
      { fleetId, deliveryId: core.state.deliveries[0]?.id, recipient: { kind: 'ship', shipId: scoutId } },
    ]);
  });
});

describe('sending a message to a type', () => {
  it('stores one delivery for the type queue, on no ship yet', async () => {
    const messageId = await sent(argo, aReview({ selector: { kind: 'type', type: 'reviewer' } }));

    expect(core.state.messages[0]?.selector).toEqual({ kind: 'type', type: 'reviewer' });
    expect(core.state.deliveries).toEqual([
      expect.objectContaining({
        messageId,
        recipient: { kind: 'type', type: 'reviewer' },
        state: 'pending',
        claimedByShipId: null,
        claimedByLeaseId: null,
      }),
    ]);
    expect(core.state.notices).toEqual([
      { fleetId, deliveryId: core.state.deliveries[0]?.id, recipient: { kind: 'type', type: 'reviewer' } },
    ]);
  });

  it('writes MessageAccepted naming the type, on no ship', async () => {
    await sent(scout, aReview({ selector: { kind: 'type', type: 'reviewer' }, model: SCOUT_MODEL }));

    const [event] = core.state.events;
    expect(event).toMatchObject({
      type: 'MessageAccepted',
      actor: { kind: 'ship', shipId: scoutId },
      details: { selector: 'type', recipientType: 'reviewer' },
    });
    expect(event?.shipId).toBeUndefined();
  });

  it('accepts a type whose one active ship still awaits crew: the message waits', async () => {
    addAgentShip(core, { fleetId, type: 'lookout' });

    await expect(sendMessage(argo, aReview({ selector: { kind: 'type', type: 'lookout' } }))).resolves.toMatchObject({
      isOk: true,
    });
  });
});

describe('a reply', () => {
  it('names the message it replies to', async () => {
    const question = await sent(scout, aReview({ selector: { kind: 'ship', name: 'argo' }, model: SCOUT_MODEL }));

    const answer = await sent(argo, aReview({ inReplyTo: question }));

    expect(core.state.messages.find((message) => message.id === answer)?.inReplyToMessageId).toBe(question);
  });
});

describe('an idempotent repeat', () => {
  it('returns the original message id for the same request, and stores nothing new', async () => {
    const original = aReview();
    const messageId = await sent(argo, original);
    const before = structuredClone(core.state);
    core.clock.advance(60_000);

    const repeated = await sendMessage(argo, { ...original });

    expect(repeated).toEqual({ isOk: true, value: { messageId } });
    expect(core.state).toEqual(before);
  });

  it('is the same request whatever order the fields of its selector came in', async () => {
    const original = aReview({ selector: { kind: 'ship', shipId: scoutId } });
    const messageId = await sent(argo, original);

    const repeated = await sendMessage(argo, { ...original, selector: { shipId: scoutId, kind: 'ship' } });

    expect(repeated).toEqual({ isOk: true, value: { messageId } });
  });

  it('is the same request without a content type and with text/plain', async () => {
    const original = aReview({ contentType: undefined });
    const messageId = await sent(argo, original);

    const repeated = await sendMessage(argo, { ...original, contentType: 'text/plain' });

    expect(repeated).toEqual({ isOk: true, value: { messageId } });
  });

  it.each([
    { label: 'selector', change: () => ({ selector: { kind: 'type', type: 'reviewer' } as const }) },
    { label: 'way to name the same ship', change: () => ({ selector: { kind: 'ship', name: 'scout' } as const }) },
    { label: 'payload', change: () => ({ payload: 'something else' }) },
    { label: 'content type', change: () => ({ contentType: 'application/json; charset=utf-8' }) },
    { label: 'message it replies to', change: () => ({ inReplyTo: core.state.messages[0]?.id }) },
    { label: 'force', change: () => ({ isForced: true }) },
  ])('refuses the same key with another $label, and stores nothing', async ({ change }) => {
    const original = aReview();
    await sent(argo, original);
    const before = structuredClone(core.state);

    const reused = await sendMessage(argo, { ...original, ...change() });

    expect(reused).toEqual({
      isOk: false,
      error: {
        kind: 'IDEMPOTENCY_KEY_REUSED',
        message: 'This idempotency key was already used for another message: send a new message with a new key',
      },
    });
    expect(core.state).toEqual(before);
  });

  it('returns the original even when its recipient was retired since', async () => {
    const original = aReview();
    const messageId = await sent(argo, original);
    const retired = core.state.ships.find((ship) => ship.id === scoutId);
    if (retired) {
      retired.retiredAt = core.clock.now();
    }

    await expect(sendMessage(argo, original)).resolves.toEqual({ isOk: true, value: { messageId } });
  });

  it('is a new message when another ship uses the same key', async () => {
    const idempotencyKey = 'review-22';

    const fromArgo = await sent(argo, aReview({ idempotencyKey }));
    const fromScout = await sent(scout, aReview({ idempotencyKey, selector: { kind: 'ship', name: 'argo' }, model: SCOUT_MODEL }));

    expect(fromScout).not.toBe(fromArgo);
    expect(core.state.messages).toHaveLength(2);
  });

  it('is no repeat after a refusal: the key was never used, so the next send with it is stored', async () => {
    const idempotencyKey = 'review-22';
    await expect(
      sendMessage(argo, aReview({ idempotencyKey, selector: { kind: 'ship', name: 'lookout' } })),
    ).resolves.toMatchObject({ isOk: false });
    addAgentShip(core, { fleetId, name: 'lookout' });

    const messageId = await sent(argo, aReview({ idempotencyKey, selector: { kind: 'ship', name: 'lookout' } }));

    expect(core.state.messages.map((message) => message.id)).toEqual([messageId]);
  });
});

describe('the model a session states', () => {
  it('keeps the model an agent ship states with its message, and in MessageAccepted', async () => {
    const messageId = await sent(scout, aReview({ selector: { kind: 'ship', name: 'argo' }, model: SCOUT_MODEL }));

    expect(core.state.messages.find((message) => message.id === messageId)?.model).toBe(SCOUT_MODEL);
    expect(core.state.events.find((event) => event.type === 'MessageAccepted')?.details).toMatchObject({ model: SCOUT_MODEL });
  });

  it('refuses a send from an agent ship that states no model, and stores nothing', async () => {
    const refused = await sendMessage(scout, aReview({ selector: { kind: 'ship', name: 'argo' } }));

    expect(refused).toMatchObject({ isOk: false, error: { kind: 'MODEL_REQUIRED' } });
    expect(core.state.messages).toEqual([]);
    expect(core.state.events).toEqual([]);
  });

  it('refuses a model from argo, which states none, and stores nothing', async () => {
    const refused = await sendMessage(argo, aReview({ model: SCOUT_MODEL }));

    expect(refused).toMatchObject({ isOk: false, error: { kind: 'MODEL_FROM_ARGO' } });
    expect(core.state.messages).toEqual([]);
  });

  describe.each(['person', 'app'] as const)('from a %s ship, which states none (decision 0044)', (kind) => {
    async function aShipOfKind(): Promise<ShipCaller> {
      const { shipId } = unwrap(await registryUseCases(core).commissionShip(argo, { idempotencyKey: newKey(), name: 'thomas', type: kind, kind }));
      core.state.events.length = 0;
      return { fleetId, shipId, kind, scopes: ['messages:send', 'messages:receive'] };
    }

    it('stores its message with no model', async () => {
      const messageId = await sent(await aShipOfKind(), aReview());

      expect(core.state.messages.find((message) => message.id === messageId)?.model).toBeNull();
    });

    it('refuses a model, and stores nothing', async () => {
      const refused = await sendMessage(await aShipOfKind(), aReview({ model: SCOUT_MODEL }));

      expect(refused).toMatchObject({ isOk: false, error: { kind: 'MODEL_FROM_PERSON_APP_OR_PLUGIN' } });
      expect(core.state.messages).toEqual([]);
      expect(core.state.events).toEqual([]);
    });
  });

  describe('from a plugin ship, which states none (decisions 0044, 0050)', () => {
    async function aPluginShip(): Promise<ShipCaller> {
      const { shipId } = unwrap(await registryUseCases(core).commissionShip(argo, { idempotencyKey: newKey(), name: 'squadrons', type: 'squadrons' }));
      core.state.events.length = 0;
      return { fleetId, shipId, kind: 'plugin', scopes: ['messages:send', 'messages:receive'] };
    }

    it('stores its message with no model', async () => {
      const messageId = await sent(await aPluginShip(), aReview());

      expect(core.state.messages.find((message) => message.id === messageId)?.model).toBeNull();
    });

    it('refuses a model, and stores nothing', async () => {
      const refused = await sendMessage(await aPluginShip(), aReview({ model: SCOUT_MODEL }));

      expect(refused).toMatchObject({ isOk: false, error: { kind: 'MODEL_FROM_PERSON_APP_OR_PLUGIN' } });
      expect(core.state.messages).toEqual([]);
      expect(core.state.events).toEqual([]);
    });
  });
});

describe('a send refused', () => {
  /** Sends, expects the refusal, and proves the send left nothing behind: no message, delivery, event or notice. */
  async function expectRefused(input: Parameters<SendMessage>[1], error: { kind: string; message?: string }): Promise<void> {
    const before = structuredClone(core.state);

    await expect(sendMessage(argo, input)).resolves.toMatchObject({ isOk: false, error });

    expect(core.state).toEqual(before);
  }

  it('refuses an unknown ship id', async () => {
    const shipId = core.ids('ship');

    await expectRefused(aReview({ selector: { kind: 'ship', shipId } }), {
      kind: 'UNRESOLVABLE_SELECTOR',
      message: `Ship ${shipId} does not exist`,
    });
  });

  it("refuses the id of another fleet's ship as unknown", async () => {
    const { shipId } = addAgentShip(core, { fleetId: core.ids('fleet') });

    await expectRefused(aReview({ selector: { kind: 'ship', shipId } }), {
      kind: 'UNRESOLVABLE_SELECTOR',
      message: `Ship ${shipId} does not exist`,
    });
  });

  it('refuses an unknown name', async () => {
    await expectRefused(aReview({ selector: { kind: 'ship', name: 'lookout' } }), {
      kind: 'UNRESOLVABLE_SELECTOR',
      message: 'No active ship is named lookout',
    });
  });

  it('refuses a retired ship by its id', async () => {
    const { shipId } = addAgentShip(core, { fleetId, name: 'wreck', retiredAt: core.clock.now() });

    await expectRefused(aReview({ selector: { kind: 'ship', shipId } }), {
      kind: 'UNRESOLVABLE_SELECTOR',
      message: 'wreck is retired: a retired ship is never addressed again',
    });
  });

  it('refuses a retired ship by its name', async () => {
    addAgentShip(core, { fleetId, name: 'wreck', retiredAt: core.clock.now() });

    await expectRefused(aReview({ selector: { kind: 'ship', name: 'wreck' } }), {
      kind: 'UNRESOLVABLE_SELECTOR',
      message: 'No active ship is named wreck',
    });
  });

  it('refuses the viewer ship by its name: a viewer receives nothing', async () => {
    addViewerShip(core, { fleetId });

    await expectRefused(aReview({ selector: { kind: 'ship', name: 'viewer' } }), {
      kind: 'UNRESOLVABLE_SELECTOR',
      message: 'viewer is the viewer ship: it receives nothing, so nothing is sent to it',
    });
  });

  it("refuses the viewer ship's type when no other ship has it", async () => {
    addViewerShip(core, { fleetId });

    await expectRefused(aReview({ selector: { kind: 'type', type: 'viewer' } }), {
      kind: 'UNRESOLVABLE_SELECTOR',
      message: 'No active ship has the type viewer',
    });
  });

  it('refuses a type no ship has', async () => {
    await expectRefused(aReview({ selector: { kind: 'type', type: 'lookout' } }), {
      kind: 'UNRESOLVABLE_SELECTOR',
      message: 'No active ship has the type lookout',
    });
  });

  it('refuses a type whose ships are all retired', async () => {
    addAgentShip(core, { fleetId, type: 'lookout', retiredAt: core.clock.now() });

    await expectRefused(aReview({ selector: { kind: 'type', type: 'lookout' } }), {
      kind: 'UNRESOLVABLE_SELECTOR',
      message: 'No active ship has the type lookout',
    });
  });

  it("refuses a type only another fleet's ship has", async () => {
    addAgentShip(core, { fleetId: core.ids('fleet'), type: 'lookout' });

    await expectRefused(aReview({ selector: { kind: 'type', type: 'lookout' } }), { kind: 'UNRESOLVABLE_SELECTOR' });
  });

  it.each([
    { label: 'one-byte characters', payload: 'a'.repeat(262_145), bytes: 262_145 },
    { label: 'two-byte characters and one more byte', payload: `${'é'.repeat(131_072)}a`, bytes: 262_145 },
    { label: 'four-byte characters', payload: '😀'.repeat(65_537), bytes: 262_148 },
  ])('refuses a payload over 256 KB, counted in UTF-8 bytes: $label', async ({ payload, bytes }) => {
    await expectRefused(aReview({ payload }), {
      kind: 'PAYLOAD_TOO_LARGE',
      message: `A payload is at most 262144 bytes (256 KB) in UTF-8, not ${bytes}`,
    });
  });

  it('refuses a reply to a message that does not exist', async () => {
    const inReplyTo = core.ids('message');

    await expectRefused(aReview({ inReplyTo }), {
      kind: 'IN_REPLY_TO_NOT_FOUND',
      message: `Message ${inReplyTo} is not in the fleet: it was never sent, or it is no longer kept`,
    });
  });

  it("refuses a reply to another fleet's message", async () => {
    const otherFleetId = core.ids('fleet');
    const inReplyTo = core.ids('message');
    core.state.messages.push({
      id: inReplyTo,
      fleetId: otherFleetId,
      senderShipId: addAgentShip(core, { fleetId: otherFleetId }).shipId,
      senderLeaseId: null,
      selector: { kind: 'type', type: 'reviewer' },
      payload: 'elsewhere',
      contentType: 'text/plain',
      model: null,
      idempotencyKey: 'elsewhere',
      requestHash: 'elsewhere',
      questionId: null,
      askedQuestionId: null,
      answeredQuestionId: null,
      inReplyToMessageId: null,
      resendOfMessageId: null,
      meetingId: null,
      scheduleId: null,
      sendTime: null,
      createdAt: core.clock.now(),
    });

    await expectRefused(aReview({ inReplyTo }), { kind: 'IN_REPLY_TO_NOT_FOUND' });
  });

  it('refuses a content type that is not a media type', async () => {
    await expectRefused(aReview({ contentType: 'json' }), { kind: 'INVALID_CONTENT_TYPE' });
  });

  it.each(['application/vnd.aeolus.ping', 'Application/Vnd.Aeolus.Ping; charset=utf-8'])(
    'refuses the reserved ping content type %j: only the ping call sends a ping',
    async (contentType) => {
      await expectRefused(aReview({ contentType }), {
        kind: 'RESERVED_CONTENT_TYPE',
        message: 'application/vnd.aeolus.ping is reserved for pings: ping a ship from the console',
      });
    },
  );

  it.each([
    { label: 'an empty idempotency key', idempotencyKey: '' },
    { label: 'an idempotency key over 256 characters', idempotencyKey: 'k'.repeat(257) },
  ])('refuses $label', async ({ idempotencyKey }) => {
    await expectRefused(aReview({ idempotencyKey }), {
      kind: 'INVALID_IDEMPOTENCY_KEY',
      message: 'An idempotency key is 1 to 256 characters',
    });
  });

  it('refuses a key starting schedule:, reserved for the messages schedules send (decision 0062)', async () => {
    await expectRefused(aReview({ idempotencyKey: 'schedule:sch_01m5rrh6na973459r8p9hsrtyy:2026-10-26T09:00:00.000Z' }), {
      kind: 'INVALID_IDEMPOTENCY_KEY',
      message: 'An idempotency key starting schedule: is reserved for scheduled messages: pick another key',
    });
  });

  it('takes a key with schedule: further in', async () => {
    await sent(argo, aReview({ idempotencyKey: 'my-schedule:check-in' }));

    expect(core.state.messages).toHaveLength(1);
  });
});

describe('a forced send (decision 0040)', () => {
  it('stores its delivery as forced', async () => {
    const messageId = await sent(argo, aReview({ isForced: true }));

    expect(core.state.deliveries).toEqual([expect.objectContaining({ messageId, isForced: true })]);
  });

  it('says in MessageAccepted that it was forced', async () => {
    await sent(argo, aReview({ isForced: true }));

    expect(core.state.events.map((event) => event.details)).toEqual([{ selector: 'ship', recipientType: null, model: null, senderLeaseId: null, forced: true }]);
  });

  it('is a plain send when isForced is false', async () => {
    await sent(argo, aReview({ isForced: false }));

    expect(core.state.deliveries).toEqual([expect.objectContaining({ isForced: false })]);
    expect(core.state.events.map((event) => event.details)).toEqual([{ selector: 'ship', recipientType: null, model: null, senderLeaseId: null }]);
  });

  it('is the same request with isForced false and without it', async () => {
    const original = aReview();
    const messageId = await sent(argo, original);

    const repeated = await sendMessage(argo, { ...original, isForced: false });

    expect(repeated).toEqual({ isOk: true, value: { messageId } });
  });

  it('is sent by an agent ship that holds messages:force', async () => {
    const forcing: ShipCaller = { ...scout, scopes: [...scout.scopes, 'messages:force'] };

    await sent(forcing, aReview({ selector: { kind: 'ship', shipId: argoId }, model: SCOUT_MODEL, isForced: true }));

    expect(core.state.deliveries).toEqual([expect.objectContaining({ isForced: true })]);
  });

  it('is refused from a ship without messages:force, and stores nothing', async () => {
    const before = structuredClone(core.state);

    const refused = await sendMessage(scout, aReview({ selector: { kind: 'ship', shipId: argoId }, model: SCOUT_MODEL, isForced: true }));

    expect(refused).toEqual({ isOk: false, error: { kind: 'FORCE_NOT_ALLOWED', message: 'A forced send needs the messages:force scope' } });
    expect(core.state).toEqual(before);
  });
});


/** An approval request, as docs/design/approval-path/README.md section 4.1 shows it. */
function anApprovalRequest() {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Approve: Run `rm -rf build` (ship build-7)',
    context: 'build-7 asks to run rm -rf build.',
    options: [{ key: 1, label: 'Allow once' }, { key: 2, label: 'Allow for this session' }, { key: 3, label: 'Deny' }],
    pick: { option: 3, why: 'Nothing runs without your yes.' },
    approval: {
      requestId: '6a0f3c1e-2b4d-4f8a-9e1c-3d5b7f9a1c2e',
      ship: { id: 'shp_01m473j7hp3x6gha0gzs1mnf88', name: 'build-7' },
      action: { harness: 'claude-code', tool: 'Bash', input: { command: 'rm -rf build' }, cutBytes: 0 },
      why: { task: null },
      trigger: { kind: 'harness-permission' },
      chain: ['build-7'],
    },
  };
}

describe('declared formatted messages', () => {
  it.each([
    { kind: 'question', payload: '{', field: 'JSON' },
    { kind: 'question', payload: JSON.stringify({ id: '11111111-1111-4111-8111-111111111111', title: 'Choose', context: '', options: [{ key: 1, label: 'A' }, { key: 1, label: 'B' }], pick: { option: 1, why: 'A' } }), field: 'options' },
    { kind: 'question', payload: JSON.stringify({ id: '11111111-1111-4111-8111-111111111111', title: 'Choose', context: '', options: [{ key: 2, label: 'A' }], pick: { option: 1, why: 'A' } }), field: 'pick.option' },
    { kind: 'step', payload: JSON.stringify({ id: '11111111-1111-4111-8111-111111111111', title: 'Sign in', why: '', link: 'ftp://example.com' }), field: 'link' },
    { kind: 'question', payload: JSON.stringify({ ...anApprovalRequest(), approval: { ...anApprovalRequest().approval, trigger: { kind: 'guess' } } }), field: 'approval.trigger' },
  ])('refuses malformed $kind naming $field before acceptance and permits correction', async ({ kind, payload, field }) => {
    const input = aReview({ contentType: `Application/Vnd.Aeolus.${kind}+Json; charset=utf-8`, payload });

    const result = await sendMessage(argo, input);

    const refused = refusalOf(result);
    expect(refused.kind).toBe('INVALID_FORMATTED_MESSAGE');
    expect(refused.message).toContain(field);
    expect(refused.message).toContain(kind);
    expect(core.state.messages).toEqual([]);
    expect(core.state.deliveries).toEqual([]);
    expect(core.state.events).toEqual([]);
    expect(core.state.notices).toEqual([]);
    const corrected = kind === 'question' ? { id: '11111111-1111-4111-8111-111111111111', title: 'Choose', context: '', options: [{ key: 2, label: 'A' }], pick: { option: 2, why: 'A' } } : { id: '11111111-1111-4111-8111-111111111111', title: 'Sign in', why: '' };
    expect((await sendMessage(argo, { ...input, payload: JSON.stringify(corrected) })).isOk).toBe(true);
  });
});


describe('formatted message preservation', () => {
  it('accepts a raw question without a pick', async () => {
    const question = Object.fromEntries(Object.entries(aQuestion()).filter(([key]) => key !== 'pick'));
    const payload = JSON.stringify(question);

    const messageId = await sent(argo, aReview({ payload, contentType: 'application/vnd.aeolus.question+json' }));

    expect(core.state.messages).toMatchObject([{ id: messageId, payload }]);
  });

  it('keeps an approval request as any question and never acts on its approval', async () => {
    const payload = JSON.stringify(anApprovalRequest());

    const messageId = await sent(argo, aReview({ payload, contentType: 'application/vnd.aeolus.question+json' }));

    expect(core.state.messages).toMatchObject([{ id: messageId, payload }]);
    expect(core.state.deliveries).toHaveLength(1);
    expect(core.state.events.map((event) => event.type)).toEqual(['MessageAccepted']);
  });

  it.each([
    { kind: 'question', payload: JSON.stringify({ ...aQuestion(), title: 'Choose "ship"\n船', options: [{ key: 2, label: 'Ship' }, { key: 4, label: 'Wait' }] }, null, 2) },
    { kind: 'step', payload: JSON.stringify(aStep({ title: 'Sign in\n船' }), null, 2) },
  ])('keeps valid raw $kind bytes, defaults and content type untouched', async ({ kind, payload }) => {
    const input = aReview({ payload, contentType: `Application/Vnd.Aeolus.${kind}+Json; charset=utf-8` });

    const messageId = await sent(argo, input);

    expect(core.state.messages).toMatchObject([{ id: messageId, payload, contentType: input.contentType }]);
    expect(core.state.deliveries).toHaveLength(1);
    expect(core.state.events.map((event) => event.type)).toEqual(['MessageAccepted']);
  });

  it.each(['text/plain', 'application/json', 'application/vnd.aeolus.answer+json', 'application/vnd.aeolus.step-outcome+json', 'application/vnd.aeolus.question-withdrawal+json', 'application/vnd.aeolus.step-withdrawal+json', 'application/vnd.aeolus.question-replacement+json', 'application/vnd.aeolus.step-replacement+json'])('does not inspect the payload declared as %s', async (contentType) => {
    const input = aReview({ payload: '{', contentType });

    const messageId = await sent(argo, input);

    expect(core.state.messages).toMatchObject([{ id: messageId, payload: '{', contentType }]);
  });

  it('keeps question JSON sent as text a text message', async () => {
    const input = aReview({ payload: JSON.stringify(aQuestion()), contentType: 'text/plain' });

    await sent(argo, input);

    expect(core.state.messages).toMatchObject([{ payload: input.payload, contentType: 'text/plain', questionId: null }]);
  });

  it('replays an old malformed accepted request after its recipient retires without rewriting it', async () => {
    const input = aReview({ payload: JSON.stringify(aQuestion()), contentType: 'application/vnd.aeolus.question+json' });
    const messageId = await sent(argo, input);
    const legacyInput = { ...input, payload: '{' };
    const original = core.state.messages.find((message) => message.id === messageId);
    const recipient = core.state.ships.find((ship) => ship.id === scoutId);
    assert.isDefined(original);
    assert.isDefined(recipient);
    original.payload = legacyInput.payload;
    original.requestHash = unwrap(checkedSend(legacyInput, core.hasher)).requestHash;
    recipient.retiredAt = core.clock.now();
    core.state.events.length = 0;
    core.state.notices.length = 0;
    const before = structuredClone(core.state.messages);

    const repeat = await sendMessage(argo, legacyInput);
    const conflict = await sendMessage(argo, { ...legacyInput, payload: '{}' });

    expect(repeat).toEqual({ isOk: true, value: { messageId } });
    expect(refusalOf(conflict).kind).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(core.state.messages).toEqual(before);
    expect(core.state.deliveries).toHaveLength(1);
    expect(core.state.events).toEqual([]);
    expect(core.state.notices).toEqual([]);
  });
});


describe('durable sending lease', () => {
  it('records the authenticated sending lease and accepted event, preserving both on a replacement crew retry', async () => {
    // Given a crew sending a request under its own lease.
    const crew = crewAboard(core, { fleetId, shipId: scoutId });
    const input = aReview({ selector: { kind: 'ship', shipId: argoId }, model: SCOUT_MODEL });

    // When a replacement crew retries the same request and then sends a new one.
    const messageId = await sent(crew, input);
    const replacement = { ...crew, leaseId: core.ids('lease') };
    expect(await sent(replacement, input)).toBe(messageId);
    const freshId = await sent(replacement, { ...input, idempotencyKey: newKey() });

    // Then the retry keeps the first evidence, and only the new message names the replacement.
    expect(core.state.messages.find(({ id }) => id === messageId)).toMatchObject({ senderLeaseId: crew.leaseId });
    expect(core.state.messages.find(({ id }) => id === freshId)).toMatchObject({ senderLeaseId: replacement.leaseId });
    expect(core.state.events.filter(({ type }) => type === 'MessageAccepted').map(({ details }) => details.senderLeaseId)).toEqual([crew.leaseId, replacement.leaseId]);
  });

  it('records null without an authenticated sending crew and ignores provenance in caller input', async () => {
    // Given input trying to supply provenance without a sending crew.
    const input = { ...aReview(), senderLeaseId: core.ids('lease') };

    // When the ordinary caller sends it.
    const messageId = await sent(argo, input);

    // Then input cannot manufacture a lease on the message or its event.
    expect(core.state.messages.find(({ id }) => id === messageId)).toMatchObject({ senderLeaseId: null });
    expect(core.state.events.find(({ messageId: id }) => id === messageId)?.details).toMatchObject({ senderLeaseId: null });
  });
});

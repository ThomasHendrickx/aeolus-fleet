import type { FleetId, MediaId, MessageId, ShipId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { agentCaller, crewAboard, hostedFleet, historyUseCases, initialiseFleet, messagingUseCases, operatorCaller, registryUseCases, SESSION_MODEL } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { valueIdOf } from '../../../test/support/label-fixtures.js';
import { inChunks, someBytes } from '../../../test/support/media-bytes.js';
import { newKey } from '../../testing/keys.js';
import { refusalOf, unwrap } from '../../testing/result.js';
import type { Crew, ShipCaller } from '../shared/caller.js';
import { UNDELIVERABLE_AT_ATTEMPT } from './delivery.js';
import type { MessageToSend } from './send-message.js';

/**
 * A send that names media files (decision 0076; the media design, R6 and M5):
 * scout puts a screenshot and hands it on; lookout, a ship of the type
 * lookout, receives it and passes it to argo.
 */

const NOW = '2026-12-08T12:00:00.000Z';
const NOT_FOUND = 'A media file named is not one this ship may name: put it, or name one a message it sent or received names. Nothing is stored';

let core: InMemoryCore;
let messaging: ReturnType<typeof messagingUseCases>;
let fleetId: FleetId;
let argoId: ShipId;
let scout: Crew;
let lookout: Crew;
let argo: ShipCaller;

beforeEach(async () => {
  core = createInMemoryCore(NOW);
  const fleet = await initialiseFleet(core);
  ({ fleetId, operatorShipId: argoId } = fleet);
  const registry = registryUseCases(core);
  argo = operatorCaller(fleet);
  const { shipId: scoutId } = unwrap(await registry.commissionShip(argo, { idempotencyKey: newKey(), name: 'scout', type: 'reviewer' }));
  const { shipId: lookoutId } = unwrap(await registry.commissionShip(argo, { idempotencyKey: newKey(), name: 'lookout', type: 'lookout' }));
  scout = crewAboard(core, { fleetId, shipId: scoutId });
  lookout = crewAboard(core, { fleetId, shipId: lookoutId });
  messaging = messagingUseCases(core);
});

async function aFilePutBy(ship: ShipCaller, seed = 1): Promise<MediaId> {
  const bytes = someBytes(10, seed);
  return unwrap(await messaging.putMedia(ship, { bytes: inChunks(bytes), contentType: 'image/png', length: bytes.length, name: 'board.png', idempotencyKey: newKey() })).mediaId;
}

function aSend(overrides: Partial<MessageToSend> = {}): MessageToSend {
  return { selector: { kind: 'ship', shipId: argoId }, payload: 'The board as it stands', idempotencyKey: newKey(), model: SESSION_MODEL, ...overrides };
}

function namesOf(messageId: MessageId) {
  return core.state.messageMedia.filter((name) => name.messageId === messageId).map(({ mediaId, place }) => ({ mediaId, place }));
}

describe('a send that names media files (decision 0076, scenario 11)', () => {
  it('stores the message, its delivery and the names in one unit of work, and MessageAccepted carries the media ids in their order', async () => {
    // Given two media files scout put.
    const board = await aFilePutBy(scout, 1);
    const mockup = await aFilePutBy(scout, 2);
    core.state.events.length = 0;

    // When it sends a message naming both.
    const { messageId } = unwrap(await messaging.sendMessage(scout, aSend({ media: [mockup, board] })));

    // Then the message, its delivery and the names are stored, and MessageAccepted carries the ids in order.
    expect(core.state.messages.map((message) => message.id)).toEqual([messageId]);
    expect(core.state.deliveries.filter((delivery) => delivery.messageId === messageId)).toHaveLength(1);
    expect(namesOf(messageId)).toEqual([
      { mediaId: mockup, place: 1 },
      { mediaId: board, place: 2 },
    ]);
    expect(core.state.events.filter((event) => event.type === 'MessageAccepted').map((event) => event.details)).toMatchObject([{ media: `${mockup},${board}` }]);
    // Scenario 39: no event holds a file's name.
    expect(JSON.stringify(core.state.events)).not.toContain('board.png');
  });

  it('marks each file named from the time of its first naming, and keeps that time when it is named again', async () => {
    const board = await aFilePutBy(scout);
    unwrap(await messaging.sendMessage(scout, aSend({ media: [board] })));
    core.clock.advance(60_000);

    unwrap(await messaging.sendMessage(scout, aSend({ media: [board] })));

    expect(core.state.mediaFiles.map((file) => file.firstNamedAt)).toEqual([new Date(NOW)]);
  });

  it('writes no media in MessageAccepted and no name for a send that names none', async () => {
    const { messageId } = unwrap(await messaging.sendMessage(scout, aSend()));

    expect(namesOf(messageId)).toEqual([]);
    expect(core.state.events.find((event) => event.type === 'MessageAccepted')?.details).not.toHaveProperty('media');
  });
});

describe('an image on its own (decision 0076, scenario 12)', () => {
  it('accepts a message with empty text and one media file', async () => {
    const board = await aFilePutBy(scout);

    const { messageId } = unwrap(await messaging.sendMessage(scout, aSend({ payload: '', media: [board] })));

    expect(namesOf(messageId)).toEqual([{ mediaId: board, place: 1 }]);
  });
});

describe('a media file the sender may not name (decision 0076, scenario 13)', () => {
  it('refuses an unknown id, another fleet\'s file, one another ship put and never sent to the sender, and a removed one, each MEDIA_NOT_FOUND with the same message, storing nothing and leaving the key unused', async () => {
    // Given four media ids the sender may not name.
    const unknown: MediaId = 'med_01m9b0d2f1v5nndyp9ft549m90';
    const other = await hostedFleet(core, 'ines@example.com');
    const othersFile = await aFilePutBy(agentCaller({ fleetId: other.fleetId, shipId: other.operatorShipId }));
    const lookoutsFile = await aFilePutBy(lookout, 2);
    const removed = await aFilePutBy(scout, 3);
    core.state.mediaFiles = core.state.mediaFiles.map((file) => (file.id === removed ? { ...file, state: 'removed' } : file));
    const idempotencyKey = newKey();
    const before = { messages: core.state.messages.length, names: core.state.messageMedia.length };

    // When scout names each.
    const refusals = [];
    for (const mediaId of [unknown, othersFile, lookoutsFile, removed]) {
      refusals.push(refusalOf(await messaging.sendMessage(scout, aSend({ idempotencyKey, media: [mediaId] }))));
    }

    // Then each is refused the same, nothing is stored, and the key is still unused.
    expect(refusals).toEqual(Array.from({ length: 4 }, () => ({ kind: 'MEDIA_NOT_FOUND', message: NOT_FOUND })));
    expect({ messages: core.state.messages.length, names: core.state.messageMedia.length }).toEqual(before);
    const board = await aFilePutBy(scout, 4);
    expect(unwrap(await messaging.sendMessage(scout, aSend({ idempotencyKey, media: [board] }))).messageId).toMatch(/^msg_/);
  });

  it('refuses the whole send when one of several files is not the sender\'s to name', async () => {
    const board = await aFilePutBy(scout);
    const lookoutsFile = await aFilePutBy(lookout, 2);

    const refusal = refusalOf(await messaging.sendMessage(scout, aSend({ media: [board, lookoutsFile] })));

    expect(refusal.kind).toBe('MEDIA_NOT_FOUND');
    expect(core.state.messages).toEqual([]);
    expect(core.state.messageMedia).toEqual([]);
  });
});

describe('the media field (decision 0076, scenario 14)', () => {
  it('refuses 11 media ids, and one id twice, naming the field and storing nothing', async () => {
    const files: MediaId[] = [];
    for (let seed = 1; seed <= 11; seed += 1) {
      files.push(await aFilePutBy(scout, seed));
    }
    const first = files.slice(0, 1);

    const eleven = refusalOf(await messaging.sendMessage(scout, aSend({ media: files })));
    const twice = refusalOf(await messaging.sendMessage(scout, aSend({ media: [...first, ...first] })));

    expect(eleven).toEqual({ kind: 'INVALID_MEDIA', message: 'media names 1 to 10 media files, each once' });
    expect(twice).toEqual({ kind: 'INVALID_MEDIA', message: 'media names 1 to 10 media files, each once' });
    expect(core.state.messages).toEqual([]);
  });

  it('takes 10 media ids', async () => {
    const files: MediaId[] = [];
    for (let seed = 1; seed <= 10; seed += 1) {
      files.push(await aFilePutBy(scout, seed));
    }

    const { messageId } = unwrap(await messaging.sendMessage(scout, aSend({ media: files })));

    expect(namesOf(messageId)).toHaveLength(10);
  });
});

describe('a repeat of a send that names media (decision 0076, scenario 15)', () => {
  it('answers the original id for the same files in the same order, and refuses the key naming another file IDEMPOTENCY_KEY_REUSED', async () => {
    const board = await aFilePutBy(scout, 1);
    const mockup = await aFilePutBy(scout, 2);
    const idempotencyKey = newKey();
    const { messageId } = unwrap(await messaging.sendMessage(scout, aSend({ idempotencyKey, media: [board] })));

    const again = unwrap(await messaging.sendMessage(scout, aSend({ idempotencyKey, media: [board] })));
    const other = refusalOf(await messaging.sendMessage(scout, aSend({ idempotencyKey, media: [mockup] })));
    const none = refusalOf(await messaging.sendMessage(scout, aSend({ idempotencyKey })));

    expect(again.messageId).toBe(messageId);
    expect(other.kind).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(none.kind).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(namesOf(messageId)).toEqual([{ mediaId: board, place: 1 }]);
  });
});

describe('passing a media file on (decision 0076, M5, scenario 16)', () => {
  it('lets a ship that received a message naming a file name it in a send to a third ship, copying nothing', async () => {
    // Given lookout received, by its type, a message naming scout's file.
    const board = await aFilePutBy(scout);
    unwrap(await messaging.sendMessage(scout, aSend({ selector: { kind: 'type', type: 'lookout' }, media: [board] })));
    unwrap(await messaging.receiveDeliveries(lookout, {}));
    const usage = structuredClone(core.state.mediaUsage);

    // When lookout names it in a send to argo.
    const { messageId } = unwrap(await messaging.sendMessage(lookout, aSend({ media: [board] })));

    // Then it is accepted, no file is copied and the usage is unchanged.
    expect(namesOf(messageId)).toEqual([{ mediaId: board, place: 1 }]);
    expect(core.state.mediaFiles).toHaveLength(1);
    expect(core.state.mediaUsage).toEqual(usage);
  });

  it('lets a ship that sent a message naming a file name it again', async () => {
    const board = await aFilePutBy(scout);
    unwrap(await messaging.sendMessage(scout, aSend({ selector: { kind: 'type', type: 'lookout' }, media: [board] })));
    unwrap(await messaging.receiveDeliveries(lookout, {}));
    unwrap(await messaging.sendMessage(lookout, aSend({ media: [board] })));

    expect(unwrap(await messaging.sendMessage(lookout, aSend({ selector: { kind: 'ship', shipId: scout.shipId }, media: [board] }))).messageId).toMatch(/^msg_/);
  });

  it('refuses a ship of the type a message naming the file went to before it received it', async () => {
    const board = await aFilePutBy(scout);
    unwrap(await messaging.sendMessage(scout, aSend({ selector: { kind: 'type', type: 'lookout' }, media: [board] })));

    expect(refusalOf(await messaging.sendMessage(lookout, aSend({ media: [board] }))).kind).toBe('MEDIA_NOT_FOUND');
  });
});

describe('a whole message read (decision 0076, R7, scenario 20)', () => {
  it('answers only metadata, including unnamed files and their place order, on every delivery and exchange read', async () => {
    const board = await aFilePutBy(scout);
    const unnamed = unwrap(await messaging.putMedia(scout, { bytes: inChunks(someBytes(4)), contentType: 'image/jpeg', length: 4, idempotencyKey: newKey() })).mediaId;
    const { messageId } = unwrap(await messaging.sendMessage(scout, aSend({ selector: { kind: 'type', type: 'lookout' }, media: [unnamed, board] })));
    const expected = [{ id: unnamed, name: null, contentType: 'image/jpeg', bytes: 4 }, { id: board, name: 'board.png', contentType: 'image/png', bytes: 10 }];

    const received = unwrap(await messaging.receiveDeliveries(lookout, {}));
    const deliveryId = received.deliveries[0]?.deliveryId ?? core.ids('delivery');
    unwrap(await messaging.acknowledgeDelivery(lookout, { deliveryId }));
    const reread = unwrap(await messaging.readDelivery(lookout, { deliveryId }));
    const record = unwrap(await messaging.readRecord(lookout, {}));
    const exchange = unwrap(await messaging.readExchange(lookout, { otherShipId: scout.shipId }));
    const pushedMessage = unwrap(await messaging.sendMessage(scout, aSend({ selector: { kind: 'ship', shipId: lookout.shipId }, media: [unnamed, board] })));
    const pushed = unwrap(await messaging.pushReceiveDeliveries(lookout, {}));

    expect(received.deliveries).toMatchObject([{ messageId, media: expected }]);
    expect(reread).toMatchObject({ messageId, media: expected });
    expect(record.items).toMatchObject([{ messageId, media: expected }]);
    expect(exchange.items).toMatchObject([{ messageId, media: expected }]);
    expect(pushed.deliveries).toMatchObject([{ messageId: pushedMessage.messageId, media: expected }]);
  });
});

describe('a send to a label and a meeting contribution naming a file (decision 0076, R6, scenario 17)', () => {
  it('stores the names of a send to a label, as of a send to one ship', async () => {
    unwrap(await registryUseCases(core).defineLabel(argo, { key: 'team', values: ['bridge'] }));
    const valueId = valueIdOf(core, { key: 'team', value: 'bridge' });
    unwrap(await registryUseCases(core).assignLabel(argo, { shipId: lookout.shipId, valueId }));
    const board = await aFilePutBy(scout);

    const { messageId } = unwrap(await messaging.sendMessage(scout, aSend({ selector: { kind: 'label', valueIds: [valueId] }, media: [board] })));

    expect(namesOf(messageId)).toEqual([{ mediaId: board, place: 1 }]);
    expect(unwrap(await messaging.receiveDeliveries(lookout, {})).deliveries).toMatchObject([{ messageId, media: [{ id: board, name: 'board.png', contentType: 'image/png', bytes: 10 }] }]);
  });

  it('stores the names of a meeting contribution, and lets each participant that received it pass the file on', async () => {
    const { meetingId } = unwrap(await messaging.openMeeting(scout, { ships: [{ shipId: lookout.shipId }], idempotencyKey: newKey(), model: SESSION_MODEL }));
    const board = await aFilePutBy(scout);

    const { messageId } = unwrap(await messaging.sendMessage(scout, aSend({ selector: { kind: 'meeting', meetingId }, media: [board] })));
    const received = unwrap(await messaging.receiveDeliveries(lookout, { max: 10 }));
    const expected = [{ id: board, name: 'board.png', contentType: 'image/png', bytes: 10 }];
    expect(received.deliveries.find((delivery) => delivery.messageId === messageId)).toMatchObject({ media: expected });
    for (const participant of [scout, lookout]) {
      expect(unwrap(await messaging.readMeeting(participant, { meetingId, limit: 20 })).contributions.items).toMatchObject([{ messageId, media: expected }]);
    }

    expect(namesOf(messageId)).toEqual([{ mediaId: board, place: 1 }]);
    expect(unwrap(await messaging.sendMessage(lookout, aSend({ media: [board] }))).messageId).toMatch(/^msg_/);
  });
});

describe('a question and a step naming media (decision 0076, R6, scenario 18)', () => {
  const question = { id: '0b8f4c1e-3c55-4d4f-9a52-6c1f1f7f2a10', title: 'Which header?', context: 'The mockup is attached', options: [{ key: 1, label: 'Left', detail: 'The header on the left' }] };
  const step = { id: '6a1d0e2b-58c4-4f0a-8b0f-3c2e7a9d4b11', title: 'Sign the release', why: 'The screenshot shows the form' };

  it('sends a question naming a mockup, its payload the question alone, with the names stored and MessageAccepted carrying them', async () => {
    const mockup = await aFilePutBy(scout);

    const { messageId } = unwrap(
      await messaging.sendFormattedMessage(scout, { selector: { kind: 'ship', shipId: argoId }, model: SESSION_MODEL, idempotencyKey: newKey(), message: { kind: 'question', question }, media: [mockup] }),
    );

    const payload = core.state.messages.find((held) => held.id === messageId)?.payload;
    expect(typeof payload === 'string' ? JSON.parse(payload) : payload).toEqual(question);
    expect(namesOf(messageId)).toEqual([{ mediaId: mockup, place: 1 }]);
    expect(unwrap(await historyUseCases(core).readMessage(argo, { messageId }))).toMatchObject({ media: [{ id: mockup, name: 'board.png', contentType: 'image/png', bytes: 10 }] });
    expect(core.state.events.find((event) => event.type === 'MessageAccepted' && event.messageId === messageId)?.details).toMatchObject({ media: mockup });
  });

  it('sends a step naming a screenshot', async () => {
    const screenshot = await aFilePutBy(scout);

    const { messageId } = unwrap(
      await messaging.sendFormattedMessage(scout, { selector: { kind: 'ship', shipId: argoId }, model: SESSION_MODEL, idempotencyKey: newKey(), message: { kind: 'step', step }, media: [screenshot] }),
    );

    expect(namesOf(messageId)).toEqual([{ mediaId: screenshot, place: 1 }]);
  });

  it('refuses a question naming a file the asker may not name MEDIA_NOT_FOUND, sending nothing', async () => {
    const lookoutsFile = await aFilePutBy(lookout);

    const refusal = refusalOf(
      await messaging.sendFormattedMessage(scout, { selector: { kind: 'ship', shipId: argoId }, model: SESSION_MODEL, idempotencyKey: newKey(), message: { kind: 'question', question }, media: [lookoutsFile] }),
    );

    expect(refusal).toEqual({ kind: 'MEDIA_NOT_FOUND', message: NOT_FOUND });
    expect(core.state.messages).toEqual([]);
  });
});

describe('a resend of a message naming media (decision 0076, R9)', () => {
  /** A message from scout naming the files, that lookout's crew received until it became undeliverable. */
  async function undeliverableNaming(media: MediaId[]) {
    const { messageId } = unwrap(await messaging.sendMessage(scout, aSend({ selector: { kind: 'ship', shipId: lookout.shipId }, media })));
    for (let claim = 1; claim <= UNDELIVERABLE_AT_ATTEMPT; claim += 1) {
      unwrap(await messaging.receiveDeliveries(lookout, {}));
    }
    const delivery = core.state.deliveries.find((held) => held.messageId === messageId);
    expect(delivery?.state).toBe('undeliverable');
    return { messageId, deliveryId: delivery?.id ?? core.ids('delivery') };
  }

  it('names what the original named, in its order, copying nothing', async () => {
    const board = await aFilePutBy(scout, 1);
    const mockup = await aFilePutBy(scout, 2);
    const original = await undeliverableNaming([mockup, board]);

    const { messageId } = unwrap(await messaging.resendDelivery(argo, { deliveryId: original.deliveryId }));

    expect(messageId).not.toBe(original.messageId);
    expect(namesOf(messageId)).toEqual([
      { mediaId: mockup, place: 1 },
      { mediaId: board, place: 2 },
    ]);
    expect(core.state.mediaFiles).toHaveLength(2);
    expect(core.state.events.find((event) => event.type === 'MessageAccepted' && event.messageId === messageId)?.details).toMatchObject({ media: `${mockup},${board}` });
  });

  it('answers a second resend of the delivery with the first one\'s message, naming nothing again', async () => {
    const board = await aFilePutBy(scout);
    const original = await undeliverableNaming([board]);
    const { messageId } = unwrap(await messaging.resendDelivery(argo, { deliveryId: original.deliveryId }));

    const again = unwrap(await messaging.resendDelivery(argo, { deliveryId: original.deliveryId }));

    expect(again.messageId).toBe(messageId);
    expect(namesOf(messageId)).toEqual([{ mediaId: board, place: 1 }]);
  });

  it('names nothing on the resend of a message that named nothing', async () => {
    const { messageId: originalId } = unwrap(await messaging.sendMessage(scout, aSend({ selector: { kind: 'ship', shipId: lookout.shipId } })));
    for (let claim = 1; claim <= UNDELIVERABLE_AT_ATTEMPT; claim += 1) {
      unwrap(await messaging.receiveDeliveries(lookout, {}));
    }
    const deliveryId = core.state.deliveries.find((held) => held.messageId === originalId)?.id ?? core.ids('delivery');

    const { messageId } = unwrap(await messaging.resendDelivery(argo, { deliveryId }));

    expect(namesOf(messageId)).toEqual([]);
  });
});

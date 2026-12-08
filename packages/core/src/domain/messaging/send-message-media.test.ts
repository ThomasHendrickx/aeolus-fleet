import type { FleetId, MediaId, ShipId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { agentCaller, crewAboard, hostedFleet, initialiseFleet, messagingUseCases, operatorCaller, registryUseCases, SESSION_MODEL } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { inChunks, someBytes } from '../../../test/support/media-bytes.js';
import { newKey } from '../../testing/keys.js';
import { refusalOf, unwrap } from '../../testing/result.js';
import type { Crew, ShipCaller } from '../shared/caller.js';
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

beforeEach(async () => {
  core = createInMemoryCore(NOW);
  const fleet = await initialiseFleet(core);
  ({ fleetId, operatorShipId: argoId } = fleet);
  const registry = registryUseCases(core);
  const argo = operatorCaller(fleet);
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

function namesOf(messageId: string) {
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

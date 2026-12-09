import type { FleetId, MediaId, MessageId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { readReachOf } from '../../../test/support/core-fixtures.js';
import { historyScenario, type HistoryScenario } from '../../../test/support/history-scenario.js';
import { inChunks, someBytes } from '../../../test/support/media-bytes.js';
import { newKey } from '../../testing/keys.js';
import { unwrap } from '../../testing/result.js';
import { createCloseHealthSnapshots } from '../shared/close-health-snapshots.js';
import { createPruneHistory } from '../shared/prune-history.js';
import { createFetchMedia } from './fetch-media.js';
import { mediaTransfers } from './media-transfers.js';
import { createRemoveUnusedMedia } from './remove-unused-media.js';

// The pruning pass (decision 0066) and the media files the messages it lets
// go name (decision 0076; the media design, R10, scenarios 28 to 30).

const DAY_MS = 24 * 60 * 60 * 1000;

let scene: HistoryScenario;
let failures: { fleetId: FleetId; error: unknown }[];

beforeEach(async () => {
  scene = await historyScenario();
  failures = [];
});

function retainFor(days: number): void {
  scene.core.state.fleetLimitSettings.push({
    fleetId: scene.fleetId,
    ships: { kind: 'default' },
    dailyMessages: { kind: 'default' },
    schedulesPerShip: { kind: 'default' },
    minimumScheduleInterval: { kind: 'default' },
    mediaStorage: { kind: 'default' },
    retention: { kind: 'fleet', days },
  });
}

/** The 30 second pass as it runs: the snapshot close, then the pruning pass. */
async function pass(): Promise<void> {
  const { core } = scene;
  await createCloseHealthSnapshots({ fleets: core.fleets, uow: core.uow, clock: core.clock })();
  await createPruneHistory({ fleets: core.fleets, uow: core.uow, clock: core.clock, ids: core.ids })((fleetId, error) => failures.push({ fleetId, error }));
  expect(failures).toEqual([]);
}

function isKept(messageId: MessageId): boolean {
  return scene.core.state.messages.some((message) => message.id === messageId);
}

function pruned() {
  return scene.core.state.events.filter((event) => event.type === 'HistoryPruned');
}

describe('the pruning pass and the media files its messages name (decision 0076, R10)', () => {
  const KB = 1024;

  async function aStoredFile(bytes: number, seed = 1): Promise<MediaId> {
    const content = someBytes(bytes, seed);
    return unwrap(await scene.messaging.putMedia(scene.scout, { bytes: inChunks(content), contentType: 'image/png', length: bytes, idempotencyKey: newKey() })).mediaId;
  }

  async function aFinishedMessageNaming(media: MediaId[]): Promise<MessageId> {
    const messageId = await scene.send(scene.scout, { to: { kind: 'ship', shipId: scene.planner.shipId }, media });
    await scene.receive(scene.planner);
    await scene.ack(scene.planner, messageId);
    return messageId;
  }

  function removeUnusedMedia() {
    const { core } = scene;
    return createRemoveUnusedMedia({ uow: core.uow, clock: core.clock, ids: core.ids, store: core.mediaStore.store, mediaFiles: core.mediaFiles })();
  }

  function filesOfFleet() {
    return scene.core.state.mediaFiles.map((file) => ({ id: file.id, state: file.state }));
  }

  it('lets a file only a pruned message named go with it: its name, its row and its object, the usage down by its bytes and HistoryPruned counting it (scenario 28)', async () => {
    // Given a finished message past the fleet's retention that alone names a file, beside a file no message names yet.
    retainFor(30);
    const mediaId = await aStoredFile(400 * KB);
    const messageId = await aFinishedMessageNaming([mediaId]);
    scene.core.clock.advance(31 * DAY_MS);

    // When the pruning pass runs, then the removal of media.
    await pass();
    await removeUnusedMedia();

    // Then the message, the name, the media file and its object are gone, and the usage and HistoryPruned say so.
    expect(isKept(messageId)).toBe(false);
    expect(scene.core.state.messageMedia).toEqual([]);
    expect(filesOfFleet()).toEqual([]);
    expect(await scene.core.mediaStore.keys()).toEqual([]);
    expect(scene.core.state.mediaUsage).toEqual([{ fleetId: scene.fleetId, files: 0, bytes: 0 }]);
    expect(pruned().map((event) => event.details)).toEqual([expect.objectContaining({ messages: 1, mediaFiles: 1, mediaBytes: 400 * KB })]);
  });

  it('marks the file removed in the pruning batch itself, so no send names it after the batch commits (scenario 28)', async () => {
    retainFor(30);
    const mediaId = await aStoredFile(10);
    await aFinishedMessageNaming([mediaId]);
    scene.core.clock.advance(31 * DAY_MS);

    await pass();

    expect(filesOfFleet()).toEqual([{ id: mediaId, state: 'removed' }]);
    expect(scene.core.state.mediaUsage).toEqual([{ fleetId: scene.fleetId, files: 0, bytes: 0 }]);
  });

  it("keeps a file a kept message also names, and the kept message's readers fetch it (scenario 29)", async () => {
    // Given a file named by a message past the retention and by a younger one.
    retainFor(30);
    const mediaId = await aStoredFile(10);
    const old = await aFinishedMessageNaming([mediaId]);
    scene.core.clock.advance(20 * DAY_MS);
    const kept = await aFinishedMessageNaming([mediaId]);
    scene.core.clock.advance(11 * DAY_MS);

    // When the pruning pass runs, then the removal of media.
    await pass();
    await removeUnusedMedia();

    // Then the old message went, the file stays, and both readers of the kept one fetch it.
    expect(isKept(old)).toBe(false);
    expect(isKept(kept)).toBe(true);
    expect(filesOfFleet()).toEqual([{ id: mediaId, state: 'stored' }]);
    expect(scene.core.state.mediaUsage).toEqual([{ fleetId: scene.fleetId, files: 1, bytes: 10 }]);
    expect(pruned().map((event) => event.details)).toEqual([expect.objectContaining({ messages: 1, mediaFiles: 0, mediaBytes: 0 })]);
    const fetchMedia = createFetchMedia({ uow: scene.core.uow, readReach: readReachOf(scene.core), store: scene.core.mediaStore.store, transfers: mediaTransfers(8), sealing: scene.core.sealing, sealer: scene.core.mediaSealer });
    for (const reader of [scene.scout, scene.planner]) {
      expect((await fetchMedia(reader, { messageId: kept, mediaId })).isOk).toBe(true);
    }
  });

  it('keeps a message with an open delivery older than the retention, and its media (scenario 30)', async () => {
    retainFor(30);
    const mediaId = await aStoredFile(10);
    const messageId = await scene.send(scene.scout, { to: { kind: 'ship', shipId: scene.planner.shipId }, media: [mediaId] });
    scene.core.clock.advance(300 * DAY_MS);

    await pass();
    await removeUnusedMedia();

    expect(isKept(messageId)).toBe(true);
    expect(filesOfFleet()).toEqual([{ id: mediaId, state: 'stored' }]);
    expect(await scene.core.mediaStore.keys()).toHaveLength(1);
  });
});

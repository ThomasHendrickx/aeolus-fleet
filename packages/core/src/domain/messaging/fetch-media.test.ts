import { beforeEach, describe, expect, it } from 'vitest';

import { hostedFleet, agentCaller, modelOf, crewAboard, deliveryIdOf, readReachOf } from '../../../test/support/core-fixtures.js';
import { readReachScenario, type ReadReachScenario } from '../../../test/support/read-reach-scenario.js';
import { inChunks, someBytes } from '../../../test/support/media-bytes.js';
import { newKey } from '../../testing/keys.js';
import { refusalOf, unwrap } from '../../testing/result.js';
import { createFetchMedia, type FetchMedia } from './fetch-media.js';
import { mediaTransfers } from './media-transfers.js';

let scene: ReadReachScenario;
let fetchMedia: FetchMedia;
const bytes = someBytes(400, 1);

beforeEach(async () => {
  scene = await readReachScenario();
  fetchMedia = createFetchMedia({ uow: scene.core.uow, readReach: readReachOf(scene.core), store: scene.core.mediaStore.store, transfers: mediaTransfers(8), sealing: scene.core.sealing, sealer: scene.core.mediaSealer });
});

async function named() {
  const { mediaId } = unwrap(await scene.messaging.putMedia(scene.near, { bytes: inChunks(bytes), length: bytes.length, contentType: 'image/png', name: 'board.png', idempotencyKey: newKey() }));
  const { messageId } = unwrap(await scene.messaging.sendMessage(scene.near, { selector: { kind: 'ship', shipId: scene.far.shipId }, payload: '', media: [mediaId], idempotencyKey: newKey(), ...modelOf(scene.near) }));
  return { mediaId, messageId };
}

async function contents(result: Awaited<ReturnType<FetchMedia>>) {
  const file = unwrap(result);
  const chunks: Uint8Array[] = [];
  for await (const chunk of file.bytes) chunks.push(chunk);
  return { ...file, bytes: new Uint8Array(Buffer.concat(chunks)) };
}

describe('fetching named media (decision 0076)', () => {
  it('21: the recipient fetches exactly the bytes put, without event, attempt or state changes', async () => {
    const input = await named();
    const before = structuredClone(scene.core.state);

    const file = await contents(await fetchMedia(scene.far, input));

    expect(file).toMatchObject({ bytes, length: 400, contentType: 'image/png' });
    expect(scene.core.state).toEqual(before);
  });

  it('22: the sender fetches exactly the bytes put', async () => {
    const input = await named();
    expect((await contents(await fetchMedia(scene.near, input))).bytes).toEqual(bytes);
  });

  it('23: an unreached ship, another fleet, and the wrong message are refused identically', async () => {
    const input = await named();
    const other = await hostedFleet(scene.core, 'other@example.com');
    const messageId = await scene.send(scene.near, { kind: 'ship', shipId: scene.far.shipId });

    const refused = [
      refusalOf(await fetchMedia(scene.networking, input)),
      refusalOf(await fetchMedia(agentCaller({ fleetId: other.fleetId, shipId: other.operatorShipId }), input)),
      refusalOf(await fetchMedia(scene.far, { ...input, messageId })),
    ];

    expect(refused[0]).toMatchObject({ kind: 'MEDIA_NOT_FOUND' });
    expect(refused[1]).toEqual(refused[0]);
    expect(refused[2]).toEqual(refused[0]);
  });

  it('R8: a type recipient fetches only after its ship claims the delivery', async () => {
    const { mediaId } = unwrap(await scene.messaging.putMedia(scene.near, { bytes: inChunks(bytes), length: bytes.length, contentType: 'image/png', idempotencyKey: newKey() }));
    const { messageId } = unwrap(await scene.messaging.sendMessage(scene.near, { selector: { kind: 'type', type: 'keeper' }, payload: '', media: [mediaId], idempotencyKey: newKey(), ...modelOf(scene.near) }));
    const input = { mediaId, messageId };

    expect(refusalOf(await fetchMedia(scene.far, input))).toMatchObject({ kind: 'MEDIA_NOT_FOUND' });
    unwrap(await scene.messaging.receiveDeliveries(scene.far, { max: 1 }));
    expect((await contents(await fetchMedia(scene.far, input))).bytes).toEqual(bytes);
  });

  it('R8: a meeting participant reads the media named by a contribution', async () => {
    const { meetingId } = unwrap(await scene.messaging.openMeeting(scene.near, { ships: [{ shipId: scene.far.shipId }], idempotencyKey: newKey(), ...modelOf(scene.near) }));
    const { mediaId } = unwrap(await scene.messaging.putMedia(scene.near, { bytes: inChunks(bytes), length: bytes.length, contentType: 'image/png', idempotencyKey: newKey() }));
    const { messageId } = unwrap(await scene.messaging.sendMessage(scene.near, { selector: { kind: 'meeting', meetingId }, payload: '', media: [mediaId], idempotencyKey: newKey(), ...modelOf(scene.near) }));

    expect((await contents(await fetchMedia(scene.far, { mediaId, messageId }))).bytes).toEqual(bytes);
    expect(refusalOf(await fetchMedia(scene.networking, { mediaId, messageId }))).toMatchObject({ kind: 'MEDIA_NOT_FOUND' });
  });

  it('24: a fleet reader within read reach fetches; outside reach is refused', async () => {
    const input = await named();
    await scene.readRulesApply();

    expect((await contents(await fetchMedia(scene.reader, { ...input, door: 'fleet' }))).bytes).toEqual(bytes);
    const { mediaId } = unwrap(await scene.messaging.putMedia(scene.far, { bytes: inChunks(bytes), length: bytes.length, contentType: 'image/png', idempotencyKey: newKey() }));
    const { messageId } = unwrap(await scene.messaging.sendMessage(scene.far, { selector: { kind: 'ship', shipId: scene.argo.shipId }, payload: '', media: [mediaId], idempotencyKey: newKey(), ...modelOf(scene.far) }));
    expect(refusalOf(await fetchMedia(scene.reader, { mediaId, messageId, door: 'fleet' }))).toMatchObject({ kind: 'MEDIA_NOT_FOUND' });
  });

  it('25: a new crew receives and fetches the same file after the first lease ends', async () => {
    const input = await named();
    unwrap(await scene.messaging.receiveDeliveries(scene.far, { max: 1 }));
    unwrap(await scene.registry.releaseShip(scene.argo, { shipId: scene.far.shipId }));
    const next = crewAboard(scene.core, scene.far);

    unwrap(await scene.messaging.receiveDeliveries(next, { max: 1 }));
    expect((await contents(await fetchMedia(next, input))).bytes).toEqual(bytes);
  });

  it('26: a handled message still makes the file available', async () => {
    const input = await named();
    const deliveryId = deliveryIdOf(scene.core, input.messageId);
    unwrap(await scene.messaging.receiveDeliveries(scene.far, { max: 1 }));
    unwrap(await scene.messaging.acknowledgeDelivery(scene.far, { deliveryId }));
    unwrap(await scene.messaging.reportHandled(scene.far, { deliveryId }));

    expect((await contents(await fetchMedia(scene.far, input))).bytes).toEqual(bytes);
  });

  it('27: when the store does not answer the fetch is refused and the delivery unchanged', async () => {
    const input = await named();
    const before = structuredClone(scene.core.state);
    scene.core.mediaStore.goDown();

    expect(refusalOf(await fetchMedia(scene.far, input))).toMatchObject({ kind: 'MEDIA_STORE_UNAVAILABLE' });

    expect(scene.core.state).toEqual(before);
  });
});

describe('a named object lost from the store (R8)', () => {
  it('logs the loss without its name or bytes and refuses MEDIA_LOST without changing the delivery', async () => {
    const input = await named();
    const losses: unknown[] = [];
    const fetch = createFetchMedia({
      uow: scene.core.uow,
      readReach: readReachOf(scene.core),
      store: scene.core.mediaStore.store,
      sealing: scene.core.sealing,
      sealer: scene.core.mediaSealer,
      transfers: mediaTransfers(8),
      logLostMedia: (facts: unknown) => { losses.push(facts); },
    });
    unwrap(await scene.core.mediaStore.store.delete([{ fleetId: scene.near.fleetId, mediaId: input.mediaId, number: 1 }]));
    const before = structuredClone(scene.core.state);

    expect(refusalOf(await fetch(scene.far, input))).toMatchObject({ kind: 'MEDIA_LOST' });

    expect(losses).toEqual([{ fleetId: scene.near.fleetId, ...input }]);
    expect(scene.core.state).toEqual(before);
  });
});

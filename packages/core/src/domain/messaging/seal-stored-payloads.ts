import { payloadBytes, type FleetId, type IdGenerator } from '@aeolus-fleet/common';

import type { Clock } from '../shared/clock.js';
import { recordEvent, SYSTEM, type EventLog } from '../shared/events.js';
import { err, ok, type Result } from '../shared/result.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import { withDataKeys, type DataKeysNeeded, type PayloadSealing } from './data-keys.js';
import type { DataKey } from './payload-sealer.js';
import { abandonedObject, claimSealing, isClaimedBy, isClaimStanding, objectOf, sealStoredFile, type MediaFile } from './media-file.js';
import type { MediaSealer } from './media-sealer.js';
import type { MediaByteStream, MediaStore } from './media-store.js';
import type { FleetSealingRepository, MediaFileRepository, MediaUsageRepository, RequestHasher, SealedPayloads, SealedRowPayload, SealingCursor } from './ports.js';
import type { Message } from './message.js';
import type { Schedule } from './schedule.js';
import { sendRequestText } from './send-request.js';

/** How many messages, and how many schedules, one batch seals at most: each batch stays one short transaction. */
export const SEALING_BATCH = 200;
/** How long one fleet's pass seals before it leaves the rest to the next pass, so the 30 second pass goes on. */
export const SEALING_BUDGET_MS = 10_000;

export interface SealStoredPayloadsTx {
  sealings: FleetSealingRepository;
  mediaFiles: Pick<MediaFileRepository, 'toSeal' | 'storesPlainMedia' | 'findForUpdate' | 'save'>;
  mediaUsage: Pick<MediaUsageRepository, 'findForUpdate'>;
  events: EventLog;
}

/** How many media files one round of the pass seals before it looks again: each file one short unit of work. */
export const MEDIA_SEALING_BATCH = 20;

/** What the pass seals a fleet's plain media with: the media store and the sealer, on a server that has a store. */
export interface MediaSealingDeps {
  store: MediaStore | undefined;
  sealer: MediaSealer;
}

/** Seals every sealing fleet's plain payloads; `onFleetError` (the pass always gives it) is told of a fleet whose pass threw, and the pass goes on with the next fleet. */
export type SealStoredPayloads = (onFleetError?: (fleetId: FleetId, error: unknown) => void) => Promise<void>;

/** What one batch did: more may be left after its cursor, or none is; or the fleet's sealing is another server's now. */
type Batch = { kind: 'more'; after: SealingCursor | null; sealed: number } | { kind: 'done'; sealed: number } | { kind: 'skipped' };

/**
 * Use case: the sealing pass (decision 0068, B5), run by core in the 30
 * second pass, never through the API. A fleet that turned sealing on with
 * payloads stored plain reads sealing; the pass seals them in batches, each
 * one unit of work under the fleet's sealing lock taken with try: it reads
 * the plain messages after its cursor and the plain schedules, skipping rows
 * another unit of work holds, and stores each sealed for its own row under
 * the current data key, its plain byte count kept, and its request hash
 * made again without the payload (B10), from what the row holds: the
 * selector as resolved, the content type and what it answers, so a copy
 * confirms no guessed payload. The data key is unwrapped
 * outside the unit of work; with the company key cut off the pass waits and
 * seals nothing (B12). Once a batch finds none left, one unit of work holds
 * the fleet and finds none stored plain: the fleet reads sealed and
 * FleetPayloadsSealed is written; a row skipped or committed meanwhile
 * leaves it sealing for the next pass. Each batch's count is added to the
 * fleet's progress once it committed. A pass whose time budget is spent
 * leaves the rest to the next one.
 *
 * After the payloads, the fleet's plain media files (decision 0076, R17):
 * each file's object is read and written again sealed under the current data
 * key as its next object, outside every unit of work, with the check value
 * of its plain bytes under that key; then one unit of work, holding the
 * file, swaps its row to the sealed object when it is still the stored plain
 * file it was, and the plain object is deleted after. A file removed or
 * sealed meanwhile keeps its row, and the new object is deleted. A store
 * that does not answer leaves the fleet sealing for the next pass. The fleet
 * reads sealed only once no plain payload and no plain media file is left,
 * found holding its media usage, which a put holds to store a file.
 */
export function createSealStoredPayloads(deps: {
  sealings: Pick<FleetSealingRepository, 'sealingFleetIds' | 'countSealed'>;
  uow: UnitOfWork<SealStoredPayloadsTx>;
  clock: Clock;
  ids: IdGenerator;
  hasher: RequestHasher;
  sealing: PayloadSealing;
  /** The fleets' media, on a server that may hold some. */
  media?: MediaSealingDeps;
  batch?: number;
  budgetMs?: number;
}): SealStoredPayloads {
  const batchSize = deps.batch ?? SEALING_BATCH;
  const budgetMs = deps.budgetMs ?? SEALING_BUDGET_MS;

  const sealBatch = (fleetId: FleetId, after: SealingCursor | null) =>
    withDataKeys({ sealing: deps.sealing, fleetId }, (held) =>
      deps.uow.run(async (tx): Promise<Result<Batch, DataKeysNeeded>> => {
        const { sealings } = tx;
        if (!(await sealings.tryLockSealing(fleetId))) {
          return ok({ kind: 'skipped' });
        }
        const currentDataKeyId = await sealings.currentDataKeyId(fleetId);
        if (currentDataKeyId === undefined) {
          return ok({ kind: 'skipped' });
        }
        const key = held.keys.get(currentDataKeyId);
        if (key === undefined) {
          return err({ kind: 'dataKeysNeeded', dataKeyIds: [currentDataKeyId] });
        }
        const plain = await sealings.plainPayloads(fleetId, { after, limit: batchSize });
        const seal = (row: { fleetId: FleetId; rowId: Message['id'] | Schedule['id'] }, payload: string) => ({ sealed: held.sealer.seal({ key, row }, payload), plainBytes: payloadBytes(payload) });
        const queuedWords = (plain.queuedWords ?? []).map(({ id, payload }) => ({ id, payload: seal({ fleetId, rowId: id }, payload) }));
        const sealed: SealedPayloads = {
          ...(queuedWords.length === 0 ? {} : { queuedWords }),
          messages: plain.messages.flatMap((message) => sealedMessageRow({ hasher: deps.hasher, key, seal }, message)),
          schedules: plain.schedules.flatMap((schedule) => sealedScheduleRow({ hasher: deps.hasher, key, seal }, schedule)),
        };
        await sealings.sealPayloads(fleetId, sealed);
        const last = plain.messages.at(-1);
        const isMoreLeft = plain.messages.length === batchSize || plain.schedules.length === batchSize || queuedWords.length === batchSize;
        const count = sealed.messages.length + sealed.schedules.length + queuedWords.length;
        return ok(isMoreLeft ? { kind: 'more', after: last === undefined ? after : { createdAt: last.createdAt, id: last.id }, sealed: count } : { kind: 'done', sealed: count });
      }),
    );

  // Holding the fleet waits for every unit of work that read it before the
  // switch, so a payload such a send stored plain is found here, never missed.
  const markSealedIfNoneLeft = (fleetId: FleetId) =>
    deps.uow.run(async (tx) => {
      const sealing = await tx.sealings.findForUpdate(fleetId);
      if (sealing?.state !== 'sealing' || (await tx.sealings.storesPlainPayload(fleetId))) {
        return ok(undefined);
      }
      // Held as a put holds it to store a file: a plain file a put stores meanwhile is found here, or its put finds the fleet sealing and stores nothing.
      await tx.mediaUsage.findForUpdate(fleetId);
      if (await tx.mediaFiles.storesPlainMedia(fleetId)) {
        return ok(undefined);
      }
      const at = deps.clock.now();
      await tx.sealings.markSealed(fleetId, at);
      await recordEvent({ events: tx.events, ids: deps.ids }, { fleetId, type: 'FleetPayloadsSealed', occurredAt: at, actor: SYSTEM });
      return ok(undefined);
    });

  /** Claims the file for this pass, deleting an abandoned claim's object first: the claim, or none when the file needs no sealing or another pass holds it. */
  const claimFile = async (store: MediaStore, file: MediaFile): Promise<Result<MediaFile | undefined, 'storeUnavailable'>> => {
    const abandoned = abandonedObject(file);
    if (abandoned !== undefined && !isClaimStanding(file, deps.clock.now())) {
      const deleted = await store.delete([abandoned]);
      if (!deleted.isOk) {
        return err('storeUnavailable');
      }
    }
    const claimed = await deps.uow.run(async (tx) => {
      const held = await tx.mediaFiles.findForUpdate(file.fleetId, file.id);
      // Claimed by another pass since it was read, sealed, or removed: left to whoever has it.
      if (held?.state !== 'stored' || held.dataKeyId !== null || held.sealingObjectNumber !== file.sealingObjectNumber || isClaimStanding(held, deps.clock.now())) {
        return ok(undefined);
      }
      const claim = claimSealing(held, deps.clock.now());
      await tx.mediaFiles.save(claim);
      return ok(claim);
    });
    return claimed.isOk ? ok(claimed.value) : ok(undefined);
  };

  /** Lets go of a claim this pass could not finish, its number kept so the next claim deletes what it wrote: false, as the store did not answer. */
  const releaseClaim = async (claim: MediaFile): Promise<false> => {
    await deps.uow.run(async (tx) => {
      const held = await tx.mediaFiles.findForUpdate(claim.fleetId, claim.id);
      if (isClaimedBy(held, claim)) {
        await tx.mediaFiles.save({ ...held, sealingClaimedAt: null });
      }
      return ok(undefined);
    });
    return false;
  };

  /** Deletes the plain object a swap left, then forgets it on the row: false when the store did not answer. */
  const deletePlain = async (store: MediaStore, file: MediaFile): Promise<boolean> => {
    const plainNumber = file.plainObjectNumber;
    if (plainNumber === null) {
      return true;
    }
    const deleted = await store.delete([{ ...objectOf(file), number: plainNumber }]);
    if (!deleted.isOk) {
      return false;
    }
    await deps.uow.run(async (tx) => {
      const held = await tx.mediaFiles.findForUpdate(file.fleetId, file.id);
      if (held?.plainObjectNumber === plainNumber) {
        await tx.mediaFiles.save({ ...held, plainObjectNumber: null });
      }
      return ok(undefined);
    });
    return true;
  };

  /**
   * Seals one plain file: claims an object number of its own in one unit of
   * work, writes the sealed object under it, then swaps the row to it, as
   * the row is then, when the claim still stands, keeping the plain object's
   * number on it; then deletes the plain object and forgets it. A claim that
   * no longer stands deletes its own object. False when the store did not
   * answer: what is left is on the row for the next pass.
   */
  const sealFile = async (media: { store: MediaStore; sealer: MediaSealer }, sealing: { key: DataKey; file: MediaFile }): Promise<boolean> => {
    const { store, sealer } = media;
    const { key, file } = sealing;
    if (file.dataKeyId !== null) {
      return deletePlain(store, file);
    }
    const claimed = await claimFile(store, file);
    if (!claimed.isOk) {
      return false;
    }
    const claim = claimed.value;
    if (claim?.sealingObjectNumber === null || claim === undefined) {
      return true;
    }
    const read = await store.read(objectOf(claim));
    if (!read.isOk) {
      return releaseClaim(claim);
    }
    const noncePrefix = sealer.noncePrefix();
    const running = sealer.checkValues(key).begin();
    const own = { ...objectOf(claim), number: claim.sealingObjectNumber };
    const written = await store.write(own, { bytes: sealer.seal({ key, file: { fleetId: claim.fleetId, mediaId: claim.id }, noncePrefix }, passing(read.value.bytes, running)), length: sealer.sealedLength(claim.bytes) });
    if (!written.isOk) {
      return releaseClaim(claim);
    }
    const checkValue = running.end();
    const swapped = await deps.uow.run(async (tx) => {
      const held = await tx.mediaFiles.findForUpdate(claim.fleetId, claim.id);
      if (!isClaimedBy(held, claim)) {
        return ok(undefined);
      }
      const sealed = sealStoredFile(held, { seal: { dataKeyId: key.id, noncePrefix }, checkValue });
      await tx.mediaFiles.save(sealed);
      return ok(sealed);
    });
    const sealed = swapped.isOk ? swapped.value : undefined;
    if (sealed === undefined) {
      // Its own object, which no other claim writes; the row keeps the claim's number if the delete fails.
      await store.delete([own]);
      return true;
    }
    return deletePlain(store, sealed);
  };

  /** Seals the fleet's plain media files and deletes the plain objects swaps left: true once none is left, false when the key or the store cannot be had or the budget is spent. */
  const sealMedia = async (fleetId: FleetId, startedAt: number): Promise<boolean> => {
    const store = deps.media?.store;
    const sealer = deps.media?.sealer;
    if (store === undefined || sealer === undefined) {
      return true;
    }
    for (;;) {
      const found = await deps.uow.run(async (tx) => ok({ currentDataKeyId: await tx.sealings.currentDataKeyId(fleetId), files: await tx.mediaFiles.toSeal(fleetId, MEDIA_SEALING_BATCH) }));
      if (!found.isOk) {
        return false;
      }
      const { currentDataKeyId, files } = found.value;
      if (files.length === 0) {
        return true;
      }
      if (currentDataKeyId === undefined) {
        return false;
      }
      const unwrapped = await deps.sealing.dataKeys.unwrap(fleetId, [currentDataKeyId]);
      const key = unwrapped.isOk ? unwrapped.value[0] : undefined;
      if (key === undefined) {
        // KEY_UNAVAILABLE: the pass waits for the company key (B12), as for payloads.
        return false;
      }
      for (const file of files) {
        if (!(await sealFile({ store, sealer }, { key, file }))) {
          return false;
        }
      }
      // A batch shorter than its size held every file left; one another pass holds is found plain when the fleet is checked, and stays for the next pass.
      if (files.length < MEDIA_SEALING_BATCH) {
        return true;
      }
      if (deps.clock.now().getTime() - startedAt >= budgetMs) {
        return false;
      }
    }
  };

  const sealFleet = async (fleetId: FleetId) => {
    const startedAt = deps.clock.now().getTime();
    let after: SealingCursor | null = null;
    for (;;) {
      const result = await sealBatch(fleetId, after);
      // KEY_UNAVAILABLE: the pass waits for the company key (B12) and tries next pass.
      const batch: Batch = result.isOk ? result.value : { kind: 'skipped' };
      if (batch.kind === 'skipped') {
        return;
      }
      // Counted after the batch commits, on its own: the batch then holds the
      // rows it seals and never the fleet's, which every send's events move.
      if (batch.sealed > 0) {
        await deps.sealings.countSealed(fleetId, batch.sealed);
      }
      if (batch.kind === 'done') {
        if (await sealMedia(fleetId, startedAt)) {
          await markSealedIfNoneLeft(fleetId);
        }
        return;
      }
      if (deps.clock.now().getTime() - startedAt >= budgetMs) {
        return;
      }
      after = batch.after;
    }
  };

  return async (onFleetError) => {
    for (const fleetId of await deps.sealings.sealingFleetIds()) {
      try {
        await sealFleet(fleetId);
      } catch (error) {
        onFleetError?.(fleetId, error);
      }
    }
  };
}

type Seal = (row: { fleetId: FleetId; rowId: Message['id'] | Schedule['id'] }, payload: string) => SealedRowPayload<Message['id']>['payload'];

/** A plain message sealed for its own row, with its request hash from its row, the payload left out. */
function sealedMessageRow(deps: { hasher: RequestHasher; key: DataKey; seal: Seal }, message: Message): SealedRowPayload<Message['id']>[] {
  if (typeof message.payload !== 'string') {
    return [];
  }
  const requestHash = deps.hasher.hash(sendRequestText({ callId: message.callId ?? undefined, selector: message.selector, payload: undefined, contentType: message.contentType, inReplyTo: message.inReplyToMessageId ?? undefined, isForced: false }));
  return [{ id: message.id, payload: deps.seal({ fleetId: message.fleetId, rowId: message.id }, message.payload), requestHash }];
}

/** A plain schedule sealed for its own row, with its request hash from its send, the payload left out, as a sealed schedule's. */
function sealedScheduleRow(deps: { hasher: RequestHasher; key: DataKey; seal: Seal }, schedule: Schedule): SealedRowPayload<Schedule['id']>[] {
  const { send } = schedule;
  if (typeof send.payload !== 'string') {
    return [];
  }
  const requestHash = deps.hasher.hash(sendRequestText({ selector: send.selector, payload: undefined, contentType: send.contentType, inReplyTo: send.inReplyTo ?? undefined, isForced: send.isForced }));
  return [{ id: schedule.id, payload: deps.seal({ fleetId: schedule.fleetId, rowId: schedule.id }, send.payload), requestHash }];
}

/** The bytes as they come, each chunk added to the check value on its way. */
async function* passing(bytes: MediaByteStream, running: { add(chunk: Uint8Array): void }): AsyncGenerator<Uint8Array> {
  for await (const chunk of bytes) {
    running.add(chunk);
    yield chunk;
  }
}

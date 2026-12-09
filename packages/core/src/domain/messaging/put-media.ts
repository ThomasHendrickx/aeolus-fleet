import type { DataKeyId, FleetId, IdGenerator, MediaId } from '@aeolus-fleet/common';

import type { AppliedLimitsTx } from '../registry/public.js';
import { actorOf, type ShipCaller } from '../shared/caller.js';
import type { Clock } from '../shared/clock.js';
import { refuse, type DomainError } from '../shared/errors.js';
import { recordEvent, type EventLog } from '../shared/events.js';
import { idempotencyKey } from '../shared/idempotency-key.js';
import { ok, type Result } from '../shared/result.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import { contentType } from './content-type.js';
import type { MediaCheckValues, RunningCheckValue } from './media-check-value.js';
import type { PayloadSealing } from './data-keys.js';
import { keyUnavailable } from './key-unavailable.js';
import { isSameRequest, keyReused, mediaLength, mediaName, objectOf, PUT_WRITE_DEADLINE_MS, repeatOfPut, startPut, storeMediaFile, type MediaFile, type MediaSeal, type PutRequest } from './media-file.js';
import type { MediaSealer } from './media-sealer.js';
import type { DataKey } from './payload-sealer.js';
import { withinMediaStorageLimit } from './media-storage-limit.js';
import type { MediaByteStream, MediaObjectContent, MediaStore } from './media-store.js';
import type { MediaTransfers } from './media-transfers.js';
import type { FleetSealingRepository, MediaFileRepository, MediaUsageRepository, PutKey } from './ports.js';

export interface PutMediaTx extends AppliedLimitsTx {
  mediaFiles: MediaFileRepository;
  mediaUsage: MediaUsageRepository;
  sealings: Pick<FleetSealingRepository, 'find' | 'currentDataKeyId'>;
  events: EventLog;
}

/** A media file to put: its bytes, and what its ship states of them. */
export interface MediaToPut {
  bytes: MediaByteStream;
  contentType: string;
  /** The exact number of bytes the stream gives. */
  length: number;
  name?: string | undefined;
  idempotencyKey: string;
}

export interface MediaPut {
  mediaId: MediaId;
}

export type PutMediaRefusal = DomainError<
  | 'MEDIA_NOT_AVAILABLE'
  | 'INVALID_CONTENT_TYPE'
  | 'INVALID_MEDIA_NAME'
  | 'INVALID_IDEMPOTENCY_KEY'
  | 'INVALID_MEDIA_LENGTH'
  | 'MEDIA_TOO_LARGE'
  | 'MEDIA_STORAGE_LIMIT'
  | 'MEDIA_LENGTH_MISMATCH'
  | 'MEDIA_STORE_UNAVAILABLE'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'MEDIA_TRANSFERS_BUSY'
  | 'KEY_UNAVAILABLE'
>;

export type PutMedia = (caller: ShipCaller, input: MediaToPut) => Promise<Result<MediaPut, PutMediaRefusal>>;

interface PutMediaDeps {
  uow: UnitOfWork<PutMediaTx>;
  clock: Clock;
  ids: IdGenerator;
  /** The media store; none on a server that has none, which takes no media. */
  store: MediaStore | undefined;
  /** The check values of a file stored plain: SHA-256. */
  checkValues: MediaCheckValues;
  /** The fleets' data keys, unwrapped outside every unit of work, for a sealed fleet's puts (R17). */
  sealing: PayloadSealing;
  sealer: MediaSealer;
  /** The media transfers the server carries at once: a put is one from before its first check that reads the database until it ends. */
  transfers: MediaTransfers;
}

/**
 * Use case: a ship puts a media file in its fleet (decision 0076; the media
 * design, R3 to R5). Checked before a byte is read: that the server has a
 * media store, what the ship states of the file and that it is at most 25 MB.
 * In a sealed fleet the data key is unwrapped then too, outside every unit
 * of work: the current one for a new file, the original's for a repeat; a
 * key that cannot be had refuses KEY_UNAVAILABLE before a byte is read (R17).
 * A key the ship stored a media file with before is a repeat: the body
 * is read, never stored, and the same content type, name and bytes answer
 * the original id, whatever the fleet's media storage limit, since a repeat
 * stores nothing.
 *
 * Else the fleet's media bytes with the file must stay within its media
 * storage limit, checked before a byte is read too. Then one unit of work
 * writes a put in progress with a new media id; the body is streamed to the
 * media store, outside any unit of work, sealed in a sealed fleet, its check
 * value made of the plain bytes as they pass (an HMAC under the data key in a
 * sealed fleet, so the database holds no fingerprint of them);
 * and one unit of work, holding the fleet's media usage so the fleet's puts
 * commit one at a time, checks the limit again, marks the media file
 * stored, adds it to the usage and writes MediaStored. The id is answered
 * only after that commit.
 *
 * A put that fails stores no media file: a body that is not its stated
 * length and a store that does not answer leave the put in progress to the
 * pass that removes it. A put slower than that pass's hour finds its put in
 * progress removed, stores nothing and removes its own object. Of two puts that together pass the limit the first
 * to commit is stored; the other is refused, and removes its own object. Of
 * two puts with one key at once the first to commit wins; the other answers
 * it as a repeat does, storing nothing more, and removes its own object. A
 * put that went plain and finds its fleet turned sealing on meanwhile stores
 * nothing either, so it is put again sealed.
 */
export function createPutMedia(deps: PutMediaDeps): PutMedia {
  return async (caller, input) => {
    const { store } = deps;
    if (store === undefined) {
      return refuse('MEDIA_NOT_AVAILABLE', 'This server has no media store, so it takes no media');
    }
    const request = checkedPut(input);
    if (!request.isOk) {
      return request;
    }
    const transfer = deps.transfers.start();
    if (transfer === undefined) {
      return refuse('MEDIA_TRANSFERS_BUSY', 'The server carries as many media transfers as it takes at once; nothing was stored. Put it again with the same idempotency key.');
    }
    try {
      return await transferred({ ...deps, store }, { caller, input, request: request.value });
    } finally {
      transfer.end();
    }
  };
}

/** A put the server carries: from its first check that reads the database to its answer. */
async function transferred(
  deps: PutMediaDeps & { store: MediaStore },
  asked: { caller: ShipCaller; input: MediaToPut; request: PutRequest },
): Promise<Result<MediaPut, PutMediaRefusal>> {
  const { store } = deps;
  const { caller, input, request } = asked;
  const { fleetId, shipId } = caller;
  const key: PutKey = { fleetId, shipId, idempotencyKey: request.idempotencyKey };
  const content: MediaObjectContent = { bytes: input.bytes, length: request.bytes };

  const found = await deps.uow.run(async (tx): Promise<Result<{ original: MediaFile | undefined; currentDataKeyId: DataKeyId | undefined }, DomainError<'MEDIA_STORAGE_LIMIT'>>> => {
    const currentDataKeyId = await tx.sealings.currentDataKeyId(fleetId);
    const stored = await tx.mediaFiles.findStoredByIdempotencyKey(key);
    if (stored !== undefined) {
      return ok({ original: stored, currentDataKeyId });
    }
    const fits = await withinMediaStorageLimit(tx, { fleetId, used: (await tx.mediaUsage.find(fleetId)).bytes, size: content.length });
    return fits.isOk ? ok({ original: undefined, currentDataKeyId }) : fits;
  });
  if (!found.isOk) {
    return found;
  }
  const { original, currentDataKeyId } = found.value;
  if (original !== undefined) {
    const originalKey = await dataKeyOf(deps, { fleetId, dataKeyId: original.dataKeyId });
    if (!originalKey.isOk) {
      return originalKey;
    }
    return repeat({ checkValues: checkValuesOf(deps, originalKey.value) }, { original, request: request, content });
  }
  const dataKey = await dataKeyOf(deps, { fleetId, dataKeyId: currentDataKeyId ?? null });
  if (!dataKey.isOk) {
    return dataKey;
  }
  const seal: MediaSeal | null = dataKey.value === undefined ? null : { dataKeyId: dataKey.value.id, noncePrefix: deps.sealer.noncePrefix() };

  const put = startPut({ id: deps.ids('media'), fleetId, shipId, request: request, at: deps.clock.now(), seal });
  // Held as turning sealing on and the sealing pass's last check hold it: a
  // plain put in progress is found by them, or finds the fleet sealing here
  // and stores nothing, so no plain object is left in a fleet that reads sealed.
  const created = await deps.uow.run(async (tx): Promise<Result<undefined, DomainError<'MEDIA_STORE_UNAVAILABLE'>>> => {
    await tx.mediaUsage.findForUpdate(fleetId);
    if (put.dataKeyId === null && (await tx.sealings.currentDataKeyId(fleetId)) !== undefined) {
      return sealingTurnedOn();
    }
    await tx.mediaFiles.create(put);
    return ok(undefined);
  });
  if (!created.isOk) {
    return created;
  }

  const running = checkValuesOf(deps, dataKey.value).begin();
  const plain = passing(content.bytes, running);
  // Stopped by the store past its deadline, so it is finished or stopped before the pass removes its put in progress.
  const withinMs = put.startedAt.getTime() + PUT_WRITE_DEADLINE_MS - deps.clock.now().getTime();
  const written = await store.write(
    objectOf(put),
    dataKey.value === undefined || seal === null
      ? { bytes: plain, length: content.length, withinMs }
      : { bytes: deps.sealer.seal({ key: dataKey.value, file: { fleetId, mediaId: put.id }, noncePrefix: seal.noncePrefix }, plain), length: deps.sealer.sealedLength(content.length), withinMs },
  );
  if (!written.isOk) {
    return written.error.kind === 'mediaLengthNotAsStated' ? notAsStated(content.length) : storeUnavailable();
  }
  const checkValue = running.end();

  const committed = await deps.uow.run(async (tx): Promise<Result<{ stored: MediaFile } | { winner: MediaFile }, DomainError<'MEDIA_STORAGE_LIMIT' | 'MEDIA_STORE_UNAVAILABLE'>>> => {
    const usage = await tx.mediaUsage.findForUpdate(fleetId);
    // Held from here, so the pass that removes old puts in progress skips it; one it took first is no longer in progress.
    if ((await tx.mediaFiles.findForUpdate(fleetId, put.id))?.state !== 'inProgress') {
      return refuse('MEDIA_STORE_UNAVAILABLE', 'The put took longer than 1 hour, so what it sent was removed: nothing is stored, put it again with the same idempotency key');
    }
    // Read after the usage is held, which turning sealing on holds too: the one that commits second sees the other.
    if (put.dataKeyId === null && (await tx.sealings.find(fleetId)) !== undefined) {
      return sealingTurnedOn();
    }
    const winner = await tx.mediaFiles.findStoredByIdempotencyKey(key);
    if (winner !== undefined) {
      return ok({ winner });
    }
    // Another put may have passed the limit since the first check: the usage is held from here.
    const fits = await withinMediaStorageLimit(tx, { fleetId, used: usage.bytes, size: put.bytes });
    if (!fits.isOk) {
      return fits;
    }
    const { state, events } = storeMediaFile(put, { checkValue, at: deps.clock.now(), actor: actorOf(caller) });
    await tx.mediaFiles.save(state);
    await tx.mediaUsage.save(fleetId, { files: usage.files + 1, bytes: usage.bytes + state.bytes });
    for (const event of events) {
      await recordEvent({ events: tx.events, ids: deps.ids }, event);
    }
    return ok({ stored: state });
  });
  if (!committed.isOk) {
    await discard({ uow: deps.uow, store }, put);
    return committed;
  }
  if ('stored' in committed.value) {
    return ok({ mediaId: committed.value.stored.id });
  }
  const { winner } = committed.value;
  // The winner's check value is under its own data key, which a new data key since may have made another: this put's bytes are read back from its own object to compare under it.
  const compared = winner.dataKeyId === put.dataKeyId ? ok(checkValue) : await checkValueUnder(deps, { put, dataKey: dataKey.value, winner });
  await discard({ uow: deps.uow, store }, put);
  if (!compared.isOk) {
    return compared;
  }
  const same = repeatOfPut(winner, { request, checkValue: compared.value });
  return same.isOk ? ok({ mediaId: same.value }) : same;
}

/**
 * The check value of a put's bytes under the winner's data key, or SHA-256
 * when the winner is plain: read back from the put's own object, unsealed
 * under the put's key when it is sealed.
 */
async function checkValueUnder(
  deps: PutMediaDeps & { store: MediaStore },
  of: { put: MediaFile; dataKey: DataKey | undefined; winner: MediaFile },
): Promise<Result<string, DomainError<'KEY_UNAVAILABLE' | 'MEDIA_STORE_UNAVAILABLE' | 'MEDIA_LENGTH_MISMATCH'>>> {
  const { put, dataKey, winner } = of;
  const winnerKey = await dataKeyOf(deps, { fleetId: winner.fleetId, dataKeyId: winner.dataKeyId });
  if (!winnerKey.isOk) {
    return winnerKey;
  }
  const read = await deps.store.read(objectOf(put));
  if (!read.isOk) {
    return storeUnavailable();
  }
  const plain = dataKey === undefined || put.noncePrefix === null ? read.value.bytes : deps.sealer.unseal({ key: dataKey, file: { fleetId: put.fleetId, mediaId: put.id }, noncePrefix: put.noncePrefix }, read.value.bytes);
  let checkValue: string | undefined;
  try {
    checkValue = await checkValueOf(checkValuesOf(deps, winnerKey.value), { bytes: plain, length: put.bytes });
  } catch {
    // The put's own object did not read back whole: as a store that failed.
    return storeUnavailable();
  }
  return checkValue === undefined ? notAsStated(put.bytes) : ok(checkValue);
}

function sealingTurnedOn(): Result<never, DomainError<'MEDIA_STORE_UNAVAILABLE'>> {
  return refuse('MEDIA_STORE_UNAVAILABLE', 'The fleet turned sealing on while the file was sent plain: nothing is stored, put it again with the same idempotency key');
}

/** Checks what a put states before a byte is read, so a refusal reads and stores nothing. */
function checkedPut(input: MediaToPut): Result<PutRequest, PutMediaRefusal> {
  const mediaType = contentType(input.contentType);
  if (!mediaType.isOk) {
    return mediaType;
  }
  const name = mediaName(input.name);
  if (!name.isOk) {
    return name;
  }
  const key = idempotencyKey(input.idempotencyKey);
  if (!key.isOk) {
    return key;
  }
  const bytes = mediaLength(input.length);
  if (!bytes.isOk) {
    return bytes;
  }
  return ok({ contentType: mediaType.value, name: name.value, bytes: bytes.value, idempotencyKey: key.value });
}

/**
 * A put with a key its ship stored a media file with before: another content
 * type, name or length is another put, refused before a byte is read; else
 * the body is read and its check value tells the same bytes from others.
 * Nothing is written.
 */
async function repeat(
  deps: Pick<PutMediaDeps, 'checkValues'>,
  put: { original: MediaFile; request: PutRequest; content: MediaObjectContent },
): Promise<Result<MediaPut, PutMediaRefusal>> {
  const { original, request, content } = put;
  if (!isSameRequest(original, request)) {
    return keyReused();
  }
  const checkValue = await checkValueOf(deps.checkValues, content);
  if (checkValue === undefined) {
    return notAsStated(content.length);
  }
  const same = repeatOfPut(original, { request, checkValue });
  return same.isOk ? ok({ mediaId: same.value }) : same;
}

/** The check value of a body read whole and kept nowhere; none when it is not its stated length. */
async function checkValueOf(checkValues: MediaCheckValues, content: MediaObjectContent): Promise<string | undefined> {
  const running = checkValues.begin();
  let taken = 0;
  for await (const chunk of content.bytes) {
    taken += chunk.length;
    if (taken > content.length) {
      return undefined;
    }
    running.add(chunk);
  }
  return taken === content.length ? running.end() : undefined;
}

/** The bytes as they come, each chunk added to the check value on its way. */
async function* passing(bytes: MediaByteStream, running: RunningCheckValue): AsyncGenerator<Uint8Array> {
  for await (const chunk of bytes) {
    running.add(chunk);
    yield chunk;
  }
}

/**
 * Removes a put in progress that is not stored: its object first, then its
 * row, so no object is left without one (R12). A store that does not answer
 * leaves both to the pass that removes puts in progress.
 */
async function discard(deps: { uow: UnitOfWork<PutMediaTx>; store: MediaStore }, put: MediaFile): Promise<void> {
  const deleted = await deps.store.delete([objectOf(put)]);
  if (!deleted.isOk) {
    return;
  }
  await deps.uow.run(async (tx) => {
    await tx.mediaFiles.removeInProgress(put.fleetId, put.id);
    return ok(undefined);
  });
}

/** The data key a file is sealed under, unwrapped outside every unit of work; none for a file stored plain. */
async function dataKeyOf(deps: Pick<PutMediaDeps, 'sealing'>, of: { fleetId: FleetId; dataKeyId: DataKeyId | null }): Promise<Result<DataKey | undefined, DomainError<'KEY_UNAVAILABLE'>>> {
  if (of.dataKeyId === null) {
    return ok(undefined);
  }
  const unwrapped = await deps.sealing.dataKeys.unwrap(of.fleetId, [of.dataKeyId]);
  if (!unwrapped.isOk) {
    return keyUnavailable(unwrapped.error);
  }
  const [dataKey] = unwrapped.value;
  return dataKey === undefined ? refuse('KEY_UNAVAILABLE', `The data key ${of.dataKeyId} is not held`) : ok(dataKey);
}

/** The check values of a file: an HMAC under its data key when sealed, SHA-256 when plain. */
function checkValuesOf(deps: Pick<PutMediaDeps, 'checkValues' | 'sealer'>, dataKey: DataKey | undefined): MediaCheckValues {
  return dataKey === undefined ? deps.checkValues : deps.sealer.checkValues(dataKey);
}

function notAsStated(length: number): Result<never, DomainError<'MEDIA_LENGTH_MISMATCH'>> {
  return refuse('MEDIA_LENGTH_MISMATCH', `The body is not the ${String(length)} bytes the put stated: nothing is stored, put it again with its exact length`);
}

function storeUnavailable(): Result<never, DomainError<'MEDIA_STORE_UNAVAILABLE'>> {
  return refuse('MEDIA_STORE_UNAVAILABLE', 'The media store did not take the file: nothing is stored, put it again with the same idempotency key');
}

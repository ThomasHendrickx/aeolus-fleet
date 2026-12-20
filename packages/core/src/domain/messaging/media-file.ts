/**
 * A media file (decision 0076): bytes a ship put in its fleet, kept in the
 * media store, with what the ship stated of them. A put starts it in
 * progress, before a byte reaches the store; it is a media file only once
 * stored, after the store holds every byte. The fleet never reads the bytes
 * and checks them against nothing but their stated length.
 */
import { MEDIA_FILE_MAX_BYTES, MEDIA_NAME_MAX_LENGTH, type DataKeyId, type FleetId, type MediaId, type ShipId } from '@aeolus-fleet/common';

import { refuse, type DomainError } from '../shared/errors.js';
import { SYSTEM, type Actor, type NewEvent } from '../shared/events.js';
import { ok, type Result } from '../shared/result.js';
import type { MediaObject } from './media-store.js';

const BYTES_PER_MB = 1024 * 1024;
/** The number of a media file's first object in the media store. */
const FIRST_OBJECT = 1;

/** Removed: its row stays until its object is deleted, so no object is left without one (R12). */
export type MediaFileState = 'inProgress' | 'stored' | 'removed';

/** How long a put in progress is kept before the pass removes it and whatever the store took of it (R11). */
export const PUT_IN_PROGRESS_KEPT_MS = 60 * 60 * 1000;

/** How long a stored media file no message named is kept before the pass removes it (R11). */
export const UNNAMED_KEPT_MS = 24 * 60 * 60 * 1000;

/** The time a stored media file no message named was stored before is removed at: one stored longer than 24 hours ago. */
export function unnamedCutoff(now: Date): Date {
  return new Date(now.getTime() - UNNAMED_KEPT_MS);
}

/**
 * How long after its put started a write of its bytes may store them (R17):
 * the store stops one still under way then, so every write is finished or
 * stopped well before its put in progress is removed, and no object comes
 * after its row is gone, nor a plain one after the fleet reads sealed.
 */
export const PUT_WRITE_DEADLINE_MS = 45 * 60 * 1000;

/** The time a put in progress started before is removed at: one started longer than an hour ago. */
export function putsInProgressCutoff(now: Date): Date {
  return new Date(now.getTime() - PUT_IN_PROGRESS_KEPT_MS);
}

export interface MediaFile {
  id: MediaId;
  fleetId: FleetId;
  /** The ship that put it. */
  shipId: ShipId;
  /** The ship's own key for this put. */
  idempotencyKey: string;
  state: MediaFileState;
  contentType: string;
  name: string | null;
  /** Its plain bytes, as its ship stated them and the store took them. */
  bytes: number;
  /** What tells a repeat of its key from a reuse (R5); none until stored. Never answered. */
  checkValue: string | null;
  /** The number of its object in the media store. */
  objectNumber: number;
  /** When its put started. */
  startedAt: Date;
  storedAt: Date | null;
  /** When a message first named it; none while no message did, which the pass removes it for after 24 hours (R11). */
  firstNamedAt: Date | null;
  /** In a sealed fleet, the data key its object is sealed under; none for a file stored plain (R17). */
  dataKeyId: DataKeyId | null;
  /** In a sealed fleet, the random prefix of its chunks' nonces. */
  noncePrefix: Uint8Array<ArrayBuffer> | null;
  /** The object number the sealing pass claimed to write its sealed object under; none while no sealing is under way. */
  sealingObjectNumber: number | null;
  /** When that claim was made: a claim older than {@link SEALING_CLAIM_MS} was abandoned. */
  sealingClaimedAt: Date | null;
  /** Once sealed by the pass, the number of the plain object it still has to delete; none once deleted (R17). */
  plainObjectNumber: number | null;
}

/** How long the sealing pass's claim on a file stands: far past the store's own timeouts, so a claim this old was abandoned. */
export const SEALING_CLAIM_MS = 10 * 60 * 1000;

/** How a media file's object is sealed: under a data key, with its nonce prefix (R17). */
export interface MediaSeal {
  dataKeyId: DataKeyId;
  noncePrefix: Uint8Array<ArrayBuffer>;
}

/** A media file's name, as its ship gave it: 1 to 255 characters, taken exactly as given. The rule is shared with the common schema. */
export function mediaName(raw: string | undefined): Result<string | null, DomainError<'INVALID_MEDIA_NAME'>> {
  if (raw === undefined) {
    return ok(null);
  }
  return raw.length >= 1 && raw.length <= MEDIA_NAME_MAX_LENGTH ? ok(raw) : refuse('INVALID_MEDIA_NAME', `A media file's name is 1 to ${String(MEDIA_NAME_MAX_LENGTH)} characters`);
}

/**
 * A media file's length as stated before its bytes: a whole number of bytes
 * of at least 0, and at most 25 MB (decision 0076, M7).
 */
export function mediaLength(raw: number): Result<number, DomainError<'INVALID_MEDIA_LENGTH' | 'MEDIA_TOO_LARGE'>> {
  if (!Number.isInteger(raw) || raw < 0) {
    return refuse('INVALID_MEDIA_LENGTH', "A media file's length is a whole number of bytes of at least 0");
  }
  return raw <= MEDIA_FILE_MAX_BYTES
    ? ok(raw)
    : refuse('MEDIA_TOO_LARGE', `A media file is at most ${String(MEDIA_FILE_MAX_BYTES)} bytes (${String(MEDIA_FILE_MAX_BYTES / BYTES_PER_MB)} MB), not ${String(raw)}`);
}

/** What a ship states of the media file it puts, checked. */
export interface PutRequest {
  contentType: string;
  name: string | null;
  bytes: number;
  idempotencyKey: string;
}

/** A put in progress: the media file before the store holds its bytes, sealed in a sealed fleet. */
export function startPut(put: { id: MediaId; fleetId: FleetId; shipId: ShipId; request: PutRequest; at: Date; seal: MediaSeal | null }): MediaFile {
  const { id, fleetId, shipId, request, at, seal } = put;
  return { id, fleetId, shipId, ...request, state: 'inProgress', checkValue: null, objectNumber: FIRST_OBJECT, startedAt: at, storedAt: null, firstNamedAt: null, dataKeyId: seal?.dataKeyId ?? null, noncePrefix: seal?.noncePrefix ?? null, sealingObjectNumber: null, sealingClaimedAt: null, plainObjectNumber: null };
}

/** Where the media file's bytes are in the media store. */
export function objectOf(file: MediaFile): MediaObject {
  return { fleetId: file.fleetId, mediaId: file.id, number: file.objectNumber };
}

/**
 * Every object a media file may have in the store, to delete with it: its
 * own, the one the sealing pass's last claim writes, and the plain one a
 * swap left to delete (R12, R17). At most three, however many times the file
 * was claimed: a claim deletes the object of the abandoned one before it. A
 * delete of an object the store does not hold is done already.
 */
export function objectsToDelete(file: MediaFile): MediaObject[] {
  const numbers = new Set([file.objectNumber, file.sealingObjectNumber, file.plainObjectNumber].filter((number) => number !== null));
  return [...numbers].map((number) => ({ fleetId: file.fleetId, mediaId: file.id, number }));
}

/** Whether another pass's claim on the file still stands: one made less than {@link SEALING_CLAIM_MS} ago. */
export function isClaimStanding(file: MediaFile, now: Date): boolean {
  return file.sealingClaimedAt !== null && now.getTime() - file.sealingClaimedAt.getTime() < SEALING_CLAIM_MS;
}

/** The object an abandoned claim may have written, which the next claim deletes first; none without one. */
export function abandonedObject(file: MediaFile): MediaObject | undefined {
  return file.sealingObjectNumber === null ? undefined : { fleetId: file.fleetId, mediaId: file.id, number: file.sealingObjectNumber };
}

/** A plain stored media file the sealing pass claims an object number of its own for, past every number it has (R17). */
export function claimSealing(file: MediaFile, at: Date): MediaFile {
  const last = Math.max(file.objectNumber, file.sealingObjectNumber ?? FIRST_OBJECT, file.plainObjectNumber ?? FIRST_OBJECT);
  return { ...file, sealingObjectNumber: last + 1, sealingClaimedAt: at };
}

/** Whether the file is still the plain stored file this claim was made for: no other claim, sealing or removal came since. */
export function isClaimedBy(file: MediaFile | undefined, claim: MediaFile): file is MediaFile {
  return file?.state === 'stored' && file.dataKeyId === null && file.sealingObjectNumber === claim.sealingObjectNumber;
}

/**
 * The file as it is now, sealed by the pass: the object its claim wrote, its
 * seal and the check value of its plain bytes under its data key; the plain
 * object left to delete. Everything else stays as the file has it now, such
 * as when a message first named it (R17).
 */
export function sealStoredFile(current: MediaFile, sealed: { seal: MediaSeal; checkValue: string }): MediaFile {
  return {
    ...current,
    ...sealed.seal,
    checkValue: sealed.checkValue,
    objectNumber: current.sealingObjectNumber ?? current.objectNumber,
    plainObjectNumber: current.objectNumber,
    sealingObjectNumber: null,
    sealingClaimedAt: null,
  };
}

/**
 * The put in progress stored, once the store holds every byte: the media
 * file with its check value, and MediaStored naming its id and its size,
 * never a byte of it or its name.
 */
export function storeMediaFile(file: MediaFile, stored: { checkValue: string; at: Date; actor: Actor }): { state: MediaFile; events: NewEvent[] } {
  const { checkValue, at, actor } = stored;
  return {
    state: { ...file, state: 'stored', checkValue, storedAt: at },
    events: [{ fleetId: file.fleetId, type: 'MediaStored', occurredAt: at, actor, shipId: file.shipId, details: { mediaId: file.id, bytes: file.bytes } }],
  };
}

/** Whether a put asks for what the stored media file is, its bytes aside: the same content type, name and length. */
export function isSameRequest(original: MediaFile, request: PutRequest): boolean {
  return original.contentType === request.contentType && original.name === request.name && original.bytes === request.bytes;
}

/**
 * A put with a key its ship stored a media file with before (R5). The same
 * content type, name and bytes are a repeat, answered with the original id;
 * anything else is another put under a used key.
 */
export function repeatOfPut(original: MediaFile, put: { request: PutRequest; checkValue: string }): Result<MediaId, DomainError<'IDEMPOTENCY_KEY_REUSED'>> {
  return isSameRequest(original, put.request) && original.checkValue === put.checkValue ? ok(original.id) : keyReused();
}

export function keyReused(): Result<never, DomainError<'IDEMPOTENCY_KEY_REUSED'>> {
  return refuse('IDEMPOTENCY_KEY_REUSED', 'This idempotency key was already used for another media file: put a new file with a new key');
}

/** What leaves a fleet's media usage: stored files and their plain bytes. */
export interface UsageDown {
  files: number;
  bytes: number;
}

/**
 * Media files of one fleet the pass removes together (R11): each marked
 * removed, and MediaRemoved, a system event, counting them and their bytes,
 * never an id, a name or a byte of them. The usage goes down by the stored
 * ones alone: it never counted a put in progress.
 */
export function removeTogether({ fleetId, files }: { fleetId: FleetId; files: readonly MediaFile[] }, at: Date): { states: MediaFile[]; events: NewEvent[]; usageDown: UsageDown } {
  const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
  const stored = files.filter((file) => file.state === 'stored');
  return {
    states: files.map((file) => ({ ...file, state: 'removed' })),
    events: [{ fleetId, type: 'MediaRemoved', occurredAt: at, actor: SYSTEM, details: { files: files.length, bytes } }],
    usageDown: { files: stored.length, bytes: stored.reduce((sum, file) => sum + file.bytes, 0) },
  };
}

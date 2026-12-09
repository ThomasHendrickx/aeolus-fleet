/** Fetch a stored file through the message that names it (decision 0076, R8). */
import type { FleetId, MediaId, MessageId } from '@aeolus-fleet/common';

import { canReachShip, readsShip, type CheckReachTx, type ReadReach, type ReadReachOf } from '../registry/public.js';
import { isShipCaller, type Caller } from '../shared/caller.js';
import { refuse, type DomainError } from '../shared/errors.js';
import { err, ok, type Result } from '../shared/result.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import type { PayloadSealing } from './data-keys.js';
import { keyUnavailable } from './key-unavailable.js';
import { objectOf, type MediaFile } from './media-file.js';
import { isMediaSealNotOpened, type MediaSealer } from './media-sealer.js';
import type { DataKey } from './payload-sealer.js';
import type { MediaByteStream, MediaStore } from './media-store.js';
import type { MediaTransfer, MediaTransfers } from './media-transfers.js';
import type { Message } from './message.js';
import type { DeliveryRepository, MediaFileRepository, MeetingRepository, MessageRepository } from './ports.js';

interface FetchMediaTx extends Omit<CheckReachTx, 'reachRefusals'> {
  messages: Pick<MessageRepository, 'find'>;
  deliveries: Pick<DeliveryRepository, 'findOfMessageReaching' | 'hasDeliveryInReadReach'>;
  meetings: Pick<MeetingRepository, 'find'>;
  mediaFiles: Pick<MediaFileRepository, 'findNamedStored'>;
}

export interface MediaToFetch {
  messageId: MessageId;
  mediaId: MediaId;
}

/** The identifying facts of a lost named media object, never its name or bytes. */
export type LostMedia = MediaToFetch & { fleetId: FleetId };

export interface FetchedMedia {
  bytes: MediaByteStream;
  length: number;
  contentType: string;
  /** Releases the transfer when its caller cannot consume the stream. */
  close(): void;
}

type FetchRefusal = DomainError<'MEDIA_NOT_FOUND' | 'MEDIA_STORE_UNAVAILABLE' | 'MEDIA_LOST' | 'MEDIA_TRANSFERS_BUSY' | 'MEDIA_NOT_AVAILABLE' | 'KEY_UNAVAILABLE'>;
export type FetchMedia = (caller: Caller, input: MediaToFetch & { door?: 'ship' | 'fleet' }) => Promise<Result<FetchedMedia, FetchRefusal>>;

function notFound() {
  return refuse('MEDIA_NOT_FOUND', 'No media file of that message is available to this reader');
}

/** Checks the message's parties, not the media uploader's identity. */
async function mayRead(tx: FetchMediaTx, read: { caller: Caller; message: Message; reach: ReadReach | undefined }): Promise<boolean> {
  const { caller, message, reach } = read;
  const { fleetId, id: messageId } = message;
  if (reach !== undefined) {
    if (readsShip(reach, message.senderShipId)) return true;
    if (reach.kind === 'some') {
      return tx.deliveries.hasDeliveryInReadReach(fleetId, { messageId, shipIds: [...reach.shipIds], types: [...reach.types] });
    }
    return false;
  }
  if (!isShipCaller(caller)) return false;
  if (message.senderShipId === caller.shipId) return true;
  if (await tx.deliveries.findOfMessageReaching(fleetId, { messageId, shipId: caller.shipId })) return true;
  if (message.meetingId === null) return false;
  const meeting = await tx.meetings.find(fleetId, message.meetingId);
  if (meeting === undefined) return false;
  if (meeting.participants.some((participant) => participant.shipId === caller.shipId)) return true;
  return caller.kind === 'person' && canReachShip(tx, { fleetId, senderShipId: meeting.ownerShipId, recipientShipId: caller.shipId });
}

async function* transferring(bytes: MediaByteStream, transfer: MediaTransfer): AsyncGenerator<Uint8Array> {
  try {
    yield* bytes;
  } finally {
    transfer.end();
  }
}

/**
 * The stream with its first chunk taken and checked before it is answered:
 * a sealed file whose first chunk does not open refuses before a byte goes,
 * and a stream that fails before its first chunk is the store not answering.
 */
async function firstChecked(stream: MediaByteStream): Promise<Result<MediaByteStream, 'notOpened' | 'failed'>> {
  const chunks = stream[Symbol.asyncIterator]();
  let first: IteratorResult<Uint8Array>;
  try {
    first = await chunks.next();
  } catch (error) {
    return err(isMediaSealNotOpened(error) ? 'notOpened' : 'failed');
  }
  async function* rest(): AsyncGenerator<Uint8Array> {
    try {
      for (let next = first; next.done !== true; next = await chunks.next()) {
        yield next.value;
      }
    } finally {
      await chunks.return?.();
    }
  }
  return ok(rest());
}

/** The data key a sealed file's object is sealed under, unwrapped outside every unit of work; none for a plain file. */
async function dataKeyOf(sealing: PayloadSealing, file: MediaFile): Promise<Result<DataKey | undefined, DomainError<'KEY_UNAVAILABLE'>>> {
  if (file.dataKeyId === null) return ok(undefined);
  const unwrapped = await sealing.dataKeys.unwrap(file.fleetId, [file.dataKeyId]);
  if (!unwrapped.isOk) return keyUnavailable(unwrapped.error);
  const [dataKey] = unwrapped.value;
  return dataKey === undefined ? refuse('KEY_UNAVAILABLE', `The data key ${file.dataKeyId} is not held`) : ok(dataKey);
}

/**
 * Authorizes with the existing message read, then reads the store outside
 * the transaction. A sealed file's data key is unwrapped before a byte is
 * read, KEY_UNAVAILABLE when it cannot be had, and its object unsealed chunk
 * by chunk on the way out (R17): no plain byte of a chunk is answered before
 * that chunk opened. An object that is not the length its file seals to, cut
 * short or grown, is refused before a byte is read, and one moved from
 * another file does not open at its first chunk, so neither answers a plain
 * byte.
 */
export function createFetchMedia(deps: {
  uow: UnitOfWork<FetchMediaTx>;
  readReach: ReadReachOf;
  store: MediaStore | undefined;
  transfers: MediaTransfers;
  sealing: PayloadSealing;
  sealer: MediaSealer;
  logLostMedia?: (facts: LostMedia) => void;
}): FetchMedia {
  return async (caller, input) => {
    const reach = input.door === 'fleet' ? await deps.readReach(caller) : undefined;
    const found = await deps.uow.run(async (tx): Promise<Result<MediaFile, FetchRefusal>> => {
      const message = await tx.messages.find(caller.fleetId, input.messageId);
      if (message === undefined || !(await mayRead(tx, { caller, message, reach }))) return notFound();
      const file = await tx.mediaFiles.findNamedStored(caller.fleetId, input);
      return file === undefined ? notFound() : ok(file);
    });
    if (!found.isOk) return found;
    if (deps.store === undefined) return refuse('MEDIA_NOT_AVAILABLE', 'This server has no media store');
    const dataKey = await dataKeyOf(deps.sealing, found.value);
    if (!dataKey.isOk) return dataKey;
    const transfer = deps.transfers.start();
    if (transfer === undefined) return refuse('MEDIA_TRANSFERS_BUSY', 'The server carries as many media transfers as it takes at once; fetch it again');
    const file = found.value;
    let isStreaming = false;
    try {
      const read = await deps.store.read(objectOf(file));
      if (!read.isOk) {
        if (read.error.kind === 'mediaObjectMissing') {
          deps.logLostMedia?.({ fleetId: caller.fleetId, messageId: input.messageId, mediaId: input.mediaId });
          return refuse('MEDIA_LOST', 'The media store no longer holds this file');
        }
        return refuse('MEDIA_STORE_UNAVAILABLE', 'The media store did not answer; fetch it again');
      }
      const key = dataKey.value;
      if (key !== undefined && read.value.length !== deps.sealer.sealedLength(file.bytes)) {
        // Cut short or grown: refused before a byte is read, so no plain byte of it is answered.
        return refuse('KEY_UNAVAILABLE', 'The sealed media file does not open under its data key');
      }
      const bytes = key === undefined || file.noncePrefix === null ? read.value.bytes : deps.sealer.unseal({ key, file: { fleetId: file.fleetId, mediaId: file.id }, noncePrefix: file.noncePrefix }, read.value.bytes);
      const checked = await firstChecked(bytes);
      if (!checked.isOk) {
        return checked.error === 'notOpened'
          ? refuse('KEY_UNAVAILABLE', 'The sealed media file does not open under its data key')
          : refuse('MEDIA_STORE_UNAVAILABLE', 'The media store did not answer; fetch it again');
      }
      isStreaming = true;
      return ok({ bytes: transferring(checked.value, transfer), length: file.bytes, contentType: file.contentType, close: () => { transfer.end(); } });
    } finally {
      if (!isStreaming) transfer.end();
    }
  };
}

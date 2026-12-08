/**
 * The media files a message names (decision 0076; the media design, R6 and
 * M5): 1 to 10, each once, in the order the sender gave. A sender names a
 * file it put, or one a message it sent or received names; nothing is
 * copied. Any other id, of a file unknown, of another fleet, removed or not
 * the sender's to name, is refused with one fixed message, so ids cannot be
 * probed. The files are held from the check until the names commit.
 */
import { isNamedMediaList, NAMED_MEDIA_RULE } from '@aeolus-fleet/common/rules';
import type { FleetId, MediaId, MessageId, ShipId } from '@aeolus-fleet/common';

import { refuse, type DomainError } from '../shared/errors.js';
import type { NewEvent } from '../shared/events.js';
import { ok, type Result } from '../shared/result.js';
import type { MediaFileRepository } from './ports.js';

export interface MediaNamingTx {
  mediaFiles: Pick<MediaFileRepository, 'holdNameable' | 'name'>;
}

/** The one answer for every media file a sender may not name. */
const NOT_NAMEABLE = 'A media file named is not one this ship may name: put it, or name one a message it sent or received names. Nothing is stored';

/** The media ids a send names, checked: none when it names none, else 1 to 10, each once. */
export function namedMedia(mediaIds: readonly MediaId[] | undefined): Result<MediaId[], DomainError<'INVALID_MEDIA'>> {
  if (mediaIds === undefined) {
    return ok([]);
  }
  return isNamedMediaList(mediaIds) ? ok([...mediaIds]) : refuse('INVALID_MEDIA', NAMED_MEDIA_RULE);
}

/**
 * Holds each media file the sender names, until the unit of work ends, when
 * every one is a stored file of this fleet the sender may name; else
 * MEDIA_NOT_FOUND, and the send stores nothing.
 */
export async function holdNamedMedia(tx: MediaNamingTx, naming: { fleetId: FleetId; shipId: ShipId; mediaIds: readonly MediaId[] }): Promise<Result<undefined, DomainError<'MEDIA_NOT_FOUND'>>> {
  const { fleetId, shipId, mediaIds } = naming;
  if (mediaIds.length === 0) {
    return ok(undefined);
  }
  const nameable = new Set(await tx.mediaFiles.holdNameable(fleetId, { shipId, mediaIds }));
  return mediaIds.every((mediaId) => nameable.has(mediaId)) ? ok(undefined) : refuse('MEDIA_NOT_FOUND', NOT_NAMEABLE);
}

/** Stores the message's names of the media files it holds, after the message itself. */
export async function nameMedia(tx: MediaNamingTx, named: { fleetId: FleetId; messageId: MessageId; mediaIds: readonly MediaId[]; at: Date }): Promise<void> {
  const { fleetId, messageId, mediaIds, at } = named;
  if (mediaIds.length > 0) {
    await tx.mediaFiles.name({ fleetId, messageId }, { mediaIds, at });
  }
}

/**
 * The message's MessageAccepted events, each carrying the media ids it names
 * in their order, joined by commas as an event's details hold one value a
 * field: never a name or a byte.
 */
export function acceptedNaming(events: readonly NewEvent[], mediaIds: readonly MediaId[]): NewEvent[] {
  if (mediaIds.length === 0) {
    return [...events];
  }
  return events.map((event) => (event.type === 'MessageAccepted' ? { ...event, details: { ...event.details, media: mediaIds.join(',') } } : event));
}

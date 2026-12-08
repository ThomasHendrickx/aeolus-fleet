import { z } from 'zod';

import { idSchema } from '../ids/index.js';
import { MEDIA_NAME_MAX_LENGTH } from '../rules/media.js';
import { idempotencyKeySchema } from './idempotency-key.js';
import { contentTypeSchema } from './message.js';

export { MEDIA_FILE_MAX_BYTES, MEDIA_NAME_MAX_LENGTH } from '../rules/media.js';

/** A media file's name, as its ship gave it: metadata, readable also in a sealed fleet. */
export const mediaNameSchema = z.string().min(1).max(MEDIA_NAME_MAX_LENGTH);

/**
 * What a ship states of a media file it puts with `ship.putMedia`, its bytes
 * aside (decision 0076): their content type, any media type as a message's;
 * their exact length in bytes; an optional name; and its own idempotency key.
 * A file over the 25 MB limit is refused by name, not by this schema.
 */
export const putMediaInputSchema = z.object({
  contentType: contentTypeSchema,
  length: z.number().int().min(0),
  name: mediaNameSchema.optional(),
  idempotencyKey: idempotencyKeySchema,
});

export type PutMediaInput = z.infer<typeof putMediaInputSchema>;

/** Output of `ship.putMedia`: the media file's id, the original one when the idempotency key was used before. */
export const putMediaOutputSchema = z.object({ mediaId: idSchema('media') });

export type PutMediaOutput = z.infer<typeof putMediaOutputSchema>;

/** Metadata of a file named by a message, never its content (R7). */
export const mediaMetadataSchema = z.object({
  id: idSchema('media'),
  name: mediaNameSchema.nullable(),
  contentType: contentTypeSchema,
  bytes: z.number().int().nonnegative(),
});

export type MediaMetadata = z.infer<typeof mediaMetadataSchema>;

/** Omitted for messages naming no files. */
export const messageMediaSchema = z.array(mediaMetadataSchema).optional();

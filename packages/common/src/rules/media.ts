/**
 * A media file is at most 25 MB (decision 0076): every image and document as
 * one plain upload. The limit is fixed, as a payload's is: it protects the
 * server that carries the bytes.
 */
export const MEDIA_FILE_MAX_BYTES = 25 * 1024 * 1024;

/** The longest name a media file may carry. */
export const MEDIA_NAME_MAX_LENGTH = 255;

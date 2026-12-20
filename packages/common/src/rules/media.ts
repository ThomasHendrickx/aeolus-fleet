/**
 * A media file is at most 25 MB (decision 0076): every image and document as
 * one plain upload. The limit is fixed, as a payload's is: it protects the
 * server that carries the bytes.
 */
export const MEDIA_FILE_MAX_BYTES = 25 * 1024 * 1024;

/** The longest name a media file may carry. */
export const MEDIA_NAME_MAX_LENGTH = 255;

/** The most media files one message names (decision 0076, M4). */
export const MEDIA_PER_MESSAGE_MAX = 10;

/** Whether a message's media ids are 1 to 10, each once (decision 0076, R6). */
export function isNamedMediaList(mediaIds: readonly string[]): boolean {
  return mediaIds.length >= 1 && mediaIds.length <= MEDIA_PER_MESSAGE_MAX && new Set(mediaIds).size === mediaIds.length;
}

/** What a list of media ids that is not 1 to 10, each once, is refused with. */
export const NAMED_MEDIA_RULE = `media names 1 to ${String(MEDIA_PER_MESSAGE_MAX)} media files, each once`;

/** Raster formats the console can display without rendering active document content. */
export function isPreviewImage(contentType: string): boolean {
  const type = contentType.split(';', 1)[0]?.trim().toLowerCase();
  return type === 'image/jpeg' || type === 'image/png' || type === 'image/gif'
    || type === 'image/webp' || type === 'image/avif' || type === 'image/bmp';
}

import { describe, expect, it } from 'vitest';

import { MEDIA_FILE_MAX_BYTES, MEDIA_NAME_MAX_LENGTH, putMediaInputSchema, putMediaOutputSchema } from './media.js';

/** What a ship states of a screenshot it puts, its bytes aside. */
const aScreenshot = { contentType: 'image/png', length: 400 * 1024, name: 'board.png', idempotencyKey: 'put-board-1' };

describe('a put of a media file (decision 0076)', () => {
  it('takes at most 25 MB a file, and a name of at most 255 characters', () => {
    expect(MEDIA_FILE_MAX_BYTES).toBe(25 * 1024 * 1024);
    expect(MEDIA_NAME_MAX_LENGTH).toBe(255);
  });

  it('takes the content type, the exact length, a name and an idempotency key', () => {
    expect(putMediaInputSchema.parse(aScreenshot)).toEqual(aScreenshot);
  });

  it('takes a put without a name', () => {
    const { name: _name, ...unnamed } = aScreenshot;

    expect(putMediaInputSchema.parse(unnamed)).toEqual(unnamed);
  });

  it('refuses a put that states no content type, or one that is no media type', () => {
    const { contentType: _contentType, ...untyped } = aScreenshot;

    expect(putMediaInputSchema.safeParse(untyped).success).toBe(false);
    expect(putMediaInputSchema.safeParse({ ...aScreenshot, contentType: 'a picture' }).success).toBe(false);
  });

  it.each([-1, 0.5, Number.NaN])('refuses a length of %s: a length is a whole number of bytes of at least 0', (length) => {
    expect(putMediaInputSchema.safeParse({ ...aScreenshot, length }).success).toBe(false);
  });

  it('refuses an empty name and one over 255 characters', () => {
    expect(putMediaInputSchema.safeParse({ ...aScreenshot, name: '' }).success).toBe(false);
    expect(putMediaInputSchema.safeParse({ ...aScreenshot, name: 'a'.repeat(MEDIA_NAME_MAX_LENGTH) }).success).toBe(true);
    expect(putMediaInputSchema.safeParse({ ...aScreenshot, name: 'a'.repeat(MEDIA_NAME_MAX_LENGTH + 1) }).success).toBe(false);
  });

  it('answers the media id', () => {
    const answer = { mediaId: 'med_01m9b0d2f1v5nndyp9ft549m90' };

    expect(putMediaOutputSchema.parse(answer)).toEqual(answer);
    expect(putMediaOutputSchema.safeParse({ mediaId: 'msg_01m9b0d2f1v5nndyp9ft549m90' }).success).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';

import { sha256MediaCheckValues } from './media-check-values.js';

const text = new TextEncoder();

describe("a media file's check value (decision 0076, R5)", () => {
  it('is the SHA-256 of its bytes in hex, however the bytes come in chunks', () => {
    const whole = sha256MediaCheckValues.begin();
    whole.add(text.encode('abc'));
    const inChunks = sha256MediaCheckValues.begin();
    inChunks.add(text.encode('a'));
    inChunks.add(text.encode('bc'));

    // The SHA-256 of "abc", from the standard's own example (FIPS 180-2, B.1).
    expect(whole.end()).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(inChunks.end()).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('differs for other bytes', () => {
    const other = sha256MediaCheckValues.begin();
    other.add(text.encode('abd'));

    expect(other.end()).not.toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

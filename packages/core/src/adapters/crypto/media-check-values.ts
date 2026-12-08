import { createHash } from 'node:crypto';

import type { MediaCheckValues } from '../../domain/messaging/media-check-value.js';

/** SHA-256 in hex, of the bytes as they pass: a media file is never held whole to hash it. */
export const sha256MediaCheckValues: MediaCheckValues = {
  begin: () => {
    const hash = createHash('sha256');
    return {
      add: (chunk) => {
        hash.update(chunk);
      },
      end: () => hash.digest('hex'),
    };
  },
};

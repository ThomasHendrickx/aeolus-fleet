/** The raw REST download door supplies a signal, which cannot travel through JSON. */
import { idSchema } from '@aeolus-fleet/common';
import { z } from 'zod';

import type { FetchedMedia } from '../../domain/messaging/fetch-media.js';

export const downloadInputSchema = z.object({
  messageId: idSchema('message'),
  mediaId: idSchema('media'),
  download: z.instanceof(AbortSignal, { message: 'REST alone carries media downloads' }),
});

export const downloadedMediaSchema = z.custom<FetchedMedia>((value) => typeof value === 'object' && value !== null && 'bytes' in value && 'length' in value && 'contentType' in value && 'close' in value);

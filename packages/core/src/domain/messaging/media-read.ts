/** The media metadata accompanying a whole message read (R7), batched by page. */
import type { MediaMetadata, MessageId } from '@aeolus-fleet/common';

import type { MediaFileRepository } from './ports.js';

export interface MediaReadTx {
  mediaFiles: Pick<MediaFileRepository, 'namesOf'>;
}

export interface MessageMediaRead {
  media?: MediaMetadata[];
}

export function mediaOf(names: Map<MessageId, MediaMetadata[]>, messageId: MessageId): MessageMediaRead {
  const media = names.get(messageId);
  return media === undefined ? {} : { media };
}

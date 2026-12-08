import type { MediaId, MessageId } from '@aeolus-fleet/common';

import type { Selector } from '../shared/selector.js';

/** What a send asks for, its key aside: what a repeat of the key must ask for too. */
export interface SendRequest {
  selector: Selector;
  callId?: MessageId;
  /** None for a sealed message's request, whose hash leaves the payload out (decision 0068, B10). */
  payload: string | undefined;
  contentType: string;
  inReplyTo: MessageId | undefined;
  isForced: boolean;
  /** The media files it names, in their order (decision 0076, R6); none when it names none. */
  media?: readonly MediaId[];
}

/**
 * The request as one text, the same for the same request whatever order its
 * fields came in: the selector as sent (one ship by id and by name are two
 * requests, and so are a label selection's values in another order), the
 * payload, the content type, the message it replies to and, only when
 * forced, the force, and only when it names media, the media ids in their
 * order (decision 0076), so a plain send keeps the text it always had. A sealed
 * message's request leaves the payload out (decision 0068, B10).
 * Its hash is kept with the message to tell a repeat from a reused key.
 */
export function sendRequestText(request: SendRequest): string {
  const fields = [selectorFields(request.selector), ...(request.payload === undefined ? [] : [request.payload]), request.contentType, request.inReplyTo ?? null];
  const forced = request.isForced ? [...fields, 'forced'] : fields;
  const called = request.callId === undefined ? forced : [...forced, 'call', request.callId];
  const media = request.media ?? [];
  return JSON.stringify(media.length === 0 ? called : [...called, 'media', ...media]);
}

function selectorFields(selector: Selector): string[] {
  switch (selector.kind) {
    case 'ship':
      return 'shipId' in selector ? ['ship', 'id', selector.shipId] : ['ship', 'name', selector.name];
    case 'type':
      return ['type', selector.type];
    case 'meeting':
      return ['meeting', selector.meetingId];
    case 'label':
      return ['label', ...selector.valueIds];
  }
}

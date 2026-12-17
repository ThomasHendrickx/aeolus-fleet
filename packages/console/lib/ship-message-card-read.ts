import { messageOutputSchema, type MessageId } from '@aeolus-fleet/common';

import { isPreviewImage } from '@aeolus-fleet/common/rules';

import { serverUrlFrom } from './server-url';
import { callFleet } from './inbox-reads';
import type { PluginAnswer } from './plugin-answer';
import type { ShipMessageCard } from './ship-message-card';
import { shipMessageCardOf } from './ship-message-cards';

/**
 * One message of a ship's Timeline, read from the fleet by its id with the
 * console session and laid out on the web app's server (decision 0033). The
 * fleet refuses a message outside the session's read reach, and so does this.
 */
export async function readShipMessageCard(messageId: MessageId): Promise<PluginAnswer<ShipMessageCard>> {
  const message = await callFleet('fleet.message', { input: { messageId }, answers: messageOutputSchema });
  if (message.kind !== 'answered') return message;
  const card = shipMessageCardOf(message.data);
  if (card.media === undefined) return { kind: 'answered', data: card };
  const serverUrl = serverUrlFrom(process.env);
  const media = card.media.map((file) => {
    const query = new URLSearchParams({ messageId, mediaId: file.id });
    const url = `${serverUrl}/api/v1/console/media?${query}`;
    return isPreviewImage(file.contentType) ? { ...file, previewUrl: url } : { ...file, downloadUrl: url };
  });
  return { kind: 'answered', data: { ...card, media } };
}

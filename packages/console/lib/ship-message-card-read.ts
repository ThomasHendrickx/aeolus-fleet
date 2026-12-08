import { messageOutputSchema, type MessageId } from '@aeolus-fleet/common';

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
  return message.kind === 'answered' ? { kind: 'answered', data: shipMessageCardOf(message.data) } : message;
}

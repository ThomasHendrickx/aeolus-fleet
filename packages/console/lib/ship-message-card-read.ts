import { messageCardsOutputSchema, type MessageId } from '@aeolus-fleet/common';

import { callFleet } from './inbox-reads';
import type { PluginAnswer } from './plugin-answer';
import type { ShipMessageCard } from './ship-message-card';
import { shipMessageCardOf } from './ship-message-cards';

/** One bounded card batch, using the console session's read reach and the same card layout. */
export async function readShipMessageCards(messageIds: readonly MessageId[]): Promise<PluginAnswer<ShipMessageCard[]>> {
  const messages = await callFleet('fleet.messageCards', { input: { messageIds }, answers: messageCardsOutputSchema });
  return messages.kind === 'answered' ? { kind: 'answered', data: messages.data.map(shipMessageCardOf) } : messages;
}

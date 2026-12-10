import type { MessageId } from '@aeolus-fleet/common';

import type { Caller } from './caller.js';
import { partiesOf, type MessageCardRead, type ShipHistory } from './history.js';
import { listedMessages, type WithListedPayload } from './plain-history.js';
import { readsMessage, type ReadReachOf } from '../registry/public.js';
import type { PayloadSealing, StoredPayload } from '../messaging/public.js';

export type ReadMessageCards = (caller: Caller, input: { messageIds: readonly MessageId[] }) => Promise<WithListedPayload<MessageCardRead<StoredPayload>>[]>;

/** Read only the cards the caller can read, unsealing their payloads with the page's data keys once. */
export function createReadMessageCards(deps: { history: ShipHistory; readReach: ReadReachOf; sealing: PayloadSealing }): ReadMessageCards {
  return async (caller, { messageIds }) => {
    const [cards, reach] = await Promise.all([deps.history.messageCards(caller.fleetId, [...new Set(messageIds)]), deps.readReach(caller)]);
    return listedMessages({ fleetId: caller.fleetId, sealing: deps.sealing }, cards.filter((card) => readsMessage(reach, partiesOf(card, card.delivery.claimedBy))));
  };
}

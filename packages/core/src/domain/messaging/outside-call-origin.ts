import type { ShipId } from '@aeolus-fleet/common';

import type { ShipCaller } from '../shared/caller.js';
import type { Delivery, Message } from './message.js';

/** Check that the authenticated proxy received the message that started this call. */
export function authorizesOutsideCall(
  proxy: Pick<ShipCaller, 'fleetId' | 'shipId'>,
  origin: {
    delivery: Pick<Delivery, 'fleetId' | 'recipient' | 'state' | 'messageId' | 'claimedByShipId'>;
    message: Pick<Message, 'id' | 'fleetId' | 'senderShipId'>;
    callingShipId: ShipId;
  },
): boolean {
  const { delivery, message, callingShipId } = origin;
  const recipient = delivery.recipient.kind === 'ship' ? delivery.recipient.shipId : delivery.claimedByShipId;
  return delivery.fleetId === proxy.fleetId
    && message.fleetId === proxy.fleetId
    && delivery.messageId === message.id
    && recipient === proxy.shipId
    && message.senderShipId === callingShipId
    && delivery.state !== 'handled';
}

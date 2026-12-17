import { createIdGenerator } from '@aeolus-fleet/common';
import { describe, expect, it } from 'vitest';

import type { Delivery } from './message.js';
import { authorizesOutsideCall } from './outside-call-origin.js';

const id = createIdGenerator();
const fleetId = id('fleet');
const proxyShipId = id('ship');
const senderShipId = id('ship');
const messageId = id('message');
const proxy = { fleetId, shipId: proxyShipId };
const delivery: Pick<Delivery, 'fleetId' | 'recipient' | 'state' | 'messageId' | 'claimedByShipId'> = {
  fleetId,
  recipient: { kind: 'ship', shipId: proxyShipId },
  messageId,
  state: 'acknowledged',
  claimedByShipId: proxyShipId,
};
const message = { id: messageId, fleetId, senderShipId };

describe('registering the original outside call delivery', () => {
  it('accepts the authenticated proxy and the original sender while the delivery awaits handling', () => {
    expect(authorizesOutsideCall(proxy, { delivery, message, callingShipId: senderShipId })).toBe(true);
  });

  it('refuses another authenticated recipient', () => {
    expect(authorizesOutsideCall({ ...proxy, shipId: id('ship') }, { delivery, message, callingShipId: senderShipId })).toBe(false);
  });

  it('refuses a calling ship other than the original sender', () => {
    expect(authorizesOutsideCall(proxy, { delivery, message, callingShipId: id('ship') })).toBe(false);
  });

  it('refuses a delivery from another fleet', () => {
    expect(authorizesOutsideCall({ ...proxy, fleetId: id('fleet') }, { delivery, message, callingShipId: senderShipId })).toBe(false);
  });

  it('refuses a handled delivery', () => {
    const handled: typeof delivery = { ...delivery, state: 'handled' };

    expect(authorizesOutsideCall(proxy, { delivery: handled, message, callingShipId: senderShipId })).toBe(false);
  });
});

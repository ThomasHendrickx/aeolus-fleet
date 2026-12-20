import { createIdGenerator } from '@aeolus-fleet/common';
import { describe, expect, it } from 'vitest';

import type { FleetEvent } from '../shared/events.js';
import { createRegisterOutsideCall, type OutsideCall, type RegisterOutsideCallTx } from './register-outside-call.js';

const ids = createIdGenerator();
const fleetId = ids('fleet');
const proxyShipId = ids('ship');
const callingShipId = ids('ship');
const deliveryId = ids('delivery');
const messageId = ids('message');
const now = new Date('2026-12-16T09:00:00Z');

function fixture() {
  const calls: OutsideCall[] = [];
  const events: FleetEvent[] = [];
  const tx: RegisterOutsideCallTx = {
    outsideCalls: {
      findOriginForUpdate: (fleet, delivery) => Promise.resolve(fleet === fleetId && delivery === deliveryId ? {
        delivery: { fleetId, messageId, state: 'acknowledged', recipient: { kind: 'ship', shipId: proxyShipId }, claimedByShipId: proxyShipId },
        message: { fleetId, id: messageId, senderShipId: callingShipId },
      } : undefined),
      findForUpdate: (fleet, { proxyShipId, callId }) => Promise.resolve(calls.find((call) =>
        call.fleetId === fleet && call.proxyShipId === proxyShipId && call.callId === callId)),
      create: (call) => { calls.push(call); return Promise.resolve(); },
    },
    events: { append: (event) => { events.push(event); return Promise.resolve(); } },
  };
  return {
    register: createRegisterOutsideCall({ uow: { run: (work) => work(tx) }, clock: { now: () => now }, ids }),
    calls,
    events,
  };
}

const caller = { fleetId, shipId: proxyShipId, kind: 'app' as const, scopes: [], leaseId: ids('lease') };
const input = { callId: '4a76a47f-cc4f-4dcf-abe9-189c3fc11dbe', deliveryId, callingShipId };

describe('registering an outside call', () => {
  it('records the proxy, caller and original delivery with a registration event', async () => {
    const { register, calls, events } = fixture();

    await register(caller, input);

    expect(calls).toEqual([{ ...input, fleetId, proxyShipId }]);
    expect(events).toMatchObject([{ type: 'OutsideCallRegistered', fleetId, deliveryId, messageId }]);
  });

  it('replays a lost registration receipt without recording another call or event', async () => {
    const { register, calls, events } = fixture();

    const first = await register(caller, input);
    expect(await register(caller, input)).toEqual(first);

    expect(calls).toHaveLength(1);
    expect(events).toHaveLength(1);
  });

  it('refuses another recipient and records no call or event', async () => {
    const { register, calls, events } = fixture();

    await register({ ...caller, shipId: ids('ship') }, input);

    expect(calls).toHaveLength(0);
    expect(events).toHaveLength(0);
  });
});

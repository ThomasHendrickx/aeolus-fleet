import { createIdGenerator } from '@aeolus-fleet/common';
import { describe, expect, it } from 'vitest';

import type { FleetEvent } from '../shared/events.js';
import type { ConfirmationSendKey } from './confirmation-send-key.js';
import { createResolveConfirmationSend, type ResolveConfirmationSendTx } from './resolve-confirmation-send.js';

const ids = createIdGenerator();
const fleetId = ids('fleet');
const sender = { fleetId, shipId: ids('ship'), kind: 'app' as const, scopes: [] };
const otherSender = { ...sender, shipId: ids('ship') };
const idempotencyKey = 'outside-call-hop-one';

function fixture() {
  const keys = new Map<string, ConfirmationSendKey>();
  const events: FleetEvent[] = [];
  const tx: ResolveConfirmationSendTx = {
    confirmationSendKeys: {
      findForUpdate: (key) => Promise.resolve(keys.get(JSON.stringify(key))),
      seal: (key) => {
        keys.set(JSON.stringify(key), { state: 'sealed' });
        return Promise.resolve();
      },
    },
    events: {
      append: (event) => {
        events.push(event);
        return Promise.resolve();
      },
    },
  };
  return {
    keys,
    events,
    resolve: createResolveConfirmationSend({
      ids,
      clock: { now: () => new Date('2026-12-17T00:00:00Z') },
      uow: { run: (work) => work(tx) },
    }),
  };
}

describe('resolving a confirmation by send key', () => {
  it('seals a missing key once and preserves the outcome after a lost response', async () => {
    const { resolve, keys, events } = fixture();

    const first = await resolve(sender, { idempotencyKey });
    const retry = await resolve(sender, { idempotencyKey });

    expect(first).toEqual({ isOk: true, value: { state: 'sealed' } });
    expect(retry).toEqual(first);
    expect(keys.size).toBe(1);
    expect(events).toHaveLength(1);
  });

  it('recovers the open question when the sender reconciles a lost invocation', async () => {
    const { resolve, keys } = fixture();
    const messageId = ids('message');
    const questionId = 'c5276ef6-23ad-472e-9fd5-d43ccda40e18';
    const key = { fleetId, senderShipId: sender.shipId, idempotencyKey };
    keys.set(JSON.stringify(key), { state: 'stored', messageId, questionId, requestHash: 'first request' });

    const receipt = await resolve(sender, { idempotencyKey });

    expect(receipt).toEqual({ isOk: true, value: { state: 'stored', messageId, questionId, questionState: 'open' } });
  });

  it('does not resolve another sender’s stored question with the same key', async () => {
    const { resolve, keys } = fixture();
    const question = { state: 'stored' as const, requestHash: 'first request', messageId: ids('message'), questionId: 'c5276ef6-23ad-472e-9fd5-d43ccda40e18' };
    keys.set(JSON.stringify({ fleetId, senderShipId: sender.shipId, idempotencyKey }), question);

    const otherResult = await resolve(otherSender, { idempotencyKey });
    const senderResult = await resolve(sender, { idempotencyKey });

    expect(otherResult).toEqual({ isOk: true, value: { state: 'sealed' } });
    expect(senderResult).toEqual({
      isOk: true, value: { state: 'stored', messageId: question.messageId, questionId: question.questionId, questionState: 'open' },
    });
  });
});

import { createIdGenerator, OUTSIDE_CONFIRMATION_CONTENT_TYPE } from '@aeolus-fleet/common';
import { describe, expect, it } from 'vitest';

import { checkOutsideConfirmationRelay } from './outside-confirmation-relay.js';

const ids = createIdGenerator();
const proxyShipId = ids('ship');
const agentShipId = ids('ship');
const ownerShipId = ids('ship');
const fleetId = ids('fleet');
const messageId = ids('message');
const questionId = 'previous-question';
const deadline = new Date('2026-12-17T01:00:00Z');
const at = new Date('2026-12-17T00:59:59Z');
const selector = { kind: 'ship' as const, shipId: proxyShipId };
const previous = { recipientShipId: agentShipId };
const question = { kind: 'previous' as const, previous, previousCallId: 'call', previousDeadline: deadline,
  callId: 'call', deadline, questionId, nextQuestionId: 'next-question', at };
const owner = { id: ownerShipId, kind: 'person' as const, retiredAt: null, removedAt: null };
const advance = {
  kind: 'advance' as const, addressed: { kind: 'agent' as const, owner: ownerShipId }, owner,
  isDelegated: false, hasReplyId: false, reply: undefined, addressedShipId: agentShipId,
  identity: { senderShipId: proxyShipId, messageId, questionId }, fleetId,
  actor: { kind: 'ship' as const, shipId: proxyShipId },
};

describe('relaying an outside-call confirmation', () => {
  it('permits a relay to the immediate owner and raises the withdrawal event for the previous confirmation', () => {
    const checked = checkOutsideConfirmationRelay(advance);
    expect(checked).toMatchObject({ isOk: true, value: { recipientShipId: ownerShipId } });
    if (!checked.isOk) return;
    const withdrawalMessageId = ids('message');
    expect(checked.value.event({ at, withdrawalMessageId })).toEqual({
      type: 'OutsideConfirmationWithdrawn', fleetId, shipId: proxyShipId, actor: advance.actor,
      occurredAt: at, details: { messageId, questionId, withdrawalMessageId },
    });
  });

  it.each([
    { scenario: 'another call', facts: { previousCallId: 'other' }, error: 'MESSAGE_NOT_FOUND' },
    { scenario: 'another deadline', facts: { previousDeadline: at }, error: 'MESSAGE_NOT_FOUND' },
    { scenario: 'missing question', facts: { previous: undefined }, error: 'MESSAGE_NOT_FOUND' },
    { scenario: 'withdrawn question', facts: { previous: { ...previous, isWithdrawn: true } }, error: 'INVALID_FORMATTED_MESSAGE' },
    { scenario: 'expired question', facts: { at: deadline }, error: 'INVALID_FORMATTED_MESSAGE' },
    { scenario: 'reused question ID', facts: { nextQuestionId: questionId.toUpperCase() }, error: 'INVALID_FORMATTED_MESSAGE' },
  ])('refuses a successor for $scenario', ({ facts, error }) => {
    expect(checkOutsideConfirmationRelay({ ...question, ...facts })).toMatchObject({ isOk: false, error: { kind: error } });
  });

  it('returns an accepted answer even when the deadline has passed', () => {
    const acceptedAnswer = { messageId: ids('message'), option: 2, hasNote: false };
    expect(checkOutsideConfirmationRelay({ ...question, previous: { ...previous, acceptedAnswer }, at: deadline }))
      .toEqual({ isOk: true, value: { addressedShipId: agentShipId, acceptedAnswer } });
  });

  it.each([
    { scenario: 'another owner', facts: { owner: { ...owner, id: ids('ship') } } },
    { scenario: 'retired owner', facts: { owner: { ...owner, retiredAt: at } } },
    { scenario: 'removed owner', facts: { owner: { ...owner, removedAt: at } } },
    { scenario: 'app owner', facts: { owner: { ...owner, kind: 'app' as const } } },
    { scenario: 'delegated agent without a relay reply', facts: { isDelegated: true } },
    { scenario: 'supplied reply ID without a matching message', facts: { hasReplyId: true } },
  ])('refuses to advance for $scenario', ({ facts }) => {
    expect(checkOutsideConfirmationRelay({ ...advance, ...facts })).toMatchObject({ isOk: false, error: { kind: 'FORBIDDEN' } });
  });

  const reply = { contentType: 'application/vnd.aeolus.confirmation-relay-reply+json',
    inReplyToMessageId: messageId, senderShipId: agentShipId, selector };

  it('accepts a relay requested by the addressed delegated agent', () => {
    expect(checkOutsideConfirmationRelay({ ...advance, isDelegated: true, hasReplyId: true, reply })).toMatchObject({ isOk: true });
  });

  it.each([
    { scenario: 'different message', changes: { inReplyToMessageId: ids('message') } },
    { scenario: 'different agent', changes: { senderShipId: ids('ship') } },
    { scenario: 'different proxy', changes: { selector: { ...selector, shipId: ids('ship') } } },
    { scenario: 'different content type', changes: { contentType: 'text/plain' } },
  ])('refuses a relay request with a $scenario', ({ changes }) => {
    expect(checkOutsideConfirmationRelay({ ...advance, isDelegated: true, hasReplyId: true, reply: { ...reply, ...changes } }))
      .toMatchObject({ isOk: false, error: { kind: 'FORBIDDEN' } });
  });

  it.each([
    { kind: 'replyTarget' as const, target: { contentType: OUTSIDE_CONFIRMATION_CONTENT_TYPE }, selector, senderKind: 'agent' as const },
    { kind: 'replyQuestion' as const, previous, senderShipId: agentShipId },
    { kind: 'replyDeadline' as const, deadline, at },
    { kind: 'replyRecipient' as const, recipient: selector, proxyShipId },
  ])('accepts a matching relay reply at the $kind check', (facts) => {
    expect(checkOutsideConfirmationRelay(facts)).toEqual({ isOk: true, value: undefined });
  });

  it.each([
    { kind: 'replyTarget' as const, target: undefined, selector, senderKind: 'agent' as const },
    { kind: 'replyTarget' as const, target: { contentType: 'text/plain' }, selector, senderKind: 'agent' as const },
    { kind: 'replyTarget' as const, target: { contentType: OUTSIDE_CONFIRMATION_CONTENT_TYPE }, selector, senderKind: 'person' as const },
    { kind: 'replyQuestion' as const, previous: undefined, senderShipId: agentShipId },
    { kind: 'replyQuestion' as const, previous, senderShipId: ids('ship') },
    { kind: 'replyQuestion' as const, previous: { ...previous, isWithdrawn: true }, senderShipId: agentShipId },
    { kind: 'replyQuestion' as const, previous: { ...previous, acceptedAnswer: { messageId, option: 1, hasNote: false } }, senderShipId: agentShipId },
    { kind: 'replyDeadline' as const, deadline, at: deadline },
    { kind: 'replyRecipient' as const, recipient: selector, proxyShipId: ids('ship') },
  ])('refuses a mismatched or closed relay reply at the $kind check (%#)', (facts) => {
    expect(checkOutsideConfirmationRelay(facts)).toMatchObject({ isOk: false, error: { kind: 'MESSAGE_NOT_FOUND' } });
  });
});

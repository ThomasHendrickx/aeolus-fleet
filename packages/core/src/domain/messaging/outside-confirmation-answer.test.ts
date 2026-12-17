import { createIdGenerator } from '@aeolus-fleet/common';
import { describe, expect, it } from 'vitest';

import { checkOutsideConfirmationAnswer, type OutsideConfirmationToAnswer } from './outside-confirmation-answer.js';

const ids = createIdGenerator();
const messageId = ids('message');
const senderShipId = ids('ship');
const addressedShipId = ids('ship');
const questionId = 'c5276ef6-23ad-472e-9fd5-d43ccda40e18';
const deadline = new Date('2026-12-17T01:00:00Z');
const validAnswer = { questionId, option: 2, note: 'Continue.' };
const reply = {
  responderShipId: addressedShipId,
  replyTo: messageId,
  replyRecipientShipId: senderShipId,
  hasAuthority: true,
  at: new Date('2026-12-17T00:59:59.999Z'),
  payload: validAnswer,
};

const confirmation: OutsideConfirmationToAnswer = {
  messageId, questionId, senderShipId, addressedShipId, deadline, offeredOptions: [2, 4], state: 'open',
};

describe('checking an outside-call confirmation answer before storage', () => {
  it('accepts an offered choice and optional note from the addressed ship before the deadline', () => {
    expect(checkOutsideConfirmationAnswer(confirmation, reply)).toEqual({ isOk: true, value: validAnswer });
  });

  it.each([
    { reason: 'wrong addressed ship', changes: { responderShipId: ids('ship') } },
    { reason: 'wrong original message', changes: { replyTo: ids('message') } },
    { reason: 'wrong reply recipient', changes: { replyRecipientShipId: ids('ship') } },
    { reason: 'wrong question identity', changes: { payload: { ...validAnswer, questionId: 'c5276ef6-23ad-472e-9fd5-d43ccda40e19' } } },
  ])('refuses the $reason', ({ changes }) => {
    expect(checkOutsideConfirmationAnswer(confirmation, { ...reply, ...changes })).toMatchObject({
      isOk: false, error: { kind: 'MESSAGE_NOT_FOUND' },
    });
  });

  it('refuses an addressed agent whose authority was revoked', () => {
    expect(checkOutsideConfirmationAnswer(confirmation, { ...reply, hasAuthority: false })).toMatchObject({
      isOk: false, error: { kind: 'FORBIDDEN' },
    });
  });

  it.each(['withdrawn', 'answered'] as const)('refuses a second reply when the question is %s', (state) => {
    expect(checkOutsideConfirmationAnswer({ ...confirmation, state }, reply)).toMatchObject({
      isOk: false, error: { kind: 'MESSAGE_NOT_FOUND' },
    });
  });

  it.each([deadline, new Date('2026-12-17T01:00:00.001Z')])('refuses a reply at or after the deadline (%s)', (at) => {
    expect(checkOutsideConfirmationAnswer(confirmation, { ...reply, at })).toMatchObject({
      isOk: false, error: { kind: 'MESSAGE_NOT_FOUND' },
    });
  });

  it.each([
    { questionId, option: 3 },
    { questionId, note: 'More context needed.' },
  ])('refuses an invalid choice and leaves the question available for a valid reply', (payload) => {
    expect(checkOutsideConfirmationAnswer(confirmation, { ...reply, payload })).toMatchObject({
      isOk: false, error: { kind: 'INVALID_FORMATTED_MESSAGE' },
    });
    expect(checkOutsideConfirmationAnswer(confirmation, reply)).toEqual({ isOk: true, value: validAnswer });
  });
});

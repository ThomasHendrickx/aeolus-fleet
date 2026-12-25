import { OUTSIDE_CONFIRMATION_CONTENT_TYPE, type MessageId, type ShipId } from '@aeolus-fleet/common';

import { findResponsiblePerson } from '../registry/public.js';
import { actorOf, type ShipCaller } from '../shared/caller.js';
import { refuse, type DomainError } from '../shared/errors.js';
import { ok, type Result } from '../shared/result.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import { readConfirmationQuestion } from './confirmation-answer-send.js';
import { acceptConfirmationSend } from './confirmation-send-key.js';
import { withDataKeys, type DataKeysNeeded } from './data-keys.js';
import { checkOutsideConfirmationRelay } from './outside-confirmation-relay.js';
import { checkedSend, sendWithin, type SendDeps, type SendMessageRefusal, type createSendMessage } from './send-message.js';
import type { SendOutsideConfirmation, SendOutsideConfirmationTx } from './send-outside-confirmation.js';
import { readAcceptedConfirmationAnswer, withdrawOpenConfirmation, type NextConfirmation, type WithdrawOutsideConfirmationTx, type WithdrawalReceipt } from './withdraw-outside-confirmation.js';

export type AdvanceOutsideConfirmationTx = SendOutsideConfirmationTx & WithdrawOutsideConfirmationTx;

type AdvanceInput = Parameters<SendOutsideConfirmation>[1] & {
  previous: NextConfirmation;
  recipientShipId: ShipId;
  relayReplyMessageId?: MessageId | undefined;
};
type AdvanceReceipt = { state: 'stored' } & NextConfirmation | Exclude<WithdrawalReceipt, { state: 'withdrawn' }>;
type AdvanceRefusal = SendMessageRefusal | DomainError<'DELIVERY_NOT_FOUND' | 'MESSAGE_NOT_FOUND'>;
export type AdvanceOutsideConfirmation = (caller: ShipCaller, input: AdvanceInput) => Promise<Result<AdvanceReceipt, AdvanceRefusal>>;

/** Close the addressed question and deliver its successor under the same ownership and question locks. */
export function createAdvanceOutsideConfirmation(deps: Omit<Parameters<typeof createSendMessage>[0], 'uow'> & {
  uow: UnitOfWork<AdvanceOutsideConfirmationTx>;
}): AdvanceOutsideConfirmation {
  return (caller, input) => withDataKeys({ sealing: deps.sealing, fleetId: caller.fleetId }, (held) =>
    deps.uow.run((tx) => advanceWithin({ ...deps, held, tx }, { caller, input })),
  );
}

async function advanceWithin(
  deps: SendDeps & { tx: AdvanceOutsideConfirmationTx },
  command: { caller: ShipCaller; input: AdvanceInput },
): Promise<Result<AdvanceReceipt, AdvanceRefusal | DataKeysNeeded>> {
  const { caller, input } = command;
  const { fleetId, shipId: proxyShipId } = caller;
  const callId = input.callId.toLowerCase();
  const identity = { senderShipId: proxyShipId, messageId: input.previous.messageId, questionId: input.previous.questionId.toLowerCase() };
  const key = { fleetId, senderShipId: proxyShipId, idempotencyKey: input.idempotencyKey };
  const payload = JSON.stringify({ ...input.question, callId, deadline: input.deadline });
  const requestHash = deps.hasher.hash(JSON.stringify({ payload, identity, recipientShipId: input.recipientShipId, relayReplyMessageId: input.relayReplyMessageId, model: input.model }));
  const { tx } = deps;
  const { confirmationSendKeys, outsideCalls, outsideCallDelegations, ships, messages } = tx;
  const accepted = acceptConfirmationSend(await confirmationSendKeys.findForUpdate(key), requestHash);
  if (!accepted.isOk) return accepted;
  if (accepted.value) return ok({ state: 'stored', messageId: accepted.value.messageId, questionId: accepted.value.questionId });

  const call = await outsideCalls.find(fleetId, { proxyShipId, callId });
  if (!call) return refuse('DELIVERY_NOT_FOUND', 'No outside call is registered for this sender');
  const person = await findResponsiblePerson(ships, { fleetId, shipId: call.callingShipId });
  const previous = await confirmationSendKeys.findQuestionForUpdate(fleetId, identity);
  const deadline = new Date(input.deadline);
  let previousCallId = previous?.callId;
  let previousDeadline = previous?.deadline;
  if (previous?.recipientShipId && (!previousCallId || !previousDeadline)) {
    const original = await messages.find(fleetId, identity.messageId);
    if (original) {
      const question = readConfirmationQuestion(deps.held, original);
      if (!question.isOk) return question;
      previousCallId = question.value.callId.toLowerCase();
      previousDeadline = new Date(question.value.deadline);
    }
  }
  const matched = checkOutsideConfirmationRelay({
    kind: 'previous', previous, previousCallId, previousDeadline, callId, deadline,
    questionId: identity.questionId, nextQuestionId: input.question.id, at: deps.clock.now(),
  });
  if (!matched.isOk) return matched;
  const { addressedShipId, acceptedAnswer } = matched.value;
  if (acceptedAnswer) return readAcceptedConfirmationAnswer(deps, { fleetId, acceptedAnswer });

  const addressed = await ships.find(fleetId, addressedShipId);
  const owner = await ships.find(fleetId, input.recipientShipId);
  const isDelegated = person !== undefined && await outsideCallDelegations.hasGrant(fleetId, {
    proxyShipId, callId, agentShipId: addressedShipId, grantorShipId: person,
  });
  const reply = input.relayReplyMessageId === undefined ? undefined : await messages.find(fleetId, input.relayReplyMessageId);
  const relay = checkOutsideConfirmationRelay({
    kind: 'advance', addressed, owner, isDelegated, hasReplyId: input.relayReplyMessageId !== undefined,
    reply, addressedShipId, identity, fleetId, actor: actorOf(caller),
  });
  if (!relay.isOk) return relay;
  const { recipientShipId, event } = relay.value;

  const request = checkedSend({
    selector: { kind: 'ship', shipId: recipientShipId }, contentType: OUTSIDE_CONFIRMATION_CONTENT_TYPE,
    payload, idempotencyKey: input.idempotencyKey, model: input.model,
  }, deps.hasher);
  if (!request.isOk) return request;
  const sent = await sendWithin(deps, { caller, request: request.value, outsideConfirmation: 'question' });
  if (!sent.isOk) return sent;
  const nextQuestion = { messageId: sent.value.messageId, questionId: input.question.id };
  const closed = await withdrawOpenConfirmation(deps, { caller, identity, recipientShipId: addressedShipId, model: input.model, relay: { nextQuestion, event } });
  if (!closed.isOk) return closed;
  await confirmationSendKeys.store(key, { state: 'stored', ...nextQuestion, requestHash, callId, deadline, recipientShipId });
  return ok({ state: 'stored', ...nextQuestion });
}

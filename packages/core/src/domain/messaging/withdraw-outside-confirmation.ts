import { OUTSIDE_CONFIRMATION_WITHDRAWAL_CONTENT_TYPE, type FleetId, type MessageId, type StoredOutsideConfirmationAnswer } from '@aeolus-fleet/common';

import type { ShipRepository } from '../registry/public.js';
import { recordEvent } from '../shared/events.js';
import { actorOf, type ShipCaller } from '../shared/caller.js';
import { refuse, type DomainError } from '../shared/errors.js';
import { err, ok, type Result } from '../shared/result.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import { readConfirmationAnswer, type ConfirmationIdentity } from './confirmation-answer-send.js';
import { withDataKeys, type DataKeysNeeded } from './data-keys.js';
import { checkedSend, sendWithin, type createSendMessage, type SendMessageRefusal, type SendMessageTx } from './send-message.js';

export interface WithdrawOutsideConfirmationTx extends SendMessageTx {
  ships: SendMessageTx['ships'] & Pick<ShipRepository, 'findForUpdate'>;
  confirmationSendKeys: SendMessageTx['confirmationSendKeys'] & {
    recordWithdrawal(fleetId: FleetId, closure: ConfirmationIdentity & { withdrawalMessageId: MessageId | null }): Promise<void>;
  };
}

type WithdrawalReceipt =
  | { state: 'withdrawn'; withdrawalMessageId: MessageId | null }
  | { state: 'answered'; answer: StoredOutsideConfirmationAnswer }
  | { state: 'answerPruned'; answerMessageId: MessageId; option: number; wasNoteDeleted: boolean };

type WithdrawalRefusal = SendMessageRefusal | DomainError<'MESSAGE_NOT_FOUND'>;
interface PreventedWithdrawal {
  prevented: WithdrawalRefusal;
}

export type WithdrawOutsideConfirmation = (
  caller: ShipCaller,
  input: Omit<ConfirmationIdentity, 'senderShipId'> & { model?: string | undefined },
) => Promise<Result<WithdrawalReceipt, WithdrawalRefusal>>;

/** Close the sender's open confirmation and store the withdrawal in the same transaction. */
export function createWithdrawOutsideConfirmation(deps: Omit<Parameters<typeof createSendMessage>[0], 'uow'> & {
  uow: UnitOfWork<WithdrawOutsideConfirmationTx>;
}): WithdrawOutsideConfirmation {
  return async (caller, { messageId, questionId, model }) => {
    const { fleetId, shipId: senderShipId } = caller;
    const identity = { senderShipId, messageId, questionId: questionId.toLowerCase() };
    const outcome = await withDataKeys({ sealing: deps.sealing, fleetId }, (held) =>
      deps.uow.run(async (tx): Promise<Result<WithdrawalReceipt | PreventedWithdrawal, WithdrawalRefusal | DataKeysNeeded>> => {
        const { confirmationSendKeys, messages, ships } = tx;
        const question = await confirmationSendKeys.findQuestionForUpdate(fleetId, identity);
        if (!question) return refuse('MESSAGE_NOT_FOUND', 'No outside confirmation matches this sender and question');
        if (question.acceptedAnswer) {
          const { messageId: answerMessageId, option, hasNote } = question.acceptedAnswer;
          const message = await messages.find(fleetId, answerMessageId);
          if (!message) return ok({ state: 'answerPruned', answerMessageId, option, wasNoteDeleted: hasNote });
          const answer = readConfirmationAnswer(held, message);
          return answer.isOk ? ok({ state: 'answered', answer: answer.value }) : answer;
        }
        if (question.isWithdrawn === true) {
          return ok({ state: 'withdrawn', withdrawalMessageId: question.withdrawalMessageId ?? null });
        }

        const recipient = question.recipientShipId === undefined ? undefined : await ships.findForUpdate(fleetId, question.recipientShipId);
        let withdrawalMessageId: MessageId | null = null;
        if (recipient?.retiredAt === null && recipient.removedAt === null) {
          const original = await messages.find(fleetId, messageId);
          const request = checkedSend({
            selector: { kind: 'ship', shipId: recipient.id },
            contentType: OUTSIDE_CONFIRMATION_WITHDRAWAL_CONTENT_TYPE,
            payload: JSON.stringify({ messageId, questionId: identity.questionId }),
            idempotencyKey: deps.ids('message'),
            ...(original && { inReplyTo: original.id }),
            model,
          }, deps.hasher);
          if (!request.isOk) return request;
          const sent = await sendWithin({ ...deps, tx, held }, { caller, request: request.value, outsideConfirmation: 'withdrawal' });
          if (!sent.isOk) return sent.error.kind === 'NOT_REACHABLE' ? ok({ prevented: sent.error }) : sent;
          withdrawalMessageId = sent.value.messageId;
        }
        await confirmationSendKeys.recordWithdrawal(fleetId, { ...identity, withdrawalMessageId });
        await recordEvent({ events: tx.events, ids: deps.ids }, {
          type: 'OutsideConfirmationWithdrawn',
          fleetId,
          shipId: senderShipId,
          actor: actorOf(caller),
          occurredAt: deps.clock.now(),
          details: { messageId, questionId: identity.questionId, ...(withdrawalMessageId && { withdrawalMessageId }) },
        });
        return ok({ state: 'withdrawn', withdrawalMessageId });
      }),
    );
    if (!outcome.isOk) return outcome;
    return 'prevented' in outcome.value ? err(outcome.value.prevented) : ok(outcome.value);
  };
}

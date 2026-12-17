import { OUTSIDE_CONFIRMATION_WITHDRAWAL_CONTENT_TYPE, type FleetId, type MessageId, type ShipId } from '@aeolus-fleet/common';

import type { ShipCaller } from '../shared/caller.js';
import { refuse, type DomainError } from '../shared/errors.js';
import { err, ok, type Result } from '../shared/result.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import type { StoredConfirmationSend } from './confirmation-send-key.js';
import { withDataKeys, type DataKeysNeeded } from './data-keys.js';
import { checkedSend, sendWithin, type createSendMessage, type SendMessageRefusal, type SendMessageTx } from './send-message.js';

export interface ConfirmationIdentity {
  senderShipId: ShipId;
  messageId: MessageId;
  questionId: string;
}

export interface WithdrawOutsideConfirmationTx extends SendMessageTx {
  confirmationSendKeys: {
    findQuestionForUpdate(fleetId: FleetId, identity: ConfirmationIdentity): Promise<StoredConfirmationSend | undefined>;
    recordWithdrawal(fleetId: FleetId, closure: ConfirmationIdentity & { withdrawalMessageId: MessageId }): Promise<void>;
  };
}

interface WithdrawalReceipt {
  state: 'withdrawn';
  withdrawalMessageId: MessageId;
}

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
        const { confirmationSendKeys, messages } = tx;
        const question = await confirmationSendKeys.findQuestionForUpdate(fleetId, identity);
        if (!question) return refuse('MESSAGE_NOT_FOUND', 'No outside confirmation matches this sender and question');
        if (question.withdrawalMessageId) return ok({ state: 'withdrawn', withdrawalMessageId: question.withdrawalMessageId });
        if (!question.recipientShipId) return refuse('MESSAGE_NOT_FOUND', 'The confirmation recipient is no longer available');

        const original = await messages.find(fleetId, messageId);
        const request = checkedSend({
          selector: { kind: 'ship', shipId: question.recipientShipId },
          contentType: OUTSIDE_CONFIRMATION_WITHDRAWAL_CONTENT_TYPE,
          payload: JSON.stringify({ messageId, questionId: identity.questionId }),
          idempotencyKey: deps.ids('message'),
          ...(original && { inReplyTo: original.id }),
          model,
        }, deps.hasher);
        if (!request.isOk) return request;
        const sent = await sendWithin({ ...deps, tx, held }, { caller, request: request.value, outsideConfirmation: 'withdrawal' });
        if (!sent.isOk) return sent.error.kind === 'NOT_REACHABLE' ? ok({ prevented: sent.error }) : sent;
        const withdrawalMessageId = sent.value.messageId;
        await confirmationSendKeys.recordWithdrawal(fleetId, { ...identity, withdrawalMessageId });
        return ok({ state: 'withdrawn', withdrawalMessageId });
      }),
    );
    if (!outcome.isOk) return outcome;
    return 'prevented' in outcome.value ? err(outcome.value.prevented) : ok(outcome.value);
  };
}

import { OUTSIDE_CONFIRMATION_WITHDRAWAL_CONTENT_TYPE, type FleetId, type MessageId, type ShipId, type StoredOutsideConfirmationAnswer } from '@aeolus-fleet/common';

import type { ShipRepository } from '../registry/public.js';
import { recordEvent } from '../shared/events.js';
import { actorOf, type ShipCaller } from '../shared/caller.js';
import { refuse, type DomainError } from '../shared/errors.js';
import { err, ok, type Result } from '../shared/result.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import type { StoredConfirmationSend } from './confirmation-send-key.js';
import { readConfirmationAnswer, type ConfirmationIdentity } from './confirmation-answer-send.js';
import { withDataKeys, type DataKeysNeeded } from './data-keys.js';
import { outsideConfirmationWithdrawalEvent, type RelayWithdrawalEvent } from './outside-confirmation-relay.js';
import { checkedSend, sendWithin, type createSendMessage, type SendDeps, type SendMessageRefusal, type SendMessageTx } from './send-message.js';

export interface WithdrawOutsideConfirmationTx extends SendMessageTx {
  ships: SendMessageTx['ships'] & Pick<ShipRepository, 'findForUpdate'>;
  confirmationSendKeys: SendMessageTx['confirmationSendKeys'] & {
    recordWithdrawal(fleetId: FleetId, closure: ConfirmationIdentity & { withdrawalMessageId: MessageId | null; nextQuestion?: NextConfirmation }): Promise<void>;
  };
}

export type NextConfirmation = Pick<StoredConfirmationSend, 'messageId' | 'questionId'>;
export type WithdrawalReceipt =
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
        const { confirmationSendKeys } = tx;
        const question = await confirmationSendKeys.findQuestionForUpdate(fleetId, identity);
        if (!question) return refuse('MESSAGE_NOT_FOUND', 'No outside confirmation matches this sender and question');
        if (question.acceptedAnswer) return readAcceptedConfirmationAnswer({ ...deps, tx, held }, { fleetId, acceptedAnswer: question.acceptedAnswer });
        if (question.isWithdrawn === true) {
          return ok({ state: 'withdrawn', withdrawalMessageId: question.withdrawalMessageId ?? null });
        }

        const closed = await withdrawOpenConfirmation({ ...deps, tx, held }, { caller, identity, recipientShipId: question.recipientShipId, model });
        return !closed.isOk && closed.error.kind === 'NOT_REACHABLE' ? ok({ prevented: closed.error }) : closed;
      }),
    );
    if (!outcome.isOk) return outcome;
    return 'prevented' in outcome.value ? err(outcome.value.prevented) : ok(outcome.value);
  };
}

/** Store a withdrawal while the caller still holds the previous question lock. */
export async function withdrawOpenConfirmation(
  deps: SendDeps & { tx: WithdrawOutsideConfirmationTx },
  input: { caller: ShipCaller; identity: ConfirmationIdentity; recipientShipId: ShipId | undefined; model?: string | undefined; relay?: { nextQuestion: NextConfirmation; event: RelayWithdrawalEvent } },
): Promise<Result<Extract<WithdrawalReceipt, { state: 'withdrawn' }>, WithdrawalRefusal | DataKeysNeeded>> {
  const { caller, identity, recipientShipId, model, relay } = input;
  const { fleetId } = caller;
  const { messageId } = identity;
  const { tx } = deps;
  const { confirmationSendKeys, messages, ships } = tx;
  const recipient = recipientShipId === undefined ? undefined : await ships.findForUpdate(fleetId, recipientShipId);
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
    const sent = await sendWithin(deps, { caller, request: request.value, outsideConfirmation: 'withdrawal' });
    if (!sent.isOk) return sent;
    withdrawalMessageId = sent.value.messageId;
  }
  await confirmationSendKeys.recordWithdrawal(fleetId, { ...identity, withdrawalMessageId, ...(relay && { nextQuestion: relay.nextQuestion }) });
  const event = relay?.event ?? outsideConfirmationWithdrawalEvent({ fleetId, actor: actorOf(caller), identity });
  await recordEvent({ events: tx.events, ids: deps.ids }, event({ at: deps.clock.now(), withdrawalMessageId }));
  return ok({ state: 'withdrawn', withdrawalMessageId });
}

export async function readAcceptedConfirmationAnswer(
  deps: SendDeps,
  input: { fleetId: FleetId; acceptedAnswer: NonNullable<StoredConfirmationSend['acceptedAnswer']> },
): Promise<Result<Exclude<WithdrawalReceipt, { state: 'withdrawn' }>, WithdrawalRefusal | DataKeysNeeded>> {
  const { fleetId, acceptedAnswer: { messageId: answerMessageId, option, hasNote } } = input;
  const { messages } = deps.tx;
  const message = await messages.find(fleetId, answerMessageId);
  if (!message) return ok({ state: 'answerPruned', answerMessageId, option, wasNoteDeleted: hasNote });
  const answer = readConfirmationAnswer(deps.held, message);
  return answer.isOk ? ok({ state: 'answered', answer: answer.value }) : answer;
}

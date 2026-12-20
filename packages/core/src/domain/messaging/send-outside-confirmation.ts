import { OUTSIDE_CONFIRMATION_CONTENT_TYPE, type MessageId, type Question } from '@aeolus-fleet/common';

import type { ShipCaller } from '../shared/caller.js';
import { refuse, type DomainError } from '../shared/errors.js';
import { err, ok, type Result } from '../shared/result.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import { acceptConfirmationSend, type ConfirmationSendKey } from './confirmation-send-key.js';
import { withDataKeys, type DataKeysNeeded } from './data-keys.js';
import type { SenderKey } from './ports.js';
import type { RegisterOutsideCallTx } from './register-outside-call.js';
import type { ResolveConfirmationSendTx } from './resolve-confirmation-send.js';
import { checkedSend, sendWithin, type createSendMessage, type SendMessageRefusal, type SendMessageTx } from './send-message.js';

export interface SendOutsideConfirmationTx extends SendMessageTx {
  outsideCalls: Pick<RegisterOutsideCallTx['outsideCalls'], 'findForUpdate'> & SendMessageTx['outsideCalls'];
  confirmationSendKeys: SendMessageTx['confirmationSendKeys'] & ResolveConfirmationSendTx['confirmationSendKeys'] & {
    store(key: SenderKey, stored: Extract<ConfirmationSendKey, { state: 'stored' }>): Promise<void>;
  };
}

interface OutsideConfirmationInput {
  callId: string;
  idempotencyKey: string;
  model?: string | undefined;
  deadline: string;
  question: Question;
}

interface ConfirmationSent {
  messageId: MessageId;
  questionId: string;
}
type ConfirmationSendRefusal = SendMessageRefusal | DomainError<'DELIVERY_NOT_FOUND'>;
interface PreventedConfirmationSend {
  prevented: ConfirmationSendRefusal;
}

export type SendOutsideConfirmation = (
  caller: ShipCaller,
  input: OutsideConfirmationInput,
) => Promise<Result<ConfirmationSent, ConfirmationSendRefusal>>;

/** Store the initial confirmation, its delivery and its durable send key in one unit of work. */
export function createSendOutsideConfirmation(deps: Omit<Parameters<typeof createSendMessage>[0], 'uow'> & {
  uow: UnitOfWork<SendOutsideConfirmationTx>;
}): SendOutsideConfirmation {
  return async (caller, input) => {
    const { fleetId, shipId: senderShipId } = caller;
    const callId = input.callId.toLowerCase();
    const key = { fleetId, senderShipId, idempotencyKey: input.idempotencyKey };
    const payload = JSON.stringify({ ...input.question, callId, deadline: input.deadline });
    const requestHash = deps.hasher.hash(payload);
    const outcome = await withDataKeys({ sealing: deps.sealing, fleetId }, (held) =>
      deps.uow.run(async (tx): Promise<Result<ConfirmationSent | PreventedConfirmationSend, ConfirmationSendRefusal | DataKeysNeeded>> => {
        const { confirmationSendKeys, outsideCalls } = tx;
        const original = await confirmationSendKeys.findForUpdate(key);
        const accepted = acceptConfirmationSend(original, requestHash);
        if (!accepted.isOk) return accepted;
        if (accepted.value) {
          return ok({ messageId: accepted.value.messageId, questionId: accepted.value.questionId });
        }

        const call = await outsideCalls.findForUpdate(fleetId, { proxyShipId: senderShipId, callId });
        if (!call) return refuse('DELIVERY_NOT_FOUND', 'No outside call is registered for this sender');
        if (new Date(input.deadline) <= deps.clock.now()) {
          return refuse('INVALID_FORMATTED_MESSAGE', 'The confirmation deadline must be in the future');
        }
        const request = checkedSend({
          selector: { kind: 'ship', shipId: call.callingShipId },
          contentType: OUTSIDE_CONFIRMATION_CONTENT_TYPE,
          payload,
          idempotencyKey: key.idempotencyKey,
          model: input.model,
        }, deps.hasher);
        if (!request.isOk) return request;
        const sent = await sendWithin({ ...deps, tx, held }, { caller, request: request.value, outsideConfirmation: 'question' });
        if (!sent.isOk) return sent.error.kind === 'NOT_REACHABLE' ? ok({ prevented: sent.error }) : sent;

        const identity = { messageId: sent.value.messageId, questionId: input.question.id };
        await confirmationSendKeys.store(key, { state: 'stored', ...identity, requestHash, recipientShipId: call.callingShipId, callId, deadline: new Date(input.deadline) });
        return ok(identity);
      }),
    );
    if (!outcome.isOk) return outcome;
    return 'prevented' in outcome.value ? err(outcome.value.prevented) : ok(outcome.value);
  };
}

import type { IdGenerator, MessageId } from '@aeolus-fleet/common';

import { actorOf, type ShipCaller } from '../shared/caller.js';
import type { Clock } from '../shared/clock.js';
import type { DomainError } from '../shared/errors.js';
import { recordEvent, type EventLog } from '../shared/events.js';
import { idempotencyKey } from '../shared/idempotency-key.js';
import { ok, type Result } from '../shared/result.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import { resolveConfirmationSend, type ConfirmationSendKey } from './confirmation-send-key.js';
import type { SenderKey } from './ports.js';

export interface ResolveConfirmationSendTx {
  confirmationSendKeys: {
    /** Lock this sender's key whether or not a record already exists. */
    findForUpdate(key: SenderKey): Promise<ConfirmationSendKey | undefined>;
    seal(key: SenderKey): Promise<void>;
  };
  events: EventLog;
}

type ConfirmationSendResolution =
  | { state: 'sealed' }
  | { state: 'stored'; messageId: MessageId; questionId: string; questionState: 'open' | 'withdrawn' | 'answered'; nextQuestion?: { messageId: MessageId; questionId: string } };

export type ResolveConfirmationSend = (
  caller: ShipCaller,
  input: { idempotencyKey: string },
) => Promise<Result<ConfirmationSendResolution, DomainError<'INVALID_IDEMPOTENCY_KEY'>>>;

/** Resolve a send without depending on retained exchange history. */
export function createResolveConfirmationSend(deps: {
  uow: UnitOfWork<ResolveConfirmationSendTx>;
  clock: Clock;
  ids: IdGenerator;
}): ResolveConfirmationSend {
  return async (caller, input) => {
    const checkedKey = idempotencyKey(input.idempotencyKey);
    if (!checkedKey.isOk) {
      return checkedKey;
    }

    return deps.uow.run<ConfirmationSendResolution, never>(async ({ confirmationSendKeys, events }) => {
      const key = { fleetId: caller.fleetId, senderShipId: caller.shipId, idempotencyKey: checkedKey.value };
      const existing = await confirmationSendKeys.findForUpdate(key);
      const resolution = resolveConfirmationSend(existing);
      if (resolution.state === 'stored') {
        return ok({ state: 'stored', messageId: resolution.messageId, questionId: resolution.questionId, ...(resolution.nextQuestion && { nextQuestion: resolution.nextQuestion }), questionState: resolution.acceptedAnswer ? 'answered' : resolution.isWithdrawn === true ? 'withdrawn' : 'open' });
      }
      if (!existing) {
        await confirmationSendKeys.seal(key);
        await recordEvent({ events, ids: deps.ids }, {
          type: 'ConfirmationSendKeySealed',
          fleetId: caller.fleetId,
          shipId: caller.shipId,
          actor: actorOf(caller),
          occurredAt: deps.clock.now(),
        });
      }
      return ok(resolution);
    });
  };
}

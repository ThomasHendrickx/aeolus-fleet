import type { MessageId, ShipId } from '@aeolus-fleet/common';

import { refuse, type DomainError } from '../shared/errors.js';
import { ok, type Result } from '../shared/result.js';

export interface AcceptedConfirmationAnswer {
  messageId: MessageId;
  option: number;
  hasNote: boolean;
}

export interface StoredConfirmationSend {
  state: 'stored';
  messageId: MessageId;
  questionId: string;
  requestHash: string;
  recipientShipId?: ShipId | undefined;
  callId?: string | undefined;
  deadline?: Date | undefined;
  nextQuestion?: { messageId: MessageId; questionId: string } | undefined;
  acceptedAnswer?: AcceptedConfirmationAnswer | undefined;
  isWithdrawn?: boolean;
  withdrawalMessageId?: MessageId | undefined;
}

export type ConfirmationSendKey = StoredConfirmationSend | { state: 'sealed' };

/** Resolution preserves the stored identity or seals the unused key. */
export function resolveConfirmationSend(existing: ConfirmationSendKey | undefined): ConfirmationSendKey {
  return existing ?? { state: 'sealed' };
}

/** A free key permits creation; a used key permits only an identical retry. */
export function acceptConfirmationSend(
  existing: ConfirmationSendKey | undefined,
  requestHash: string,
): Result<StoredConfirmationSend | undefined, DomainError<'IDEMPOTENCY_KEY_REUSED'>> {
  if (existing === undefined) {
    return ok(undefined);
  }
  if (existing.state === 'sealed') {
    return refuse('IDEMPOTENCY_KEY_REUSED', 'The confirmation send key is sealed');
  }
  if (existing.requestHash !== requestHash) {
    return refuse('IDEMPOTENCY_KEY_REUSED', 'The confirmation send key names a different request');
  }
  return ok(existing);
}

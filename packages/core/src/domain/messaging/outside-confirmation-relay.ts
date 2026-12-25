import { OUTSIDE_CONFIRMATION_CONTENT_TYPE, isConfirmationRelayReplyContentType, type FleetId, type MessageId, type ShipId, type ShipKind } from '@aeolus-fleet/common';

import type { Ship } from '../registry/public.js';
import { refuse, type DomainError } from '../shared/errors.js';
import type { Actor, NewEvent } from '../shared/events.js';
import { ok, type Result } from '../shared/result.js';
import type { Recipient, Selector } from '../shared/selector.js';
import type { AcceptedConfirmationAnswer, StoredConfirmationSend } from './confirmation-send-key.js';
import type { Message } from './message.js';

type QuestionState = Readonly<Pick<StoredConfirmationSend, 'recipientShipId' | 'acceptedAnswer' | 'isWithdrawn'>>;
interface PreviousQuestion {
  readonly kind: 'previous';
  readonly previous: QuestionState | undefined;
  readonly previousCallId: string | undefined;
  readonly previousDeadline: Date | undefined;
  readonly callId: string;
  readonly deadline: Date;
  readonly questionId: string;
  readonly nextQuestionId: string;
  readonly at: Date;
}

interface Advance {
  readonly kind: 'advance';
  readonly addressed: Readonly<Pick<Ship, 'kind' | 'owner'>> | undefined;
  readonly owner: Readonly<Pick<Ship, 'id' | 'kind' | 'retiredAt' | 'removedAt'>> | undefined;
  readonly isDelegated: boolean;
  readonly hasReplyId: boolean;
  readonly reply: Readonly<Pick<Message, 'contentType' | 'senderShipId' | 'inReplyToMessageId' | 'selector'>> | undefined;
  readonly addressedShipId: ShipId;
  readonly identity: { readonly senderShipId: ShipId; readonly messageId: MessageId; readonly questionId: string };
  readonly fleetId: FleetId;
  readonly actor: Actor;
}

type RelayReply = Readonly<
  | { kind: 'replyTarget'; target: Pick<Message, 'contentType'> | undefined; selector: Selector; senderKind: ShipKind }
  | { kind: 'replyQuestion'; previous: QuestionState | undefined; senderShipId: ShipId }
  | { kind: 'replyDeadline'; deadline: Date; at: Date }
  | { kind: 'replyRecipient'; recipient: Recipient; proxyShipId: ShipId }
>;

type RelayRefusal = DomainError<'MESSAGE_NOT_FOUND' | 'INVALID_FORMATTED_MESSAGE' | 'FORBIDDEN'>;
interface PreviousOutcome { addressedShipId: ShipId; acceptedAnswer?: AcceptedConfirmationAnswer }
export type RelayWithdrawalEvent = (input: { readonly at: Date; readonly withdrawalMessageId: MessageId | null }) => NewEvent;
interface AdvanceOutcome { recipientShipId: ShipId; event: RelayWithdrawalEvent }

/** The withdrawal event is the same when a question closes with or without a successor. */
export function outsideConfirmationWithdrawalEvent(input: {
  readonly fleetId: FleetId;
  readonly actor: Actor;
  readonly identity: Advance['identity'];
}): RelayWithdrawalEvent {
  const { fleetId, actor, identity: { senderShipId, messageId, questionId } } = input;
  return ({ at, withdrawalMessageId }) => ({
    type: 'OutsideConfirmationWithdrawn', fleetId, actor, shipId: senderShipId, occurredAt: at,
    details: { messageId, questionId, ...(withdrawalMessageId && { withdrawalMessageId }) },
  });
}

function noOpenReply() {
  return refuse('MESSAGE_NOT_FOUND', 'No open outside-call confirmation matches this reply');
}

/**
 * Check the relay as facts become available. A reply is checked against its target
 * before idempotency, then against the locked question and resolved recipient.
 */
export function checkOutsideConfirmationRelay(input: PreviousQuestion): Result<PreviousOutcome, RelayRefusal>;
export function checkOutsideConfirmationRelay(input: Advance): Result<AdvanceOutcome, RelayRefusal>;
export function checkOutsideConfirmationRelay(input: RelayReply): Result<undefined, RelayRefusal>;
export function checkOutsideConfirmationRelay(input: PreviousQuestion | Advance | RelayReply): Result<PreviousOutcome | AdvanceOutcome | undefined, RelayRefusal> {
  switch (input.kind) {
    case 'replyTarget':
      return input.target?.contentType.split(';', 1)[0]?.trim().toLowerCase() === OUTSIDE_CONFIRMATION_CONTENT_TYPE
        && input.selector.kind === 'ship' && input.senderKind === 'agent' ? ok(undefined) : noOpenReply();
    case 'replyQuestion': {
      const { previous, senderShipId } = input;
      return previous?.recipientShipId === senderShipId && !previous.isWithdrawn && !previous.acceptedAnswer
        ? ok(undefined) : noOpenReply();
    }
    case 'replyDeadline':
      return input.deadline <= input.at ? noOpenReply() : ok(undefined);
    case 'replyRecipient':
      return input.recipient.kind === 'ship' && input.recipient.shipId === input.proxyShipId ? ok(undefined) : noOpenReply();
    case 'previous': {
      const { previous, previousCallId, previousDeadline, callId, deadline, questionId, nextQuestionId } = input;
      const addressedShipId = previous?.recipientShipId;
      if (!addressedShipId || previousCallId !== callId || previousDeadline?.getTime() !== deadline.getTime()) {
        return refuse('MESSAGE_NOT_FOUND', 'No previous confirmation matches this call and deadline');
      }
      if (previous.acceptedAnswer) return ok({ addressedShipId, acceptedAnswer: previous.acceptedAnswer });
      if (previous.isWithdrawn || deadline <= input.at || questionId === nextQuestionId.toLowerCase()) {
        return refuse('INVALID_FORMATTED_MESSAGE', 'A relay requires an open confirmation and a new question ID');
      }
      return ok({ addressedShipId });
    }
    case 'advance': {
      const { addressed, owner, isDelegated, hasReplyId, reply, identity, addressedShipId, fleetId, actor } = input;
      if (addressed?.kind !== 'agent' || addressed.owner !== owner?.id || owner.retiredAt !== null
        || owner.removedAt !== null || (owner.kind !== 'agent' && owner.kind !== 'person')) {
        return refuse('FORBIDDEN', 'No permitted immediate owner matches this relay');
      }
      const { senderShipId, messageId } = identity;
      if ((hasReplyId || isDelegated) && (!reply || !isConfirmationRelayReplyContentType(reply.contentType)
        || reply.inReplyToMessageId !== messageId || reply.senderShipId !== addressedShipId
        || reply.selector.kind !== 'ship' || reply.selector.shipId !== senderShipId)) {
        return refuse('FORBIDDEN', 'The addressed agent must request this relay');
      }
      return ok({
        recipientShipId: owner.id,
        event: outsideConfirmationWithdrawalEvent({ fleetId, actor, identity }),
      });
    }
  }
}

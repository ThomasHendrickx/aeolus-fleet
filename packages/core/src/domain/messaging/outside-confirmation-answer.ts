import { outsideConfirmationAnswerSchema, type MessageId, type OutsideConfirmationAnswer, type ShipId } from '@aeolus-fleet/common';

import { refuse, type DomainError } from '../shared/errors.js';
import { ok, type Result } from '../shared/result.js';

/** The policy and disposition of the original confirmation, read under its lock. */
export interface OutsideConfirmationToAnswer {
  messageId: MessageId;
  questionId: string;
  senderShipId: ShipId;
  addressedShipId: ShipId;
  deadline: Date;
  offeredOptions: readonly number[];
  state: 'open' | 'answered' | 'withdrawn';
}

/** Facts about the reply and the responder's current call authority, established by core. */
interface OutsideConfirmationReply {
  responderShipId: ShipId;
  replyTo: MessageId | undefined;
  replyRecipientShipId: ShipId;
  hasAuthority: boolean;
  at: Date;
  payload: unknown;
}

/** Refusing a reply leaves the open question unchanged. */
export function checkOutsideConfirmationAnswer(
  question: OutsideConfirmationToAnswer,
  reply: OutsideConfirmationReply,
): Result<OutsideConfirmationAnswer, DomainError<'FORBIDDEN' | 'INVALID_FORMATTED_MESSAGE' | 'MESSAGE_NOT_FOUND'>> {
  if (
    reply.responderShipId !== question.addressedShipId
    || reply.replyTo !== question.messageId
    || reply.replyRecipientShipId !== question.senderShipId
  ) {
    return refuse('MESSAGE_NOT_FOUND', 'No outside confirmation matches this reply');
  }

  const answer = outsideConfirmationAnswerSchema.safeParse(reply.payload);
  if (!answer.success) {
    return refuse('INVALID_FORMATTED_MESSAGE', 'An outside confirmation answer must name its question and select an option');
  }
  if (answer.data.questionId.toLowerCase() !== question.questionId.toLowerCase()) {
    return refuse('MESSAGE_NOT_FOUND', 'No outside confirmation matches this reply');
  }
  if (question.state !== 'open' || !(reply.at < question.deadline)) {
    return refuse('MESSAGE_NOT_FOUND', 'The outside confirmation no longer accepts answers');
  }
  if (!reply.hasAuthority) {
    return refuse('FORBIDDEN', 'The addressed ship lacks authority to answer this outside call');
  }
  if (!question.offeredOptions.includes(answer.data.option)) {
    return refuse('INVALID_FORMATTED_MESSAGE', 'The selected option was not offered for this outside call');
  }
  return ok(answer.data);
}

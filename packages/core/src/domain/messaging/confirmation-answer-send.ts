import { outsideConfirmationAnswerSchema, outsideConfirmationQuestionSchema, type FleetId, type MessageId, type ShipId } from '@aeolus-fleet/common';

import { findResponsiblePerson, type ShipRepository } from '../registry/public.js';
import type { ShipCaller } from '../shared/caller.js';
import { refuse, type DomainError } from '../shared/errors.js';
import { ok, type Result } from '../shared/result.js';
import type { ChangeOutsideCallDelegationTx } from './change-outside-call-delegation.js';
import type { AcceptedConfirmationAnswer, StoredConfirmationSend } from './confirmation-send-key.js';
import { unsealed, type DataKeysNeeded, type HeldDataKeys } from './data-keys.js';
import type { Message } from './message.js';
import { checkOutsideCallDelegation } from './outside-call-delegation.js';
import { checkOutsideConfirmationAnswer } from './outside-confirmation-answer.js';

export interface ConfirmationIdentity {
  senderShipId: ShipId;
  messageId: MessageId;
  questionId: string;
}

export interface ConfirmationAnswers {
  hasAcceptedAnswer(fleetId: FleetId, messageId: MessageId): Promise<boolean>;
  hasQuestion(fleetId: FleetId, questionId: string): Promise<boolean>;
  findQuestionForUpdate(fleetId: FleetId, identity: ConfirmationIdentity): Promise<StoredConfirmationSend | undefined>;
  recordAnswer(fleetId: FleetId, answer: ConfirmationIdentity & { acceptedAnswer: AcceptedConfirmationAnswer }): Promise<void>;
}

export interface ConfirmationAnswerTx extends Pick<ChangeOutsideCallDelegationTx, 'outsideCalls' | 'outsideCallDelegations'> {
  confirmationSendKeys: ConfirmationAnswers;
  ships: Pick<ShipRepository, 'find' | 'lockOwnership'>;
}

type ConfirmationAnswerRefusal = DomainError<'FORBIDDEN' | 'INVALID_FORMATTED_MESSAGE' | 'MESSAGE_NOT_FOUND' | 'KEY_UNAVAILABLE'>;

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const answerQuestionSchema = outsideConfirmationAnswerSchema.pick({ questionId: true });

export function answerQuestionId(payload: string): string | undefined {
  const parsed = answerQuestionSchema.safeParse(parsedJson(payload));
  return parsed.success ? parsed.data.questionId.toLowerCase() : undefined;
}

export function readConfirmationQuestion(held: HeldDataKeys, message: Message) {
  const { fleetId, id, payload } = message;
  const plaintext = unsealed(held, { row: { fleetId, rowId: id }, payload });
  if (!plaintext.isOk) return plaintext;
  const parsed = outsideConfirmationQuestionSchema.safeParse(parsedJson(plaintext.value));
  return parsed.success ? ok(parsed.data) : refuse('MESSAGE_NOT_FOUND', 'No outside confirmation matches this reply');
}

/** Checks and locks the confirmation before the send stores anything. */
export async function lockConfirmationAnswer(
  deps: { tx: ConfirmationAnswerTx; held: HeldDataKeys; now: () => Date },
  reply: { caller: ShipCaller; original: Message; payload: string },
): Promise<Result<ConfirmationIdentity & Omit<AcceptedConfirmationAnswer, 'messageId'>, ConfirmationAnswerRefusal | DataKeysNeeded>> {
  const { caller, original } = reply;
  const { fleetId } = caller;
  const parsed = readConfirmationQuestion(deps.held, original);
  if (!parsed.isOk) return parsed;
  const question = parsed.value;
  const callId = question.callId.toLowerCase();
  const proxyShipId = original.senderShipId;
  const { outsideCalls, outsideCallDelegations, ships } = deps.tx;
  const call = await outsideCalls.find(fleetId, { proxyShipId, callId });
  const person = call && await findResponsiblePerson(ships, { fleetId, shipId: call.callingShipId });
  const identity = { senderShipId: original.senderShipId, messageId: original.id, questionId: question.id.toLowerCase() };
  const { confirmationSendKeys } = deps.tx;
  const confirmation = await confirmationSendKeys.findQuestionForUpdate(fleetId, identity);
  const addressedShipId = confirmation?.recipientShipId;
  if (!confirmation || !addressedShipId) return refuse('MESSAGE_NOT_FOUND', 'No outside confirmation matches this reply');

  const hasGrant = caller.kind === 'agent' && person !== undefined
    && await outsideCallDelegations.hasGrant(fleetId, { proxyShipId, callId, agentShipId: caller.shipId, grantorShipId: person });
  const { hasAuthority } = checkOutsideCallDelegation({ kind: 'answer', caller, responsiblePerson: person, hasGrant });
  const checked = checkOutsideConfirmationAnswer({
    ...identity,
    addressedShipId,
    deadline: new Date(question.deadline),
    offeredOptions: question.options.map(({ key }) => key),
    state: confirmation.acceptedAnswer ? 'answered' : confirmation.isWithdrawn === true ? 'withdrawn' : 'open',
  }, {
    responderShipId: caller.shipId,
    replyTo: original.id,
    replyRecipientShipId: original.senderShipId,
    payload: parsedJson(reply.payload),
    hasAuthority,
    at: deps.now(),
  });
  return checked.isOk ? ok({ ...identity, option: checked.value.option, hasNote: checked.value.note !== undefined }) : checked;
}

/** Reads the accepted answer using the same fleet sealing as the retained message. */
export function readConfirmationAnswer(held: HeldDataKeys, message: Message) {
  const plaintext = unsealed(held, { row: { fleetId: message.fleetId, rowId: message.id }, payload: message.payload });
  if (!plaintext.isOk) return plaintext;
  const parsed = outsideConfirmationAnswerSchema.safeParse(parsedJson(plaintext.value));
  return parsed.success
    ? ok({ ...parsed.data, messageId: message.id })
    : refuse('MESSAGE_NOT_FOUND', 'The accepted confirmation answer is not available');
}

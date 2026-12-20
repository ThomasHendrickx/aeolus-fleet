import { OUTSIDE_CONFIRMATION_WITHDRAWAL_CONTENT_TYPE, OUTSIDE_CONFIRMATION_CONTENT_TYPE, isAnswerContentType, isConfirmationRelayReplyContentType, isPingContentType, isWithdrawalContentType, withdrawalOf, PING_CONTENT_TYPE, SCHEDULE_IDEMPOTENCY_KEY_PREFIX, type IdGenerator, type MediaId, type MessageId, type ShipId } from '@aeolus-fleet/common';

import {
  checkReach,
  resolveLabelSelection,
  resolveSelector,
  type ShipRepository,
  type CheckReachTx,
  type NotReachable,
  type ResolveLabelSelectionTx,
  type ResolveSelectorTx,
  type UnresolvableSelector,
} from '../registry/public.js';
import { hasScope, isCrew, type ShipCaller } from '../shared/caller.js';
import type { Clock } from '../shared/clock.js';
import { refuse, type DomainError } from '../shared/errors.js';
import { recordEvent, type Actor, type EventLog } from '../shared/events.js';
import type { Notifier } from '../shared/notifier.js';
import { err, ok, type Result } from '../shared/result.js';
import { closeCallWithin } from './call-round.js';
import { answerCall, type CallRefusal } from './meeting-call.js';
import { isAnswerToSender } from './answer.js';
import type { LabelSelector, MeetingSelector, Selector } from '../shared/selector.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import { checkReachToEach } from './check-reach-to-each.js';
import { contentType } from './content-type.js';
import { withinDailyMessageLimit, type DailyMessageLimitTx } from './daily-message-limit.js';
import { idempotencyKey } from '../shared/idempotency-key.js';
import { acceptContribution, acceptLabelMessage, acceptMessage, repeatOf, type AcceptRefusal, type RepeatRefusal, type ScheduledFor } from './message.js';
import { checkFormattedMessage } from './formatted-message.js';
import { answerQuestionId, lockConfirmationAnswer, readConfirmationQuestion, type ConfirmationAnswerTx } from './confirmation-answer-send.js';
import { payload } from './payload.js';
import type { DeliveryRepository, FleetSealingRepository, MeetingRepository, MessageRepository, RequestHasher } from './ports.js';
import { sealedMessage, unsealed, withDataKeys, type DataKeysNeeded, type HeldDataKeys, type PayloadSealing } from './data-keys.js';
import type { Message } from './message.js';
import { checkContribution, type ContributionRefusal, type Meeting } from './meeting.js';
import { sendRequestText } from './send-request.js';
import { acceptedNaming, holdNamedMedia, nameMedia, namedMedia, type MediaNamingTx } from './media-names.js';

export interface SendMessageTx extends Omit<ResolveSelectorTx, 'ships'>, Omit<CheckReachTx, 'ships'>, DailyMessageLimitTx, ConfirmationAnswerTx {
  ships: ResolveSelectorTx['ships'] & CheckReachTx['ships'] & ResolveLabelSelectionTx['ships'] & ConfirmationAnswerTx['ships'] & Pick<ShipRepository, 'findMany'>;
  messages: MessageRepository;
  deliveries: DeliveryRepository;
  meetings: MeetingRepository;
  sealings: Pick<FleetSealingRepository, 'currentDataKeyId'>;
  events: EventLog;
  notifier: Notifier;
  mediaFiles: MediaNamingTx['mediaFiles'];
}

export interface MessageToSend {
  callId?: MessageId;
  selector: Selector;
  payload: string;
  /** Any well-formed media type, passed on untouched; text/plain when the sender gives none. */
  contentType?: string;
  /** The exact model the sender's session runs: every ship but argo states it. */
  model?: string;
  idempotencyKey: string;
  /** The id of the message, in the same fleet, this one replies to. */
  inReplyTo?: MessageId;
  /** A forced send: act now (decision 0040). It needs messages:force, and its delivery comes first. */
  isForced?: boolean;
  /** The media files it names, 1 to 10, each once (decision 0076, R6). */
  media?: readonly MediaId[];
}

export interface MessageSent {
  /** The message's id: the original one when the sender used the idempotency key before. */
  messageId: MessageId;
}

export type SendMessageRefusal =
  | DomainError<'INVALID_FORMATTED_MESSAGE' | 'PAYLOAD_TOO_LARGE' | 'INVALID_CONTENT_TYPE' | 'INVALID_IDEMPOTENCY_KEY' | 'RESERVED_CONTENT_TYPE' | 'FORCE_NOT_ALLOWED'>
  | RepeatRefusal
  | UnresolvableSelector
  | AcceptRefusal
  | NotReachable
  | CallRefusal
  | ContributionRefusal
  | DomainError<'MESSAGE_LIMIT_REACHED' | 'KEY_UNAVAILABLE' | 'PARTICIPANT_NOT_FOUND' | 'ALREADY_PRESENT' | 'MESSAGE_NOT_FOUND' | 'FORBIDDEN' | 'INVALID_MEDIA' | 'MEDIA_NOT_FOUND'>;

export type SendMessage = (caller: ShipCaller, input: MessageToSend) => Promise<Result<MessageSent, SendMessageRefusal>>;

/**
 * Use case: the calling ship sends a message (`send`). The sender is always
 * the caller, `argo` included; its scope (messages:send) is checked before
 * this runs. The message, its delivery, MessageAccepted and the notice that
 * wakes its receivers are one unit of work: the sender gets its id only once
 * all of it is committed (ADR 0003). A payload over 256 KB, a content type that
 * is no media type or a bad key is refused before the unit of work starts, so
 * nothing is stored. Without a content type the message is text/plain: the
 * same request as one that names text/plain. The ping content type is
 * reserved: only the ping call sends one, so pings never stack. Every ship but
 * argo states its model; the model is no part of the request, so a retry
 * after the session switched model is still a repeat. Newly accepted questions
 * and steps must match common's schema on plaintext, after the repeat check
 * and before recipient resolution or sealing. Other content types stay opaque.
 *
 * A repeat, the same sender with the same idempotency key and the same
 * request, returns the original message's id and stores nothing; the same key
 * with another request is refused. The key is checked before the selector, so
 * a retry still gets its OK after the recipient was retired. Locks, in this
 * order: the sender's key, so two sends with one key take turns and the second
 * finds the first one's message; then the ship the message is addressed to,
 * held against a retire; then the fleet's network settings, held shared
 * against a change of rules.
 *
 * With network rules set, a send no rule allows is refused (decision 0034):
 * its unit of work commits only the refusal's record, and the sender gets a
 * refusal without reasons. argo, and an answer to the sender of a message the
 * ship received, always go through.
 *
 * A forced send (decision 0040) needs messages:force, checked before the unit
 * of work starts, so a refusal stores nothing; it rides send reach as any
 * send. Its delivery records that it was forced and comes first.
 *
 * A send to a meeting is a contribution (decision 0061): one message, one
 * delivery per other participant, in the same unit of work, with no reach
 * check: the owner reached each participant when it joined.
 *
 * A send to a label (decision 0065) resolves the selection into its ships,
 * never the sender, each held in id order after the key; the sender must
 * reach every one, or the send is refused whole. One message, one delivery
 * per ship, in the same unit of work.
 *
 * A send that names media files (decision 0076, R6) holds each, after every
 * other check, when it is a stored file of the fleet the sender may name,
 * and stores the names with the message; else it is refused
 * MEDIA_NOT_FOUND, one message for every cause, and stores nothing. The
 * request hash covers the names in their order, and MessageAccepted carries
 * the ids. A send makes no call to the media store.
 *
 * In a sealed fleet (decision 0068, B8) the payload is stored sealed under
 * the fleet's current data key, bound to the new message's id, with its
 * plain byte count. The key is unwrapped before the unit of work, never in
 * it; a key the company's key vault does not give refuses KEY_UNAVAILABLE
 * and nothing is stored.
 */
export function createSendMessage(deps: {
  uow: UnitOfWork<SendMessageTx>;
  clock: Clock;
  ids: IdGenerator;
  hasher: RequestHasher;
  sealing: PayloadSealing;
}): SendMessage {
  return async (caller, input) => {
    if (input.contentType !== undefined && isPingContentType(input.contentType)) {
      return refuse('RESERVED_CONTENT_TYPE', `${PING_CONTENT_TYPE} is reserved for pings: ping a ship from the console`);
    }
    if (input.isForced === true && !hasScope(caller, 'messages:force')) {
      return refuse('FORCE_NOT_ALLOWED', 'A forced send needs the messages:force scope');
    }
    const request = checkedSend(input, deps.hasher);
    if (!request.isOk) {
      return request;
    }
    const outcome = await withDataKeys({ sealing: deps.sealing, fleetId: caller.fleetId }, (held) =>
      deps.uow.run(async (tx): Promise<Result<MessageSent | { prevented: NotReachable }, SendMessageRefusal | DataKeysNeeded>> => {
        const sent = await sendWithin({ tx, clock: deps.clock, ids: deps.ids, hasher: deps.hasher, held }, { caller, request: request.value });
        // A send the network rules refused stored only its refusal's record: committed, then refused.
        return !sent.isOk && sent.error.kind === 'NOT_REACHABLE' ? ok({ prevented: sent.error }) : sent;
      }),
    );
    if (!outcome.isOk) {
      return outcome;
    }
    return 'prevented' in outcome.value ? err(outcome.value.prevented) : ok(outcome.value);
  };
}

/** A send whose payload, content type and key were checked, with the hash of its request. */
export interface CheckedSend {
  callId?: MessageId;
  selector: Selector;
  payload: string;
  contentType: string;
  model: string | undefined;
  idempotencyKey: string;
  inReplyTo: MessageId | undefined;
  isForced: boolean;
  /** The media files it names, checked; none when it names none. */
  media: MediaId[];
  requestHash: string;
  /** The hash of the request with its payload left out: a sealed message's (decision 0068, B10). */
  sealedRequestHash: string;
  /** For a schedule's send: the schedule and its send time, carried on the envelope (decision 0062). */
  scheduledFor?: ScheduledFor;
}

/**
 * Checks what a send asks for before any unit of work starts, so a refusal
 * stores nothing: the payload, the content type (text/plain when none is
 * given) and the key; and hashes the request.
 */
export function checkedSend(input: MessageToSend, hasher: RequestHasher): Result<CheckedSend, SendMessageRefusal> {
  const text = payload(input.payload);
  if (!text.isOk) {
    return text;
  }
  const mediaType = contentType(input.contentType);
  if (!mediaType.isOk) {
    return mediaType;
  }
  const key = idempotencyKey(input.idempotencyKey);
  if (!key.isOk) {
    return key;
  }
  if (key.value.startsWith(SCHEDULE_IDEMPOTENCY_KEY_PREFIX)) {
    return refuse('INVALID_IDEMPOTENCY_KEY', `An idempotency key starting ${SCHEDULE_IDEMPOTENCY_KEY_PREFIX} is reserved for scheduled messages: pick another key`);
  }
  const media = namedMedia(input.media);
  if (!media.isOk) {
    return media;
  }
  const { selector, inReplyTo, callId } = input;
  if (callId !== undefined && selector.kind !== 'meeting') return refuse('MESSAGE_NOT_FOUND', 'An answer names a call in a meeting');
  const isForced = input.isForced === true;
  const request = { callId, selector, contentType: mediaType.value, inReplyTo, isForced, media: media.value };
  const requestHash = hasher.hash(sendRequestText({ ...request, payload: text.value }));
  const sealedRequestHash = hasher.hash(sendRequestText({ ...request, payload: undefined }));
  return ok({ callId, selector, payload: text.value, contentType: mediaType.value, model: input.model, idempotencyKey: key.value, inReplyTo, isForced, media: media.value, requestHash, sealedRequestHash });
}

/** What a send runs with inside its unit of work: the data keys it seals and unseals with among them (decision 0068). */
export interface SendDeps {
  hasher: RequestHasher;
  tx: SendMessageTx;
  clock: Clock;
  ids: IdGenerator;
  held: HeldDataKeys;
}

function confirmationContentType(contentType: string): string | undefined {
  return contentType.split(';', 1)[0]?.trim().toLowerCase();
}

/** Sends a checked request inside the caller's unit of work, as {@link createSendMessage} describes. */
export async function sendWithin(
  deps: SendDeps,
  send: { caller: ShipCaller; request: CheckedSend; actor?: Actor; outsideConfirmation?: 'question' | 'withdrawal' },
): Promise<Result<MessageSent, SendMessageRefusal | DataKeysNeeded>> {
  const { tx, clock, ids } = deps;
  const { fleetId, shipId: senderShipId } = send.caller;
  const { selector, inReplyTo } = send.request;
  const confirmationType = confirmationContentType(send.request.contentType);
  const isConfirmedWithdrawal = confirmationType === OUTSIDE_CONFIRMATION_WITHDRAWAL_CONTENT_TYPE && send.outsideConfirmation === 'withdrawal';
  if (
    (confirmationType === OUTSIDE_CONFIRMATION_CONTENT_TYPE && send.outsideConfirmation !== 'question')
    || (confirmationType === OUTSIDE_CONFIRMATION_WITHDRAWAL_CONTENT_TYPE && !isConfirmedWithdrawal)
  ) {
    return refuse('RESERVED_CONTENT_TYPE', 'Use the outside confirmation procedure for this content type');
  }
  if (isWithdrawalContentType(send.request.contentType)) {
    const withdrawal = withdrawalOf(send.request);
    if (withdrawal && await tx.confirmationSendKeys.hasQuestion(fleetId, withdrawal.questionId.toLowerCase())) {
      return refuse('RESERVED_CONTENT_TYPE', 'Use withdrawOutsideConfirmation to withdraw an outside-call confirmation');
    }
  }
  const isAnswer = isAnswerContentType(send.request.contentType);
  const answerTarget = isAnswer && inReplyTo !== undefined ? await tx.messages.find(fleetId, inReplyTo) : undefined;
  const confirmationTarget = answerTarget && confirmationContentType(answerTarget.contentType) === OUTSIDE_CONFIRMATION_CONTENT_TYPE
    ? answerTarget
    : undefined;
  if (confirmationTarget && selector.kind !== 'ship') {
    return refuse('MESSAGE_NOT_FOUND', 'No outside confirmation matches this reply');
  }
  if (isAnswer && !confirmationTarget) {
    const questionId = answerQuestionId(send.request.payload);
    if (questionId && answerTarget?.askedQuestionId?.toLowerCase() !== questionId
      && await tx.confirmationSendKeys.hasQuestion(fleetId, questionId)) {
      return refuse('MESSAGE_NOT_FOUND', 'No outside confirmation matches this reply');
    }
  }
  const isRelayReply = isConfirmationRelayReplyContentType(send.request.contentType);
  const relayTarget = isRelayReply && inReplyTo ? await tx.messages.find(fleetId, inReplyTo) : undefined;
  if (isRelayReply) {
    const format = checkFormattedMessage(send.request);
    if (!format.isOk) return format;
    if (!relayTarget || confirmationContentType(relayTarget.contentType) !== OUTSIDE_CONFIRMATION_CONTENT_TYPE
      || selector.kind !== 'ship' || send.caller.kind !== 'agent') {
      return refuse('MESSAGE_NOT_FOUND', 'No open outside-call confirmation matches this reply');
    }
  }
  const senderKey = { fleetId, senderShipId, idempotencyKey: send.request.idempotencyKey };
  await tx.messages.lockIdempotencyKey(senderKey);
  const original = await tx.messages.findByIdempotencyKey(senderKey);
  if (original) {
    return repeatWithin(deps, { original, request: send.request });
  }

  const format = checkFormattedMessage(send.request);
  if (!format.isOk) {
    return format;
  }

  if (selector.kind === 'meeting') {
    return contributeWithin(deps, { ...send, meeting: selector });
  }
  if (selector.kind === 'label') {
    return sendToLabelWithin(deps, { ...send, label: selector });
  }
  const confirmation = confirmationTarget
    ? await lockConfirmationAnswer({ tx, held: deps.held, now: () => clock.now() }, {
      caller: send.caller, original: confirmationTarget, payload: send.request.payload,
    })
    : ok(undefined);
  if (!confirmation.isOk) {
    return confirmation;
  }

  if (relayTarget) {
    const questionId = answerQuestionId(send.request.payload);
    const previous = questionId && await tx.confirmationSendKeys.findQuestionForUpdate(fleetId, {
      senderShipId: relayTarget.senderShipId, messageId: relayTarget.id, questionId,
    });
    if (!previous || previous.recipientShipId !== senderShipId || previous.isWithdrawn || previous.acceptedAnswer) {
      return refuse('MESSAGE_NOT_FOUND', 'No open outside-call confirmation matches this reply');
    }
    const question = readConfirmationQuestion(deps.held, relayTarget);
    if (!question.isOk) return question;
    if (new Date(question.value.deadline) <= clock.now()) {
      return refuse('MESSAGE_NOT_FOUND', 'No open outside-call confirmation matches this reply');
    }
  }

  const recipient = await resolveSelector(tx, { fleetId, selector });
  if (!recipient.isOk) {
    return recipient;
  }
  if (relayTarget && (recipient.value.kind !== 'ship' || recipient.value.shipId !== relayTarget.senderShipId)) {
    return refuse('MESSAGE_NOT_FOUND', 'No open outside-call confirmation matches this reply');
  }
  if (confirmation.value && (recipient.value.kind !== 'ship' || recipient.value.shipId !== confirmation.value.senderShipId)) {
    return refuse('MESSAGE_NOT_FOUND', 'No outside confirmation matches this reply');
  }
  const at = clock.now();
  const repliedTo = isAnswer ? answerTarget : inReplyTo === undefined ? undefined : await tx.messages.find(fleetId, inReplyTo);
  const repliedDelivery = repliedTo && (await tx.deliveries.findOfMessageReaching(fleetId, { messageId: repliedTo.id, shipId: senderShipId }));
  // The withdrawal use case already proved the original sender and addressed ship under the confirmation lock.
  const reach = isConfirmedWithdrawal ? ok({}) : await checkReach(
    { tx, ids },
    {
      fleetId,
      senderShipId,
      recipient: recipient.value,
      isAnswerToSender: isAnswerToSender({ senderShipId, recipient: recipient.value }, repliedTo && repliedDelivery && { message: repliedTo, delivery: repliedDelivery }),
      at,
    },
  );
  if (!reach.isOk) {
    return reach;
  }
  const withinLimit = await withinDailyMessageLimit(tx, { fleetId, time: at });
  if (!withinLimit.isOk) {
    return withinLimit;
  }
  const accepted = acceptMessage(
    { recipient: recipient.value, repliedTo, ...reach.value },
    {
      messageId: ids('message'),
      deliveryId: ids('delivery'),
      fleetId,
      senderShipId,
      payload: send.request.payload,
      contentType: send.request.contentType,
      model: send.request.model,
      senderKind: send.caller.kind,
      senderLeaseId: send.request.scheduledFor === undefined && isCrew(send.caller) ? send.caller.leaseId : null,
      idempotencyKey: send.request.idempotencyKey,
      requestHash: send.request.requestHash,
      inReplyTo,
      isForced: send.request.isForced,
      ...(send.caller.signedInAccountId === undefined ? {} : { signedInAccountId: send.caller.signedInAccountId }),
      ...(send.actor && { actor: send.actor }),
      ...(send.request.scheduledFor && { scheduledFor: send.request.scheduledFor }),
      at,
    },
  );
  if (!accepted.isOk) {
    return accepted;
  }

  const { delivery } = accepted.value;
  const held = await holdNamedMedia(tx, { fleetId, shipId: senderShipId, mediaIds: send.request.media });
  if (!held.isOk) {
    return held;
  }
  const message = await sealedMessage(deps, { message: accepted.value.message, sealedRequestHash: send.request.sealedRequestHash });
  if (!message.isOk) {
    return message;
  }
  await tx.messages.create(message.value);
  await nameMedia(tx, { fleetId, messageId: message.value.id, mediaIds: send.request.media, at });
  await tx.deliveries.create(delivery, message.value);
  if (confirmation.value) {
    const { option, hasNote, ...identity } = confirmation.value;
    await tx.confirmationSendKeys.recordAnswer(fleetId, {
      ...identity, acceptedAnswer: { messageId: message.value.id, option, hasNote },
    });
    await recordEvent({ events: tx.events, ids }, {
      type: 'OutsideConfirmationAnswered',
      fleetId,
      shipId: senderShipId,
      actor: { kind: 'ship', shipId: senderShipId },
      occurredAt: at,
      details: { messageId: confirmation.value.messageId, questionId: confirmation.value.questionId, answerMessageId: message.value.id },
    });
  }
  for (const event of acceptedNaming(accepted.value.events, send.request.media)) {
    await recordEvent({ events: tx.events, ids }, event);
  }
  await tx.notifier.deliveryPending({ fleetId, deliveryId: delivery.id, recipient: delivery.recipient });
  return ok({ messageId: message.value.id });
}

/**
 * A repeat of the sender's key: the original's id when it is the same request,
 * its payload unsealed when sealed, so a sealed original needs its data key.
 */
function repeatWithin(deps: SendDeps, repeat: { original: Message; request: CheckedSend }): Result<MessageSent, SendMessageRefusal | DataKeysNeeded> {
  const { original, request } = repeat;
  const plainPayload = unsealed(deps.held, { row: { fleetId: original.fleetId, rowId: original.id }, payload: original.payload });
  if (!plainPayload.isOk) {
    return plainPayload;
  }
  const same = repeatOf({ message: original, plainPayload: plainPayload.value }, request);
  return same.isOk ? ok({ messageId: same.value }) : same;
}

/**
 * A contribution to a meeting, inside the send's unit of work, its key
 * checked already (decision 0061). The meeting stays held until the unit of
 * work ends, and so does every participant it goes to, as a send holds the
 * ship it addresses; a retired participant is addressed no more and gets
 * none. One message, one delivery per other participant, one MessageAccepted
 * and one notice each.
 */
async function contributeWithin(
  deps: SendDeps,
  send: { caller: ShipCaller; request: CheckedSend; actor?: Actor; meeting: MeetingSelector },
): Promise<Result<MessageSent, SendMessageRefusal | DataKeysNeeded>> {
  const { tx, clock, ids } = deps;
  const { fleetId, shipId: senderShipId } = send.caller;
  const { meetingId } = send.meeting;
  const meeting = await tx.meetings.findForNoKeyUpdate(fleetId, meetingId);
  const participants = checkContribution(meeting, { meetingId, callId: send.request.callId, senderShipId, senderKind: send.caller.kind, inReplyTo: send.request.inReplyTo, isForced: send.request.isForced, at: clock.now() });
  if (!participants.isOk) return participants;
  if (send.request.callId !== undefined) {
    if (meeting === undefined) return refuse('MEETING_NOT_FOUND', 'The meeting does not exist');
    return answerWithin(deps, { ...send, meeting });
  }
  const reached: ShipId[] = [];
  for (const shipId of participants.value) {
    const ship = await tx.ships.findForShare(fleetId, shipId);
    if (ship?.retiredAt === null) {
      reached.push(shipId);
    }
  }
  if (reached.length === 0) {
    return refuse('UNRESOLVABLE_SELECTOR', `No other participant of meeting ${meetingId} is active: a retired ship is never addressed again`);
  }
  const at = clock.now();
  const withinLimit = await withinDailyMessageLimit(tx, { fleetId, time: at });
  if (!withinLimit.isOk) {
    return withinLimit;
  }
  const accepted = acceptContribution({
    messageId: ids('message'),
    fleetId,
    senderShipId,
    meetingId,
    deliveries: reached.map((shipId) => ({ deliveryId: ids('delivery'), shipId })),
    payload: send.request.payload,
    contentType: send.request.contentType,
    model: send.request.model,
    senderKind: send.caller.kind,
    senderLeaseId: send.request.scheduledFor === undefined && isCrew(send.caller) ? send.caller.leaseId : null,
    idempotencyKey: send.request.idempotencyKey,
    requestHash: send.request.requestHash,
    ...(send.caller.signedInAccountId === undefined ? {} : { signedInAccountId: send.caller.signedInAccountId }),
    at,
  });
  if (!accepted.isOk) {
    return accepted;
  }
  const { deliveries } = accepted.value;
  const held = await holdNamedMedia(tx, { fleetId, shipId: senderShipId, mediaIds: send.request.media });
  if (!held.isOk) {
    return held;
  }
  const message = await sealedMessage(deps, { message: accepted.value.message, sealedRequestHash: send.request.sealedRequestHash });
  if (!message.isOk) {
    return message;
  }
  await tx.messages.create(message.value);
  await nameMedia(tx, { fleetId, messageId: message.value.id, mediaIds: send.request.media, at });
  for (const delivery of deliveries) {
    await tx.deliveries.create(delivery, message.value);
  }
  await tx.meetings.contributed(fleetId, { meetingId, at });
  for (const event of acceptedNaming(accepted.value.events, send.request.media)) {
    await recordEvent({ events: tx.events, ids }, event);
  }
  for (const delivery of deliveries) {
    await tx.notifier.deliveryPending({ fleetId, deliveryId: delivery.id, recipient: delivery.recipient });
  }
  return ok({ messageId: message.value.id });
}

/**
 * A send to a label selection, inside the send's unit of work, its key
 * checked already (decision 0065). Every ship of the list stays held until
 * the unit of work ends; the reach to each is checked as a send to it, and
 * the first refused refuses the whole send with only its record stored. One
 * message, one delivery per ship, one MessageAccepted and one notice each.
 */
async function sendToLabelWithin(
  deps: SendDeps,
  send: { caller: ShipCaller; request: CheckedSend; actor?: Actor; label: LabelSelector },
): Promise<Result<MessageSent, SendMessageRefusal | DataKeysNeeded>> {
  const { tx, clock, ids } = deps;
  const { fleetId, shipId: senderShipId } = send.caller;
  const { inReplyTo } = send.request;
  const ships = await resolveLabelSelection(tx, { fleetId, valueIds: send.label.valueIds, senderShipId });
  if (!ships.isOk) {
    return ships;
  }
  const at = clock.now();
  const repliedTo = inReplyTo === undefined ? undefined : await tx.messages.find(fleetId, inReplyTo);
  const repliedDelivery = repliedTo && (await tx.deliveries.findOfMessageReaching(fleetId, { messageId: repliedTo.id, shipId: senderShipId }));
  const reach = await checkReachToEach(
    { tx, ids },
    { fleetId, senderShipId, recipients: ships.value.map((shipId) => ({ kind: 'ship', shipId })), asked: repliedTo && repliedDelivery && { message: repliedTo, delivery: repliedDelivery }, at },
  );
  if (!reach.isOk) {
    return reach;
  }
  const withinLimit = await withinDailyMessageLimit(tx, { fleetId, time: at });
  if (!withinLimit.isOk) {
    return withinLimit;
  }
  const accepted = acceptLabelMessage(repliedTo, {
    messageId: ids('message'),
    fleetId,
    senderShipId,
    valueIds: send.label.valueIds,
    deliveries: ships.value.map((shipId) => ({ deliveryId: ids('delivery'), shipId })),
    payload: send.request.payload,
    contentType: send.request.contentType,
    model: send.request.model,
    senderKind: send.caller.kind,
    senderLeaseId: send.request.scheduledFor === undefined && isCrew(send.caller) ? send.caller.leaseId : null,
    idempotencyKey: send.request.idempotencyKey,
    requestHash: send.request.requestHash,
    inReplyTo,
    isForced: send.request.isForced,
    ...(send.caller.signedInAccountId === undefined ? {} : { signedInAccountId: send.caller.signedInAccountId }),
    ...(send.actor && { actor: send.actor }),
    ...(send.request.scheduledFor && { scheduledFor: send.request.scheduledFor }),
    at,
  });
  if (!accepted.isOk) {
    return accepted;
  }
  const { deliveries } = accepted.value;
  const held = await holdNamedMedia(tx, { fleetId, shipId: senderShipId, mediaIds: send.request.media });
  if (!held.isOk) {
    return held;
  }
  const message = await sealedMessage(deps, { message: accepted.value.message, sealedRequestHash: send.request.sealedRequestHash });
  if (!message.isOk) {
    return message;
  }
  await tx.messages.create(message.value);
  await nameMedia(tx, { fleetId, messageId: message.value.id, mediaIds: send.request.media, at });
  for (const delivery of deliveries) {
    await tx.deliveries.create(delivery, message.value);
  }
  for (const event of acceptedNaming(accepted.value.events, send.request.media)) {
    await recordEvent({ events: tx.events, ids }, event);
  }
  for (const delivery of deliveries) {
    await tx.notifier.deliveryPending({ fleetId, deliveryId: delivery.id, recipient: delivery.recipient });
  }
  return ok({ messageId: message.value.id });
}


/** An answer has a stored message and event, but no individual delivery. */
async function answerWithin(deps: SendDeps, send: { caller: ShipCaller; request: CheckedSend; meeting: Meeting }): Promise<Result<MessageSent, SendMessageRefusal | DataKeysNeeded>> {
  const { tx, ids } = deps;
  const { meeting, caller, request } = send;
  if (request.callId === undefined) return refuse('MESSAGE_NOT_FOUND', 'An answer must name its call');
  const at = deps.clock.now();
  const messageId = ids('message');
  const answered = answerCall(await tx.meetings.findCall(caller.fleetId, { meetingId: meeting.id, callId: request.callId }), { by: caller.shipId, messageId, payload: request.payload, at });
  if (!answered.isOk) return answered;
  const limit = await withinDailyMessageLimit(tx, { fleetId: caller.fleetId, time: at });
  if (!limit.isOk) return limit;
  const accepted = acceptContribution({ messageId, fleetId: caller.fleetId, senderShipId: caller.shipId, senderKind: caller.kind, senderLeaseId: isCrew(caller) ? caller.leaseId : null, meetingId: meeting.id, deliveries: [], payload: request.payload, contentType: request.contentType, model: request.model, idempotencyKey: request.idempotencyKey, requestHash: request.requestHash, ...(caller.signedInAccountId === undefined ? {} : { signedInAccountId: caller.signedInAccountId }), at });
  if (!accepted.isOk) return accepted;
  const held = await holdNamedMedia(tx, { fleetId: caller.fleetId, shipId: caller.shipId, mediaIds: request.media });
  if (!held.isOk) return held;
  const message = await sealedMessage(deps, { message: { ...accepted.value.message, callId: request.callId, isLate: answered.value.call.answers.find((answer) => answer.messageId === messageId)?.isLate ?? false }, sealedRequestHash: request.sealedRequestHash });
  if (!message.isOk) return message;
  await tx.messages.create(message.value);
  await nameMedia(tx, { fleetId: caller.fleetId, messageId: message.value.id, mediaIds: request.media, at });
  await tx.meetings.contributed(caller.fleetId, { meetingId: meeting.id, at });
  for (const event of answered.value.events) await recordEvent({ events: tx.events, ids }, event);
  const closed = await closeCallWithin(deps, { meeting, call: answered.value.call, by: caller.shipId, at });
  return closed.isOk ? ok({ messageId }) : closed;
}

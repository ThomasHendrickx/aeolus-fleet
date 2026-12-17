import { checkFormattedMessage } from './formatted-message.js';
import { isAnswerContentType, isPingContentType, type DeliveryId, type IdGenerator, type MessageId } from '@aeolus-fleet/common';

import { checkReach, readsMessage, resolveSelector, type CheckReachTx, type ReadReachOf, type NotReachable, type ResolveSelectorTx, type UnresolvableSelector } from '../registry/public.js';
import { actorOf, isShipCaller, type Caller } from '../shared/caller.js';
import type { Clock } from '../shared/clock.js';
import { refuse, type DomainError } from '../shared/errors.js';
import { recordEvent, type EventLog } from '../shared/events.js';
import type { Notifier } from '../shared/notifier.js';
import { err, ok, type Result } from '../shared/result.js';
import type { ConfirmationAnswers } from './confirmation-answer-send.js';
import { isAnswerToSender } from './answer.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import { withinDailyMessageLimit, type DailyMessageLimitTx } from './daily-message-limit.js';
import { dismissForResend, type DismissRefusal } from './delivery.js';
import { acceptMessage, deliveredTo, repeatOf, type AcceptRefusal, type RepeatRefusal } from './message.js';
import { acceptedNaming, holdNamedMedia, nameMedia } from './media-names.js';
import type { DeliveryRepository, FleetSealingRepository, MediaFileRepository, MessageRepository, RequestHasher } from './ports.js';
import { sealedMessage, unsealed, withDataKeys, type DataKeysNeeded, type PayloadSealing } from './data-keys.js';
import { sendRequestText } from './send-request.js';

export interface ResendDeliveryTx extends Omit<ResolveSelectorTx, 'ships'>, Omit<CheckReachTx, 'ships'>, DailyMessageLimitTx {
  ships: ResolveSelectorTx['ships'] & CheckReachTx['ships'];
  messages: MessageRepository;
  confirmationSendKeys: Pick<ConfirmationAnswers, 'hasAcceptedAnswer'>;
  deliveries: DeliveryRepository;
  sealings: Pick<FleetSealingRepository, 'currentDataKeyId'>;
  mediaFiles: Pick<MediaFileRepository, 'namedBy' | 'holdNameable' | 'name'>;
  events: EventLog;
  notifier: Notifier;
}

export type ResendDeliveryRefusal =
  | DomainError<'INVALID_FORMATTED_MESSAGE' | 'DELIVERY_NOT_FOUND' | 'PING_NOT_RESENT' | 'RESERVED_CONTENT_TYPE' | 'KEY_UNAVAILABLE' | 'MEDIA_NOT_FOUND'>
  | DismissRefusal
  | DomainError<'MESSAGE_LIMIT_REACHED'>
  | RepeatRefusal
  | UnresolvableSelector
  | NotReachable
  | AcceptRefusal;

export type ResendDelivery = (
  caller: Caller,
  input: { deliveryId: DeliveryId },
) => Promise<Result<{ messageId: MessageId }, ResendDeliveryRefusal>>;

/**
 * The idempotency key of a delivery's resend, the original sender's: one
 * resend per delivery, so a second one finds the first one's message.
 */
function resendKey(deliveryId: DeliveryId): string {
  return `resend-${deliveryId}`;
}

/**
 * Use case: the operator resends an undeliverable or not handled delivery from Needs
 * attention (docs/blueprint.md, "DeliveryUndeliverable"). Its scope
 * (messages:resend) is checked before this runs. A delivery of a message
 * outside the caller's read reach is answered as none, so its existence does
 * not show (decision 0046). A resend is a retry of the same
 * delivery: a new message with the original's sender, selector, payload,
 * content type and reply, naming the message it resends, so an answer goes
 * back to whoever asked. In one unit of work it stores the message and its
 * pending delivery, MessageAccepted and DeliveryDismissed (both caused by the
 * operator), dismisses the original and wakes the receivers.
 *
 * A second resend of the delivery answers the first one's message and stores
 * nothing. When the selector no longer resolves, a retired ship or no ship of
 * the type left, the resend is refused and the original stays undeliverable,
 * for the operator to dismiss. A ping is never resent: it is dismissed, and
 * the ship pinged again through ping, so pings never stack. Locks, in this order: the original delivery,
 * then the resend's key, then the ship the message is addressed to, then the
 * fleet's network settings.
 *
 * A resend is a new message, checked by the network rules at its own send time
 * as the original sender sending (decision 0034): one no rule allows commits
 * only its refusal's record and is refused, and the original stays
 * undeliverable, for the operator to dismiss.
 *
 * In a sealed fleet (decision 0068, B17) the original's payload is unsealed
 * and sealed again under the fleet's current data key for the new message's
 * id, with its data keys unwrapped before the unit of work, never in it.
 */
export function createResendDelivery(deps: {
  uow: UnitOfWork<ResendDeliveryTx>;
  clock: Clock;
  ids: IdGenerator;
  hasher: RequestHasher;
  readReach: ReadReachOf;
  sealing: PayloadSealing;
}): ResendDelivery {
  return async (caller, input) => {
    const readReach = await deps.readReach(caller);
    const outcome = await withDataKeys({ sealing: deps.sealing, fleetId: caller.fleetId }, (held) => deps.uow.run(async (tx): Promise<Result<{ messageId: MessageId } | { prevented: NotReachable }, ResendDeliveryRefusal | DataKeysNeeded>> => {
      const { fleetId } = caller;
      const delivery = await tx.deliveries.findForUpdate(fleetId, input.deliveryId);
      const original = delivery && (await tx.messages.find(fleetId, delivery.messageId));
      if (!delivery || !original || !readsMessage(readReach, { senderId: original.senderShipId, recipient: deliveredTo(original, delivery), claimedBy: delivery.claimedByShipId })) {
        return refuse('DELIVERY_NOT_FOUND', `Delivery ${input.deliveryId} does not exist`);
      }
      if (isPingContentType(original.contentType)) {
        return refuse('PING_NOT_RESENT', 'A ping is not resent: dismiss it, and ping the ship again');
      }
      if (isAnswerContentType(original.contentType) && await tx.confirmationSendKeys.hasAcceptedAnswer(fleetId, original.id)) {
        return refuse('RESERVED_CONTENT_TYPE', 'An accepted outside confirmation answer cannot be sent again');
      }
      const plain = unsealed(held, { row: { fleetId, rowId: original.id }, payload: original.payload });
      if (!plain.isOk) {
        return plain;
      }
      const payload = plain.value;

      // A contribution's or a label send's undeliverable delivery is resent to its ship alone, as a message of its own.
      const selector = deliveredTo(original, delivery);
      const inReplyTo = original.inReplyToMessageId ?? undefined;
      // The resend names what the original named, in its order (decision 0076, R9).
      const media = await tx.mediaFiles.namedBy(fleetId, original.id);
      const requestHash = deps.hasher.hash(
        sendRequestText({ selector, payload, contentType: original.contentType, inReplyTo, isForced: false, media }),
      );
      const sealedRequestHash = deps.hasher.hash(sendRequestText({ selector, payload: undefined, contentType: original.contentType, inReplyTo, isForced: false, media }));
      const senderKey = { fleetId, senderShipId: original.senderShipId, idempotencyKey: resendKey(delivery.id) };
      await tx.messages.lockIdempotencyKey(senderKey);
      const earlier = await tx.messages.findByIdempotencyKey(senderKey);
      if (earlier) {
        const earlierPayload = unsealed(held, { row: { fleetId, rowId: earlier.id }, payload: earlier.payload });
        if (!earlierPayload.isOk) {
          return earlierPayload;
        }
        const repeat = repeatOf({ message: earlier, plainPayload: earlierPayload.value }, { requestHash, sealedRequestHash, payload });
        return repeat.isOk ? ok({ messageId: repeat.value }) : repeat;
      }

      const format = checkFormattedMessage({ payload, contentType: original.contentType });
      if (!format.isOk) {
        return format;
      }
      const at = deps.clock.now();
      const dismissed = dismissForResend(delivery, { by: actorOf(caller), at });
      if (!dismissed.isOk) {
        return dismissed;
      }
      const recipient = await resolveSelector(tx, { fleetId, selector });
      if (!recipient.isOk) {
        return recipient;
      }
      const repliedTo = inReplyTo === undefined ? undefined : await tx.messages.find(fleetId, inReplyTo);
      const repliedDelivery = repliedTo && (await tx.deliveries.findOfMessageReaching(fleetId, { messageId: repliedTo.id, shipId: original.senderShipId }));
      const reach = await checkReach(
        { tx, ids: deps.ids },
        {
          fleetId,
          senderShipId: original.senderShipId,
          recipient: recipient.value,
          isAnswerToSender: isAnswerToSender(
            { senderShipId: original.senderShipId, recipient: recipient.value },
            repliedTo && repliedDelivery && { message: repliedTo, delivery: repliedDelivery },
          ),
          at,
        },
      );
      if (!reach.isOk) {
        // Nothing of the resend is stored yet: commit only the refusal's record.
        return ok({ prevented: reach.error });
      }
      const withinLimit = await withinDailyMessageLimit(tx, { fleetId, time: at });
      if (!withinLimit.isOk) {
        return withinLimit;
      }
      const nameable = await holdNamedMedia(tx, { fleetId, shipId: original.senderShipId, mediaIds: media });
      if (!nameable.isOk) {
        return nameable;
      }
      const accepted = acceptMessage(
        { recipient: recipient.value, repliedTo, ...reach.value },
        {
          messageId: deps.ids('message'),
          deliveryId: deps.ids('delivery'),
          fleetId,
          senderShipId: original.senderShipId,
          payload,
          contentType: original.contentType,
          model: original.model ?? undefined,
          idempotencyKey: senderKey.idempotencyKey,
          requestHash,
          inReplyTo,
          isForced: false,
          resendOf: { messageId: original.id },
          actor: actorOf(caller),
          ...(isShipCaller(caller) && caller.signedInAccountId !== undefined && { signedInAccountId: caller.signedInAccountId }),
          at,
        },
      );
      if (!accepted.isOk) {
        return accepted;
      }

      const { delivery: resent, events } = accepted.value;
      const sealed = await sealedMessage({ tx, held }, { message: accepted.value.message, sealedRequestHash });
      if (!sealed.isOk) {
        return sealed;
      }
      const message = sealed.value;
      await tx.messages.create(message);
      await nameMedia(tx, { fleetId, messageId: message.id, mediaIds: media, at });
      await tx.deliveries.create(resent, message);
      await tx.deliveries.update(dismissed.value.delivery);
      for (const event of [...acceptedNaming(events, media), ...dismissed.value.events]) {
        await recordEvent({ events: tx.events, ids: deps.ids }, event);
      }
      await tx.notifier.deliveryPending({ fleetId, deliveryId: resent.id, recipient: resent.recipient });
      return ok({ messageId: message.id });
    }));
    if (!outcome.isOk) {
      return outcome;
    }
    return 'prevented' in outcome.value ? err(outcome.value.prevented) : ok(outcome.value);
  };
}

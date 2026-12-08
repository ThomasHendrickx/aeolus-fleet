import type { LeaseId, DeliveryId, IdGenerator, MeetingId, MessageId, ScheduleId, ShipId, ShipStatus } from '@aeolus-fleet/common';

import { findSender, holdLease, isLeasePushed, type FindSenderTx, type HoldLeaseTx, type LeaseEnded, type LeaseRepository, type ShipRepository, type Ship } from '../registry/public.js';
import type { Crew } from '../shared/caller.js';
import type { Clock } from '../shared/clock.js';
import type { DomainError } from '../shared/errors.js';
import { recordEvent, type EventLog } from '../shared/events.js';
import { ok, type Result } from '../shared/result.js';
import type { Recipient } from '../shared/selector.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import { unsealed, withDataKeys, type DataKeysNeeded, type HeldDataKeys, type PayloadSealing } from './data-keys.js';
import { handDelivery } from './delivery.js';
import type { Delivery, Message } from './message.js';
import type { DeliveryRepository } from './ports.js';
import { receiveMax } from './receive-max.js';
import { mediaOf, type MediaReadTx, type MessageMediaRead } from './media-read.js';

export interface ReceiveDeliveriesTx extends MediaReadTx, HoldLeaseTx, FindSenderTx {
  leases: Pick<LeaseRepository, 'findOpenByIdForShare' | 'isPushed' | 'findCrewed'>;
  ships: Pick<ShipRepository, 'find'>;
  deliveries: DeliveryRepository;
  events: EventLog;
}

/** One delivery handed to the crew, with its message. */
export interface ReceivedDelivery extends MessageMediaRead {
  deliveryId: DeliveryId;
  messageId: MessageId;
  senderShipId: ShipId;
  /** Immutable authenticated sending lease, never the receiver or current crew. */
  senderLeaseId: LeaseId | null;
  /** The sender's name and type as they are now, so the crew can answer it by name. */
  senderName: string;
  senderType: string;
  /** The sender's status as it is now: a retired sender is still named, and its delivery still handed. */
  senderStatus: ShipStatus;
  /** Who the delivery is for: the crew's ship, or its type. */
  recipient: Recipient;
  payload: string;
  contentType: string;
  /** The model the sender's session stated; none from argo. */
  model: string | null;
  inReplyTo: MessageId | null;
  sentAt: Date;
  /** How many times the delivery has been handed over, this time included: its attempts. */
  attempts: number;
  /** Whether its message was sent forced (decision 0040). */
  isForced: boolean;
  /** The meeting its message was contributed to or tells of; none outside a meeting (decision 0061). */
  meetingId: MeetingId | null;
  /** The schedule its message was sent for, and that send time; none on a live send (decision 0062). */
  scheduleId: ScheduleId | null;
  sendTime: Date | null;
}

export interface DeliveriesReceived {
  /** None when nothing was there for the crew. */
  deliveries: ReceivedDelivery[];
}

export type ReceiveRefusal = DomainError<'INVALID_RECEIVE_MAX' | 'SHIP_NOT_FOUND' | 'KEY_UNAVAILABLE'> | LeaseEnded;

export type ReceiveDeliveries = (
  crew: Crew,
  input: { max?: number },
) => Promise<Result<DeliveriesReceived, ReceiveRefusal>>;

/**
 * The delivery as its crew gets it: with its message, its payload unsealed
 * in a sealed fleet (decision 0068, B9), and its sender by id and by the name,
 * type and status it has in Registry now. A data key it does not hold rolls its
 * unit of work back, so nothing is claimed until it holds it.
 */
export async function receivedDeliveryOf(
  deps: { tx: FindSenderTx; keys: HeldDataKeys },
  held: { delivery: Delivery; message: Message },
): Promise<Result<ReceivedDelivery, DomainError<'SHIP_NOT_FOUND' | 'KEY_UNAVAILABLE'> | DataKeysNeeded>> {
  const { tx, keys } = deps;
  const { delivery, message } = held;
  const payload = unsealed(keys, { row: { fleetId: message.fleetId, rowId: message.id }, payload: message.payload });
  if (!payload.isOk) {
    return payload;
  }
  const sender = await findSender(tx, { fleetId: delivery.fleetId, shipId: message.senderShipId });
  if (!sender.isOk) {
    // A message's sender always exists: ships are never deleted, and the foreign key keeps the sender in its fleet.
    return sender;
  }
  return ok({
    deliveryId: delivery.id,
    messageId: message.id,
    senderShipId: message.senderShipId, senderLeaseId: message.senderLeaseId,
    senderName: sender.value.ship.name,
    senderType: sender.value.ship.type,
    senderStatus: sender.value.status,
    recipient: delivery.recipient,
    payload: payload.value,
    contentType: message.contentType,
    model: message.model,
    inReplyTo: message.inReplyToMessageId,
    sentAt: message.createdAt,
    attempts: delivery.attempts,
    isForced: delivery.isForced,
    meetingId: message.meetingId,
    scheduleId: message.scheduleId,
    sendTime: message.sendTime,
  });
}

export interface ClaimDeps {
  tx: ReceiveDeliveriesTx;
  ids: IdGenerator;
  at: Date;
  keys: HeldDataKeys;
}

/**
 * Claims up to `max` deliveries for the crew in one unit of work: holds its
 * lease, then takes its own deliveries in flight, then the oldest pending ones
 * for its ship or its type; with `inReplyTo`, only replies to that message.
 * One that turns undeliverable is handed to no one,
 * and the next one claimable takes its place. Each one handed over names its
 * sender as Registry holds it now.
 */
export async function claimForCrew(
  deps: ClaimDeps,
  claim: { crew: Crew; max: number; inReplyTo?: MessageId },
): Promise<Result<{ ship: Ship; deliveries: ReceivedDelivery[] }, ReceiveRefusal | DataKeysNeeded>> {
  const { tx, ids, at } = deps;
  const { crew, max, inReplyTo } = claim;
  const ship = await holdLease(tx, crew);
  if (!ship.isOk) {
    return ship;
  }
  if (await isLeasePushed(tx, crew)) {
    // The computer side takes a pushed lease's deliveries; the agent's own receive never gets one (decision 0040).
    return ok({ ship: ship.value, deliveries: [] });
  }

  const handedOut: ReceivedDelivery[] = [];
  const claimed: DeliveryId[] = [];
  let hasMore = true;
  while (hasMore && handedOut.length < max) {
    const limit = max - handedOut.length;
    const claimable = await tx.deliveries.findClaimableForUpdate({
      fleetId: crew.fleetId,
      shipId: crew.shipId,
      type: ship.value.type,
      leaseId: crew.leaseId,
      limit,
      excluding: claimed,
      ...(inReplyTo === undefined ? {} : { inReplyTo }),
    });
    hasMore = claimable.length === limit;
    for (const { delivery, message } of claimable) {
      claimed.push(delivery.id);
      const { outcome, delivery: changed, events } = handDelivery(delivery, { crew, at });
      await tx.deliveries.update(changed);
      for (const event of events) {
        await recordEvent({ events: tx.events, ids }, event);
      }
      if (outcome === 'handed') {
        const received = await receivedDeliveryOf(deps, { delivery: changed, message });
        if (!received.isOk) {
          return received;
        }
        handedOut.push(received.value);
      }
    }
  }
  const media = await tx.mediaFiles.namesOf(crew.fleetId, handedOut.map(({ messageId }) => messageId));
  return ok({ ship: ship.value, deliveries: handedOut.map((entry) => ({ ...entry, ...mediaOf(media, entry.messageId) })) });
}

/**
 * Use case: a crew receives its deliveries (`receive`), up to `max`, 1 to 10,
 * one by default. Its scope (messages:receive) is checked before this runs.
 * Each attempt is one unit of work (see `claimForCrew`): every delivery it
 * returns is handed at once, in flight with the crew's ship and lease, until
 * the ship acknowledges it or the lease ends, and the crew's next receive
 * hands it again, counted as another attempt, so a lost reply loses nothing.
 * Its fifth attempt makes it undeliverable instead. Each delivery names its sender by id,
 * and by the name and type the sender has now, so the crew can answer by name.
 * On a pushed lease it hands nothing, its pending deliveries included: the
 * computer side takes them with a push receive (decision 0040).
 * In a sealed fleet a look unseals what it claims, with data keys unwrapped
 * before its unit of work (decision 0068, B9): a key the company's key vault
 * does not give refuses KEY_UNAVAILABLE, nothing claimed and no attempt
 * counted, and the deliveries wait pending.
 *
 * When nothing is there it answers empty at once: no call waits (decision
 * 0072); a crew is told to look by its wake stream.
 */
export function createReceiveDeliveries(deps: {
  uow: UnitOfWork<ReceiveDeliveriesTx>;
  clock: Clock;
  ids: IdGenerator;
  sealing: PayloadSealing;
}): ReceiveDeliveries {
  return async (crew, input) => {
    const max = receiveMax(input.max);
    if (!max.isOk) {
      return max;
    }
    const claimed = await withDataKeys({ sealing: deps.sealing, fleetId: crew.fleetId }, (keys) =>
      deps.uow.run((tx) => claimForCrew({ tx, ids: deps.ids, at: deps.clock.now(), keys }, { crew, max: max.value })),
    );
    return claimed.isOk ? ok({ deliveries: claimed.value.deliveries }) : claimed;
  };
}

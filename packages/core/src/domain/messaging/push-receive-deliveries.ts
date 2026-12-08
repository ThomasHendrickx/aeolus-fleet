import type { DeliveryId, IdGenerator, LeaseWaker } from '@aeolus-fleet/common';

import { holdLease, markLeasePushed, type FindSenderTx, type HoldLeaseTx, type LeaseRepository, type ShipRepository, type Ship } from '../registry/public.js';
import type { Crew } from '../shared/caller.js';
import type { Clock } from '../shared/clock.js';
import { recordEvent, type EventLog } from '../shared/events.js';
import { ok, type Result } from '../shared/result.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import { withDataKeys, type DataKeysNeeded, type HeldDataKeys, type PayloadSealing } from './data-keys.js';
import { pushReceiveDelivery } from './delivery.js';
import type { DeliveryRepository } from './ports.js';
import { receivedDeliveryOf, type ReceivedDelivery, type ReceiveRefusal } from './receive-deliveries.js';
import { receiveMax } from './receive-max.js';
import { mediaOf, type MediaReadTx } from './media-read.js';

export interface PushReceiveDeliveriesTx extends MediaReadTx, HoldLeaseTx, FindSenderTx {
  leases: Pick<LeaseRepository, 'findOpenByIdForShare' | 'markPushed' | 'findCrewed'>;
  ships: Pick<ShipRepository, 'find'>;
  deliveries: DeliveryRepository;
  events: EventLog;
}

/** One delivery a push receive took, as the computer side keeps it: where it stands, and its last hand-over number. */
export interface PushReceivedDelivery extends ReceivedDelivery {
  /** Received: not yet handed to the agent. Handed: handed already, its hand-over number reported. */
  state: 'received' | 'handed';
  /** The last hand-over number the crew reported; none while received, or when a plain receive handed it. */
  handOverNumber: number | null;
}

export interface DeliveriesPushReceived {
  /** None when nothing was there for the crew. */
  deliveries: PushReceivedDelivery[];
}

export type PushReceiveDeliveries = (
  crew: Crew,
  input: { max?: number; waker?: LeaseWaker; shouldSkipHanded?: boolean; excluding?: readonly DeliveryId[] },
) => Promise<Result<DeliveriesPushReceived, ReceiveRefusal>>;

interface PushReceiptDeps {
  tx: PushReceiveDeliveriesTx;
  ids: IdGenerator;
  at: Date;
  keys: HeldDataKeys;
}

/**
 * Takes up to `max` deliveries for the crew in one unit of work: marks its
 * lease pushed (LeasePushed the first time), holds it, then takes its own in
 * flight, received or handed, read as they are, and then the oldest
 * pending for its ship or its type, each received.
 */
async function pushReceiptForCrew(
  deps: PushReceiptDeps,
  receipt: { crew: Crew; max: number; waker?: LeaseWaker; shouldSkipHanded?: boolean; excluding: readonly DeliveryId[] },
): Promise<Result<{ ship: Ship; deliveries: PushReceivedDelivery[] }, ReceiveRefusal | DataKeysNeeded>> {
  const { tx, ids, at } = deps;
  const { crew, max, waker } = receipt;
  await markLeasePushed({ tx, ids }, { fleetId: crew.fleetId, shipId: crew.shipId, leaseId: crew.leaseId, at, ...(waker === undefined ? {} : { waker }) });
  const ship = await holdLease(tx, crew);
  if (!ship.isOk) {
    return ship;
  }

  const taken = await tx.deliveries.findClaimableForUpdate({
    fleetId: crew.fleetId,
    shipId: crew.shipId,
    type: ship.value.type,
    leaseId: crew.leaseId,
    limit: max,
    excluding: receipt.excluding,
    shouldSkipHanded: receipt.shouldSkipHanded ?? false,
  });
  const received: PushReceivedDelivery[] = [];
  for (const { delivery, message } of taken) {
    const receipt = pushReceiveDelivery(delivery, { crew, at });
    if (receipt.outcome === 'received') {
      await tx.deliveries.update(receipt.delivery);
      for (const event of receipt.events) {
        await recordEvent({ events: tx.events, ids }, event);
      }
    }
    const handedOut = await receivedDeliveryOf(deps, { delivery: receipt.delivery, message });
    if (!handedOut.isOk) {
      return handedOut;
    }
    received.push({
      ...handedOut.value,
      state: receipt.delivery.state === 'handed' ? 'handed' : 'received',
      handOverNumber: receipt.delivery.handOverNumber,
    });
  }
  const media = await tx.mediaFiles.namesOf(crew.fleetId, received.map(({ messageId }) => messageId));
  return ok({ ship: ship.value, deliveries: received.map((entry) => ({ ...entry, ...mediaOf(media, entry.messageId) })) });
}

/**
 * Use case: the crew's computer side, the trierarch or the plugin watcher,
 * receives for the agent (`pushReceive`, decision 0040), up to `max`, 1 to
 * 10, one by default. Its scope (messages:receive) is checked before this
 * runs. Each look is one unit of work (see `pushReceiptForCrew`). A pending
 * delivery becomes received, in flight with the crew's ship and lease, and
 * counts no attempt; the computer side reports handed once it hands it to
 * the agent. Its own in flight comes again first, a read that writes nothing
 * and records no event, so a restart or a lost answer loses nothing and
 * receiving again costs the fleet no lock (#1650). With shouldSkipHanded, handed
 * deliveries are left out before the limit, while received ones still return.
 * Its own in flight named in excluding is left out too, so a crew holding
 * 10 or more reaches the next one.
 * From its first push receive until
 * it ends, the lease is pushed: the agent's plain receive answers nothing.
 * Its first push receive may state what wakes the ship, kept with the lease
 * (interop 5.1).
 * When nothing is there it answers empty at once, as a receive does
 * (decision 0072).
 * In a sealed fleet it unseals as a receive does (decision 0068, B9): a key
 * it cannot get refuses KEY_UNAVAILABLE and takes nothing.
 */
export function createPushReceiveDeliveries(deps: {
  uow: UnitOfWork<PushReceiveDeliveriesTx>;
  clock: Clock;
  ids: IdGenerator;
  sealing: PayloadSealing;
}): PushReceiveDeliveries {
  return async (crew, input) => {
    const max = receiveMax(input.max);
    if (!max.isOk) {
      return max;
    }
    const received = await withDataKeys({ sealing: deps.sealing, fleetId: crew.fleetId }, (keys) =>
      deps.uow.run((tx) =>
        pushReceiptForCrew(
          { tx, ids: deps.ids, at: deps.clock.now(), keys },
          { crew, max: max.value, shouldSkipHanded: input.shouldSkipHanded ?? false, excluding: input.excluding ?? [], ...(input.waker === undefined ? {} : { waker: input.waker }) },
        ),
      ),
    );
    return received.isOk ? ok({ deliveries: received.value.deliveries }) : received;
  };
}

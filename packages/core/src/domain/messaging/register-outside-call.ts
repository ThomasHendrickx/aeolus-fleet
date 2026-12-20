import type { DeliveryId, FleetId, IdGenerator, ShipId } from '@aeolus-fleet/common';

import { actorOf, type Crew } from '../shared/caller.js';
import type { Clock } from '../shared/clock.js';
import { refuse, type DomainError } from '../shared/errors.js';
import { recordEvent, type EventLog } from '../shared/events.js';
import { ok, type Result } from '../shared/result.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import { authorizesOutsideCall } from './outside-call-origin.js';

interface RegisterOutsideCallInput {
  callId: string;
  deliveryId: DeliveryId;
  callingShipId: ShipId;
}

export interface OutsideCall extends RegisterOutsideCallInput {
  fleetId: FleetId;
  proxyShipId: ShipId;
}

type OutsideCallOrigin = Omit<Parameters<typeof authorizesOutsideCall>[1], 'callingShipId'>;

export interface OutsideCallRepository {
  /** Serialize registration by call ID, including before the call exists. */
  findForUpdate(fleetId: FleetId, key: Pick<OutsideCall, 'proxyShipId' | 'callId'>): Promise<OutsideCall | undefined>;
  /** Load the original delivery and message, locking the delivery until commit. */
  findOriginForUpdate(fleetId: FleetId, deliveryId: DeliveryId): Promise<OutsideCallOrigin | undefined>;
  create(call: OutsideCall): Promise<void>;
}

export interface ReadOutsideCall {
  find(fleetId: FleetId, key: Pick<OutsideCall, 'proxyShipId' | 'callId'>): Promise<OutsideCall | undefined>;
}

export interface RegisterOutsideCallTx {
  outsideCalls: OutsideCallRepository;
  events: EventLog;
}

export type RegisterOutsideCall = (
  caller: Crew,
  input: RegisterOutsideCallInput,
) => Promise<Result<{ callId: string }, DomainError<'DELIVERY_NOT_FOUND' | 'IDEMPOTENCY_KEY_REUSED'>>>;

/** Bind the authenticated proxy's call ID to the delivery that started the invocation. */
export function createRegisterOutsideCall(deps: {
  uow: UnitOfWork<RegisterOutsideCallTx>;
  clock: Clock;
  ids: IdGenerator;
}): RegisterOutsideCall {
  return (proxy, input) => deps.uow.run(async (tx): Promise<Awaited<ReturnType<RegisterOutsideCall>>> => {
    const { fleetId, shipId: proxyShipId } = proxy;
    const { deliveryId, callingShipId } = input;
    const callId = input.callId.toLowerCase();
    const existing = await tx.outsideCalls.findForUpdate(fleetId, { proxyShipId, callId });
    if (existing) {
      return existing.deliveryId === deliveryId && existing.callingShipId === callingShipId
        ? ok({ callId })
        : refuse('IDEMPOTENCY_KEY_REUSED', 'This call ID already names a different invocation');
    }

    const origin = await tx.outsideCalls.findOriginForUpdate(fleetId, deliveryId);
    if (!origin || !authorizesOutsideCall(proxy, { ...origin, callingShipId })) {
      return refuse('DELIVERY_NOT_FOUND', 'No unhandled original delivery matches this call');
    }

    await tx.outsideCalls.create({ fleetId, proxyShipId, callId, deliveryId, callingShipId });
    await recordEvent({ events: tx.events, ids: deps.ids }, {
      type: 'OutsideCallRegistered',
      fleetId,
      occurredAt: deps.clock.now(),
      actor: actorOf(proxy),
      shipId: proxyShipId,
      messageId: origin.message.id,
      deliveryId,
      details: { callId, callingShipId },
    });
    return ok({ callId });
  });
}

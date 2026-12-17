import type { FleetId, IdGenerator, ShipId } from '@aeolus-fleet/common';

import { findResponsiblePerson, type ShipRepository } from '../registry/public.js';
import { actorOf, type Crew } from '../shared/caller.js';
import type { Clock } from '../shared/clock.js';
import { refuse, type DomainError } from '../shared/errors.js';
import { recordEvent, type EventLog } from '../shared/events.js';
import { ok, type Result } from '../shared/result.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import type { ReadOutsideCall } from './register-outside-call.js';

interface OutsideCallDelegationTarget {
  proxyShipId: ShipId;
  callId: string;
  agentShipId: ShipId;
}

export interface OutsideCallDelegationKey extends OutsideCallDelegationTarget {
  grantorShipId: ShipId;
}

/** All changes and reads for approval hold the fleet ownership lock. */
export interface OutsideCallDelegations {
  hasGrant(fleetId: FleetId, key: OutsideCallDelegationKey): Promise<boolean>;
  grant(fleetId: FleetId, key: OutsideCallDelegationKey): Promise<void>;
  revoke(fleetId: FleetId, key: OutsideCallDelegationKey): Promise<void>;
}

export interface ChangeOutsideCallDelegationTx {
  outsideCalls: ReadOutsideCall;
  outsideCallDelegations: OutsideCallDelegations;
  ships: Pick<ShipRepository, 'find' | 'lockOwnership'>;
  events: EventLog;
}

type DelegationRefusal = DomainError<'FORBIDDEN' | 'DELIVERY_NOT_FOUND' | 'SHIP_NOT_FOUND'>;
export type ChangeOutsideCallDelegation = (
  caller: Crew,
  input: OutsideCallDelegationTarget & { isGranted: boolean },
) => Promise<Result<Record<string, never>, DelegationRefusal>>;

/** Only the calling ship's current responsible person can change delegation for the call. */
export function createChangeOutsideCallDelegation(deps: {
  uow: UnitOfWork<ChangeOutsideCallDelegationTx>;
  clock: Clock;
  ids: IdGenerator;
}): ChangeOutsideCallDelegation {
  return (person, input) => deps.uow.run(async (tx): Promise<Awaited<ReturnType<ChangeOutsideCallDelegation>>> => {
    const { fleetId, shipId } = person;
    if (person.kind !== 'person') return refuse('FORBIDDEN', 'Only the responsible person may change delegation');
    const key = { proxyShipId: input.proxyShipId, callId: input.callId.toLowerCase(), agentShipId: input.agentShipId, grantorShipId: shipId };
    const call = await tx.outsideCalls.find(fleetId, key);
    if (!call) return refuse('DELIVERY_NOT_FOUND', 'No outside call matches this delegation');
    const responsiblePerson = await findResponsiblePerson(tx.ships, { fleetId, shipId: call.callingShipId });
    if (responsiblePerson !== shipId) return refuse('FORBIDDEN', 'Only the responsible person may change delegation');
    const { outsideCallDelegations } = tx;
    const hasGrant = await outsideCallDelegations.hasGrant(fleetId, key);
    if (input.isGranted) {
      const agent = await tx.ships.find(fleetId, key.agentShipId);
      if (agent?.kind !== 'agent' || agent.retiredAt !== null || agent.removedAt !== null) {
        return refuse('SHIP_NOT_FOUND', 'No active agent ship matches this delegation');
      }
      if (hasGrant) return ok({});
      await outsideCallDelegations.grant(fleetId, key);
    } else {
      if (!hasGrant) return ok({});
      await outsideCallDelegations.revoke(fleetId, key);
    }
    await recordEvent({ events: tx.events, ids: deps.ids }, {
      type: input.isGranted ? 'OutsideCallDelegationGranted' : 'OutsideCallDelegationRevoked',
      fleetId,
      occurredAt: deps.clock.now(),
      actor: actorOf(person),
      shipId: key.agentShipId,
      details: { proxyShipId: key.proxyShipId, callId: key.callId },
    });
    return ok({});
  });
}

import type { FleetId, IdGenerator, ShipId } from '@aeolus-fleet/common';

import { findResponsiblePerson, type ShipRepository } from '../registry/public.js';
import { actorOf, type Crew } from '../shared/caller.js';
import type { Clock } from '../shared/clock.js';
import { recordEvent, type EventLog } from '../shared/events.js';
import { ok, type Result } from '../shared/result.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import { checkOutsideCallDelegation, type DelegationRefusal } from './outside-call-delegation.js';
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
    const key = { proxyShipId: input.proxyShipId, callId: input.callId.toLowerCase(), agentShipId: input.agentShipId, grantorShipId: shipId };
    const call = person.kind === 'person' ? await tx.outsideCalls.find(fleetId, key) : undefined;
    const responsiblePerson = call && await findResponsiblePerson(tx.ships, { fleetId, shipId: call.callingShipId });
    const { outsideCallDelegations } = tx;
    const hasGrant = responsiblePerson === shipId && await outsideCallDelegations.hasGrant(fleetId, key);
    const agent = responsiblePerson === shipId && input.isGranted ? await tx.ships.find(fleetId, key.agentShipId) : undefined;
    const checked = checkOutsideCallDelegation({
      kind: 'change', caller: person, fleetId, actor: actorOf(person), key, hasCall: call !== undefined,
      responsiblePerson, hasGrant, agent, isGranted: input.isGranted,
    });
    if (!checked.isOk) return checked;
    const { outcome, event } = checked.value;
    if (outcome === 'grant') await outsideCallDelegations.grant(fleetId, key);
    if (outcome === 'revoke') await outsideCallDelegations.revoke(fleetId, key);
    if (event) await recordEvent({ events: tx.events, ids: deps.ids }, { ...event, occurredAt: deps.clock.now() });
    return ok({});
  });
}

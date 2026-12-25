import type { FleetId, ShipId, ShipKind } from '@aeolus-fleet/common';

import type { Ship } from '../registry/public.js';
import { refuse, type DomainError } from '../shared/errors.js';
import type { Actor, NewEvent } from '../shared/events.js';
import { ok, type Result } from '../shared/result.js';

interface Authority {
  readonly caller: { readonly kind: ShipKind; readonly shipId: ShipId };
  readonly responsiblePerson: ShipId | undefined;
  readonly hasGrant: boolean;
}

interface DelegationChange extends Authority {
  readonly kind: 'change';
  readonly fleetId: FleetId;
  readonly actor: Actor;
  readonly key: { readonly proxyShipId: ShipId; readonly callId: string; readonly agentShipId: ShipId };
  readonly hasCall: boolean;
  readonly isGranted: boolean;
  readonly agent: Readonly<Pick<Ship, 'kind' | 'retiredAt' | 'removedAt'>> | undefined;
}

interface AnswerAuthority extends Authority {
  readonly kind: 'answer';
}

export type DelegationRefusal = DomainError<'FORBIDDEN' | 'DELIVERY_NOT_FOUND' | 'SHIP_NOT_FOUND'>;
type Change = Result<
  { outcome: 'unchanged'; event: null } | { outcome: 'grant' | 'revoke'; event: Omit<NewEvent, 'occurredAt'> },
  DelegationRefusal
>;
interface Answer { hasAuthority: boolean; event: null }

/** Decide delegation from the call, current ownership, and grant read under the ownership lock. */
export function checkOutsideCallDelegation(input: DelegationChange): Change;
export function checkOutsideCallDelegation(input: AnswerAuthority): Answer;
export function checkOutsideCallDelegation(input: DelegationChange | AnswerAuthority): Change | Answer {
  const { caller, responsiblePerson, hasGrant } = input;
  const isResponsible = caller.kind === 'person' && caller.shipId === responsiblePerson;
  if (input.kind === 'answer') {
    return { hasAuthority: isResponsible || (caller.kind === 'agent' && responsiblePerson !== undefined && hasGrant), event: null };
  }

  if (caller.kind !== 'person') return refuse('FORBIDDEN', 'Only the responsible person may change delegation');
  if (!input.hasCall) return refuse('DELIVERY_NOT_FOUND', 'No outside call matches this delegation');
  if (!isResponsible) return refuse('FORBIDDEN', 'Only the responsible person may change delegation');
  const { agent, isGranted, fleetId, actor, key } = input;
  if (isGranted && (agent?.kind !== 'agent' || agent.retiredAt !== null || agent.removedAt !== null)) {
    return refuse('SHIP_NOT_FOUND', 'No active agent ship matches this delegation');
  }
  if (hasGrant === isGranted) return ok({ outcome: 'unchanged', event: null });
  return ok({
    outcome: isGranted ? 'grant' : 'revoke',
    event: {
      type: isGranted ? 'OutsideCallDelegationGranted' : 'OutsideCallDelegationRevoked',
      fleetId,
      actor,
      shipId: key.agentShipId,
      details: { proxyShipId: key.proxyShipId, callId: key.callId },
    },
  });
}

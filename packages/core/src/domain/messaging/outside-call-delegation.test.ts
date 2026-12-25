import { createIdGenerator } from '@aeolus-fleet/common';
import { describe, expect, it } from 'vitest';

import { checkOutsideCallDelegation } from './outside-call-delegation.js';

const ids = createIdGenerator();
const person = { kind: 'person' as const, shipId: ids('ship') };
const agent = { kind: 'agent' as const, shipId: ids('ship') };
const key = { proxyShipId: ids('ship'), callId: 'call', agentShipId: agent.shipId, grantorShipId: person.shipId };
const fleetId = ids('fleet');
const change = {
  kind: 'change' as const, caller: person, actor: { kind: 'ship' as const, shipId: person.shipId }, fleetId, key, responsiblePerson: person.shipId,
  hasCall: true, isGranted: true, hasGrant: false,
  agent: { kind: 'agent' as const, retiredAt: null, removedAt: null },
};

describe('outside-call delegation', () => {
  it.each([
    { isGranted: true, hasGrant: false, outcome: 'grant', type: 'OutsideCallDelegationGranted' },
    { isGranted: false, hasGrant: true, outcome: 'revoke', type: 'OutsideCallDelegationRevoked' },
  ])('lets the responsible person $outcome delegation and raises $type', ({ isGranted, hasGrant, outcome, type }) => {
    expect(checkOutsideCallDelegation({ ...change, isGranted, hasGrant })).toEqual({
      isOk: true, value: {
        outcome, event: {
          type, fleetId, actor: { kind: 'ship', shipId: person.shipId },
          shipId: agent.shipId, details: { proxyShipId: key.proxyShipId, callId: key.callId },
        },
      },
    });
  });

  it.each([true, false])('leaves matching delegation state %s unchanged without an event', (hasGrant) => {
    expect(checkOutsideCallDelegation({ ...change, isGranted: hasGrant, hasGrant })).toEqual({
      isOk: true, value: { outcome: 'unchanged', event: null },
    });
  });

  it.each([
    { scenario: 'agent caller', facts: { caller: agent }, error: 'FORBIDDEN' },
    { scenario: 'former responsible person', facts: { responsiblePerson: ids('ship') }, error: 'FORBIDDEN' },
    { scenario: 'unregistered call', facts: { hasCall: false }, error: 'DELIVERY_NOT_FOUND' },
    { scenario: 'missing agent', facts: { agent: undefined }, error: 'SHIP_NOT_FOUND' },
    { scenario: 'retired agent with an existing grant', facts: { agent: { ...change.agent, retiredAt: new Date('2026-12-17T00:00:00Z') }, hasGrant: true }, error: 'SHIP_NOT_FOUND' },
    { scenario: 'removed agent', facts: { agent: { ...change.agent, removedAt: new Date('2026-12-17T00:00:00Z') } }, error: 'SHIP_NOT_FOUND' },
    { scenario: 'person as delegate', facts: { agent: { ...change.agent, kind: 'person' as const } }, error: 'SHIP_NOT_FOUND' },
  ])('refuses a change for $scenario', ({ facts, error }) => {
    expect(checkOutsideCallDelegation({ ...change, ...facts })).toMatchObject({ isOk: false, error: { kind: error } });
  });

  it('lets the responsible person revoke a grant when the agent is unavailable', () => {
    expect(checkOutsideCallDelegation({ ...change, agent: undefined, isGranted: false, hasGrant: true }))
      .toMatchObject({ isOk: true, value: { outcome: 'revoke' } });
  });

  it.each([
    { scenario: 'responsible person', caller: person, responsiblePerson: person.shipId, hasGrant: false, hasAuthority: true },
    { scenario: 'delegated agent', caller: agent, responsiblePerson: person.shipId, hasGrant: true, hasAuthority: true },
    { scenario: 'agent with a revoked grant', caller: agent, responsiblePerson: person.shipId, hasGrant: false, hasAuthority: false },
    { scenario: 'agent without a responsible person', caller: agent, responsiblePerson: undefined, hasGrant: true, hasAuthority: false },
    { scenario: 'former responsible person', caller: person, responsiblePerson: ids('ship'), hasGrant: false, hasAuthority: false },
  ])('checks answer authority for the $scenario', ({ caller, responsiblePerson, hasGrant, hasAuthority }) => {
    expect(checkOutsideCallDelegation({ kind: 'answer', caller, responsiblePerson, hasGrant })).toEqual({
      hasAuthority, event: null,
    });
  });
});

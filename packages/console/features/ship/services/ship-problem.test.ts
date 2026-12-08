import { idSchema, type AlertOutput, type ShipDetail } from '@aeolus-fleet/common';
import { describe, expect, it } from 'vitest';

import { AWAITING_SHIP, CREWED_SHIP, HANDED_OVERDUE_WAY, minutesAgo, NOTHING_WAITING_WAY, NOW, PENDING_BUSY_MESSAGE, RETIRED_SHIP, WATCHER_BUSY_WAY } from '../../../lib/fixtures/ship-page.fixtures';
import { shipProblemsOf } from './ship-problem';

const TRIERARCH = { id: idSchema('ship').parse('shp_01j8xk4tqzr3a9w6m2v5n7mh0a'), name: 'trierarch-1' };

function withCrewRequest(status: 'running' | 'restarting' | 'crashed', attempt: number): ShipDetail {
  return {
    ...CREWED_SHIP,
    crewRequest: { settingsVersion: 1, settings: {}, requestedAt: minutesAgo(90), requestedBy: null, assignedTo: TRIERARCH, status, reason: null, crewedBy: null, attempt, startedAt: minutesAgo(60), guard: null, approvals: null, givenBack: [] },
  };
}

const REPORT_UNCHANGED: AlertOutput = {
  id: idSchema('alert').parse('alt_01m66p4k2v9qz8f7x3n5c1b0td'),
  ship: { id: CREWED_SHIP.id, name: CREWED_SHIP.name },
  occurrenceKey: 'report',
  ownerShipId: null,
  since: minutesAgo(190),
  raisedAt: minutesAgo(130),
  cleared: null,
  signal: 'report-unchanged',
  facts: { reportChangedAt: minutesAgo(190), state: 'working', minutes: 60, setBy: CREWED_SHIP.id },
};

describe('what is wrong with a ship, as its header leads with it', () => {
  it('is nothing for a crewed ship with nothing waiting and no open alert', () => {
    expect(shipProblemsOf(CREWED_SHIP, { way: NOTHING_WAITING_WAY, now: NOW })).toEqual([]);
  });

  it('is its crew request that crashed, in the attention tone, with its restarts and since when', () => {
    // Given a ship whose crew request crashed 4 minutes ago after 3 restarts
    const ship = withCrewRequest('crashed', 3);

    // When its problems are read
    const [problem] = shipProblemsOf(ship, { way: NOTHING_WAITING_WAY, crewStatusChangedAt: minutesAgo(4), now: NOW });

    // Then the header leads with the crash
    expect(problem).toMatchObject({ kind: 'crewCrashed', tone: 'attention', what: 'Crew request crashed on trierarch-1', since: minutesAgo(4), detail: '3 restarts' });
  });

  it('is its crew request restarting, in the waiting tone, with the attempt', () => {
    const [problem] = shipProblemsOf(withCrewRequest('restarting', 2), { way: NOTHING_WAITING_WAY, now: NOW });

    expect(problem).toMatchObject({ kind: 'crewRestarting', tone: 'waiting', what: 'Crew request restarting on trierarch-1', detail: 'attempt 2' });
  });

  it('is none for a crew request that runs', () => {
    expect(shipProblemsOf(withCrewRequest('running', 0), { way: NOTHING_WAITING_WAY, now: NOW })).toEqual([]);
  });

  it('is awaiting crew, in the waiting tone, since when and with how its starting prompt stands', () => {
    const [problem] = shipProblemsOf(AWAITING_SHIP, { way: undefined, now: NOW });

    expect(problem).toMatchObject({ kind: 'awaitingCrew', tone: 'waiting', what: 'Awaiting crew', since: minutesAgo(40), detail: 'No starting prompt issued' });
  });

  it('says a starting prompt was issued and not claimed yet', () => {
    const ship = { ...AWAITING_SHIP, startingPrompt: { issuedAt: minutesAgo(6), isClaimed: false } };

    expect(shipProblemsOf(ship, { way: undefined, now: NOW })[0]?.detail).toBe('Prompt issued 6 min ago, not claimed yet');
  });

  it('is a message untaken past the 10 minute clock, naming the message', () => {
    // Given the ship's oldest delivery, handed 12 minutes ago and never confirmed: argo was told at 10 min
    const [problem] = shipProblemsOf(CREWED_SHIP, { way: HANDED_OVERDUE_WAY, now: NOW });

    expect(problem).toMatchObject({ kind: 'messageUntaken', tone: 'attention', what: 'A message untaken for 12 min', detail: 'handed, not confirmed · argo told at 10 min', messageId: HANDED_OVERDUE_WAY.oldest?.messageId });
  });

  it('is working past the 60 minute clock without taking its messages', () => {
    // Given a delivery pending 61 minutes while the session is busy: argo was told at 60 min
    const [problem] = shipProblemsOf(CREWED_SHIP, { way: WATCHER_BUSY_WAY, now: NOW });

    expect(problem).toMatchObject({ kind: 'workingWithoutTaking', tone: 'attention', what: 'Working 1 h 1 min without taking its messages', detail: 'argo told at 60 min', messageId: PENDING_BUSY_MESSAGE.id });
  });

  it('is each open alert, with its fact and that it clears by itself', () => {
    const ship = { ...CREWED_SHIP, openAlerts: [REPORT_UNCHANGED], openAlertCount: 1 };

    expect(shipProblemsOf(ship, { way: NOTHING_WAITING_WAY, now: NOW })).toEqual([
      { kind: 'alert', key: REPORT_UNCHANGED.id, tone: 'attention', what: 'Report unchanged 3 h 10 min', since: minutesAgo(190), detail: 'Expected within 60 min · clears by itself', messageId: null },
    ]);
  });

  it('names an overdue delivery once, not again as its alert', () => {
    const overdueAlert: AlertOutput = {
      ...REPORT_UNCHANGED,
      id: idSchema('alert').parse('alt_01m66p4k2v9qz8f7x3n5c1b0te'),
      signal: 'delivery-overdue',
      facts: { deliveryId: PENDING_BUSY_MESSAGE.delivery.id, messageId: PENDING_BUSY_MESSAGE.id, overdueEventId: idSchema('event').parse('evt_01j8zd2vqzr3a9w6m2v5n7006a') },
    };
    const ship = { ...CREWED_SHIP, openAlerts: [overdueAlert], openAlertCount: 1 };

    expect(shipProblemsOf(ship, { way: WATCHER_BUSY_WAY, now: NOW }).map(({ kind }) => kind)).toEqual(['workingWithoutTaking']);
  });

  it('leads with the crew request, then awaiting crew, then the overdue delivery, then alerts', () => {
    const ship = { ...withCrewRequest('crashed', 1), openAlerts: [REPORT_UNCHANGED] };

    expect(shipProblemsOf(ship, { way: WATCHER_BUSY_WAY, now: NOW }).map(({ kind }) => kind)).toEqual(['crewCrashed', 'workingWithoutTaking', 'alert']);
  });

  it('is nothing for a retired ship', () => {
    expect(shipProblemsOf({ ...RETIRED_SHIP, openAlerts: [REPORT_UNCHANGED] }, { way: undefined, now: NOW })).toEqual([]);
  });
});

import type { ShipDetail } from '@aeolus-fleet/common';
import { describe, expect, it } from 'vitest';
import { ARGO, CREWED_SHIP, PLANNER, minutesAgo } from '../../../lib/fixtures/ship-page.fixtures';
import { shipLocationDescription } from './ship-location';

const COMPUTER = { ...PLANNER, name: 'computer-one' };
const OTHER_LOCATION: ShipDetail['location'] = { kind: 'OTHER', description: 'label-one' };

function aReportedShip(overrides: Partial<ShipDetail> = {}): ShipDetail {
  return { ...CREWED_SHIP, location: OTHER_LOCATION, ...overrides };
}

describe('shipLocationDescription', () => {
  it('uses the assigned trierarch name while its delivery side is not yet known', () => {
    const ship = aReportedShip({
      crewRequest: { settings: {}, settingsVersion: 1, requestedAt: minutesAgo(20), requestedBy: null, assignedTo: COMPUTER, status: 'running', reason: null, crewedBy: COMPUTER, attempt: 0, startedAt: minutesAgo(11), guard: null, approvals: null, givenBack: [] },
    });

    expect(shipLocationDescription(ship)).toBe('computer-one');
  });

  it('names the serving trierarch even without an assigned request', () => {
    expect(shipLocationDescription(aReportedShip(), { kind: 'trierarch', trierarch: COMPUTER })).toBe('computer-one');
  });

  it('preserves the reported description for hand crew, pull and plugin watchers', () => {
    const ship = aReportedShip();

    expect(shipLocationDescription(ship)).toBe('label-one');
    expect(shipLocationDescription(ship, null)).toBe('label-one');
    expect(shipLocationDescription(ship, { kind: 'pluginWatcher' })).toBe('label-one');
  });

  it('preserves the reported location when argo hand crews an assigned ship', () => {
    const ship = aReportedShip({
      crewRequest: { settings: {}, settingsVersion: 1, requestedAt: minutesAgo(20), requestedBy: null, assignedTo: COMPUTER, status: 'running', reason: null, crewedBy: ARGO, attempt: 0, startedAt: minutesAgo(11), guard: null, approvals: null, givenBack: [] },
    });

    expect(shipLocationDescription(ship)).toBe('label-one');
    expect(shipLocationDescription(ship, null)).toBe('label-one');
    expect(shipLocationDescription(ship, { kind: 'pluginWatcher' })).toBe('label-one');
  });

  it('keeps only the kind for the trierarch own page', () => {
    expect(shipLocationDescription(aReportedShip({ kind: 'trierarch', name: COMPUTER.name }))).toBeNull();
  });

  it('does not invent a session location for an uncrewed ship', () => {
    expect(shipLocationDescription(aReportedShip({ location: null }), { kind: 'trierarch', trierarch: COMPUTER })).toBeNull();
  });
});

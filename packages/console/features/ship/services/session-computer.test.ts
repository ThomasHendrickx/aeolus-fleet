import type { ComputerSide, Party, ShipDetail } from '@aeolus-fleet/common';
import { describe, expect, it } from 'vitest';

import { AWAITING_SHIP, CREWED_SHIP, MAC_MINI } from '../../../lib/fixtures/ship-page.fixtures';
import { sessionComputerOf } from './session-computer';

const HOST_A: Party = { ...MAC_MINI, name: 'host-a' };
const ON_HOST_A: ComputerSide = { kind: 'trierarch', trierarch: HOST_A };

/** A ship whose session reported machine-a as where it runs. */
function aShipOnMachineA(overrides: Partial<ShipDetail> = {}): ShipDetail {
  return { ...CREWED_SHIP, location: { kind: 'DEVICE', description: 'machine-a' }, ...overrides };
}

describe('sessionComputerOf', () => {
  it('names the computer by its trierarch ship, host-a, not by the machine-a its session reported (#2152 AC1)', () => {
    // Given a ship crewed through the trierarch host-a, whose session reported machine-a
    const ship = aShipOnMachineA();

    // When the ship page names the computer its session runs on
    const name = sessionComputerOf(ship, ON_HOST_A);

    // Then it is host-a, as its crew request and delivery name it
    expect(name).toBe('host-a');
  });

  it("names a trierarch's own computer by its ship name, not by its location description (#2152 AC2)", () => {
    // Given the trierarch host-a, whose session reported machine-a
    const ship = aShipOnMachineA({ id: HOST_A.id, name: 'host-a', kind: 'trierarch' });

    // When its own page names its computer
    const name = sessionComputerOf(ship, null);

    // Then it is host-a
    expect(name).toBe('host-a');
  });

  it('keeps the reported location description while no trierarch serves the session (#2152 AC3)', () => {
    // Given a session served by the plugin watcher, and one on a pull lease
    const ship = aShipOnMachineA();

    // When the ship page names its computer
    const byWatcher = sessionComputerOf(ship, { kind: 'pluginWatcher' });
    const onPull = sessionComputerOf(ship, null);

    // Then the description it reported stays
    expect(byWatcher).toBe('machine-a');
    expect(onPull).toBe('machine-a');
  });

  it('names no computer for a ship no session crews, nor for a session that reported no description (#2152 AC3)', () => {
    // Given an uncrewed ship, and a session on a server with no description
    const uncrewed = AWAITING_SHIP;
    const undescribed = aShipOnMachineA({ location: { kind: 'SERVER', description: null } });

    // When the ship page names their computers
    const names = [sessionComputerOf(uncrewed, ON_HOST_A), sessionComputerOf(undescribed, null)];

    // Then there is none, so the location kind or No session shows as before
    expect(names).toEqual([null, null]);
  });
});

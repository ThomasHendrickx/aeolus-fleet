import type { ComputerSide, ShipDetail } from '@aeolus-fleet/common';
import { idSchema } from '@aeolus-fleet/common';
import { describe, expect, it } from 'vitest';

import { shipLocation } from './ship-location';

const host: ComputerSide = {
  kind: 'trierarch',
  trierarch: { id: idSchema('ship').parse('shp_01j8xk4tqzr3a9w6m2v5n70001'), name: 'host-a' },
};

const ship: Pick<ShipDetail, 'kind' | 'name' | 'location' | 'status'> = {
  kind: 'agent', name: 'host-b', status: 'crewed', location: { kind: 'DEVICE', description: 'machine-a' },
};

describe('ship location on the ship page', () => {
  it('names the hosting computer by its trierarch even when the reported label differs', () => {
    expect(shipLocation(ship, host)).toEqual({ kind: 'DEVICE', description: 'host-a' });
  });

  it('keeps a matching name and the location kind', () => {
    expect(shipLocation({ ...ship, location: { kind: 'SERVER', description: 'host-a' } }, host))
      .toEqual({ kind: 'SERVER', description: 'host-a' });
  });

  it('retains the reported label for a hand-crewed ship or when the way is not available', () => {
    expect(shipLocation(ship, { kind: 'pluginWatcher' })).toEqual(ship.location);
    expect(shipLocation(ship, undefined)).toEqual(ship.location);
  });

  it('does not invent a location for a ship without one', () => {
    expect(shipLocation({ ...ship, location: null }, host)).toBeNull();
    expect(shipLocation({ ...ship, location: { kind: 'DEVICE', description: null } }, null))
      .toEqual({ kind: 'DEVICE', description: null });
  });

  it('uses the trierarch ship title as the name of its own computer', () => {
    expect(shipLocation({ ...ship, kind: 'trierarch', name: 'host-b' }, undefined))
      .toEqual({ kind: 'DEVICE', description: 'host-b' });
  });
});

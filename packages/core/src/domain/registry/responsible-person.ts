import type { FleetId, ShipId } from '@aeolus-fleet/common';

import type { ShipRepository } from './ports.js';

/** Resolve the current person owner using the lock held by ownership changes and retirement. */
export async function findResponsiblePerson(
  ships: Pick<ShipRepository, 'find' | 'lockOwnership'>,
  caller: { fleetId: FleetId; shipId: ShipId },
): Promise<ShipId | undefined> {
  const { fleetId } = caller;
  await ships.lockOwnership(fleetId);
  const visited = new Set<ShipId>();
  let shipId: ShipId | null = caller.shipId;

  while (shipId !== null && !visited.has(shipId)) {
    visited.add(shipId);
    const ship = await ships.find(fleetId, shipId);
    if (ship?.retiredAt !== null || ship.removedAt !== null) {
      return undefined;
    }
    if (ship.kind === 'person' && ship.owner === ship.id) {
      return ship.id;
    }
    shipId = ship.owner;
  }
  return undefined;
}

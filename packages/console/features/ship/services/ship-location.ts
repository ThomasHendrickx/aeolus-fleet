import type { ComputerSide, ShipDetail } from '@aeolus-fleet/common';

/** The current lease's trierarch names its computer; an assignment alone does not. */
export function shipLocation(
  ship: Pick<ShipDetail, 'kind' | 'name' | 'location' | 'status'>,
  by: ComputerSide | null | undefined,
): ShipDetail['location'] {
  if (ship.location === null || ship.status !== 'crewed') {
    return ship.location;
  }
  const computerName = ship.kind === 'trierarch' ? ship.name : by?.kind === 'trierarch' ? by.trierarch.name : null;
  return computerName === null ? ship.location : { ...ship.location, description: computerName };
}

import type { ComputerSide, ShipDetail } from '@aeolus-fleet/common';

/**
 * The computer a ship's session runs on, as the ship page names it (#2152):
 * a trierarch ship is named for its computer (decision 0040), so a trierarch's
 * own session runs on the computer its name gives, and a session its lease
 * says a trierarch serves runs on that trierarch's. Otherwise the description
 * its session reported. Null while no session crews it, or when the session
 * reported no description.
 */
export function sessionComputerOf(ship: Pick<ShipDetail, 'kind' | 'name' | 'location'>, leaseBy: ComputerSide | null): string | null {
  if (ship.location === null) {
    return null;
  }
  if (ship.kind === 'trierarch') {
    return ship.name;
  }
  if (leaseBy?.kind === 'trierarch') {
    return leaseBy.trierarch.name;
  }
  return ship.location.description;
}

import type { ComputerSide, ShipDetail } from '@aeolus-fleet/common';

/** The ship page names a known computer by its trierarch ship, not its separately reported label. */
export function shipLocationDescription(ship: Pick<ShipDetail, 'kind' | 'location' | 'crewRequest'>, servedBy?: ComputerSide | null): string | null {
  if (ship.location === null || ship.kind === 'trierarch') {
    return null;
  }
  if (servedBy?.kind === 'trierarch') {
    return servedBy.trierarch.name;
  }
  return ship.crewRequest?.assignedTo?.name ?? ship.location.description;
}

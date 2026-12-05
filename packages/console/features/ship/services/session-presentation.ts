import type { ShipDetail, ShipWay } from '@aeolus-fleet/common';

import { sessionLocationName } from '../../../lib/location';
import { sessionComputerOf } from './session-computer';

/** The page reads detail and way independently. Only a shared open lease identifies the current session. */
export function sessionPresentationOf(ship: ShipDetail, way: ShipWay | undefined) {
  const leaseId = ship.currentLease?.id;
  const currentWay = leaseId != null && way?.lease?.id === leaseId ? way : undefined;
  const computer = sessionComputerOf(ship, currentWay?.lease?.by ?? null);
  return { computer, location: sessionLocationName(ship.location, computer), way: currentWay };
}

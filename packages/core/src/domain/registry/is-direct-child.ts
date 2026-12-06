import type { IsDirectChildInput, IsDirectChildOutput } from '@aeolus-fleet/common';

import type { ShipCaller } from '../shared/caller.js';
import { ok, type Result } from '../shared/result.js';
import type { ShipRepository } from './ports.js';
import { isDirectChild } from './ship.js';

export type IsDirectChild = (caller: ShipCaller, input: IsDirectChildInput) => Promise<Result<IsDirectChildOutput, never>>;

/** Read one target in the authenticated caller's fleet; absence is an ordinary negative. */
export function createIsDirectChild(deps: { ships: Pick<ShipRepository, 'find'> }): IsDirectChild {
  return async (caller, input) => {
    const ship = await deps.ships.find(caller.fleetId, input.shipId);
    return ok({ isDirectChild: ship !== undefined && isDirectChild(ship, caller.shipId) });
  };
}

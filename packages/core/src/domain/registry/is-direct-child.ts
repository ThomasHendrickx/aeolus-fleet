import type { IsDirectChildInput, IsDirectChildOutput } from '@aeolus-fleet/common';

import type { ShipCaller } from '../shared/caller.js';
import { ok, type Result } from '../shared/result.js';
import type { ShipRepository } from './ports.js';
import { isDirectChildOf } from './ship.js';

export type IsDirectChild = (caller: ShipCaller, input: IsDirectChildInput) => Promise<Result<IsDirectChildOutput, never>>;

/** Read current ownership in the caller's fleet without disclosing other ships. */
export function createIsDirectChild(deps: { ships: Pick<ShipRepository, 'find'> }): IsDirectChild {
  return async (caller, input) => {
    const target = await deps.ships.find(caller.fleetId, input.shipId);
    return ok({ isDirectChild: target !== undefined && isDirectChildOf(target, caller.shipId) });
  };
}

import type { ShipId, WhoamiOutput } from '@aeolus-fleet/common';

import type { ShipCaller } from '../shared/caller.js';
import { refuse, type DomainError } from '../shared/errors.js';
import { ok, type Result } from '../shared/result.js';
import type { ShipRepository } from './ports.js';
import type { Ship } from './ship.js';

export type Whoami = (caller: ShipCaller) => Promise<Result<WhoamiOutput, DomainError<'SHIP_NOT_FOUND'>>>;

type ShipLookup = Pick<ShipRepository, 'find'>;

/**
 * Use case: tells the caller which ship it crews: id, fleet, name, type and
 * owner.
 * Any caller may ask, whatever its scopes: it learns only about itself.
 */
export function createWhoami(deps: { ships: ShipLookup }): Whoami {
  return async (caller) => {
    const ship = await deps.ships.find(caller.fleetId, caller.shipId);
    if (!ship) {
      return refuse('SHIP_NOT_FOUND', `Ship ${caller.shipId} does not exist`);
    }
    const owner = ship.owner === ship.id
      ? ship
      : ship.owner === null ? undefined : await deps.ships.find(ship.fleetId, ship.owner);

    return ok({
      shipId: ship.id,
      fleetId: ship.fleetId,
      name: ship.name,
      type: ship.type,
      ownerShipId: owner?.id ?? null,
      ownerName: owner?.name ?? null,
      ownerRoot: await readOwnerRoot(deps.ships, ship.owner === null ? ship : owner),
      ownerKind: directOwnerKind(owner),
    });
  };
}

function directOwnerKind(owner: Ship | undefined): WhoamiOutput['ownerKind'] {
  switch (owner?.kind) {
    case 'operator': return 'argo';
    case 'person':
    case 'agent':
    case 'app': return owner.kind;
    case 'plugin':
    case 'trierarch':
    case 'viewer':
    case undefined: return null;
  }
}

async function readOwnerRoot(ships: ShipLookup, first: Ship | undefined): Promise<WhoamiOutput['ownerRoot']> {
  const visited = new Set<ShipId>();
  let current = first;
  // A concurrent owner change can expose edges from different versions of the chain.
  while (current && !visited.has(current.id)) {
    if (current.kind === 'person') return 'person';
    if (current.kind === 'operator') return 'argo';
    if (current.owner === null) break;

    visited.add(current.id);
    current = await ships.find(current.fleetId, current.owner);
  }
  return null;
}

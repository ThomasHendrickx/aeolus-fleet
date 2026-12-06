# Security review, round 1

**Decision:** approve. **Commit reviewed:** `d760b9617cec9df2ed34d50f1014be3f4dfb5efe`

## Checked

- **Authentication and caller identity:** `ship.isDirectChild` is an `authenticatedProcedure` (`packages/core/src/adapters/trpc/ship.ts`). The caller comes from the bearer crew token or console session, and the on-behalf header is refused. The strict input (`packages/common/src/schemas/ship.ts`) takes only `shipId`, so a caller can't claim an owner, a fleet or a chain.
- **Authorization and disclosure:** the use case reads only `ShipRepository.find(caller.fleetId, shipId)`. That is a fleet-scoped `findFirst({ fleetId, id })`, so a ship in another fleet is never matched. `isDirectChildOf` answers true only when `owner === caller`, the ship is not the caller itself, and it is neither retired nor removed. Unknown, foreign, retired, removed, self, grandchild and other-owner targets all return the same `{ isDirectChild: false }`, with no name, reason or existence signal. The caller learns only its own relationship to an id it already holds, so needing no extra scope does not widen anyone's reach.
- **Freshness:** a single committed point read with no cache, so later calls see reassignment and retirement. The docs say a false answer or a failed read never permits deciding or passing up.
- **Injection, secrets, dependencies, permissions:** Prisma does the parameterised read. There is no raw SQL, no new dependency, no new scope, and no secrets in code or docs. REST and MCP are generated from the tRPC procedure and add no logic of their own.
- **Approval path:** the docs tell owners to use the delivery's `senderShipId`, never `approval.chain` or an id from the payload, and to keep the fresh `whoami` root check.

## Blocking

None.

## Non-blocking hardening

- Every authenticated ship can call this, so it can probe whether ids are its own children. That shows only its own ownership and is in line with `whoami`. Rate limiting is out of scope here.
- The plugin that consumes this (follow-up in aeolus-fleet-trierarch) should treat a transport error the same as `false`, as the contract text already says.

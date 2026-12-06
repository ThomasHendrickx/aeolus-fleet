## 🔒 Security review (round 1)

**Verdict:** approve
**Commit:** e479da5f08f86e6d0f6f670fa9858bcc8e633ee7 (code identical to the stage input head 523ee6d18; the later commit adds only the step 8 run report)

**Scope:** `git diff 318c8287...run/run_aeolus-fleet_2137_feat_03`: the new `ship.isDirectChild` query (`packages/common/src/schemas/ship.ts`, `packages/core/src/domain/registry/is-direct-child.ts`, `packages/core/src/domain/registry/ship.ts`, `packages/core/src/adapters/trpc/ship.ts`, `packages/core/src/wiring.ts`), its tests and docs.

**Blocking**
- None.

**Checked**
- Authentication: the procedure is an `authenticatedProcedure`; the caller is resolved on the server from the crew token (or console session) and narrowed to a ship caller by `shipOf`; the `Aeolus-On-Behalf-Of` header is refused. REST and MCP are generated from the same procedure, with no logic of their own. Unauthenticated calls answer 401/UNAUTHORIZED (tests in REST, MCP and tRPC).
- Authorization and the approval-hop property: the answer comes only from core's ship record (`ShipRepository.find(caller.fleetId, shipId)`), never from the request's chain. The predicate (`packages/core/src/domain/registry/ship.ts:830`) requires `retiredAt === null`, `id !== caller` and `owner === caller`, so a grandchild, another owner's ship, a retired or pruned ship, a self-rooted person ship and the caller itself all answer false.
- Fleet isolation: the read is scoped by the caller's fleet from the token, so a ship id from another fleet is not found and answers false.
- Information disclosure: input is `strictObject({ shipId })` with the id format validated; output is `strictObject({ isDirectChild: boolean })`. Every valid negative returns the same object, so the call reveals nothing beyond whether a ship is the caller's own direct child.
- Injection: Prisma `findFirst` with parameters; no raw SQL added.
- Secrets and logging: none added. No new dependencies, scopes or permissions; the read is non-mutating.

**Non-blocking hardening notes**
- A console session (argo or the viewer by cookie) also passes `authenticatedProcedure`. Harmless here (argo already sees every ship; the viewer owns none) and the same as `whoami`.
- The answer is a point-in-time read: an ownership change between the check and the decision is a race the approval path design already accepts (each hop re-reads). The guide says it is no reservation.

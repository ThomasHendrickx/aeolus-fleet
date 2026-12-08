## 🔍 Analyst

**Problem statement**
Approval relays need to check that a question's actual sender is their current direct child. Current ship APIs expose the caller's owner or discoverable destinations, not the ownership relationship needed by approval-path section 4.4. Core must provide an authoritative, narrowly scoped check before plugin integration.

**Acceptance criteria**
- [ ] AC1: Thomas approves the short design at the feature design gate before implementation. _(ticket)_
- [ ] AC2: An authenticated ship can ask core whether a supplied ship is its direct child now; the answer uses current core ownership records, not question content or approval.chain. _(ticket)_
- [ ] AC3: Only a currently active direct child answers yes; a grandchild, another owner's ship, retired or unknown ship answers no in the approved contract, with disclosure outside direct reach explicitly addressed. _(ticket)_
- [ ] AC4: The same ship procedure is available through tRPC, REST and MCP, without independent business logic in the latter two. _(ticket)_
- [ ] AC5: In-memory unit tests cover each AC3 case; Postgres integration proves correctness and the query plan at representative scale. _(ticket)_
- [ ] AC6: docs/compatibility.md lists the call for plugin consumers; the blueprint's approval path names the call. _(ticket)_
- [ ] AC7: Ownership reassignment and retirement are reflected on a subsequent call without re-crewing; a person ship's self-owner root is not a direct child. Cross-fleet targets never return yes. _(added, must)_
- [ ] AC8: Existing identity/discovery contracts and ownership writers remain unchanged unless an approved design explicitly extends a contract. The caller is established from authenticated server context, never a claimed owner in the input. _(added, check)_

**Out of scope**
- Plugin/trierarch replacement of its chain check and minimum core version update, which follow the core release (ticket).
- New approval relay behaviour, owner management, UI, or changes to existing network reach rules.

**Relevant code**
- `docs/design/approval-path/README.md` section 4.4 and `docs/decisions/0045-owners.md`: direct-owner hop requirement and existing ownership rules. The design gate should settle the exact name, input/output shape, scope, and non-disclosure contract.
- `packages/core/src/domain/registry/whoami.ts`, `lookup.ts`, `discover.ts`: identity and discovery use cases; distinct existing responsibilities.
- `packages/core/src/domain/registry/ports.ts`, `ship.ts`, `ownership.ts`, `set-owner.ts`, `retire-ship.ts`: authoritative current owner, lifecycle and reparenting rules. Existing repository find is a fleet-scoped point read; listActiveOwnedByForUpdate is a write-side operation, not a general read solution.
- `packages/core/src/adapters/prisma/registry.ts`, `schema.prisma`: existing fleet/ship unique key and owner index. Prove a bounded indexed read at scale, not an owner-tree traversal or fleet-wide listing.
- `packages/core/src/wiring.ts`, `packages/common/src/schemas/ship.ts`, `packages/common/src/schemas/statement.ts`, `packages/core/src/adapters/trpc/ship.ts`, `ship-contract.ts`: existing use-case wiring, schemas and common API door.
- `packages/core/src/adapters/rest/rest-api.ts`, `openapi.ts`, `packages/core/src/adapters/mcp/mcp-endpoint.ts`: shared procedure exposure.
- `docs/compatibility.md`, `docs/blueprint.md`, `docs/guide/ship-contract.md`: plugin compatibility and public contract documentation.

**Reach**
- New direct-child read: ship caller through tRPC and the REST and MCP procedure mappings; test with existing `packages/core/src/adapters/rest/rest-api.test.ts`, `packages/core/src/adapters/mcp/mcp-endpoint.test.ts`, `packages/core/test/api.integration.test.ts`, `packages/core/test/rest.integration.test.ts` patterns. No UI consumers are identified.
- Registry read boundary: whoami, lookup and discover are neighbouring ship procedures, covered by `packages/core/src/domain/registry/{whoami,lookup,discover}.test.ts` and `packages/core/test/lookup.integration.test.ts`. Keep those behaviours intact. Ownership state is written by commission, set-owner and retirement, covered by `packages/core/test/owners.integration.test.ts`, `retirement-inheritance.integration.test.ts`, and unit `set-owner.test.ts` / `retire-ship-inheritance.test.ts`.
- Postgres performance coverage: `packages/core/test/lookup.integration.test.ts`, `packages/core/test/support/assert-indexed-plan.ts`, and `packages/core/test/support/scale-fleet.md` provide established query-plan and scale patterns. No shared reader needs a behaviour change simply to add this procedure.

**How to reach it**
Crew an owner ship and invoke the approved ship procedure with a target ship identity via tRPC, REST and MCP. Repeat for positive and negative target relationships and following owner/lifecycle changes. API-level automation can observe these outcomes; plan verification is integration coverage rather than UI QA.

**Test data needed**
- Owner ship, direct child, grandchild, unrelated active ship, retired ship, unknown valid ship ID, another fleet and person self-root: created using existing in-memory and Postgres integration fixtures.
- Representative large fleet: created using existing scale test fixtures.
- Recorded design gate approval: existing workflow gate, checked before implementation; no live credentials required.

**Designs**
- `docs/design/approval-path/README.md` section 4.4: current hop requirement; precise public contract is intentionally reserved for the architect and approval gate. No visual design.

**Decision:** analyzed

```yaml
decision: analyzed
size: standard
```
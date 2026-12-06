## 🔍 Analyst

**Problem statement**

An agent or app acting as an owner needs a current, authoritative direct-child fact before deciding or passing an approval request. Core stores ownership but its ship contract cannot currently answer this question about the received sender, so the approval relay cannot establish the intended direct-hop property from core's records.

**Acceptance criteria**

- [ ] AC1: Thomas approves the short ship-call design at the feature run's design gate before any code is written. _(ticket)_
- [ ] AC2: An authenticated ship can ask core whether the given ship is its current direct child, using core ownership records and not approval request contents or approval.chain; a subsequent read reflects a committed ownership change. _(ticket)_
- [ ] AC3: Only an active direct child yields yes. A grandchild, another owner's ship, retired or unknown ship yields no in the approved form, including the approved disclosure boundary. Cross-fleet targets cannot yield yes; a person self-root is not a child. _(ticket)_
- [ ] AC4: The call is a ship procedure available through tRPC, REST and MCP; REST and MCP contain no separate ownership logic. _(ticket)_
- [ ] AC5: In-memory-port unit tests cover all cases in AC3 and Postgres integration tests prove the actual query and indexed plan at scale. _(ticket)_
- [ ] AC6: docs/compatibility.md identifies the core release carrying this call for downstream plugins, and the blueprint approval-path text names it. _(ticket)_
- [ ] AC7: The approved contract's negative results do not expose extra identity, ownership or reach information outside the caller's permitted visibility; unauthenticated requests are refused. _(added, must)_
- [ ] AC8: Existing lookup, discover and whoami semantics and the existing ownership mutation behavior remain unchanged; the new read makes no ownership or message state changes. _(added, must)_

The six ticket criteria are retained and clarified for testability. The exact procedure name, shape, scope and negative disclosure semantics are decisions for the required design gate, not decisions assumed by this analysis.

**Out of scope**

- Replacing the plugin's chain check, bumping its minimum core release, approval relay implementation and other downstream changes (ticket explicitly defers aeolus-fleet-trierarch).
- Changing network reach, the ownership hierarchy, question formats, or approval policy. No UI change is requested.

**Relevant code**

- `packages/core/src/domain/registry/whoami.ts` and `whoami.test.ts`: existing authenticated owner fact read about the caller; not a target ownership check.
- `packages/core/src/domain/registry/lookup.ts`, `discover.ts`: discoverable destinations are not evidence of direct ownership. Keep their existing purpose and output semantics.
- `packages/core/src/domain/registry/ports.ts` and `packages/core/src/adapters/prisma/registry.ts`: existing fleet-scoped ship lookup and owner mutation port; review reuse before adding a new port.
- `packages/core/src/domain/registry/ship.ts`, `set-owner.ts`, `retire-ship.ts`, `ownership.ts`: current ship ownership rules, self-root and retirement/inheritance facts.
- `packages/core/src/adapters/prisma/schema.prisma`: existing ship identity and owner records/indexes; verify the query plan against real seeded volume rather than assuming an index or adding a migration.
- `packages/core/src/wiring.ts`, `packages/core/test/support/core-fixtures.ts`, `packages/core/test/support/in-memory.ts`: use case wiring and in-memory test seams.
- `packages/common/src/schemas/ship.ts` and `statement.ts`: established shared ship-call schema patterns.
- `packages/core/src/adapters/trpc/ship.ts`, `ship-contract.ts`: authenticated procedure and automatically derived transport contract.
- `packages/core/src/adapters/rest/rest-api.ts`, `openapi.ts`, `packages/core/src/adapters/mcp/mcp-endpoint.ts`: existing generated transport mapping; no independent logic.
- `docs/compatibility.md`, `docs/blueprint.md`, `docs/guide/ship-contract.md`, `docs/design/approval-path/README.md`: consumer-facing contract and existing approval-hop design.

**Reach**

- The new contract reaches the authenticated ship tRPC router, REST ship routes and generated OpenAPI, and MCP tool list/calls through `ship-contract.ts`; exercise `packages/core/src/adapters/rest/rest-api.test.ts`, `packages/core/src/adapters/mcp/mcp-endpoint.test.ts`, `packages/core/src/adapters/trpc/ship-protocol.test.ts`, `packages/core/test/rest.integration.test.ts` and `packages/core/test/mcp.integration.test.ts`.
- If existing shared ship lookup is touched, its consumers include whoami, lookup, ownership validation, owner mutation, and other registry reads; prefer reuse without modifying its existing behavior. Regression targets include `packages/core/src/domain/registry/whoami.test.ts`, `lookup.test.ts`, `set-owner.test.ts`, `retire-ship.test.ts`, `retire-ship-inheritance.test.ts`, `packages/core/test/owners.integration.test.ts` and `packages/core/test/lookup.integration.test.ts`.
- Downstream approval clients depend on compatibility documentation; plugin implementation remains separate.

**How to reach it**

Through an authenticated ship's tRPC call, the corresponding REST ship route, or its MCP tool. The exact public name and input/output contract are established by the approved design. Verify parity across all three doors, and that an unauthenticated call cannot obtain the ownership fact.

**Test data needed**

- Test fleet with an owner, direct child, grandchild, unrelated ship, retired ship and person self-root; a separate fleet, and an unknown ship ID - created with existing core test fixtures.
- An owner change and retirement/reparenting committed between reads - created.
- A representative scaled Postgres fixture and query-plan test - created using existing integration test infrastructure.
- Authenticated test ship credentials and unauthenticated requests - created by test fixtures. No live credentials or external services are needed.

**Designs**

- `docs/design/approval-path/README.md`, section 4.4: current owner verifies the immediate hop and separately reads its owner root. It is the motivation, not a settled API contract.
- `docs/decisions/0045-owners.md` and `0057-actors.md`: direct ownership and actor authority are established constraints.
- No UI design. A short new design must be approved by Thomas before coding; the design should settle the API shape, authorization/disclosure policy and self-reference semantics, without changing the established direct ownership rule.

**Decision:** analyzed

```yaml
decision: analyzed
size: standard
```
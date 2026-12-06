## 🏛 Architect

**Purpose**

Give an approval relay a current, authoritative answer about whether the actual sender of a question is its immediate child, without disclosing any other ship's identity or ownership. No code before Thomas approves this contract.

**Lessons to check**
- Decision 0045: direct ownership is not ancestor reach; person self-ownership is a root, not a child. The ownership record and its existing writers remain the source of truth.
- Decision 0004: tRPC is the API door, REST/MCP are generated translations.
- Decision 0057: caller and fleet come from authenticated server context, not input.
- The approval-path section 4.4 requires both the current direct-owner check and a fresh whoami root check; a chain written by a requester is not evidence of ownership.

**Approval questions**
- Recommend a dedicated additive ship read `isDirectChild`, input `{ shipId: ShipId }`, output `{ isDirectChild: boolean }`. The ID is the authenticated delivery's senderShipId, never an ID asserted in the approval payload. Would Thomas approve this contract instead of adding ownership information to lookup?
- Recommend availability to any authenticated ship, without an additional scope, like whoami. It answers only its own relationship to the supplied ID. Unknown, foreign, retired, removed, self, grandchild and other-owner targets are indistinguishable false. No target names, owners, existence or reason. Alternatively require messages:receive, which restricts otherwise valid self-relationship reads and does not increase protection against information disclosure by a relay. Approve the first option.
- The result describes the committed relationship at the read, not permission to decide a question, a reservation or a guarantee against subsequent changes. The client must check again when acting, and continue its separate root and answer checks. Failure of authentication or the read is an error, not a positive determination; it must never authorize an approval. No core approval-policy mechanism is added.

**Approach**

Read one fleet-scoped ship record by ID using the existing registry repository. Domain determines whether this is a distinct active ship owned by the caller. A positive answer needs neither the target's current crew nor its discoverability; no traversal, network settings, history, write transaction, event, cache, new scope or schema migration. The shared strict input object and object result make the contract identical in all three doors. A dedicated read avoids expanding lookup's disclosure, message-send scope and network-based semantics.

**Changes**

| File | Change |
|---|---|
| `packages/common/src/schemas/ship.ts` | Add strict input using existing ship ID validator and object output, inferred public types. Reuse existing common exports. |
| `packages/core/src/domain/registry/is-direct-child.ts` | New read use-case using a narrow Pick of ShipRepository.find; return one boolean in the object result. |
| `packages/core/src/domain/registry/ship.ts` | Pure predicate on the loaded target's ownership and active state, excludes self. |
| `packages/core/src/domain/registry/is-direct-child.test.ts` | In-memory coverage of approved scenarios and reread after real writer calls. |
| `packages/core/src/wiring.ts` | Add use case to production interface and construct with existing Prisma ship repository as whoami does. |
| `packages/core/test/support/core-fixtures.ts` | Wire same factory into registryUseCases for in-memory adapters. |
| `packages/core/src/adapters/trpc/ship.ts` | One authenticated query with metadata, strict input and output schemas, delegates to use case with ctx.caller. |
| `packages/core/src/adapters/rest/rest-api.test.ts`, `packages/core/src/adapters/mcp/mcp-endpoint.test.ts` | Cover new generated contract and authentication/input behavior where applicable; no REST/MCP production changes. |
| `packages/core/test/is-direct-child.integration.test.ts` | New Postgres integration for ownership, real mutations, transport parity and indexed point-read plan. |
| `docs/compatibility.md` | Aeolus Fleet plugin clients must use release carrying #2137 before making the call; name it for approval-capable clients. No guessed version. |
| `docs/guide/ship-contract.md` | Add call and explain boolean, exact input, scope and failure/freshness semantics. |
| `docs/blueprint.md`, `docs/design/approval-path/README.md` | Name the call in the owners/calls sections and section 4.4 hop check, using the delivery sender ID and stating the separate fresh whoami check. |

**Reuse**

| Need | Existing code | Decision |
|---|---|---|
| Target ID validation | common schemas/ship.ts and idSchema('ship') | Reuse; no new ID format. |
| Current ship from caller fleet | registry/ports.ts ShipRepository.find; adapters/prisma/registry.ts createPrismaShipRepository; test/support/in-memory.ts | Reuse one point read; no owner list/count, findForUpdate or cache. |
| Current ownership | registry/ship.ts Ship.owner, retiredAt, removedAt; ownership.ts; network-settings.ts direct-owner reach | Reuse facts; pure distinct-active-child predicate is new because broad reach also includes other paths and is not ownership. |
| Caller and scope | trpc/trpc.ts authenticatedProcedure; whoami | Reuse server-resolved ship context; do not add claimed caller fields or use on-behalf headers. |
| Ship door | trpc/ship-contract.ts, rest/rest-api.ts, rest/openapi.ts, mcp/mcp-endpoint.ts | Reuse generated procedure description and mappings; do not duplicate logic. |
| Production and test wiring | wiring.ts and test/support/core-fixtures.ts registryUseCases / createWhoami | Extend both registries, reuse the existing repository. |
| DB plan proof | test/lookup.integration.test.ts, test/support/assert-indexed-plan.ts, createPrismaClientTellingStatements, scale-fleet.md | Reuse real query capture and existing scale fixtures/patterns; no new index. |

**Placement**

| Function | Layer and file | Why there |
|---|---|---|
| `isDirectChildOf` | Registry domain model, ship.ts | One ownership rule, independent of adapters; true only for a distinct, active, non-removed target owned directly by the caller in its fleet. |
| `createIsDirectChild` | Registry use case, is-direct-child.ts | Loads the supplied ID within authenticated fleet and invokes model predicate if found, returns ok object. No mutation or exception for missing target. |
| `ship.isDirectChild` | API adapter, trpc/ship.ts | Authenticates, validates and delegates, no ownership decision. |
| `registryUseCases`, `createUseCases` | Test and production composition roots | Connect the same use case to existing in-memory and Prisma repositories. |

**Names**
- Procedure: tRPC `ship.isDirectChild`, REST `POST local-path/isDirectChild`, MCP `isDirectChild`.
- Types: `IsDirectChildInput`, `IsDirectChildOutput`, `IsDirectChild`; schemas `isDirectChildInputSchema`, `isDirectChildOutputSchema`.
- Model: `isDirectChildOf`; factory `createIsDirectChild`. No new repository, table, scope, events or compatibility shim.

**Implementation plan**
1. Wait for recorded design approval (AC1). Red-first alongside production changes as approved scenarios, one behavior per logical step.
2. Add shared schemas and in-memory tests; use existing ship and ownership fixtures. Add domain function and factory; wire into test and production registries. Keep predicate pure and untrusted input at API boundary. No change to existing owner logic.
3. Add authenticated procedure near whoami; strict input excludes caller/fleet/owner/chain/name. REST and MCP derive route, tool and schema from router automatically. Test generated contract and parity; no new transport logic.
4. Add Postgres integration with established fixture/setup and real current owner writers. Assert actual point read query plan using existing test helper, including nonmatches and fleet isolation. Keep CI scale at 3,000 ships; no history reads.
5. Add compatibility and public documentation, including approval path and scope of the freshness guarantee. No plugin, minimum version bump in another repository, or unrelated refactor.

**Test plan**
- AC1: approval gate record, not a test result; implementation waits.
- AC2, AC3, AC7: in-memory tests of direct active child yes, including uncrewed; grandchild, unrelated, retired, removed, unknown well-formed ID, other fleet, and person self-root no; argo direct child yes but no broader reach; viewer/ship with no children no. Agent and app owner fixtures; reparent child from one owner to another and repeat with unchanged caller identities; retire child and repeat. Test the same old ID after replacement of its name. No negative response includes a reason.
- AC4, AC8: contract and authenticated transport tests for valid positive/negative requests through all three doors, invalid ID/missing or extra fields (including bogus caller and fleet fields) refused normally, no valid credentials refused, no scope required for authenticated caller; on-behalf header uses existing rejection. Test generated REST OpenAPI and MCP tool, output shape and existing door behavior. Reuse the repo's established credential fixtures. Check existing whoami/lookup/discover and owner writer suites unchanged.
- AC5: Postgres Testcontainers integration, use real commission/setOwner/retire flows for behavior and another fleet's actual ID; ensure same credential observes changes. Seed representative 3,000 ships following lookup.integration.test.ts; capture executed Prisma SELECT via createPrismaClientTellingStatements and use assertIndexedPlan; explicitly require an indexed ship read and no Seq Scan, no history access, no list, no new dependency. Existing unique fleetId/id and primary ID index permit bounded access. Target p95 <100ms, p99 <500ms, errors <1% at project scale (3,000 ships/10M messages); measurement on demand after piece merges, no history required for this query. The profile runs unit tests at implementation; QA/CI run integration and regression.
- AC6: review docs for correct types, procedure, transport mapping, release boundary, non-disclosure and hop usage.
- Existing E2E scenarios changed: none. Regression for QA: existing API contract, registry ownership/retirement, discovery and full E2E suites per profile. New E2E scenarios: none (no browser behavior); API outcomes are covered by core route and integration suites. No implementation E2E run.
- Looks: none.

**Risks & mitigations**
- Security and disclosure: a positive response is restricted to the caller's own active immediate children. All valid negative IDs have the same boolean response, irrespective of presence, name, reach, fleet or status. Do not use lookup, discovery, general read/manage reach, chain claims or a caller-supplied owner. This is not a new authorization grant; failures do not approve.
- Freshness: no cached owner, no state derived from leases. Point read reflects committed ownership at that instant; subsequent calls observe reassignment and retirement. Existing retire/commission/setOwner semantics and transactional ownership events remain unchanged. This read cannot atomically bind a subsequent remote approval and does not claim to.
- Contract reach: tRPC source is the sole new API; REST/MCP inherit it through ship-contract with no custom logic. Existing callers of whoami, lookup and discover see identical shapes/scope and behavior. Verify generated schemas, auth and regression. No UI consumers.
- Performance: one bounded point read via existing repository, no history or graph traversal, existing index plan proved by new integration test; no changes to Prisma schema or writers.
- Rollout: call only on core carrying #2137, with plugin release/version work separate. Retain fresh whoami root check and other checks in 4.4; no change to existing approval clients here.

**Risk:** high
**Decision:** needs-human

```yaml
decision: needs-human
risk: high
```

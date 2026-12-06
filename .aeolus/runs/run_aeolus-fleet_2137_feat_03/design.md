## 🏛 Architect

**Approach**

Purpose for Thomas's design gate: an approval relay can establish the relationship to the authenticated delivery sender without trusting the approval chain's claims. Core answers one current ownership fact, not a permission to decide, and not an identity lookup.

Lessons to check: decision 0045 makes owner reach direct, not transitive; decision 0057 derives the actor and fleet from authentication; the person self-root is not a child. The approval-path root check remains separate. Existing lookup is a send-reach projection, so adding ownership to it would couple unrelated purposes and could enlarge disclosure.

**Questions for approval (proposal, not settled policy)**

1. Recommend a distinct ship query `isDirectChild`, with input `{ shipId }` (the immutable delivery sender ID) and output `{ isDirectChild: boolean }`. Alternative: add a field to lookup, but that introduces reach-dependent null and potentially unrelated identity disclosure. Approve the separate query?
2. Recommend any authenticated ship may ask, with no new scope (like whoami): the sole positive answer concerns its own direct child, for whom 0045 already grants direct reach. Valid-ID negatives are indistinguishable and contain no owner, name, status or reason. Alternative: require fleet:read, which would prevent otherwise legitimate approval owners without that unrelated management scope from asking. Approve the minimal disclosure and authentication boundary?
3. Recommend that the check excludes self and retired ships, and expresses the committed ownership at read time rather than a durable permission or reservation. An authenticated caller can receive false for an unknown ID, another fleet's ID, another owner's ship, a grandchild or a self-root. Malformed IDs receive ordinary validation errors, not an existence check. A service/auth failure is a refusal, not false and never positive. Approve these semantics?

Happy path: authenticated owner -> ship query -> fleet-scoped live ship repository read -> active target directly owned by caller, distinct from caller -> true. Unhappy path: no matching active direct child -> false, identical response for every negative; invalid credentials or system failure -> normal refusal. There is no write, event, owner traversal or approval chain input. The caller must perform its independent fresh whoami root check under approval path section 4.4. No claim of atomicity across the two calls or later actions.

**Changes**

| File | Change |
|---|---|
| `packages/common/src/schemas/ship.ts` | Add input and object output Zod contracts and inferred types, using branded idSchema('ship'); require shipId and accept no actor/fleet/chain claims. |
| `packages/core/src/domain/registry/is-direct-child.ts` | Read-only use case using Pick<ShipRepository, 'find'>; read the target by authenticated caller fleet and input ID, then apply the active, non-self, immediate-owner predicate. Returns Result with a boolean object; absence is an ordinary false. |
| `packages/core/src/domain/registry/ship.ts` | Add the pure direct-child predicate beside ship ownership invariants, with domain Ship and ShipId arguments. No change to existing writes or reach rules. |
| `packages/core/src/wiring.ts` | Add the use case to the composition contract and wire createPrismaShipRepository as for whoami. |
| `packages/core/src/adapters/trpc/ship.ts` | Add authenticatedProcedure with description/example and common input/output parsers, query calling the use case through okOrThrow. Contract automatically becomes tRPC ship.isDirectChild, REST POST local-path/isDirectChild, MCP isDirectChild. |
| `packages/core/src/domain/registry/is-direct-child.test.ts` | In-memory-port scenarios below. |
| `packages/core/test/owners.integration.test.ts`, `packages/core/test/installation-fleet-plan.integration.test.ts` | Real composition/ownership-change scenarios and scaled actual query proof; extend the existing ship index test. |
| `packages/core/src/adapters/rest/rest-api.test.ts`, `packages/core/src/adapters/mcp/mcp-endpoint.test.ts`, `packages/core/test/rest.integration.test.ts`, `packages/core/test/mcp.integration.test.ts` | Generated inventory and contract parity, authentication and validation. Update typed fixtures only where compilation requires it. |
| `docs/blueprint.md`, `docs/guide/ship-contract.md`, `docs/design/approval-path/README.md`, `docs/compatibility.md` | Name the query and semantics at the contract and approval hop. Compatibility entry states core/common release carrying #2137 required before plugins call it; release process fills actual version, not an invented number. |

**Reuse**

| Need | Existing code | Decision |
|---|---|---|
| Identity and fleet from caller | `adapters/trpc/ship.ts` whoami, `trpc.ts` authenticatedProcedure | Reuse authentication, no caller or fleet in payload. |
| Branded ship ID and Zod contracts | `common/src/schemas/ship.ts` whoami, register; common ids | Extend module, reuse idSchema; no new parsing convention. |
| Current ownership fact | `domain/registry/ports.ts` ShipRepository.find; `adapters/prisma/registry.ts` createPrismaShipRepository.find | Reuse unchanged; single indexed fleet-and-ID point lookup, no list, history, lock, new port or migration. Fetches bounded one existing Ship model rather than introducing a duplicate projection. |
| Domain ownership | `domain/registry/ship.ts` owner, retiredAt; ownership.ts validates ancestry | Extend ship model with pure direct-child rule. Ancestor walk and general read/send reach do not answer this relation. |
| Single transport door | `adapters/trpc/ship-contract.ts` | Reuse generated REST and MCP schema/dispatch, never add handlers or authorization there. |
| Test seams and plans | `whoami.test.ts`, owners.integration.test.ts, installation-fleet-plan.integration.test.ts, support/assert-indexed-plan.ts | Reuse real in-memory repository and Testcontainers fixtures. Existing ownership ancestry/child index test captures the actual Prisma find statement; call new use case on captured client at scale. |

**Placement**

| Function | Layer and file | Why there |
|---|---|---|
| isDirectChild | Pure registry model, ship.ts | One direct ownership rule: target retiredAt null, target id differs from caller id, target owner equals caller id. Tenant scoping stays with the repository. |
| createIsDirectChild | Registry use case, is-direct-child.ts | Fetch one target from caller's fleet, return false for absent, delegate relation predicate. |
| isDirectChild procedure | API, adapters/trpc/ship.ts | Shared schema, authentication, call once and project output. |

**Names**

- `IsDirectChildInput`, `IsDirectChildOutput`, `isDirectChildInputSchema`, `isDirectChildOutputSchema`, `IsDirectChild`, `createIsDirectChild`, `isDirectChild`. Use existing ShipCaller, ShipId, Result and ShipRepository. No new scopes or storage names. No UI or design tokens.

**Implementation plan**

1. Stop at design gate until Thomas approves the three decisions and scenario set. No production code before that approval.
2. Red/green per approved scenario: add domain scenario test, minimal model predicate and use case plus shared contract; prove yes only for a distinct active direct child and every negative. Keep tests next to use case.
3. Red/green the real ownership change, retirement and indexed query scenarios. Reuse existing repository unchanged; 3,000 ships and 10,000,000 messages per fleet is design scale. Seed representative multiple fleets with at least 3,000 ships per fleet, analyze the fixture, capture the actual query using createPrismaClientTellingStatements, and use assertIndexedPlan on the recorded statement. Assert scoped predicates and an index point lookup, no history scan. No new index unless evidence overturns existing point lookup.
4. Red/green the authenticated procedure, generated contract and REST/MCP parity. No separate transport logic. Preserve existing lookup/discover/whoami results.
5. Document approved contract and release compatibility. Run named unit and integration checks and repo check:push; follow red/green commit requirements. Integration and end-to-end execution occurs in QA/CI per repository workflow. No plugin change.

**Test plan**

- AC1: gate decision recorded before any production commit; reviewer checks.
- AC2/AC3/AC7: Given authenticated agent or app owning active child, when checking child's ID, then true, even if child is not crewed. Given grandchild, another owner's active ship, retired former child, pruned retired remnant, nonexistent valid ID, cross-fleet ID, person self-root or caller's own ID, then exact false object. Include person and argo direct-child positive to match the proposed any-ship contract. Test committed reassignment old owner false, new owner true, retirement false and reparenting visible on the next read. Both domain unit and Postgres integration.
- AC4/AC7: tRPC, REST and MCP equal output for positive and every valid negative class, normal refusal for absent/invalid/ended crew authorization, malformed input validation; generated OpenAPI and MCP tool include the required ID and boolean output. Existing contract inventory tests require new call. No account or installation credentials can act as a ship caller without existing ship authentication.
- AC5: scale integration plan as step 3; existing actual Prisma statement capture and assertIndexedPlan. Read budget p95 <100 ms, p99 <500 ms and errors <1% at stated scale; staging performance proof on demand once merged. No claim of measured performance until run.
- AC6: docs identify the release carrying #2137, exact call name and approved semantics; review. AC8: verify read does not alter events, messages or ownership, and that existing identity, discovery, reach and ownership tests remain green.
- Existing browser E2E scenarios intentionally changed: none. New web E2E scenarios: none; API-only feature covered through real tRPC, REST and MCP integration, not through a console screen. Regression for QA: unit, integration and existing browser suite per profile.
- Looks: none.

**Risks & mitigations**

- Security and public contract: propose explicit human approval; restrict disclosure to a boolean, never distinguish negative causes or trust payload authorship; normal error on system failure. A snapshot is not permission to authorize a later action, and cannot replace root and correlation checks.
- REST and MCP reach: generated inventory and OpenAPI/tool parity exercises the same authenticated procedure; no separate code paths. ship-protocol.test.ts continues to prove existing protocol wording; only change protocol wording and its expected list if the approved gate requires advertising this call there; metadata and guide already describe it.
- Registry consumers: do not alter find, lookup, discover, whoami, reach or ownership writers. Run whoami.test.ts, lookup.test.ts, set-owner.test.ts, retire-ship.test.ts, retire-ship-inheritance.test.ts, owners.integration.test.ts and lookup.integration.test.ts regression. Existing queries remain unchanged.
- Compatibility for downstream clients: release entry explicitly requires the core/common release carrying this issue; no plugin replacement or minimum version bump in this run.
- Read scale: one existing indexed target lookup, no fan-out, no cache, no write. Verify real query plan rather than assuming index usage.
- No UI surfaces or visual mapping; existing browser screens are unaffected.

**Risk:** high
**Decision:** needs-human

```yaml
decision: needs-human
risk: high
```
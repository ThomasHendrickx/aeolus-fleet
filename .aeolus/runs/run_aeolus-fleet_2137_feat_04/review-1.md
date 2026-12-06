## 🧐 Reviewer (round 1)

**Verdict:** approve
**Commit:** 9b4f054f2510b8dff56dd242ffbcd2b9de56ce24

**Acceptance criteria**
- [x] AC1: Design approval recorded before code: the step 4 Lead asked for the design gate (`results/4-lead.json`, decision ask) and the implement stage cites the recorded approval. The red commit 3339cd765 and feat commit 0e3f14872 both come after it. Check criterion, no test.
- [x] AC2: `packages/core/src/domain/registry/is-direct-child.ts:12-15` loads the target by the server-resolved `caller.fleetId`/`caller.shipId` (`authenticatedProcedure` in `adapters/trpc/ship.ts:164-168`) and reads `ship.owner` from the registry. The input is only `shipId` (`common/src/schemas/ship.ts:100`). Tests: `is-direct-child.test.ts` "answers only for the immediate active child" and `is-direct-child.integration.test.ts` "observes reassignment and retirement".
- [x] AC3: `isDirectChildOf` (`domain/registry/ship.ts:830-832`) is true only for a distinct, non-retired, non-removed ship owned by the caller. Every other well-formed id gets the same `{ isDirectChild: false }`, with no name or reason. Unit tests cover grandchild, unrelated, unknown, self, retired, removed and viewer. The integration parity test covers grandchild, unrelated, self, foreign and unknown through all three doors.
- [x] AC4: There is one tRPC procedure, `ship.isDirectChild`. REST (`POST local-path/isDirectChild`) and MCP (`isDirectChild`) come from the generated mapping, with no REST or MCP production change. Tests: `rest-api.test.ts`, `mcp-endpoint.test.ts` and `rest.integration.test.ts` list the route and tool; the "answers equally through tRPC, REST and MCP" integration test checks the answers match.
- [x] AC5: In-memory: `is-direct-child.test.ts` (4 scenarios, one parameterised over agent and app owners). Postgres: `is-direct-child.integration.test.ts` "reads an indexed point query for hits and misses at fleet scale" uses `assertIndexedPlan` on the captured SELECTs at 3,000 ships, with no Seq Scan.
- [x] AC6: `docs/compatibility.md:18` names `ship/isDirectChild` for the Aeolus Fleet plugin and approval-capable clients. `docs/blueprint.md:789` adds the call to the ship calls table. `docs/design/approval-path/README.md` section 4.4 now uses it with `senderShipId`. `docs/guide/ship-contract.md` describes the contract. Doc check.
- [x] AC7: Unit "reads ownership changes, retirement and replacement afresh" and "excludes self-owned person roots and targets outside the caller fleet". Integration "observes reassignment and retirement using the original crew token" and the `foreignId` target in the parity test.
- [x] AC8: Strict input rejects extra `owner` and `fleetId` fields (integration test "rejects invalid input and unauthenticated callers": 400 and 401). The caller comes from `authenticatedProcedure`, which refuses the on-behalf header (`trpc.ts:618`). The whoami, lookup and discover code and the owner writers are unchanged (the diff touches none of them).

**Blocking**
- None.

**Suggestions**
- `packages/core/src/adapters/trpc/ship.ts:164`: unlike its neighbours (`whoami`, `lookup`), the new procedure has only `meta.description` and no JSDoc. One line naming decision 0045 and the uniform false would match the file. Optional.
- `packages/core/test/is-direct-child.integration.test.ts`: the design's test plan mentions that the on-behalf header is refused for this call. That holds through the shared `authenticatedProcedure` base and its existing tests, but no test pins it for `isDirectChild`. A single REST case with the on-behalf header would make the security property explicit. Optional; the base procedure covers it today.

**Looked at**
- correctness: traced caller resolution (`authenticatedProcedure` to `shipOf`, on-behalf refused), the fleet-scoped `find` in `adapters/prisma/registry.ts:341` (`findFirst` on fleetId and id) and the in-memory port. I checked the predicate against self-owned person roots, argo (owner null), viewer, retired, removed, cross-fleet and unknown ids, and confirmed a failure is an error, never true. No disclosure beyond one boolean.
- reuse-placement: searched `domain/registry` for an existing direct-owner or active-ship predicate (`held-ship.ts`, `network-settings.ts`, `ownership.ts`, `plugin-reads.ts`, `whoami.ts`) and found none that matches. The predicate sits in the Ship model and the use case in its own file, wired in `wiring.ts` and `core-fixtures.ts` like `whoami`. This follows the design's Reuse and Placement tables.
- tests: at the head with the same code as 9b4f054f2 (74fcb8ed9, which adds only run records), ran `vitest --project core:unit` on is-direct-child.test.ts, rest-api.test.ts and mcp-endpoint.test.ts: 3 files, 160/160 passed. `vitest --project core:integration` on is-direct-child.integration.test.ts: 4/4 passed. `npm run typecheck` passed, and eslint on the changed files is clean. Each assertion would fail if the predicate or wiring were reverted. The red commit 3339cd765 comes before feat 0e3f14872.
- accessibility: not applicable (no UI).
- api: additive procedure with a strict input and output. A query with input maps to POST, as `lookup` does. No existing field changed and no migration. One indexed point read. The contract is documented in ship-contract.md and compatibility.md.
- project-rules: checked AGENTS.md conventions over the added lines one at a time. No em dashes. Domain has no framework imports (lint clean). The fleet-scoped query is in place. The caller comes from the server (0057). tRPC is the single door. A test sits beside the use case. No `vi.mock`, `vi.fn` or `any`. Knowledge files are unchanged. No Prisma module changed, so no new plan test is required by `check-query-plans`. No breaks found.

```yaml
decision: approve
blocking: []
```

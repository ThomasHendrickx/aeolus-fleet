## 🧐 Reviewer (round 1)

**Verdict:** approve
**Commit:** e9fee7ee3db7f215969aa7a04979937c5118491b

**Acceptance criteria**
- [x] AC1: Thomas approved the design before code: `inputs/6-implement.json` ownerNotes (option 1 on all three questions); the first code commit `a41768979` is the test-only red commit after the gate.
- [x] AC2: `packages/core/src/domain/registry/is-direct-child.ts` reads the target from `ShipRepository.find(caller.fleetId, shipId)`; input is `strictObject({ shipId })`, so no chain or actor claim enters. Tests: `is-direct-child.test.ts` (reassignment and retirement read on each call), `owners.integration.test.ts` (committed records on Postgres).
- [x] AC3: predicate `isDirectChild` in `packages/core/src/domain/registry/ship.ts:833` (active, not self, owner equals caller). `is-direct-child.test.ts` covers agent, app and person positives and grandchild, other owner, retired, self-root person, foreign fleet, unknown id and pruned remnant, each with the exact false object.
- [x] AC4: one `authenticatedProcedure` in `packages/core/src/adapters/trpc/ship.ts`; REST and MCP are generated. Tests: `api.integration.test.ts`, `rest-api.test.ts`, `mcp-endpoint.test.ts`, `rest.integration.test.ts`, `mcp.integration.test.ts`.
- [x] AC5: in-memory `is-direct-child.test.ts`; `installation-fleet-plan.integration.test.ts` captures the real statement with 3,000 ships in each of two fleets and asserts one indexed, fleet-scoped read.
- [x] AC6: `docs/compatibility.md` (release carrying aeolus-fleet#2137), `docs/blueprint.md` call table, `docs/design/approval-path/README.md` 4.4. Doc criterion, checked by reading; no test practical.
- [x] AC7: output `strictObject({ isDirectChild: boolean })`; REST, MCP and tRPC tests assert identical false objects, 401/UNAUTHORIZED without a crew token and 400/BAD_REQUEST for a malformed id.
- [x] AC8: no existing registry read or write changed; `is-direct-child.test.ts` and `owners.integration.test.ts` compare stored state before and after; whoami, lookup, set-owner and retire-ship tests pass.

End to end: none needed; API-only change, covered by the real tRPC, REST and MCP integration tests (end to end: QA for regression only).

**Blocking**
- None.

**Suggestions**
- `docs/guide/ship-contract.md:150`: the new paragraph restates the negative classes the blueprint row already states. Consider pointing to one source (follow-up; matches how the guide already describes `whoami`).
- `packages/core/src/adapters/trpc/ship.ts:86`: the two new schema imports sit out of alphabetical order in the import list (lint does not flag it; cosmetic).

**Looked at**
- correctness: use case, predicate, procedure and auth path (`authenticatedProcedure` resolves a ship caller only, fleet from the crew token); self, retired, pruned, cross-fleet, unknown and malformed ids; no writes, no transaction needed for a single read.
- reuse-placement: searched registry for an existing direct-child or owner-equality predicate (`held-ship.ts`, `set-owner.ts`, `ship.ts` setOwner, `network-settings.ts`); none answers this relation. Predicate in the ship model, use case in registry, schema in common, as the design's Reuse and Placement tables say; existing `ShipRepository.find` reused unchanged.
- tests: ran related unit tests at e9fee7ee3 (`is-direct-child`, `rest-api`, `mcp-endpoint`, `ship-protocol`, `whoami`, `lookup`, `set-owner`, `retire-ship`): 8 files, 249 passed, 0 failed. Ran Postgres integration (`installation-fleet-plan`, `owners`, `mcp`, `rest`, `api`): 5 files, 282 passed, 0 failed. Assertions compare exact objects and would fail if the predicate or the auth were reverted; red commit `a41768979` holds only the test.
- accessibility: not applicable (no UI).
- api: additive ship query, no removed or changed field; input validated at the boundary by the common schema; errors use the tRPC codes (401, 400); single bounded point read, indexed plan proven; ship contract guide, blueprint and compatibility updated.
- project-rules: one pass per AGENTS.md convention over the added lines: no em dashes (none); English and blueprint terms (none); domain has no framework imports (none); tRPC as single door, no REST/MCP logic (none); every query fleet-scoped (none, `find(caller.fleetId, ...)`); actor from the server, not the request (none); no `any` (none); red commit labelled `(red)` (none); every fact one source (suggestion above, docs only).

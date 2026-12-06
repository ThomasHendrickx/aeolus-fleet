## 🧐 Reviewer (round 1)

**Verdict:** approve
**Commit:** d310080646a7141dd26dbe2a0ffa9ee26dfc16af

Scope: QA's commits on the work branch, 0e3f14872900718da17446c984b6ff8d1aadd7f4...698228f23354600cf2f95812faed8833d4f3d12c (and the run records up to d310080646a7141dd26dbe2a0ffa9ee26dfc16af), with QA's result (qa-1.md, results/9-qa.json, results/10-qa.json).

**Acceptance criteria**
- [x] AC1 design approved before code: `inputs/6-implement.json` ownerNotes records the gate approval before implementation commit 0e3f148; no test applies (check).
- [x] AC2 answer from current core ownership records: `packages/core/src/domain/registry/is-direct-child.ts` reads `ShipRepository.find(caller.fleetId, shipId)`; `is-direct-child.integration.test.ts` "observes reassignment and retirement using the original crew token".
- [x] AC3 only the active direct child answers yes, uniform no otherwise: `is-direct-child.test.ts` "answers only for the immediate active child" (grandchild, unrelated, unknown, self) and "returns false for a removed ship and a viewer"; integration transport parity covers grandchild, unrelated, self, foreign and unknown ids.
- [x] AC4 one procedure through tRPC, REST and MCP: `packages/core/src/adapters/trpc/ship.ts`; integration "answers equally through tRPC, REST and MCP without extra scope"; `rest-api.test.ts` and `mcp-endpoint.test.ts` generated mapping entries.
- [x] AC5 in-memory cases and Postgres plan at scale: `is-direct-child.test.ts` 5 cases; integration "reads an indexed point query for hits and misses at fleet scale" at 3,000 ships with `assertIndexedPlan`.
- [x] AC6 docs: `docs/compatibility.md:18`, `docs/blueprint.md:789`, `docs/design/approval-path/README.md:203`, `docs/guide/ship-contract.md`; check, no test.
- [x] AC7 reassignment, retirement, self-root, cross-fleet: `is-direct-child.test.ts` "reads ownership changes, retirement and replacement afresh" and "excludes self-owned person roots and targets outside the caller fleet"; integration reassignment and retirement test.
- [x] AC8 caller from server context, strict input, writers unchanged: `packages/common/src/schemas/ship.ts` strict `{ shipId }`; integration "rejects invalid input and unauthenticated callers" (extra owner and fleetId fields refused with 400, bad token 401); no writer changed in the diff. End to end: QA ran ownership and retirement regression R1 to R3, passed.

**Blocking**
- None.

**Suggestions**
- `.aeolus/runs/run_aeolus-fleet_2137_feat_04/qa-1.md`: the **Progress** line says 160/160 unit tests while **Runs** lists the one unit file at 5/5; the step 10 note explains the accounting, but one count would read clearer. Not a test defect.

**Looked at**
- correctness: QA's commits touch only run records under `.aeolus/runs/run_aeolus-fleet_2137_feat_04/` (qa-1.md, results, inputs, activity); no product or test code changed, so nothing new can regress. Checked QA's claims against the tests they cite.
- reuse-placement: no new function, constant, type or test in QA's commits; not applicable beyond confirming that.
- tests: QA added and changed no scenario, as the approved design's test plan says ("New E2E scenarios: none (no browser behavior)"); the API outcomes sit in core unit and integration suites. No new end-to-end scenario from the Implementor (no e2e file in base...head). Ran at d310080646a7141dd26dbe2a0ffa9ee26dfc16af: `is-direct-child.test.ts` 5/5 passed, `is-direct-child.integration.test.ts` 4/4 passed. End-to-end specs not run (QA only).
- accessibility: not applicable, no UI change.
- api: not applicable to QA's commits (no interface change); the procedure's contract is covered by the integration and generated-mapping tests above.
- project-rules: AGENTS.md conventions against QA's added lines (run records only): no em dashes in qa-1.md, English, domain language; no code rules apply. None.

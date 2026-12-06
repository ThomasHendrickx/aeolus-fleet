## 🧪 QA (round 1)

**Verdict:** pass
**Commit:** 47f88478a4ddb422a9eafa76d0369c028d194144 (tested head; QA report and result follow)
**Automation:** run/run_aeolus-fleet_2137_feat_04 @ 47f88478a4ddb422a9eafa76d0369c028d194144 (existing suite; no changes)
**Run:** web, local Node 26, Postgres Testcontainers, Chromium.

**Progress**
- 22:17 Worktree setup, Node, Docker, Chromium checks → passed.
- 22:17 Read approved design and mapped tests → no new browser scenarios; API contract and current ownership covered by existing tests.
- 22:17 Direct child unit test file → 5/5 passed.
- 22:18 Postgres integration → 4/4 passed, including indexed point query.
- 22:18 Found owner approval in inputs/6-implement.json before implementation.
- 22:18 Production end-to-end build → passed; Next emitted two Edge Runtime warnings in instrumentation.
- 22:19 Browser regression → three selected ownership and retirement scenarios passed; 17 other scenarios deliberately not selected.
- 22:19 REST contract suite → 62/62 passed.
- 22:19 MCP contract suite → 93/93 passed.
- 22:22 Runner send-back (regressionTyped) → setup reran successfully; corrected typed regression accounting only. Unit and integration counts are 0/0 in the typed regression totals because they are acceptance verification, not selected browser regression cases. The 160/160 unit and 4/4 integration observations above remain valid. Browser regression remains 3/3.

**Acceptance criteria**
- [x] AC1: ownerNotes in inputs/6-implement.json records design approval, before implementation.
- [x] AC2: current ownership via API, including reread after reassignment and retirement; integration passed.
- [x] AC3: uniform results for direct and non-child relationships; unit and integration passed.
- [x] AC4: same tRPC, REST and MCP procedure; parity integration passed.
- [x] AC5: in-memory unit coverage and 3,000-ship Postgres indexed plan test passed.
- [x] AC6: docs/compatibility.md, docs/blueprint.md and docs/design/approval-path/README.md name the call.
- [x] AC7 (additional must): direct-child unit and integration coverage for reassignment, retirement, self-root and cross-fleet passed.
- [x] AC8 (additional check): generated transport contract tests passed; ownership writer browser regressions passed.

**Plan**
- AC1: check the design gate and implementation chronology.
- AC2–AC5: reuse approved automated coverage in is-direct-child.test.ts and is-direct-child.integration.test.ts. API only, with no new browser behavior or UI look.
- AC6: check the documentation.
- Regression: existing ownership and retirement browser scenarios, since the read must leave the writers unchanged.
- Pinned software-development, test-driven-development, behaviour-driven-development and aeolus-fleet-testing: use approved scenarios and run targeted existing coverage.

**Scenarios added or changed**
- None, as specified by the design. Existing direct-child tests are regression tests for this API change.

**Runs**
- is-direct-child.test.ts: passed (5/5).
- is-direct-child.integration.test.ts: passed (4/4).
- rest-api.test.ts: passed (62/62).
- mcp-endpoint.test.ts: passed (93/93).

**Related regression**
- R1: offers a person ship commissioned after Change owner opened (#1922): passed.
- R2: commissions a ship owned by the person ship picked, preselected at the next commission (#1777): passed.
- R3: retires it after the typed confirm: gone from the default overview, shown under Show retired: passed.

**Existing scenarios affected**
- None.

**Evidence**
- None.

**Design check**
- Not applicable: no browser design or mockups.

**Open questions**
- None.

```yaml
decision: pass
defects: []
failed: []
screenshots: []
```

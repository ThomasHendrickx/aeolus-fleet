## QA (round 1)

**Verdict:** pass
**Automation:** existing tests on run/run_aeolus-fleet_2137_feat_03; no test changes needed
**Run:** web, local test worktree

**Progress**
- 16:32 Worktree setup started; setup and tests pending.
- 16:33 npm ci passed; Node 26 and Docker checks passed; required Playwright Chromium executable absent (ENOENT). Setup stopped.

**Acceptance criteria**
- [x] AC1: owner approval in inputs/6-implement.json; gate precedes code in git history.
- [x] AC2: is-direct-child.test.ts and owners.integration.test.ts pass, including committed changes and no writes.
- [x] AC3: is-direct-child.test.ts passed all seven cases, including identical negative answers.
- [x] AC4: tRPC, REST and MCP direct ownership integration cases passed.
- [x] AC5: in-memory tests and the indexed point read at fleet scale passed.
- [x] AC6: compatibility.md, blueprint.md and approval-path/README.md name the call.
- [x] AC7: domain and transport negative disclosure and authentication checks passed.
- [x] AC8: ownership and identity regression cases passed.

**Plan:** AC1 gate history; AC2/AC3 domain and real ownership tests; AC4 real transport integrations; AC5 scaled plan and in-memory cases; AC6 documentation. No new browser journey per approved design; rerun relevant existing registry/transport and browser coverage.

**Scenarios added or changed:** none; approved API-only design specifies no new browser journey. Existing direct-child tests already cover the criteria.

**Runs:** is-direct-child.test.ts: 7/7 passed (direct ownership, negative equivalence, reassignment, retirement, pruned remnant).
- 17:57 owners.integration.test.ts: 19/19 passed, including the read without writes and existing ownership lifecycle.
- 17:58 installation-fleet-plan.integration.test.ts: direct ownership indexed point read at fleet scale passed; three unrelated plan cases excluded by targeted filter.
- 17:58 api.integration.test.ts: tRPC direct-child case passed; 192 other cases filtered.
- 17:59 rest.integration.test.ts: REST direct-child case passed; 42 other cases filtered.
- 17:59 mcp.integration.test.ts: direct-child fact without disclosing reasons for negative answers passed; 22 other cases filtered.
- 18:00 production browser build passed including TypeScript; two existing Edge Runtime warnings in console instrumentation.
- 18:03 commission-a-ship.e2e.test.ts: all 20 cases passed, including owner selection and change, commissioning, release and retirement.

**Related regression:** passed
- 18:05 lookup.integration.test.ts: 9/9 selected cases passed; opt-in scale measurement skipped (AEOLUS_LOOKUP_SCALE not set).
- retire-ship-inheritance.test.ts: Test Files  1 passed (1);       Tests  12 passed (12)
- retire-ship.test.ts: Test Files  1 passed (1);       Tests  31 passed (31)
- set-owner.test.ts: Test Files  1 passed (1);       Tests  22 passed (22)
- lookup.test.ts: Test Files  1 passed (1);       Tests  11 passed (11)
- whoami.test.ts: Test Files  1 passed (1);       Tests  8 passed (8)

**Existing scenarios affected:** none

**Evidence:** none

**Design check:** not applicable

**Open questions:** none; the earlier browser blocker was resolved by the owner.

- Rerun: 17:56 worktree install, Node 26, Docker and Chromium access checks all passed. No images required.

**Totals:** unit 91 passed; integration 32 passed, 260 excluded or opt-in skipped; e2e 20 passed. No failures or flaky cases.

```yaml
decision: pass
screenshots: []
```

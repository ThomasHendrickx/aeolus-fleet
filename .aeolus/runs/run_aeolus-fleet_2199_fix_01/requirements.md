## 🔍 Analyst

**Problem statement**

Contributors encounter an intermittent failure of the direct-child integration suite even on unrelated documentation changes. The original [failed CI run](https://github.com/ThomasHendrickx/aeolus-fleet/actions/runs/48020907984) reports Prisma P2010, PostgreSQL SQLSTATE 40P01 (deadlock detected), at line 64, which is the subsequent database-wide `ANALYZE`, not the bulk INSERT as initially suspected in the ticket. All four scenarios were skipped because their shared setup failed. A [later run](https://github.com/ThomasHendrickx/aeolus-fleet/actions/runs/48034368361) passed.

**Acceptance criteria**
- [ ] AC1: Find the cause of the setup failure and make the test reliably pass (for example 20 consecutive fresh runs), or fix the setup so that the identified race cannot occur. _(ticket, reworded for testability)_
- [ ] AC2: All four existing direct-child scenarios still execute and pass, including the 3,000-ship indexed point-query proof for hits and misses (four SELECTs, index on ships, no sequential scan), with no skipped scenarios or test retries. _(added, must)_

**Out of scope**
- Changes to production direct-child behaviour, auth, API contracts, storage schema, indexes, or global database/test timeouts.
- Disabling maintenance or index builds in production, suppressing PostgreSQL errors, or retrying the flaky test to hide failure.
- Other scale fixtures that are not implicated by this particular failure.

**Relevant code**
- `packages/core/test/is-direct-child.integration.test.ts`: creates isolated migrated database, commissions a parent/child/grandchild and unrelated ship, opens a listening production app and registers the parent, then inserts foreign and 3,000 scale ships before a database-wide ANALYZE. App construction starts maintenance; listen schedules metadata fill and concurrent index builds. This places fixture statistics work in the same database as live background activity. Exact lock participants were not recorded in the CI output, so the particular lock cycle is not proven; concurrent app work is the plausible cause and an avoidable race.
- `packages/core/src/app.ts`, `packages/core/src/repeating-pass.ts`: background work starts when constructing/listening to the app, including index build passes and metadata fill. No production change is needed to avoid this overlap; create the app only after seeding and ANALYZE.
- `packages/core/src/testing/database.ts`: each suite gets its own migrated database copied from the shared container template, not a shared ships table.
- `packages/core/test/support/assert-indexed-plan.ts`: existing indexed plan helper; preserve it and its assertions.
- `packages/core/test/lookup.integration.test.ts`, `packages/core/test/sender-status-plan.integration.test.ts`: existing scale seeding and ANALYZE patterns; no helper is needed for this ordering-only fix.

**Reach**
- None: no shared production or test helper is changed. The file itself exercises the authenticated tRPC ship.isDirectChild, REST POST local-path/isDirectChild, MCP isDirectChild tool, and direct domain-to-Postgres indexed read. The existing four integration tests cover these paths, invalid/unauthenticated input, and live ownership reassignment and retirement; the domain unit tests in `packages/core/src/domain/registry/is-direct-child.test.ts` additionally cover the direct-child rule.

**How to reach it**
Run from the repository root with Node 26 and Docker available: `npm run test:integration -- packages/core/test/is-direct-child.integration.test.ts`. Each fresh invocation creates its own migrated test database and exercises the same setup. CI's integration job also runs the file in the full suite.

**Test data needed**
- Migrated Postgres test database, commissioned fleet with parent and child hierarchy, unrelated ship, foreign fleet and ship, 3,000 additional ships, authenticated parent lease: created by the suite. No external accounts or human-provided data.

**Designs**
- None.

**Changes**
- `packages/core/test/is-direct-child.integration.test.ts`: move existing app construction, listen, parent registration and crew-token parsing after foreign fleet/ship creation, bulk INSERT and ANALYZE. The parent secret remains in scope; the existing assertions and fixture scale remain unchanged. In particular, finish ANALYZE before even constructing the app, as maintenance starts during construction. Preserve the existing teardown and do not add delays or retries. This removes the identified app-versus-fixture concurrency rather than changing planner statistics or product behaviour. No new helper or constant.
 
**Test plan**
- AC1: retain the failing CI output as baseline evidence (40P01 at line 64); first run the unmodified targeted integration suite to establish baseline, then change only the setup ordering. Run the targeted integration test repeatedly in fresh invocations, aiming for 20 consecutive clean runs; capture pass counts and any failures. Run in the full integration CI context as well. If a deadlock persists, inspect PostgreSQL deadlock detail for lock participants before making further changes; a generic Prisma stack is not enough to identify the exact cycle.
- AC2: verify all four original named integration tests pass, retaining authentication/transport parity, live-state changes, and the exact indexed-read assertions. No changed or new product E2E scenarios; QA: integration/CI evidence, no UI checks.
- Looks: none.

**Decision:** analyzed

```yaml
decision: analyzed
size: small
```
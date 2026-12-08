## 🛠 Implementor

**Summary**

Moved existing fixture seeding and ANALYZE before app construction, listening and parent registration. This prevents the fixture's statistics collection from overlapping with app background maintenance and on-listen index work. No production behaviour, fixture size or assertions changed.

**Acceptance criteria**
- [x] AC1: CI run 48020907984 recorded SQLSTATE 40P01 during ANALYZE. The reordered setup removes the app-versus-fixture overlap; 20 consecutive fresh targeted runs passed 80/80 cases without skips or retries.
- [x] AC2: All four existing named scenarios passed in every run, including the 3,000-ship indexed point-read proof with four SELECTs and no sequential scan.

**How to verify**

Run `npm exec --yes --package=node@26 -- npm run test:integration -- packages/core/test/is-direct-child.integration.test.ts --reporter=verbose` with Docker available. The original fixture passed once locally, so the CI deadlock is the red baseline. After the fix, all 20 fresh runs passed. `npm exec --yes --package=node@26 -- npm run check:push` passed, including typecheck, lint, 324 database-contract tests and 7,599 unit tests (one existing skip). Full integration CI is for the runner.

**End-to-end scenarios affected**

None.

**Notes for reviewer**

No deviations from the analysis plan. Exact competing locks were not preserved in the failing CI log; the change removes the avoidable overlap without adding retries, changing statistics semantics or modifying production maintenance.

```yaml
decision: done
```

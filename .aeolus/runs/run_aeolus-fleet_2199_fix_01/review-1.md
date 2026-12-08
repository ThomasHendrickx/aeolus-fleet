## 🧐 Reviewer (round 1)

**Verdict:** approve
**Commit:** 107a49111d814c7f76d070ecd3502028823b3e41

**Acceptance criteria**
- [x] AC1: The cause is identified as SQLSTATE 40P01 raised by the fixture's database-wide `ANALYZE` (CI run 48020907984). `ANALYZE` takes SHARE UPDATE EXCLUSIVE on each table, which conflicts with itself and with the `CREATE INDEX CONCURRENTLY` passes `createApp` starts on listen (`packages/core/src/app.ts:184-233`, on `messages` and `events`). The maintenance pass also starts inside `createApp` (`app.ts:168`). The fix moves `createApp`, `listen` and registration after seeding and `ANALYZE` (`packages/core/test/is-direct-child.integration.test.ts:55-65`). `createUseCases` and `createMigratedDatabase` start no background work, so nothing runs alongside `ANALYZE` any more. Evidence: the suite's own `beforeAll`, 20 fresh runs reported by the Implementor, and my run below. CI: the integration job on the PR.
- [x] AC2: All four scenarios are unchanged (`is-direct-child.integration.test.ts:78,96,103,124`), with no skip and no retry. The 3,000-ship indexed point-read proof keeps 4 SELECTs, an Index plan on `ships` and no Seq Scan. The index builds that now run during the tests target `messages` and `events`, never `ships`, so the plan assertions do not depend on them.

**Blocking**
None.

**Suggestions**
- Nothing collected the lock participants of the original deadlock. If it ever happens again, take `pg_locks` and the server's deadlock detail before changing the code further. The test plan already says so.

**Looked at**
- correctness: Traced every piece of background work `createApp` starts (maintenance pass at construction, plus metadata fill and plain-payload and bootstrap index builds on listen) against the fixture's `INSERT` and `ANALYZE`. Checked that `createUseCases` and `createMigratedDatabase` start none. Checked that `parent.secret` is still in scope for the moved registration, and that teardown is unchanged.
- reuse-placement: No new function, constant, type or helper. The change only reorders existing statements and adds one comment.
- tests: `npm run test:integration -- packages/core/test/is-direct-child.integration.test.ts` at 107a49111: 4/4 passed, 0 skipped. eslint on the changed file is clean. The change touches no unit tests.
- accessibility: not applicable (no UI).
- api: not applicable (no interface changed; test only).
- project-rules: Went through the AGENTS.md conventions one at a time over the added lines. No em dashes, English only, domain terms used, no eslint-disable, no `any`, no production code touched. No breaks.

```yaml
verdict: approve
commit: 107a49111d814c7f76d070ecd3502028823b3e41
blocking: []
```

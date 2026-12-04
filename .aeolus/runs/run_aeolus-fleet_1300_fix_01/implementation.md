## Implementor

**Summary**

The fleet limits read now includes `retention.source` (`default` or `fleet`). It comes from the same settings already used to resolve the effective retention, with no additional data access and no changes to retention enforcement or the cutoff. The overview's existing visibility predicate also checks for an explicit fleet retention setting. The existing retention line, meters and account link are unchanged.

**Acceptance criteria**

- [x] AC1: `packages/console/lib/limits.test.ts` proves explicit unlimited retention shows the section and its kept-for-good line.
- [x] AC2: The same tests preserve the hidden section when the effective count limits and inherited retention are unset.
- [x] AC3: `packages/core/src/domain/shared/read-fleet-limits.test.ts` proves inheritance, one-day override and returning to the default; `packages/console/lib/limits.test.ts` covers the corresponding wording.
- [x] AC4: Existing console meter, quota and retention-line tests remain green. The component and its link eligibility are unchanged.
- [x] AC5: Core read, common schema, REST and tRPC tests cover the retention source alongside existing effective days and cutoff.

**How to verify**

Run the repository profile's unit command and the repository push gate. In the fleet overview, with both count limits unset and a 30-day installation default, set the fleet retention to explicit unlimited. The Limits section must show "Finished history is kept for good". Change the fleet setting to default, one day and back to default to verify the remaining cases. An unset installation default with no fleet override keeps the section hidden.

**End-to-end scenarios affected**

- No existing scenario's expected behavior changes. QA can extend `e2e/console-limits.e2e.test.ts` to cover the four retention settings and existing meter/link behavior. No end-to-end scenario was run by Implementor.

**Notes for reviewer**

- The existing resolver used by both the Prisma and in-memory ports now preserves the retention setting kind with the applied values; no additional query or query-plan change is required.
- Breaking: `fleet.limits` adds required `retention.source` to the public response schema, exposed through tRPC, REST and MCP.
- Red tests failed for the missing source and suppressed section, then all 157 targeted tests passed with the fix.
- Full repository push checks passed: 322 database expected-list integration tests, typecheck, lint, 7,572 unit tests (one skipped), and query plans. The separate limits integration suite passed all 16 tests.

```result
decision: done
```

## 🧐 Reviewer (round 1)

**Verdict:** approve
**Commit:** d10271a85d3b6e1dac975ab713f45027d6928296

**Acceptance criteria**
- [x] AC1: explicit unlimited with no caps shows Limits and "Finished history is kept for good": `packages/console/lib/limits.ts:44` (`hasLimits` now also true on `retention.isSetForFleet`), `packages/console/features/fleet/state/fleet-limits.tsx:22` renders the section and `retentionLine`; test `packages/console/lib/limits.test.ts` "are shown even without quotas when retention is explicitly set to unlimited"; the read side in `packages/core/src/domain/shared/read-fleet-limits.ts:54`, test `read-fleet-limits.test.ts` "distinguishes retention explicitly set for the fleet from the installation default". End to end: no QA scenario configured for this run (profile has no qaTests); judged from the traced code path, which is direct.
- [x] AC2: inherited unlimited with no caps hides the section: setting kind `default` gives `isSetForFleet: false` (`read-fleet-limits.ts:54`), `hasLimits` false; tests `limits.test.ts` "are shown when any limit applies, and not without one" and `read-fleet-limits.test.ts` first case (`isSetForFleet: false`).
- [x] AC3: inherited 30 days, explicit 1 day, back to 30 days: `read-fleet-limits.test.ts` new case walks 1 day, unlimited and restoring the defaults to 30 days; `retentionLine` copy for 30 and singular 1 day in `limits.test.ts` "the retention line".
- [x] AC4: caps unchanged: `hasLimits` keeps the ship and message branches; `shipLimitReached`, `messageLimitReached`, meters and `keptFrom` untouched; tests in `limits.test.ts` (cap visibility, reached notices) and `read-fleet-limits.test.ts` (keptFrom preserved across setting changes).
- [x] AC5: the read distinguishes explicit from inherited without changing effective values: `configuredLimits` (`packages/core/src/domain/registry/applied-limits.ts:22`) reuses `fleetLimitsOf`, so `applies` equals `appliedLimitsOf`; counts, `resetsAt`, `keptFrom` and the `fleet:read` scope unchanged; tests `read-fleet-limits.test.ts`, `packages/common/src/schemas/fleet.test.ts`, and the updated `limits.integration.test.ts` / `rest.integration.test.ts` (CI).

**Blocking**
- none

**Suggestions**
- `docs/architecture.md:64` still lists `fleet.limits` retention as "the retention in days with `keptFrom`": add `isSetForFleet` (set for the fleet rather than following the installation default) so the architecture doc matches the procedure description in `packages/core/src/adapters/trpc/fleet.ts:753`.
- `packages/console/features/fleet/state/fleet-limits.tsx:16`: the doc comment "With no limit and no retention at all ... nothing shows" now also needs "unless the fleet set kept for good for itself", to match `hasLimits`.
- `packages/core/test/limits.integration.test.ts:169-171`: the restore to `{ kind: 'default' }` runs only if the assertion before it passes; a failure leaves the shared fleet on explicit unlimited for later tests in the file. Consider restoring in a `finally` or `afterEach`.
- `packages/core/src/domain/shared/read-fleet-limits.ts:10`: the port's return type spells out a subset of registry's `FleetLimits` by hand; acceptable as the shared context must not import registry internals, just noting it.
- The analysis planned a new end-to-end transition scenario (`e2e/console-limits.e2e.test.ts`); none was added, correctly, as only QA writes them. If QA runs, that scenario is QA's.

**Looked at**
- correctness: every state `hasLimits`, `retentionLine` and the read touch: default vs fleet setting for null, 1 and 30 days, caps on and off, `keptFrom` kept; the tRPC mapper's spread (`...retention`) carries only days, isSetForFleet, keptFrom and the output schema strips the rest; no enforcement path (`appliedLimits` in commission, daily messages, schedules, pruning) changed.
- reuse-placement: `configuredLimits` reuses `fleetLimitsOf` and mirrors `appliedLimits`' FOLLOWING_DEFAULTS fallback; `get-fleet-limits.ts` does the same read inside a use case with FLEET_NOT_FOUND, so no duplicate helper; `RetentionSetting` taken from `@aeolus-fleet/common` (installation schema) rather than registry internals; `lib/limits.ts` is the console's shared non-UI `lib/` (aeolus-fleet-console skill), so no old-layout move applies.
- tests: each changed behaviour has a test that fails on revert (console predicate, core read `isSetForFleet`, schema). Ran `vitest run --project '*:unit'` on common `schemas/fleet.test.ts`, console `lib/limits.test.ts`, core `read-fleet-limits.test.ts`, `prune-history.test.ts`, `rest-api.test.ts`: 5 files, 251/251 passed, at d10271a85. `npm run typecheck` and `npm run lint` pass. Integration tests need containers: CI.
- accessibility: the change only alters when the existing labelled `section` shows; no new element, role or label. Nothing new to check.
- api: `fleet.limits` (tRPC, REST `fleet/limits`) gains a required `isSetForFleet` output field: additive for consumers (console hook, stories, trierarch and usage plugins read `days`), allowed before 1.0.0 (0013); procedure description updated; scope `fleet:read` unchanged; no new query. Architecture doc line under Suggestions.
- project-rules: added lines checked per convention: em dashes none; `any` none; domain language (retention, fleet, setting) no new terms; ports and adapters: domain imports no framework, adapters import `configuredLimits` as they imported `appliedLimits`; contexts: shared imports from common only; boolean naming `is…` as `isNew`, `isClaimed`.

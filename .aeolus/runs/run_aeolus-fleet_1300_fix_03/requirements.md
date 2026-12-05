## 🔍 Analyst

**Problem statement**

Fleet managers who explicitly opt out of finite history retention cannot see confirmation on the overview when no ship or daily-message quota applies. The section's visibility checks effective limits alone; both explicit unlimited and an unconfigured installation become null, so the existing unlimited copy is never reached.

**Acceptance criteria**
- [ ] AC1: With installation retention 30 days, no ship or daily-message limits and a fleet retention override of unlimited, Fleet overview displays Limits and exactly “Finished history is kept for good”. _(ticket)_
- [ ] AC2: With no limits and retention following an unlimited installation default, the overview has no Limits section. _(added, must)_
- [ ] AC3: With no ship or message caps, inherited 30-day retention and explicit 1-day retention display their respective 30 days and 1 day lines; restoring the finite default shows 30 days again. _(added, must)_
- [ ] AC4: When a ship or daily-message cap is configured, meters, No limit labels, account-link visibility and reached-limit notices remain unchanged; retained-history start notices still reflect keptFrom. _(added, must)_
- [ ] AC5: The fleet limits read distinguishes explicit unlimited retention from inherited unset retention without changing effective days, keptFrom, quota counts, reset time or access scope. _(added, check)_

**Out of scope**
- Retention pruning, data recovery, quota enforcement, schedule limits, changing configuration UI, or new account links; the issue concerns the read/display of the setting, not its application.
- New designs or changes to history-start copy; that read remains intact.

**Relevant code**
- `docs/decisions/0066-retention.md`, `docs/design/retention/retention.md` R1/R10: existing settings and history-start semantics.
- `packages/core/src/domain/registry/limits.ts`, `applied-limits.ts`: existing RetentionSetting discriminant and effective resolution; fleetLimitsOf already preserves setting and applies for installation reads.
- `packages/core/src/domain/shared/read-fleet-limits.ts`, `packages/core/src/adapters/prisma/installation.ts`, `packages/core/test/support/in-memory.ts`: read port, production and test implementations currently discard source.
- `packages/core/src/adapters/trpc/fleet.ts`, `packages/common/src/schemas/fleet.ts`: public read output serializes effective days and keptFrom; preserve existing fields and scope with a narrow explicit-setting distinction.
- `packages/console/lib/limits.ts`, `packages/console/features/fleet/state/fleet-limits.tsx`: hasLimits hides section; existing retentionLine already gives required copy. Existing LimitMeter and overview layout remain in scope for regression. Follow repository placement rule for touched old-layout code.
- `packages/console/features/fleet/state/fleet-limits.stories.tsx`: typed query fixture must follow output contract.

**Reach**
- `FleetLimitsOutput / fleet.limits`: the tRPC query and REST fleet/limits adapter, console query hook, typed story fixtures and documented usage-plugin consumer of effective days (docs/design/usage/usage.md). Preserve existing fields (including nullable days), access and effective values. Tests: common/src/schemas/fleet.test.ts; core/src/domain/shared/read-fleet-limits.test.ts; core/test/limits.integration.test.ts, rest.integration.test.ts, read-reach.integration.test.ts, console-account.integration.test.ts.
- `useFleetLimits` and `lib/limits.ts`: overview FleetLimits and message-limit notice, Commission ship form, Compose message form, ship detail timeline/messages and Health kept-history notice. Tests: packages/console/lib/limits.test.ts; e2e/console-limits.e2e.test.ts (overview, commission and compose); e2e/ship-page.e2e.test.ts (history-start display). Preserve existing query refresh interval and notice selectors. History keptFrom is independent of unlimited retention.
- `appliedLimits` is shared by commission enforcement, daily message enforcement, schedule limits and pruning; do not alter their effective results, and prefer a narrow read-model addition over changing the enforcement rule. Regression suites include core/src/domain/shared/prune-history.test.ts and core/test/limits.integration.test.ts.

**How to reach it**
As installation administrator set the default retention with installation.settings.set, supplying all required setting fields including schedule defaults; set fleet retention via installation.fleets.setLimits. Sign in to the console and open Fleet overview. Compare the Limits section after the limits query resolves for each configuration. Fleet read is also observable via fleet.limits or REST fleet/limits with fleet:read.

**Test data needed**
- Signed-in operator and initialized fleet with no quota limits, installation default retention unset/30 days and fleet retention following default/1 day/unlimited, created via existing e2e fixture and installation client.
- Fleet with ship/daily-message caps and previously pruned history marker, created using existing core/e2e fixtures; no external user or data needed.

**Designs**
- None new; retain current Limits section and existing unlimited copy. Keep the accessible labelled section and existing meter/link layout.

**Decision:** analyzed

```yaml
decision: analyzed
size: standard
```
## 🔍 Analyst

**Problem statement**
Fleet managers cannot tell that finished history is explicitly kept for good on an otherwise unlimited fleet. The read model removes the distinction between explicit fleet retention and inherited unset retention, and the overview hides both. Configuration succeeds; this is a read/presentation omission, not a pruning defect.

**Acceptance criteria**
- [ ] AC1: With ship and daily-message quotas unset, explicitly setting fleet retention to unlimited while installation default is 30 days shows Limits and the exact line Finished history is kept for good; both existing meters say No limit. _(ticket)_
- [ ] AC2: With quotas unset and retention following an unset installation default, Limits remains absent. _(added, must)_
- [ ] AC3: With quotas unset, inherited 30-day retention and a fleet override of 1 day show their corresponding text; setting retention back to default restores 30 days. _(added, must)_
- [ ] AC4: Existing quota meters, reached-limit notices, access-dependent account link and kept-history cutoff remain unchanged. _(added, must)_

**Out of scope**
- Retention enforcement, pruning, persistence migration, event emission, quota enforcement and schedule overview redesign. Existing effective null and keptFrom semantics remain intact.

**Relevant code**
- `packages/core/src/domain/registry/limits.ts` and `applied-limits.ts`: existing RetentionSetting distinguishes default vs fleet; reuse the resolver and settings rather than infer provenance from effective days.
- `packages/core/src/adapters/prisma/installation.ts` and `packages/core/test/support/in-memory.ts`: both implement FleetLimitReads.applied using appliedLimits, which returns effective values only. Preserve provenance on the fleet-manager read path using existing settings, not a new privileged call. No new persistence column needed.
- `packages/core/src/domain/shared/read-fleet-limits.ts`: read port and use case currently return only effective days and keptFrom.
- `packages/core/src/adapters/trpc/fleet.ts` and `packages/common/src/schemas/fleet.ts`: fleet:read fleet.limits wire contract must carry enough retention provenance; keep existing effective fields. Installation management API already has the configured setting but is installation-only.
- `packages/console/lib/limits.ts`: faulty hasLimits visibility predicate; retain retentionLine and distinguish explicit unlimited from inherited null. Undefined remains hidden. Respect feature-local placement rules when touching legacy layout.
- `packages/console/features/fleet/state/fleet-limits.tsx`: conditional section, semantic heading, No limit meters, retention copy, account link. Keep existing navigation and presentation.
- `e2e/console-limits.e2e.test.ts`: extend existing real browser/API harness with configuration transitions on an isolated fleet, restoring settings before quota scenarios.

**Reach**
- FleetLimitReads → createReadFleetLimits → core wiring → tRPC fleet.limits (REST and MCP mappings) and common schema consumed by clients; update exact response/fixture expectations. Tests: `packages/core/src/domain/shared/read-fleet-limits.test.ts`, `packages/core/test/limits.integration.test.ts`, `packages/core/test/rest.integration.test.ts`, `packages/common/src/schemas/fleet.test.ts`, plus tRPC ship-protocol, REST rest-api and MCP mcp-endpoint tests for the protocol.
- useFleetLimits → FleetLimits and overview message-limit notice (overview-page), Commission (commission-ship.tsx), Compose (compose-message.tsx), Health (health-container.tsx), ship timeline and message threads (ships/[shipId]/ship-page.tsx). Preserve effective values and keptFrom; no consumer should recompute retention. Tests: `e2e/console-limits.e2e.test.ts`, `e2e/ship-page.e2e.test.ts`, `packages/console/components/molecules/history-kept-from.stories.tsx`, `packages/console/lib/limits.test.ts` and `packages/console/features/fleet/state/fleet-limits.stories.tsx`.
- hasLimits and retentionLine each have one production consumer, FleetLimits, on Fleet overview. Other helpers in limits.ts reach Commission, Compose, Overview and history cutoff notices; keep them unchanged. Test files above.
- appliedLimits also serves commission, daily message and schedule quota and pruning. Retain existing enforcement semantics and shape. Related domain tests: commission-ship.test.ts, daily-message-limit.test.ts, schedule-message.test.ts, prune-history.test.ts; integration: limits.integration.test.ts and history-pruning.integration.test.ts.

**How to reach it**
Use installation.settings.set (including required schedule-default fields) to set all quotas unset and retention initially unset, then 30. Use installation.fleets.setLimits to set fleet/1, fleet/null, then default. Sign in as fleet manager and open Fleet overview; read fleet.limits and wait for the query response after reload or normal refetch. Verify section visibility and exact retention text and No limit meters.

**Test data needed**
- Fresh isolated fleet, signed-in manager with fleet:read and no quota or initial pruning - created by existing E2E fixtures.
- Installation with configurable defaults (unset, 30) and fleet overrides - created by installation fixture.
- Viewer access and account-link context - existing Storybook fixtures.

**Designs**
- No new visual design; reuse current Limits card and copy. Product authority: docs/decisions/0066-retention.md and docs/blueprint.md, Installation retention paragraph. Existing no-limits hiding is confirmed in console-limits E2E. Keep accessible region, links and meters.

**Decision:** analyzed

```yaml
decision: analyzed
size: standard
```
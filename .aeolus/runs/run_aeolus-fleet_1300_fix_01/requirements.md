## 🔍 Analyst

**Problem statement**

Fleet users with no ship or daily-message limit cannot see that their fleet has explicitly opted out of retention. The overview hides Limits because it cannot distinguish this configuration from an entirely unconfigured installation, although the retention change succeeds.

**Acceptance criteria**
- [ ] AC1: With both count limits unset, a fleet explicitly set to unlimited retention shows Limits and the exact line “Finished history is kept for good”. _(ticket)_
- [ ] AC2: A fleet following an unset installation retention default with both count limits unset continues to hide Limits. _(added, must)_
- [ ] AC3: With both count limits unset, inherited 30-day retention and a fleet override of 1 day show the corresponding 30 days and 1 day lines; reverting to inherited retention restores the default. _(added, must)_
- [ ] AC4: When a ship or daily-message limit applies, the meters, counts, captions and existing View limits eligibility remain unchanged; unlimited retention still reads kept for good. _(added, must)_
- [ ] AC5: The fleet read distinguishes explicit unlimited retention from inherited unset retention without changing effective days, keptFrom or limit enforcement. _(added, check)_

**Out of scope**
- Retention pruning, storage, limit enforcement, installation settings writes and release-gate policy. The ticket reports a display omission, not a loss of history.
- Redesigning meters, notices, or account links.

**Relevant code**
- `packages/console/features/fleet/state/fleet-limits.tsx`: returns null before rendering the existing retention line; already has accessible Limits heading and account link eligibility.
- `packages/console/lib/limits.ts`: hasLimits tests only effective numeric values; retentionLine already formats null as the required text. Reuse it.
- `packages/core/src/domain/shared/read-fleet-limits.ts`: read port and use case drop configuration provenance by exposing applied retention only.
- `packages/core/src/domain/registry/limits.ts`: existing retention setting distinguishes default from fleet override, and resolves effective retention; reuse rather than introduce a second resolution rule.
- `packages/core/src/adapters/prisma/installation.ts`: implements the fleet limit reads; `packages/core/test/support/in-memory.ts` provides the in-memory equivalent.
- `packages/core/src/adapters/trpc/fleet.ts` and `packages/common/src/schemas/fleet.ts`: serialize and validate the public fleet.limits response. An explicit override and inherited unset currently produce the same retention.days value.
- `docs/decisions/0066-retention.md` and `docs/design/retention/retention.md` R1 establish the existing configuration semantics. The ticket and existing no-limits test settle the distinct presentation states.

**Reach**
- FleetLimits and hasLimits: overview only, via `packages/console/app/(console)/overview-page.tsx`; coverage in `packages/console/lib/limits.test.ts`, `packages/console/features/fleet/state/fleet-limits.stories.tsx`, `e2e/console-limits.e2e.test.ts`.
- fleet.limits / useFleetLimits: Overview limits and daily-message notice, Commission ship limit, Compose daily-message refusal, ship page timeline and threads, Health retention cutoff, and fleet API consumers through tRPC, REST and MCP. Preserve all effective values and keptFrom. Tests: `packages/core/src/domain/shared/read-fleet-limits.test.ts`, `packages/common/src/schemas/fleet.test.ts`, `packages/core/test/api.integration.test.ts`, `packages/core/test/rest.integration.test.ts`, `packages/core/src/adapters/rest/rest-api.test.ts`, `packages/core/src/adapters/mcp/mcp-endpoint.test.ts`, `e2e/console-limits.e2e.test.ts`. Retention cutoff coverage also belongs to existing ship and Health scenarios. External usage plugin reads the effective days according to usage design L10; its semantics must remain unchanged.
- Registry settings read and write: existing `get-fleet-limits.test.ts`, `set-fleet-limits.test.ts`, `installation.test.ts` schema tests confirm the distinct configured modes; no write change needed.

**How to reach it**
As installation administrator set both count limits unset and installation retention 30 days, then set fleet retention to explicit fleet/null through installation.fleets.setLimits. Sign into the affected fleet console and open Fleet overview; observe after the fleet.limits read. Compare inherited unset, inherited 30 days and fleet 1 day using the same entry point. Use the existing console-limits scenario harness and wait for the query response rather than a fixed delay.

**Test data needed**
- Fresh fleet with signed-in argo, no ship or daily-message limits: created by existing e2e harness.
- Installation default and fleet retention settings, including explicit unlimited and inherited unset: created via existing installation tRPC test helper. Set schedule-default fields as required by the existing settings contract. Isolate/reset defaults and overrides so later meter scenarios are unaffected.

**Designs**
- Existing overview Limits layout and retention copy, as implemented and documented by decision 0066/retention R1. No new visual design is requested.

**Decision:** analyzed

```result
decision: analyzed
size: standard
```
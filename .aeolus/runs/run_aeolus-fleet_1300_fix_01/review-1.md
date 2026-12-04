## 🧐 Reviewer (round 1)

**Verdict:** request-changes
**Commit:** dc34c8e03c0ac9fbb3a40cad965c343d6082a045 (code at c5e613c95c1110436ba712017d3441f47214be90)

**Acceptance criteria**
- [x] AC1: explicit unlimited retention shows Limits with "Finished history is kept for good": `packages/console/lib/limits.ts:232` (`retention.source === 'fleet'`), and `FleetLimits` renders `retentionLine` once `hasLimits` holds; test `packages/console/lib/limits.test.ts` "shows explicitly unlimited retention even with both count limits unset"; the source comes through from `packages/core/test/limits.integration.test.ts` (fleet/null reads source fleet). end to end: QA
- [x] AC2: inherited unset retention with no count limits stays hidden: `limits.ts:232`; test `limits.test.ts` "are shown when any limit applies, and not without one" (source default, days null gives false); `read-fleet-limits.test.ts` first case reads source default, days null. end to end: QA
- [x] AC3: inherited 30 days, fleet 1 day, back to default: `packages/core/src/domain/registry/applied-limits.ts:18`, `packages/core/src/domain/shared/read-fleet-limits.ts:50`; tests `read-fleet-limits.test.ts` "distinguishes a one-day fleet override from inherited retention", `limits.test.ts` retention line 30 days and 1 day. end to end: QA
- [x] AC4: meters, captions and View limits eligibility unchanged: `fleet-limits.tsx` untouched; any non-null count limit or days still makes `hasLimits` true; the existing `limits.test.ts` meter, caption and retention-line tests pass. end to end: QA
- [x] AC5: the read distinguishes explicit unlimited from inherited unset, days and keptFrom unchanged: `applied-limits.ts:18` adds `retentionSource` beside the unchanged `appliedLimitsOf`; enforcement callers (`commission-ship.ts:293`, `daily-message-limit.ts:26`, `schedule-limits.ts:29`, `prune-history.ts:57`) read only their own fields; tests `read-fleet-limits.test.ts` (keptFrom kept with fleet/null), `limits.integration.test.ts`, `rest.integration.test.ts`, `common/src/schemas/fleet.test.ts`. Checked by code.

**Blocking**
- **B1** `docs/blueprint.md:630`: the blueprint, the source of truth for behaviour, still says "With no limit and no retention at all, none show", and a fleet set to no retention (kept for good) is now shown. `docs/architecture.md:64` describes the `fleet.limits` answer as the retention in days with `keptFrom`, without the new required `source`. Repo text must serve the current commit (AGENTS.md, Working; one source of truth per fact). Fix in scope: say in `docs/blueprint.md:630` that the section shows while any limit applies or the fleet has its own retention, kept for good included, and hides only when no limit applies and the retention follows an unset default; add `source` (default or fleet: where the retention is set) to `docs/architecture.md:64`; bring the `FleetLimits` doc comment in `packages/console/features/fleet/state/fleet-limits.tsx` ("With no limit and no retention at all ... nothing shows") in line too.

**Suggestions**
- `packages/console/features/fleet/state/fleet-limits.stories.tsx`: a story for a fleet set to kept for good with no count limits would cover the rendered section at component level, not only the predicate.
- `packages/core/src/domain/shared/read-fleet-limits.ts:10`: the `'default' | 'fleet'` union is written again beside `RetentionSetting['kind']` and the common schema's enum; acceptable since the shared port must not reach into registry's internals, noted only.
- For QA: `e2e/console-limits.e2e.test.ts` should gain the four retention settings (inherited unset, inherited 30, fleet 1, fleet kept for good), as `implementation.md` says.

**Looked at**
- correctness: `hasLimits`, `FleetLimits`, `appliedLimits` and every caller (commission, daily message, schedule limits, prune pass, Prisma and in-memory `applied`), the tRPC mapping spreading `retention` (days, source, keptFrom only), console readers of `retention.keptFrom` (ship page, Health). Nothing beyond B1.
- reuse-placement: the source comes from the existing `RetentionSetting.kind` in the existing resolver, `retentionLine` reused, no new query; placement fine.
- tests: ran `npx vitest run --project '*:unit'` on limits.test.ts, read-fleet-limits.test.ts, common fleet.test.ts, rest-api.test.ts, mcp-endpoint.test.ts and domain/registry at dc34c8e03: 113 files, 1769 passed, 0 failed. The new tests fail on revert (source missing, predicate false). Integration tests (Testcontainers) read, not rerun; the implementor reports the limits integration suite 16 passed and check:push green.
- api: `fleet.limits` gains a required `retention.source`, shared by tRPC, REST and MCP through `fleetLimitsOutputSchema`; tRPC description updated; additive for consumers, breaking allowed before 1.0.0 (0013); the usage plugin reads days only (usage L10). The docs gap is B1.

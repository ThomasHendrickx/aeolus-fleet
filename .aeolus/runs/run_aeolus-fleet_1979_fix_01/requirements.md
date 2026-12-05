## 🔍 Analyst (replan, step 7)

**Problem statement**

An account's missing Take the tour entry on staging was originally reported without evidence of an eligible installation guide. That entry already follows the approved audience rule. A related reproducible behaviour gap remains: if the first guide step is already open on Settings, activating Take the tour again does not restore primary keyboard focus even after round 1's focus fix. Step 6 Lead explicitly requires resolving this remaining B1, not reopening eligibility.

**Acceptance criteria**
- [x] AC1: For an account signed in as itself, with an installation guide whose audience is accounts or everyone, Settings > Help shows Take the tour on desktop and phone, including after the guide was skipped or finished. _(ticket, clarified by decision 0024; prior review evidence)_
- [ ] AC2: Activating Take the tour opens the first guide step on its configured page, with count 1 of N and keyboard focus on Next (or Finish for a single-step guide). This includes explicit repeat activation while the first step is already open on Settings without an anchor; the count stays 1 of N and focus returns to Next or Finish. _(added, must; clarification of original AC2, step 6 Lead B1)_
- [x] AC3: When no installation guide exists or its audience excludes the current sign-in, Take the tour remains absent; other Help rows retain their existing desktop and phone behaviour. _(added, must; prior review evidence)_

**Out of scope**
- Changes to eligibility, persistence, server progress schema, guide content, ordinary navigation or Skip/Finish semantics, and additional analytics. Staging configuration has not been inspected: separately identify the eligible-guide prerequisite for #1974's walk.
- E2E file edits for this run (QA off, Lead step 6). The composed interaction is still observable and must be tested; this is not a manual-only case.

**Relevant code**
- `packages/console/lib/guide.ts`: useConsoleGuide is called independently by Settings and ConsoleGuide. Explicit onTakeTour currently invokes moveTo with the identical open step 0; the query cache holds persisted progress and the route push is skipped when the path is unchanged. Do not encode an interaction event as progress.
- `packages/console/features/settings/hooks/use-settings-items.ts`, `features/settings/state/settings-items.tsx`, `features/settings/ui/organisms/help-settings.tsx` (all under packages/console): forwards the callback and provides the actual action row. Keep existing conditional rendering and callback wiring.
- `packages/console/app/(console)/signed-in-layout.tsx`: common mounted ancestor for the layout's ConsoleGuide and Settings route children. Existing context patterns (e.g. ConsoleFrameContext, OwnSignInContext) can guide placement. Prefer an existing appropriate shared client state; otherwise a scoped guide-specific React provider.
- `packages/console/features/guide/state/console-guide.tsx`: consumes useConsoleGuide, renders TourStep and observes anchors, side and analytics. Carry distinct restart intent through this boundary.
- `packages/console/features/guide/ui/molecules/tour-step.tsx`: existing primary button ref, popover initialFocus and effect on index/anchor; extend existing focus path for explicit restart with unchanged index and anchor. Preserve preventScroll and anchored/centred handling.
- `packages/core/src/domain/identity/read-guide.ts`, `account-notices-guide.test.ts` in the same directory: established eligibility and progress read behaviour; no change needed.

**Reach**
- `useConsoleGuide`: useSettingsItems → SettingsItems/HelpSettings on /settings; ConsoleGuide → SignedInLayout across every signed-in route. Regression: `packages/console/lib/guide.test.ts`, `packages/console/features/settings/ui/organisms/help-settings.stories.tsx`, `settings-page.stories.tsx` in same directory; `e2e/console-guide.e2e.test.ts`, `e2e/console-guide-phone.e2e.test.ts`, `e2e/console-guide-scroll.e2e.test.ts` (existing E2E, not modified).
- `TourStep`: ConsoleGuide in the shared signed-in layout and its direct stories `packages/console/features/guide/ui/molecules/tour-step.stories.tsx`. Initial centred, single-step and anchored focus and normal Back/Next/Skip/Finish remain covered; same-page repeat activation needs composed interaction coverage.
- A shared guide restart state reaches only the two hook consumers; place it within signed-in layout, not shared UI or global persisted progress. Existing layout's neighbouring notices, compose and commands must retain their behaviour. No changes to their APIs or shared PopoverContent.

**How to reach it**

Sign into Console with an eligible guide whose first page is /settings and no anchor. While the first step remains open, focus the actual Settings > Help > Take the tour row and activate it. Expect focus on Next (Finish for one step), unchanged first-step count and no extra navigation. Repeat; then check other steps and restart after completion or Skip.

**Test data needed**
- Eligible account/everyone guide with step 0 on /settings and no anchor, multi-step and one-step variants: created via existing mocked query/story fixtures at closest composed boundary. Account sign-in and guide progress can be represented by the existing fixture patterns.
- Fresh centred and anchored guides and excluded/no guide: existing story/domain fixtures. Staging credentials/configuration are not available or needed; do not claim the staging prerequisite was checked.

**Designs**
- `docs/design/app-navigation/README.md`, Take the tour interaction table: first step opens on its page, focus on Next; conditional Help row on eligible guide.
- `docs/decisions/0024-guide.md`: eligible guide and restart to first step; no exclusion for already-open guide.
- Step 6 Lead result `results/6-lead.json` is the latest decision; AC1 and AC3 unchanged.

**Implementation plan (standard size, replan direction)**

1. Red first: composed console story/test renders the actual Settings row and independently mounted ConsoleGuide consumers under one shared state boundary; configure open step 0 on Settings, wait for initial focus, activate actual Take the tour row, verify 1 of N and restored focus on Next or Finish. Assert repeated activation and single-step primary action. A TourStep-only prop test cannot demonstrate propagation.
2. Share a narrowly scoped client-side restart revision between the two hook callers; increment only on explicit Take the tour activation. Keep server mutation and conditional navigation as they are; no duplicate mutation, timer, DOM lookup from Settings, query invalidation trigger or persisted field. Search existing React context/state patterns before introducing a new provider, and apply repo placement conventions.
3. Forward the revision through ConsoleGuide to TourStep's existing focus mechanism, so it runs for unchanged index/anchor. Preserve initial and normal step-change focus and preventScroll. Verify ordinary query refresh does not steal focus.
4. Green targeted composed test and existing TourStep, HelpSettings, guide and account-guide tests; run repository stage gates. Keep existing E2E files unchanged (QA off); no browser account or staging pass is claimed.
- Looks: none; focus is an interaction/accessibility assertion, not a visual design change.

**Decision:** analyzed

```yaml
decision: analyzed
size: standard
```
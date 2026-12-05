## 🔍 Analyst

**Problem statement**

An account signed in to the console during the 0.44.0 staging walk could not restart its tour from Settings > Help as described in #1974. The approved design only offers this entry when a guide is set for the current sign-in; the ticket does not establish whether an accounts/everyone guide was configured on staging.

**Acceptance criteria**
- [ ] AC1: For an account signed in as itself, with an installation guide whose audience is accounts or everyone, Settings > Help shows Take the tour on desktop and phone, including after the guide was skipped or finished. _(ticket, clarified by decision 0024)_
- [ ] AC2: Activating Take the tour opens the first guide step on its configured page, with count 1 of N and keyboard focus on Next (or Finish for a single-step guide). _(added, must)_
- [ ] AC3: When no installation guide exists or its audience excludes the current sign-in, Take the tour remains absent; other Help rows retain their existing desktop and phone behaviour. _(added, must)_

**Out of scope**
- Showing a tour for an installation without a guide or for an excluded audience; deliberately prohibited by decision 0024.
- New guide content, new audience rules, changes to account permissions, the shared app header or the guide's ordinary Back/Next/Skip/Finish behaviour.

**Relevant code**
- `packages/console/features/settings/ui/organisms/help-settings.tsx`: optional onTakeTour renders the existing accessible button after Help.
- `packages/console/features/settings/state/settings-items.tsx` and `hooks/use-settings-items.ts` within the same feature: forward the callback from the existing useConsoleGuide.
- `packages/console/lib/guide.ts`: existing query and callback; absent when returned steps are empty; restart sets progress to open at step 0 and navigates to the first step's path.
- `packages/core/src/domain/identity/read-guide.ts`, `notice.ts` and `packages/core/src/adapters/trpc/console.ts`: the existing eligibility check returns null for no guide or an audience mismatch; accounts signed in as themselves match accounts/everyone, not operators. No change to filtering is justified by the ticket.
- `packages/console/features/guide/state/console-guide.tsx`: observes the same query to render the step across the signed-in layout.
- No missing row implementation was found on the supplied head. A missing/inapplicable guide or an unsuccessful guide query explains the symptom directly; a local account end-to-end reproduction is needed to distinguish a product regression from staging configuration or a missing walk prerequisite. Do not add an always-visible inert row to satisfy the walk.

**Reach**
- `useConsoleGuide`: SettingsItems ← useSettingsItems on /settings; ConsoleGuide ← SignedInLayout across signed-in pages. Regression: `packages/console/lib/guide.test.ts`, `e2e/console-guide.e2e.test.ts`, `e2e/console-guide-phone.e2e.test.ts`, `e2e/console-guide-scroll.e2e.test.ts`, `packages/console/features/guide/ui/molecules/tour-step.stories.tsx`.
- `HelpSettings`: SettingsItems on /settings; relevant stories `packages/console/features/settings/ui/organisms/help-settings.stories.tsx` and `settings-page.stories.tsx` in the same directory.
- Eligibility (not a proposed change) is shared with notices via isForSessionOf and consoleSignInOf. Existing account domain and API coverage: `packages/core/src/domain/identity/account-notices-guide.test.ts`, `read-guide.test.ts`, `record-guide-progress.test.ts` in the same directory, and `packages/core/test/console-account.integration.test.ts`.

**How to reach it**
Sign into Console as an account, with a suitable installation guide. Skip or Finish the guide, open Settings in the desktop sidebar or phone tab bar, then Help > Take the tour.

**Test data needed**
- Account sign-in, fleet and browser session: created using the fake account app and account fixture in `e2e/console-account-sign-in.e2e.test.ts`.
- Multi-step guide for accounts (then everyone) with a first step on Fleet overview and another page; no guide and mismatched audience variant: created in the isolated test installation via existing guide.set fixture pattern or existing use cases. No staging credentials or test data required.
- Account progress after Skip/Finish: created via UI interactions; verify after a reload or fresh account sign-in where appropriate.

**Designs**
- `docs/design/app-navigation/README.md`, account item mapping and interaction table: Help contains Take the tour where a guide is set for the session; first step on its page, focus on Next.
- `docs/decisions/0024-guide.md`: guide eligibility and restart rules.
- #1974, Walk step 3: lists Take the tour but its start state doesn't specify a matching installation guide. The walk needs that prerequisite to be valid.

**Decision:** analyzed

```yaml
decision: analyzed
size: standard
```
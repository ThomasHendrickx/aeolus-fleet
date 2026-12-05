## 🧐 Reviewer (round 2)

**Verdict:** request-changes
**Commit:** 9212b6b9c7473b8e13c5baf6f6f4d4c7243f2555

**Acceptance criteria**
- [x] AC1: For an account signed in as itself, with an installation guide whose audience is accounts or everyone, Settings > Help shows Take the tour on desktop and phone, including after the guide was skipped or finished. read-guide.ts:15-23 and account-notices-guide.test.ts:67-88 prove account/everyone eligibility and readability after skip/finish; guide.ts:184,216-218 and HelpSettings callback (help-settings.tsx:56-60), Desktop and Phone stories. End to end: none (QA off).
- [ ] AC2: Activating Take the tour opens the first guide step on its configured page, with count 1 of N and keyboard focus on Next (or Finish for a single-step guide). guide.ts:183-218 opens step 0 and routes; TourStep count and the Centred, SingleStep, PointingAtItsAnchor stories prove initial focus when newly mounted. But tour-step.tsx:88-98,122 does not refocus an already open step 0 on the same page when Take the tour is activated again. B1 remains. End to end: none (QA off).
- [x] AC3: When no installation guide exists or its audience excludes the current sign-in, Take the tour remains absent; other Help rows retain their existing desktop and phone behaviour. read-guide.ts:18-23, read-guide.test.ts and account-notices-guide.test.ts:100-104 cover no guide/excluded audience; HelpSettings conditional row, Desktop/Phone/WithoutTour stories and guideViewOf tests. End to end: none (QA off).

**Blocking**
- **B1** `packages/console/features/guide/ui/molecules/tour-step.tsx:96`: AC2 still fails when the guide is already open at step 0 on Settings, which is a valid configured first page with no anchor. HelpSettings leaves Take the tour available (help-settings.tsx:56-60; guide.ts:216-218), and the nonmodal/centred step allows using the row. On activation moveTo repeats the same open progress and does not navigate. The new focus effect at tour-step.tsx:96-98 depends only on index and anchor, so neither it nor the open-only popover initialFocus reruns; focus stays on the activating row rather than Next/Finish. The action contract at docs/design/app-navigation/README.md:182 and decision 0024-guide.md:6 does not limit activation to skipped/finished tours. Preserve the existing initial-open focus and propagate explicit restart intent to the existing focus mechanism even when the index and anchor are unchanged. Add an interaction regression that activates Take the tour when the first step is already showing and asserts primary focus. This completes the original B1, within the accepted design.

**Suggestions**
- Retain the prior staging walk prerequisite suggestion separately; the installation configuration was not inspected.

**Looked at**
- correctness: traced guide state/read, audience, Settings action, progress and navigation, and first-step reactivation with unchanged index/anchor. Newly mounted centred and anchored steps are fixed; B1 remains for the same-step activation.
- reuse-placement: searched existing popover and focus usages; reuses shared PopoverContent, Button refs and existing guide flow. No new wrong-layer business logic.
- tests: at input commit 9212b6b9c7473b8e13c5baf6f6f4d4c7243f2555 (local HEAD 6724479f6ed6a86a7546548ab266b8664616aa89 adds only runner metadata), targeted unit, integration and Storybook projects ran 8 files, 77/77 tests passed. Typecheck and lint exited 0. The new stories assert count and actual initial primary focus, but none exercises reactivation at an unchanged first step. No E2E ran (QA off).
- accessibility: reviewed centring, anchor lifecycle, primary focus, Back/Next/Finish and the nonmodal popover. Focus on initial display now works; B1 covers missed explicit restart.
- api: no new contract; existing console guide query and progress mutation checked with account integration/domain tests.
- project-rules: independently reviewed new lines against AGENTS, web-frontend, console, TypeScript and testing skills; no blocking standards findings. Red/green story commits traced.
- CI use: no PR supplied; no CI waste assessed.

**Independent review axes**
- Acceptance: 1 blocking (B1), 2 criteria met.
- Standards: 0 blocking, no actionable suggestions.

```yaml
decision: changes
commit: 9212b6b9c7473b8e13c5baf6f6f4d4c7243f2555
blocking:
  - id: B1
    file: packages/console/features/guide/ui/molecules/tour-step.tsx
    finding: The same-step restart must refocus Next or Finish on explicit Take the tour activation.
```
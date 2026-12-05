## 🧐 Reviewer (round 1)

**Verdict:** request-changes
**Commit:** eeb7f55a9105664c7246fcba39c53244093acd66

**Acceptance criteria**
- [x] AC1: For an account signed in as itself, with an installation guide whose audience is accounts or everyone, Settings > Help shows Take the tour on desktop and phone, including after the guide was skipped or finished. read-guide.ts:15-23 and account-notices-guide.test.ts:67-88 (accounts/everyone eligibility and skipped/finished progress); guide.ts:170-218, use-settings-items.ts and HelpSettings callback rendering across widths; Desktop/Phone stories and account integration test. End to end: none (QA off).
- [ ] AC2: Activating Take the tour opens the first guide step on its configured page, with count 1 of N and keyboard focus on Next (or Finish for a single-step guide). guide.ts:183-218 resets step 0 and routes; tour-step.tsx:30-32 renders count. But tour-step.tsx:55-61,77-95 never establishes focus on the primary control for a legitimate centred first step. Existing tests assert progress or visibility, not focus. B1. End to end: none (QA off).
- [x] AC3: When no installation guide exists or its audience excludes the current sign-in, Take the tour remains absent; other Help rows retain their existing desktop and phone behaviour. read-guide.ts:18-23, read-guide.test.ts and account-notices-guide.test.ts:100-104 cover absent and excluded guides; HelpSettings conditional row, Desktop/Phone/WithoutTour stories and guideViewOf test. End to end: none (QA off).

**Blocking**
- **B1** `packages/console/features/guide/ui/molecules/tour-step.tsx:77`: AC2 requires focus on Next (or Finish for a one-step guide), but the centred TourStep is just a div with role=dialog and no focus transfer; its Next/Finish buttons have no focus target. A valid first step without an anchor, or with an anchor hidden on phone, therefore opens without assigning focus, even after Take the tour navigates. Implement explicit focus on the primary Next/Finish action when the reopened first step renders, handling both centred and anchored presentations and navigation, with Storybook interaction assertions for multi-step and single-step first steps. This is in scope under the accepted interaction design. See also the buttons at lines 55-61 and the approved interaction table in `docs/design/app-navigation/README.md:182`. The new domain test covers persisted step 0 but cannot establish focus. This is an unmet explicit acceptance criterion in unchanged code, not a new issue outside the ticket.

**Suggestions**
- Clarify names of the domain tests at `packages/core/src/domain/identity/account-notices-guide.test.ts:83,91` so they describe persistence/reopening rather than implying Settings itself has been exercised.
- Correct the staging walk prerequisite separately: a guide for accounts/everyone is needed. The staging installation configuration itself was not inspected, so this is a plausible explanation, not an established root cause.

**Looked at**
- correctness: traced the account sign-in, audience filtering, progress read/write, shared guide hook, callback forwarding and conditional row; no product diff. Existing restart navigation/count logic holds, but B1 prevents AC2.
- reuse-placement: only account domain regression tests changed outside runner files; no new symbols, duplicate helpers or wrong-layer production logic.
- tests: reviewed the assertions and traced the existing unit, integration and stories. At the input head eeb7f55a9105664c7246fcba39c53244093acd66 (local HEAD 250c7673affc450470f1316921441567835134b4 adds runner metadata only), the four related unit files ran with 26/26 tests passing; console-account integration ran with 17/17 passing. Workspace typecheck and lint exited 0. The unit/integration runs report aggregate counts; no browser E2E ran (QA off). New account tests exercise the real in-memory domain ports; they cannot prove browser focus.
- accessibility: no UI diff; traced existing UI for AC2 because its explicit focus requirement remains unmet (B1). Centred step contains no focus management; anchored step does not specify Next/Finish as its initial target either.
- api: no changed public interface; existing console guide query and account integration coverage traced.
- project-rules: independent standards axis reviewed added lines against AGENTS and applicable skills, with no blocking standards findings. No production behaviour changed; no artificial red commit required for tests of existing behaviour.
- CI use: no pull request supplied for this stage; no observed CI waste assessed.

**Independent review axes**
- Acceptance: 1 blocking (B1), 2 criteria met.
- Standards: 0 blocking, 1 non-blocking suggestion (test names).

```yaml
decision: changes
commit: eeb7f55a9105664c7246fcba39c53244093acd66
blocking:
  - id: B1
    file: packages/console/features/guide/ui/molecules/tour-step.tsx
    finding: AC2 requires explicit focus on Next or Finish when the tour restarts.
```
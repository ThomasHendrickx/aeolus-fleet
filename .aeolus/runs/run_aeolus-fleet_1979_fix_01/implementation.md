## 🛠 Implementor

**Summary**
No product change. Reading the code from the console row down to the server found nothing that would hide Take the tour from an account when a guide is set for it. `HelpSettings` shows the row whenever `onTakeTour` is set. `useSettingsItems` passes it through from `useConsoleGuide`, which sets it whenever the guide query returns steps, whatever the progress. `console.guide` (signedInProcedure) calls `readGuide`, which returns the installation's guide to an account caller when the guide's audience is `accounts` or `everyone`. It returns null with no guide or an excluded audience (decision 0024). The likeliest cause of the staging symptom is the walk's start state: #1974 Walk step 3 sets up no installation guide for accounts or everyone. This change adds account regression coverage for the case the analysis said had none: a guide the account skipped or finished stays readable, so the row stays, and Take the tour reopens it at step 0.

**Acceptance criteria**
- [x] AC1: covered at the domain layer by `packages/core/src/domain/identity/account-notices-guide.test.ts` > "the guide an account reads": "is the guide for accounts..." (existing), and "stays readable once the account has skipped/finished it, so Settings still offers Take the tour (#1979)" (new). The console's row depends only on the query returning steps (`lib/guide.ts`, `help-settings.stories.tsx` Desktop and Phone). Not proven in a browser as an account: end-to-end tests are outside this stage, and QA is off.
- [x] AC2: "opens at the first step again when the account takes the tour after finishing it (#1979)" (new) shows the server reopens it at step 0. Navigation to the first step's page and focus on Next come from the shared `useConsoleGuide`/`ConsoleGuide` path, which the existing viewer e2e covers (`e2e/console-guide.e2e.test.ts`). No account browser run.
- [x] AC3: existing "is none for an account when the guide is the operators'" and `read-guide.test.ts`; `help-settings.stories.tsx` WithoutTour, Desktop, Phone.

**How to verify**
`npm exec --yes --package=node@26 -- node ./node_modules/vitest/vitest.mjs run --project core:unit packages/core/src/domain/identity/account-notices-guide.test.ts`. In the product: set an installation guide with audience `accounts` or `everyone` (installation `guide.set`). Sign in to the console as an account, skip or finish the guide, then open Settings > Help > Take the tour.

**End-to-end scenarios affected**
- none

**Notes for reviewer**
- No red commit: the new tests pass on the base code, because the code has no defect to fix. redFirst cannot be met without a behaviour change.
- The staging walk (#1974 step 3) needs a start state with an installation guide whose audience includes accounts. Without one, decision 0024 hides Take the tour on purpose. Fix the walk's prerequisite or staging's guide configuration, not the console.

## 🛠 Implementor (fix, round 1)

**Summary**
Review B1: Take the tour reopened the first step without focus on Next. A centred step moved no focus at all, and an anchored step got Base UI's default (the first focusable button, Skip). `TourStep` now holds a ref to its primary button (Next, or Finish on the last step). The anchored popover's `initialFocus` focuses it when it opens. An effect on the step's index and anchor focuses it for a centred step and for each later step, so focus also stays when Back removes itself at step 1 or Finish replaces Next. Focus uses `preventScroll` so it does not fight `useAnchorInView`.

**Acceptance criteria**
- [x] AC1: unchanged from round 0 (domain tests in `account-notices-guide.test.ts`, `help-settings.stories.tsx` Desktop and Phone).
- [x] AC2: `packages/console/features/guide/ui/molecules/tour-step.stories.tsx` > Centred (first step of 6, centred: count "1 of 6", focus on Next), SingleStep (one-step guide: "1 of 1", focus on Finish), PointingAtItsAnchor (first step anchored: focus on Next). All three failed on the base code (red commit 607d0bc97) and pass now. Navigation to the step's page stays the shared `useConsoleGuide` path; no browser run as an account (QA off).
- [x] AC3: unchanged code; existing tests as in round 0.

**How to verify**
`npx vitest run --project 'console:stories' packages/console/features/guide/ui/molecules/tour-step.stories.tsx`. In the product: Settings > Help > Take the tour; the first step opens with focus on Next (Finish for a one-step guide), with keyboard Enter moving on.

**End-to-end scenarios affected**
- none: `e2e/console-guide*.e2e.test.ts` click Next by test id and do not assert focus.

**Notes for reviewer**
- Checks: TourStep stories 7/7; all console stories 1433/1433; `npm run lint`, typecheck and database expected lists passed; `npm run test:unit` 7578 passed, 1 skipped; query plans ok; no conflict with origin/main. `npm run check:push` in one go exceeded the shell's 10 minute limit, so its steps ran one by one.
- Focus moves on every step the guide shows, not only the first: the design names the first, and without it focus is lost when Back or Next unmounts. Say if it should be the first step only.
- Review suggestion (domain test names) not acted on: non-blocking.

```yaml
decision: done
commit: bf510034f7ae832c902e381e936c9dfa546a8322
answers:
  - id: B1
    fixed: bf510034f7ae832c902e381e936c9dfa546a8322
```

## 🛠 Implementor (step 8, replan)

**Summary**
The signed-in console now holds a guide-specific, client-only restart revision in a React provider. Explicit Take the tour activation advances it separately from persisted progress. The independently mounted Settings and ConsoleGuide hooks share this revision; ConsoleGuide forwards it to TourStep and its existing primary-focus effect. This restores focus on Next or Finish when the first unanchored step is already open on Settings, preserving count, navigation, eligibility, recording and preventScroll.

**Acceptance criteria**
- [x] AC1: Account guide eligibility and skipped/finished readability passed in account-notices-guide.test.ts; HelpSettings Desktop and Phone passed. Row logic stays unchanged.
- [x] AC2: settings-tour.stories.tsx Repeat Restores Next Focus (including two repeat activations and a refresh with no focus steal) and Repeat Restores Finish Focus exercised the real Settings row through SettingsItems and independently consumed ConsoleGuide in SignedInLayout. Both failed on the old code because focus remained on Take the tour, then passed. Existing centred, one-step and anchored TourStep stories passed.
- [x] AC3: read-guide.test.ts, account-notices-guide.test.ts, guide.test.ts and HelpSettings Without Tour, Desktop and Phone passed; eligibility and neighbouring rows are unchanged.

**How to verify**
Run the targeted Storybook tests with npm exec --yes --package=node@26 -- node ./node_modules/vitest/vitest.mjs run --project console:stories packages/console/features/settings/state/settings-tour.stories.tsx packages/console/features/settings/ui/organisms/help-settings.stories.tsx packages/console/features/guide/ui/molecules/tour-step.stories.tsx --reporter verbose. With an eligible account guide open at its unanchored first step on Settings, activate Settings > Help > Take the tour twice. The step remains 1 of N and the primary action receives focus both times. For one step, that action is Finish.

**End-to-end scenarios affected**
- none; QA off and no E2E files changed.

**Notes for reviewer**
- Red test commit preceded the focused green commit. Targeted stories: 12/12. Targeted unit tests: 20/20. Repository check:push passed: no conflicts, database expected lists 323/323, typecheck, lint, unit tests 7578 passed and 1 skipped, query plans.
- No account session or staging walk was performed; staging still needs an installation guide whose audience includes accounts before its walk can expect Take the tour.

```yaml
decision: done
commit: 27c06b4d0bbb2ade0d4dc4c0d0ddf696e38816e3
answers:
  - id: B1
    fixed: 27c06b4d0bbb2ade0d4dc4c0d0ddf696e38816e3
```

## 🛠 Implementor (step 9, result correction)

**Summary**
The step 8 implementation and verification remain unchanged. The only send-back was the result's answers field, because B1 is not a finding of the last review in the runner's current stage context. This result omits that field.

**Acceptance criteria**
- [x] AC1, AC2 and AC3: the evidence and green checks from step 8 remain applicable. No product files changed.

**How to verify**
See step 8 above. Worktree setup succeeded for this retry.

**End-to-end scenarios affected**
- none.

**Notes for reviewer**
- Metadata-only correction. The already pushed work commit and the previously observed checks are unchanged.

```yaml
decision: done
commit: 27c06b4d0bbb2ade0d4dc4c0d0ddf696e38816e3
```

## Implementor (step 13, finish repair)

**Summary**

The CI Guardrails job failed its Walk section check because the draft PR body contained only the workflow placeholder. PR #2177 now has Summary, Evidence, Walk and Merge danger sections. Walk names the eligible account guide prerequisite and the repeated activation and single-step focus checks. No product code or guardrail was changed.

**Acceptance criteria**
- AC1, AC2 and AC3: unchanged from the approved step 10 review. The PR Walk records the account eligibility, restart focus and absent-row checks without claiming a staging walk was performed.

**How to verify**

Run the Walk section check with the current PR body and the PR's base and head; the repaired body passed locally. Follow the PR Walk on staging for the manual interaction checks.

The stage unit command passed: 536 test files, 7590 passed, 1 skipped.

**End-to-end scenarios affected**
- none.

**Notes for reviewer**

The repair is PR metadata only; the previously reviewed product diff is unchanged.

```yaml
decision: done
```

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

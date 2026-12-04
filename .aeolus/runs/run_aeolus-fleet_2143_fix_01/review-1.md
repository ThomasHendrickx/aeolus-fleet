## 🧐 Reviewer (round 1)

**Verdict:** request-changes
**Commit:** ac4bd72e0b4061fda7992570aaec8737c8559990

**Acceptance criteria**
- [x] AC1: Each Extra permissions checkbox has an accessible name containing its permission name once; Read the fleet is found by the exact accessible name Read the fleet: `packages/console/components/molecules/permission-choices.tsx:26` replaces the duplicate `aria-label` with `aria-labelledby` pointing at the name span only (`:28`), which takes precedence over the wrapping `<label htmlFor>`; proven by `commission-dialog.stories.tsx` FleetAccess (`getByRole('checkbox', { name: 'Read the fleet' })`, a string name, so exact in Testing Library) and ExtraPermissions. end to end: none (QA off); the e2e helper also checks it.
- [x] AC2: Each checkbox exposes its scope and description (or applicable hint) separately as an accessible description, and the visible metadata is unchanged: `permission-choices.tsx:26` `aria-describedby` to the metadata span (`:29`), whose text and markup are unchanged; proven by FleetAccess (`toHaveAccessibleDescription` for fleet:read and fleet:manage) and `ship-permissions.stories.tsx` Editing (description of an editable choice and the hint of the locked one).
- [x] AC3: Same name and description in the live ship Permissions editor, locked choices included, with states, search, row click, keyboard activation and grant/revoke still working: the one shared `PermissionChoices` serves both consumers; `ship-permissions.stories.tsx` Editing asserts name, description and checked state of `Read the fleet` and of the locked `Read leads`, clicks the visible row text, searches `meetings:open` and toggles it with Space, then checks `1 permission added · 1 removed` and the locked choice's `data-disabled`; commission selection by ExtraPermissions (`1 selected`, submit). end to end: none (QA off).

**Blocking**
- **B1** `e2e/commission-a-ship.e2e.test.ts:92`: the changed `pickFleetScope` helper acts on the choice through its role (`choices.getByRole('checkbox')`, then `choice.click()`), while the project's end-to-end convention (behaviour-driven-development skill, mandatory through `AGENTS.md` → Skills: "act via `data-testid`, assert via role or text with a retrying assertion") says to act via test ids. The checkbox already carries `data-testid="permissions-choice"`. Fix: select it with `choices.getByTestId('permissions-choice')` for the click and the `aria-checked` poll, and keep role-based queries for the assertions only. Line 95's `expect(descriptionId).toBeTruthy()` is a one-shot assertion: fold it into the existing `expect.poll` so the check retries.

**Suggestions**
- `e2e/commission-a-ship.e2e.test.ts:93`: the AC1/AC2 check sits in the shared helper behind `if (scope === 'fleet:read')` and repeats the description the caller already passes at `:263`. It reads better as the scenario's own Then step at the call site, or driven by the `description` argument, with no scope-specific branch in the helper. Not blocking.
- No CI run exists for the fix commit `2ad26be3c` (the later run commits are `[skip ci]`), so the changed e2e helper has not run anywhere yet; with QA off, the PR's CI is its first run.

**Looked at**
- correctness: the markup change at `permission-choices.tsx:26-29`. IDs derive from `useId` plus the unique scope, so each name and description points at its own row and stays unique across two mounted choosers; `aria-labelledby` and `aria-describedby` reach Base UI's root through the `Checkbox` atom's spread props; label `htmlFor`, row click, checked, disabled, `onCheckedChange` and the search filter are unchanged. The scope search in the e2e helper still leaves exactly one choice for fleet:read, fleet:manage and crew:run (checked against `CORE_SCOPE_DESCRIPTIONS`), so the unqualified locator is not ambiguous.
- reuse-placement: no new function, constant, type, hook or component; the fix reuses the existing `id` and `permissionName`, as `requirements.md` → Changes planned. The shared chooser stays props-only in `components/molecules`, the `Checkbox` atom is untouched, and `fleet` and `ship` are new-layout features (not in `featuresInTheOldLayout`).
- tests: red commit `c16ad8c29` holds tests only and precedes `fix` `2ad26be3c`; the story assertions use exact names and accessible descriptions, so they fail if the duplicate `aria-label` or the joined label came back. Ran nothing: none of the changed files has a unit or integration test (the profile's stage layer is `*:unit`), the worktree has no installed dependencies, and the story and e2e layers are not stage layers. The implementor's report (58/58 related stories in Chromium, `check:push` green) is not verified by me, at commit `ac4bd72e0`. E2E not run (Ground rules).
- accessibility: the name is the visible permission name once; the description is the visible scope plus description or hint; the native label still makes the whole row a click target; Space toggles (story); locked choices stay disabled and carry their hint; no visual change.
- api: not applicable (no endpoint, message, schema or public module changed).
- project-rules: over the added lines, AGENTS.md house rules (no em dashes, English, domain language: none), Architecture (web layout: none), Quality (red before fix: kept), and the e2e convention of the behaviour-driven-development skill: `e2e/commission-a-ship.e2e.test.ts:92` (B1).

```yaml
decision: changes
blocking: [B1]
```

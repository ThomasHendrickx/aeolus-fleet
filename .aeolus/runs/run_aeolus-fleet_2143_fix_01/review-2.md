## 🧐 Reviewer (round 2)

**Verdict:** approve
**Commit:** f46b1d8f1a7e58f3e6de5e4e5d49334f4ebf20b5

**Acceptance criteria**
- [x] AC1: Each Extra permissions checkbox has an accessible name containing its permission name once; Read the fleet is found by the exact accessible name Read the fleet: `packages/console/components/molecules/permission-choices.tsx:26` uses `aria-labelledby` pointing only at the name span (`:28`) instead of the duplicate `aria-label`. Proven by `commission-dialog.stories.tsx` FleetAccess and ExtraPermissions (exact `getByRole('checkbox', { name: 'Read the fleet' })`). Unchanged since round 1. end to end: none (QA off); the e2e helper also checks it (`e2e/commission-a-ship.e2e.test.ts:94`).
- [x] AC2: Each checkbox exposes its scope and description (or hint) separately as an accessible description, and the visible metadata is unchanged: `permission-choices.tsx:26` `aria-describedby` points at the unchanged metadata span (`:29`). Proven by FleetAccess (`toHaveAccessibleDescription` for fleet:read and fleet:manage) and `ship-permissions.stories.tsx` Editing (an editable choice's description and the locked choice's hint). The e2e helper now checks the association with a retrying `expect.poll` (`e2e/commission-a-ship.e2e.test.ts:95-99`). end to end: none (QA off).
- [x] AC3: The live ship Permissions editor gets the same name and description, locked choices included, and states, search, row click, keyboard activation and grant/revoke/commission selection still work: one shared `PermissionChoices` serves both consumers. `ship-permissions.stories.tsx` Editing covers name, description, checked, locked disabled, row click, search, Space and the added/removed count. ExtraPermissions covers commission selection. end to end: none (QA off).

**Blocking**
- None. **B1** (round 1, `e2e/commission-a-ship.e2e.test.ts:92`) is fixed in `18f3efa1d`. The helper now acts through `choices.getByTestId('permissions-choice')` for the click and the `aria-checked` poll. That test id sits on Base UI's `Checkbox.Root` (the `role="checkbox"` element that carries `aria-checked` and `aria-describedby`) through the atom's prop spread (`packages/ui/src/atoms/checkbox.tsx`). The one-shot `expect(descriptionId).toBeTruthy()` is folded into the `expect.poll`, which now asserts a non-empty `aria-describedby` equal to the metadata span's id. Role and text are used only for assertions.

**Suggestions**
- `e2e/commission-a-ship.e2e.test.ts:93`: the round-1 suggestion still stands and does not block. The AC1/AC2 check sits in the shared helper behind `if (scope === 'fleet:read')` and repeats the description text. It would read better as the scenario's own Then step at the call site.
- The changed e2e helper has not run anywhere yet: the run's later commits are `[skip ci]` and QA is off. With QA off, the PR's CI is its first run.

**Looked at**
- correctness: the round-2 diff `ac4bd72e0..18f3efa1d` (one file, `e2e/commission-a-ship.e2e.test.ts:92-99`). After the scope search, the `permissions-choice` locator resolves to one row, as the role locator did, and it targets the same element (the checkbox root). The poll compares the two ids inside one callback, so it retries until both are present and equal, and a missing `aria-describedby` cannot pass (`Boolean(descriptionId)`). The click and the `aria-checked` poll are unchanged apart from the locator. No production code changed since round 1.
- reuse-placement: no new function, constant, type, hook or component; the fix reuses the existing `permissions-choice` test id.
- tests: B1's fix changes only an e2e helper. No unit or integration test covers the changed file, the worktree has no installed dependencies, and the story and e2e layers are not stage layers, so I ran nothing at `f46b1d8f1`. The implementor reports `check:push` green (7569/7570 unit with 1 skipped, 322 integration); I did not verify that. E2E not run (Ground rules).
- accessibility: no UI change since round 1; the round-1 findings stand (name once, description separate, row still a click target, locked choices disabled with their hint).
- api: not applicable (no endpoint, message, schema or public module changed).
- project-rules: checked the round-2 added lines once per rule. No em dashes: none. English and domain language: none. The e2e convention of the behaviour-driven-development and test-driven-development skills (act via `data-testid`, assert via role or text with a retrying assertion): none; `:92` and `:101-102` act via the test id and `:94-99` assert with retrying waits. Red before fix: not applicable (test-only fix).

```yaml
decision: approve
blocking: []
```

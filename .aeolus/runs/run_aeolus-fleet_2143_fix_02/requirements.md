## 🔍 Analyst

**Problem statement**
Screen reader users of the console's permission list (Commission a ship → Extra permissions, and a ship's Permissions panel) hear each permission's name twice before its scope and description, e.g. `Read the fleet Read the fleet fleet:read · Read ships, ...`. The shared `PermissionChoices` molecule gives the checkbox an `aria-label` with the name and also wraps it in a `<label htmlFor>` whose text repeats the name with the scope and description. That makes the list noisy to use and means tests or walks can't find a checkbox by its exact name.

**Acceptance criteria**
- [ ] AC1: In the Commission a ship dialog under Extra permissions, each permission checkbox's accessible name holds its permission name exactly once and nothing else, so `getByRole('checkbox', { name: 'Read the fleet', exact: true })` finds the `fleet:read` checkbox _(ticket, reworded for testability)_
- [ ] AC2: The scope code and description (or the hint, when a choice has one) are still exposed to assistive technology, as the checkbox's accessible description (`aria-describedby`) and not in its name _(added, must)_
- [ ] AC3: The ship page's Permissions panel, which uses the same molecule, shows the same naming: exact name, scope and description as description _(added, must)_
- [ ] AC4: Clicking anywhere on a choice's row (its name, scope or description text) still toggles the checkbox, and locked or disabled choices stay disabled _(added, must)_
- [ ] AC5: The e2e commission walk that picks an extra permission by its scope code (`pickFleetScope` in `e2e/commission-a-ship.e2e.test.ts`) still finds and checks the choice _(added, check)_

**Out of scope**
- The `Checkbox` atom in `packages/ui`: it takes whatever aria props it is given, so the fix lives in the molecule that composes it.
- Search, filtering and the permission names (`PERMISSION_NAMES`) are unchanged.
- Other checkbox lists in the console: the issue names only this molecule.

**Relevant code**
- `packages/console/components/molecules/permission-choices.tsx`: the `Checkbox` has `aria-label={permissionName(...)}` and sits inside `<label htmlFor>` whose content is the name span plus the scope and description span. That is where both name sources come from.
- `packages/ui/src/atoms/checkbox.tsx`: Base UI `Checkbox.Root` (`@base-ui/react` 1.8.0, per package-lock.json). It spreads props onto the rendered `role="checkbox"` element. The doubled name means the wrapping label names the checkbox, and the label's text includes the embedded checkbox's own `aria-label`. I could not confirm whether Base UI sets `aria-labelledby` to the label itself: the package source wasn't reachable from here and node_modules isn't installed. The story assertion in the test plan settles it in a real browser.
- `packages/console/features/fleet/ui/organisms/commission-dialog.tsx:303` and `packages/console/features/ship/ui/organisms/ship-permissions.tsx:40`: the two consumers.
- Existing pattern: `aria-describedby` with ids from `useId` is how the console attaches hints (`features/compose/molecules/selector-picker.tsx`, `features/trierarchs/ui/organisms/mcp-server-dialog.tsx`). Reuse it; add no new helper.

**Reach**
- `PermissionChoices` (`packages/console/components/molecules/permission-choices.tsx`): `CommissionDialog` ← fleet page's Commission a ship action; `ShipPermissions` ← ship page's Permissions panel (`ShipPagePermissions` state). Tests: `packages/console/features/fleet/ui/organisms/commission-dialog.stories.tsx`, `packages/console/features/ship/ui/organisms/ship-permissions.stories.tsx`, `packages/console/features/ship/state/ship-page-permissions.stories.tsx`, `e2e/commission-a-ship.e2e.test.ts`. They find checkboxes by name regex (`/Read the fleet/`) or by label plus scope. The regexes still match after the change; the e2e `getByLabel(scope)` does not if the name stops containing the scope (see Changes).

**How to reach it**
Console → a fleet → Commission a ship → Extra permissions. Also console → a ship → Permissions.

**Test data needed**
- A signed-in console user who can commission ships in a fleet: existing (the e2e commission walk's user and fleet)
- A ship whose permissions that user can edit: existing (the ship-permissions stories' fixtures; the e2e walk commissions one)

**Designs**
- none

**Changes** (size small only)
- `packages/console/components/molecules/permission-choices.tsx`: remove `aria-label` from the `Checkbox`. Give the name span an id and the scope/description span an id, both from the existing `useId` plus the scope. Set `aria-labelledby={nameId}` and `aria-describedby={detailId}` on the `Checkbox`. Keep the `<label htmlFor>` wrapper so the whole row stays a click target. The explicit `aria-labelledby` comes before label-derived naming in the accessible-name computation, so the name is the permission name alone.
- `e2e/commission-a-ship.e2e.test.ts` (`pickFleetScope`): the checkbox's name will no longer hold the scope, so `choices.getByLabel(scope)` stops matching. Find the choice by the row instead: `choices.locator('label', { hasText: scope }).getByRole('checkbox')`. Update the comment above it.

**Test plan** (size small only)
- AC1, AC2: in `commission-dialog.stories.tsx`, add a play step that searches `fleet:read` and asserts `getByRole('checkbox', { name: 'Read the fleet', exact: true })` exists and `toHaveAccessibleDescription(/fleet:read · /)`. It is red on the base branch, where the exact name finds nothing.
- AC3: the same exact-name and description assertion in `ship-permissions.stories.tsx` for one choice (`Open a meeting`), and for a locked choice that its hint is the description.
- AC4: existing stories already click by role and assert checked or disabled (`ship-permissions.stories.tsx` lines 31-36 and 89, `commission-dialog.stories.tsx` 61 and 273). Add one step that clicks the description text of a row and asserts the checkbox is checked.
- AC5: the existing e2e `commission-a-ship.e2e.test.ts` walk, with `pickFleetScope` changed as above. No new e2e scenario.
- Looks: none

**Decision:** analyzed

```result
decision: analyzed
size: small
```

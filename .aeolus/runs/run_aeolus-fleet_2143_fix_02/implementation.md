## 🛠 Implementor

**Summary**
`PermissionChoices` gave each checkbox an `aria-label` with the permission name, inside a `<label htmlFor>` whose text repeated the name with the scope and description, so the accessible name held the name twice. The checkbox now has no `aria-label`: `aria-labelledby` points at the name span and `aria-describedby` at the scope and description (or hint) span, both with ids from the existing `useId` plus the scope. The `<label htmlFor>` wrapper stays, so the whole row is still a click target. Commits: `65182862e` (red stories), `8c7a94a57` (fix).

**Acceptance criteria**
- [x] AC1: the checkbox is named by its permission name once: `commission-dialog.stories.tsx` > `PermissionNamedOnce` (`getByRole('checkbox', { name: 'Read the fleet' })`, a string name matches whole; red on base, green now).
- [x] AC2: scope and description (or hint) are the accessible description: `toHaveAccessibleDescription('fleet:read · …')` in the commission story, and the hint for a locked choice in `ship-permissions.stories.tsx` > `PermissionNamedOnce`.
- [x] AC3: the ship page's Permissions panel names its checkboxes the same way: `ship-permissions.stories.tsx` > `PermissionNamedOnce` (`Open a meeting`, `Read leads`).
- [x] AC4: clicking the description text of a row checks its checkbox (commission `PermissionNamedOnce`); the locked choice stays disabled (ship-permissions `PermissionNamedOnce`, plus the existing `Editing` story).
- [ ] AC5: `pickFleetScope` in `e2e/commission-a-ship.e2e.test.ts` still searches by scope code and now picks the choice by its exact permission name. End to end: QA or CI; this stage runs no end-to-end spec.

**How to verify**
- `npx vitest run --project console:stories packages/console/features/fleet/ui/organisms/commission-dialog.stories.tsx packages/console/features/ship/ui/organisms/ship-permissions.stories.tsx packages/console/features/ship/state/ship-page-permissions.stories.tsx` (60/60 passed).
- `npm run test:unit` (7569 passed, 1 skipped), `npm run typecheck`, `npm run lint`: all green.
- In the console: a fleet > Commission a ship > Extra permissions, or a ship > Permissions > Change permissions; a screen reader announces each permission's name once, then its scope and description.

**End-to-end scenarios affected**
- `commission-a-ship.e2e.test.ts` (`pickFleetScope`): the checkbox's name no longer holds the scope, so `getByLabel(scope)` would no longer find it. Updated: it picks by `getByRole('checkbox', { name, exact: true })`, and its three callers pass the permission name (`Read the fleet`, `Manage ships`, `Crew ships`). Not run here → `for QA`.

**Notes for reviewer**
- Deviation from the plan: the analysis proposed `choices.locator('label', { hasText: scope })` in the e2e helper, but the repo's `browser-tests/no-restricted-syntax` lint rule refuses CSS locators in browser tests. The helper takes the permission name instead.
- The red commit used `exact: true` in Testing Library's `getByRole`, which has no such option (typecheck failed). The fix commit removes it; a string name already matches the whole name, so the stories stay red on base and green now. Commits are not rewritten.
- The e2e call sites were edited with one `sed` substitution, not the Edit tool.
- `npm run check:push` was not run as a whole: its "database expected lists" step needs Testcontainers. Typecheck, lint and unit tests, which it also runs, passed one by one. No Prisma or query change.

```result
decision: done
```

## 🛠 Implementor (fix, review round 1)

**Summary**
B1: each id in a permission choice now puts its part before the scope (`<useId>-control-<scope>`, `-name-<scope>`, `-detail-<scope>`), for `htmlFor`, the checkbox `id`, `aria-labelledby` and `aria-describedby` alike. Scopes that extend one another (`crm:read`, `crm:read-name`, `crm:read-detail`) can no longer share an id, since the three prefixes differ before the scope starts. B2: `pickFleetScope` in the e2e walk now acts through the `permissions-choice` testid, narrowed with `.and()` to the checkbox named exactly by the permission name, and asserts `aria-checked` on that role-and-name checkbox separately. The scope search, description check and stored-scope assertions stay. Commits: `4ffb23d58` (red story), `9434c5b08` (B1 fix), `336dbfaaa` (B2).

**Acceptance criteria**
- [x] AC1: `commission-dialog.stories.tsx` > `PermissionNamedOnce` (exact name `Read the fleet`), and `ship-permissions.stories.tsx` > `OverlappingScopes` (exact names for `crm:read-name`, `crm:read-detail`, `crm:read`: red on `4ffb23d58`, "Unable to find ... checkbox and name Read the CRM", green at `9434c5b08`).
- [x] AC2: `toHaveAccessibleDescription` for each of the three overlapping scopes in `OverlappingScopes`, plus both `PermissionNamedOnce` stories.
- [x] AC3: the ship page Permissions panel: `ship-permissions.stories.tsx` > `PermissionNamedOnce` and `OverlappingScopes`.
- [x] AC4: `OverlappingScopes` clicks the description of the `crm:read-name` row and of the `crm:read` row, and each checks its own checkbox only; locked choices stay disabled (`PermissionNamedOnce`, `Editing`).
- [ ] AC5: `pickFleetScope` in `e2e/commission-a-ship.e2e.test.ts` searches by scope, acts through the `permissions-choice` testid and asserts by role and exact name. End to end: not run in this stage.

**How to verify**
- `npx vitest run --reporter=verbose --project console:stories packages/console/features/ship/ui/organisms/ship-permissions.stories.tsx packages/console/features/fleet/ui/organisms/commission-dialog.stories.tsx` (56/56, `Overlapping Scopes` and both `Permission Named Once` seen by name).
- `npm run check:push`: green (conflicts, database expected lists 322/322, typecheck, lint, unit 7569 passed 1 skipped, query plans).

**End-to-end scenarios affected**
- `commission-a-ship.e2e.test.ts` (`pickFleetScope`): the action now goes through the `permissions-choice` testid (B2). Not run here → `for QA`.

**Notes for reviewer**
- A first version of `OverlappingScopes` listed `crm:read` before its extensions and passed on the old ids: `getElementById` takes the first match in document order, which there was the row's own span. Listing the extensions first makes the collision visible, so the story keeps that order.

```result
decision: done
answers:
  - B1: fixed 9434c5b08
  - B2: fixed 336dbfaaa
```

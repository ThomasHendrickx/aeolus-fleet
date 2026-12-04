## 🔍 Analyst

**Problem statement**
People using assistive technology hear each permission name twice in the console's Commission a ship dialog. The shared permission chooser also makes exact accessible-name queries unreliable, and the same markup reaches the live ship permissions editor.

**Acceptance criteria**
- [ ] AC1: Each Extra permissions checkbox has an accessible name containing its permission name once; Read the fleet is found by the exact accessible name Read the fleet. _(ticket, reworded for testability)_
- [ ] AC2: Each checkbox exposes its scope and description (or applicable hint) separately as an accessible description, and the existing visible metadata remains unchanged. _(added, must)_
- [ ] AC3: The same corrected name and description apply in the live ship Permissions editor, including locked choices; checked/disabled states, search, row click, keyboard activation and grant/revoke/commission selection continue to work. _(added, must)_

**Out of scope**
- Permission catalogue contents, authorisation rules, scope grants persistence and API contracts are unchanged: this is an accessible markup fix.
- Other checkbox components and the global Checkbox atom are unchanged; the duplicated naming is introduced by this specific chooser.
- No visual redesign or change to existing copy.

**Relevant code**
- `packages/console/components/molecules/permission-choices.tsx`: shared chooser renders the same permissionName in the Checkbox aria-label and in the enclosing label. Metadata is also part of the enclosing label. The existing useId-derived per-scope id and permissionName helper are available for name and description associations.
- `packages/ui/src/atoms/checkbox.tsx`: delegates to Base UI's Checkbox root and forwards props; do not modify this shared atom.
- `packages/console/features/fleet/ui/organisms/commission-dialog.tsx`: supplies Extra permissions (excluding basic message scopes).
- `packages/console/features/ship/ui/organisms/ship-permissions.tsx`: supplies expanded chooser including locked choices, and calculates grant/revoke differences.
- Existing description ID patterns in commission-dialog.tsx and other console fields provide precedent for separate aria-describedby; no new naming helper is needed.

**Reach**
- `PermissionChoices` ← `CommissionDialog` ← commission state and fleet overview (including command-palette action and /?commission=new): `packages/console/features/fleet/ui/organisms/commission-dialog.stories.tsx`, `e2e/commission-a-ship.e2e.test.ts`, `e2e/command-palette.e2e.test.ts`.
- `PermissionChoices` ← `ShipPermissions` ← `ShipPagePermissions` ← ship detail route /ships/[shipId]: `packages/console/features/ship/ui/organisms/ship-permissions.stories.tsx`, `packages/console/features/ship/state/ship-page-permissions.stories.tsx`, `packages/console/features/ship/services/ship-permissions.test.ts` (unchanged permission derivation). These are the two direct consumers at the supplied run head.

**How to reach it**
Sign in to the console as an operator with permission to commission ships. Open Fleet overview → Commission ship → Extra permissions; search by fleet:read or Read the fleet. For the other consumer, open a ship detail page → Permissions → Change permissions. Inspect the checkbox's accessible name, description and state in the browser and use role-based queries.

**Test data needed**
- Operator session, initialized fleet and built-in permission catalogue: existing in commission E2E fixture.
- A ship with editable permissions and at least one locked permission: created with existing test fixture patterns; the ship editor stories already include held fleet:read, locked message scopes and a locked plugin scope.
- No credentials or external data needed.

**Designs**
- None. Preserve the existing visible permission row and search presentation.

**Changes**
- `packages/console/components/molecules/permission-choices.tsx`: give each checkbox one explicit accessible name, referencing only its visible name with the existing per-scope id extended by a name suffix. Reference the metadata span separately via aria-describedby with a distinct description suffix. Remove the redundant aria-label. Preserve the associated native label and row click target; verify in a real browser that the resulting computed name is exactly the visible name and not concatenated by the primitive. Keep checked/disabled, callbacks, search, visible text and styling intact. Use no new helper or dependency.

**Test plan**
- AC1–AC2: first add failing exact role-name and accessible-description assertions in the CommissionDialog browser story for fleet:read (also another permission); keep the existing click and scope/description visibility assertions. Strengthen its existing search story. Verify the linked metadata corresponds to that row, not another scope.
- AC3: strengthen ShipPermissions browser stories with exact role-name and accessible-description assertions for an editable choice and a locked choice with its hint/description; retain checked, disabled, search, selection and save/cancel behavior. Exercise clicking the visible row and keyboard Space on an enabled choice.
- Existing E2E: run `e2e/commission-a-ship.e2e.test.ts` scenarios that grant fleet:read, fleet:manage and crew:run. Its pickFleetScope helper relies on label text including the scope; if the exact accessible name makes that query invalid, keep scope-based search, select the unique role checkbox in the filtered choice list, and explicitly assert the exact friendly name for fleet:read and accessible description. Run the existing command palette commission scenario and ship permissions story tests.
- QA: in the running console, automate opening both consumers and the exact role-name/description and checked/disabled regressions above, using existing browser test fixtures. No new server unit or integration behavior is needed.
- Looks: none.

**Decision:** analyzed

```yaml
decision: analyzed
size: small
```
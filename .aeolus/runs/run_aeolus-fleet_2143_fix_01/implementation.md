## Implementor

**Summary**

The shared permission chooser explicitly names each checkbox from its visible permission name and describes it using the visible scope and description or hint. Its native label, visual markup, selection handlers and states are preserved.

**Acceptance criteria**

- [x] AC1: CommissionDialog's Fleet Access and Extra Permissions stories find the permission by its exact friendly name and exercise commission selection.
- [x] AC2: Fleet Access asserts separate descriptions for fleet:read and fleet:manage and preserves visible description text.
- [x] AC3: ShipPermissions' Editing story asserts the name, description and checked state of editable and locked choices, and exercises row click, search and Space activation. Save, Cancel, and ShipPagePermissions stories pass.

**How to verify**

Run the console Storybook tests for commission-dialog, ship-permissions and ship-page-permissions. Open Commission a ship, expand Extra permissions, and search for fleet:read. On a ship page, open Permissions and Change permissions. Inspect the checkbox names and descriptions and exercise selection.

**End-to-end scenarios affected**

- `e2e/commission-a-ship.e2e.test.ts`: the existing scope-search helper now selects the role checkbox in its filtered list and checks the fleet:read name and description. Existing grant scenarios are otherwise unchanged. E2E is not run by the implementor.

**Knowledge updates**

None.

**Notes for reviewer**

The Fleet Access and Editing browser stories failed before the fix because the exact name was not present. All 58 stories across the two UI consumers and the ship permissions state container passed after the fix. No catalogue, authorization, API or shared Checkbox atom changes.

```yaml
decision: done
```

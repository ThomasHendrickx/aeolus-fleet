## 🧐 Reviewer (round 2)

**Verdict:** approve
**Commit:** 1d533c10e5955043e954ce93f5094b8bb61c7cd3

**Acceptance criteria**
- [x] AC1: In Commission a ship > Extra permissions, each permission checkbox accessible name is its permission name once and nothing else (getByRole checkbox name Read the fleet exact finds it). commission-dialog.tsx:303 uses PermissionChoices; permission-choices.tsx:28,30 name-only aria-labelledby; commission-dialog.stories.tsx:69-76 PermissionNamedOnce asserts exact name.
- [x] AC2: The scope code and description (or hint) stay exposed as the checkbox accessible description, not in its name. permission-choices.tsx:28,31 references scope and hint/description separately; commission-dialog.stories.tsx:73 and ship-permissions.stories.tsx:45-49,69-71 check full descriptions.
- [x] AC3: The ship page Permissions panel, which shares PermissionChoices, names its checkboxes the same way. ship-permissions.tsx:40 uses the same molecule; ship-permissions.stories.tsx:43-49,64-71 checks ordinary, locked and overlapping scope names/descriptions.
- [x] AC4: Clicking anywhere on a choice row still toggles its checkbox; locked or disabled choices stay disabled. permission-choices.tsx:25-31 ties label to matching unique control ID and retains disabled guard; commission-dialog.stories.tsx:75-76 and ship-permissions.stories.tsx:73-78 assert independent row activation, and :35-36,47-49 disabled state.
- [x] AC5: The e2e commission walk that picks an extra permission by its scope code still finds and checks it. e2e/commission-a-ship.e2e.test.ts:84-94 searches scope and clicks through permissions-choice testid intersected with exact-name role; separate checked assertion and :257-265,273-280 stored-scope assertions remain. End to end: none (QA off); not run.

**Blocking**
- None. B1 closed: role prefixes precede the scope in each DOM ID, and the collision-sensitive OverlappingScopes story verifies independent naming, descriptions and row activation.
- B2 closed: the existing e2e action is through the testid with separate role-based checked assertion.

**Suggestions**
- None.

**Looked at**
- correctness: matching label/control/name/detail IDs, distinct role prefixes, scope filtering and unchanged pick/disabled behavior; prior B1 fixed.
- reuse-placement: same shared props-only molecule, same two feature consumers, no new production helper or layer.
- tests: traced PermissionNamedOnce, OverlappingScopes, existing Editing and the existing commission e2e. At 1d533c10e5955043e954ce93f5094b8bb61c7cd3, npm run test:unit and npm run test:stories (targeted three related files) each failed to start with exit 127 (vitest missing); npm run typecheck exited 127 (tsc missing), npm run lint exited 1 (eslint missing). Zero tests executed locally; zero configured worktree setup commands. The fix-stage result reports 56/56 targeted stories and green check:push including unit 7569 passed, 1 skipped, integration 322/322. Those results are not independently reproduced here. No e2e run.
- accessibility: name-only label reference, distinct description reference, label activation, disabled behavior, unchanged keyboard/focus semantics; collision-sensitive story covers the previous defect.
- api: not applicable; no interface or contract change.
- project-rules: reviewed added lines, frontend/shared component placement, TypeScript and testing conventions; B2 fixed by testid action and separate assertion. No new applicable violation or new scenario. No CI history verified; fix notes report green check:push.

**Independent axes**
- Acceptance criteria: 0 blocking findings; all five criteria evidenced by code and tests.
- Standards: 0 blocking findings; both previous blockers closed.

```result
decision: approve
commit: 1d533c10e5955043e954ce93f5094b8bb61c7cd3
blocking: []
```

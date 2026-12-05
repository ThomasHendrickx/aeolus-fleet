## 🧐 Reviewer (round 1)

**Verdict:** request-changes
**Commit:** ac8ffb57c2515df4cfc08d4dfa9f034a7ce60fff

**Acceptance criteria**
- [ ] AC1: In Commission a ship > Extra permissions, each permission checkbox accessible name is its permission name once and nothing else (getByRole checkbox name Read the fleet exact finds it). - PermissionChoices:27-30; commission-dialog.stories.tsx:65-77 covers fleet:read, but B1 breaks valid overlapping plugin scope IDs.
- [ ] AC2: The scope code and description (or hint) stay exposed as the checkbox accessible description, not in its name. - PermissionChoices:27-30 and both PermissionNamedOnce stories cover ordinary scopes; B1 makes describedby references ambiguous.
- [ ] AC3: The ship page Permissions panel, which shares PermissionChoices, names its checkboxes the same way. - ship-permissions.tsx:40 shares PermissionChoices; ship-permissions.stories.tsx:39-50 covers Open a meeting and Read leads, but B1 affects this consumer as well.
- [ ] AC4: Clicking anywhere on a choice row still toggles its checkbox; locked or disabled choices stay disabled. - commission-dialog.stories.tsx:74-77 and ship-permissions.stories.tsx:47-49 cover click/disabled; B1 makes htmlFor ambiguous for overlapping valid scope IDs.
- [x] AC5: The e2e commission walk that picks an extra permission by its scope code still finds and checks it. - e2e/commission-a-ship.e2e.test.ts:84-94,257-265,273-280; exact names match permission-choices.tsx:39-40, and post-submit assertions verify stored scopes. End to end: none (QA off); not executed by the reviewer. B2 addresses test convention, not the expected behavior.

**Blocking**
- **B1** `packages/console/components/molecules/permission-choices.tsx:27`: Valid hyphenated scope actions can collide with new DOM ID suffixes. When crm:read and crm:read-name (or crm:read-detail) are rendered together, the checkbox ID of one equals the name/detail span ID of the other. Browser ID resolution then risks selecting a span instead of the intended checkbox or the wrong accessible name/description. Use disjoint role prefixes before the scope for control, name and detail IDs, consistently including htmlFor and ARIA references; add a browser story with overlapping valid scope strings that asserts both exact names, descriptions and row activation. Scope syntax permits the example in common/src/fleet/index.ts:90-93; registry/scope-namespace.ts:101-114 only rejects duplicate scope names.
- **B2** `e2e/commission-a-ship.e2e.test.ts:92`: The changed e2e action locator selects the clicked checkbox solely by accessible name, contrary to the mandatory behaviour-driven-development rule that e2e actions use data-testid and assertions use role/text. Use the existing permissions-choice testid for the action (intersect it with the scoped exact-name role if needed to identify one row), then separately assert exact-name checked state and retain the scope search and stored-scope assertions. (behaviour-driven-development, Layers / End to end).

**Suggestions**
- None.

**Looked at**
- correctness: ID uniqueness, both consumers, scope validation, filtering, selection state and label activation. B1.
- reuse-placement: reused the existing shared props-only PermissionChoices and checkbox; no new production helper or layer. Both consumers remain in their features.
- tests: traced the two PermissionNamedOnce regression stories, existing editing and commission stories, and the existing e2e walk. B1 lacks a collision-sensitive story; B2 is a test rule violation. At ac8ffb57c2515df4cfc08d4dfa9f034a7ce60fff, reviewer commands npm run test:unit and targeted npm run test:stories each exited 127 (vitest not installed); 0 tests executed. npm run typecheck exited 127 (tsc absent); npm run lint exited 1 (eslint absent). Worktree setup completed with an empty configured command list. Implementor reports prior green unit and story runs, not independently reproduced here. No e2e run.
- accessibility: explicit name/detail refs, native label activation, locked handling and retained focus/checkbox semantics; B1.
- api: not applicable; no contract or API change.
- project-rules: checked added product/test lines, architecture, shared component placement, tests, conventions, and no new cross-layer dependencies; B2. No changes to project knowledge. CI waste: implementation notes state check:push was not run in full; no CI run history verified.

**Independent axes**
- Acceptance criteria: 1 blocking finding, B1 (AC1-AC4).
- Standards: 1 independent convention finding, B2; B1 independently corroborated.

```result
decision: request-changes
commit: ac8ffb57c2515df4cfc08d4dfa9f034a7ce60fff
blocking:
  - B1
  - B2
```
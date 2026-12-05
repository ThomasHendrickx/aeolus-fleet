## 🧐 Reviewer (round 1)

**Verdict:** approve
**Commit:** b2f0d2f477aae33053facd55938aa1c87ca5cd5c

**Acceptance criteria**
- [x] AC1: the inline refusal reads "The proposed owner chain contains an ownership cycle. Nothing changed.": `packages/console/features/ship/ui/organisms/change-owner-dialog.tsx:114` drops an optional final full stop and supplies one before "Nothing changed."; the message comes unchanged from core (`packages/core/src/domain/registry/ownership.ts:17`, refused in `packages/core/test/owners.integration.test.ts`) through `packages/console/features/ship/state/ship-page-owner.tsx:51`. Test: story `Refused` (`change-owner-dialog.stories.tsx:152`) asserts the exact text; it was red on the old text in b54c2bf18. The real descendant round trip in the running console: end to end: QA.
- [x] AC2: refusal keeps the dialog, pick, title/alert, footer and original owner: the dialog closes only in `onSuccess` (`ship-page-owner.tsx:57`); `InlineError` keeps `role="alert"`. Test: `Refused` asserts the dialog visible, the alert's title, the retained `change-owner-field` value, enabled Cancel and Change owner, and charlotte still marked Current. Server side, the cycle refusal leaves the owner edge unchanged (`owners.integration.test.ts:138`). End to end: QA.
- [x] AC3: a reason already ending in a full stop gets exactly one: `replace(/\.$/, '')` at `change-owner-dialog.tsx:114`. Test: story `RefusedWithFullStop` (`change-owner-dialog.stories.tsx:185`) asserts the exact single-stop text.

**Blocking**
- none

**Suggestions**
- `follow-up`: the same formatting (drop a final full stop, then ". Nothing changed.") now lives in two features, `packages/console/features/trierarchs/ui/organisms/mcp-save-error.tsx:58` and `packages/console/features/ship/ui/organisms/change-owner-dialog.tsx:114`. One formatter (a console `services/` or shared helper) would hold it once; moving the trierarchs copy is beyond this ticket's scope ("Other dialogs" are out of scope), so not blocking here.
- `follow-up` (likely the same defect elsewhere): several refusals still join a server reason and the reassurance with a bare space, `${error} Nothing changed.`, so any unpunctuated core reason runs together the same way: `packages/console/components/organisms/remove-member-dialog.tsx:102`, `packages/console/features/ship-actions/organisms/rename-dialog.tsx:96`, `packages/console/features/ship/ui/organisms/request-crew-dialog.tsx:150`, `packages/console/features/ship/ui/organisms/crew-request-card.tsx:396`, `packages/console/features/ship/state/ship-crew-request.tsx:132`, `packages/console/features/ship-actions/organisms/release-dialog.tsx:95`, `packages/console/features/squadrons/ui/organisms/stand-down-dialog.tsx:49`. Worth one issue, fixed with the shared formatter above.
- A reason ending in "?", "!" or trailing whitespace would gain ". " after it. No core refusal ends that way today, so this is a note for the shared formatter, not a defect now.

**Looked at**
- correctness: the one changed expression at `change-owner-dialog.tsx:114` for unpunctuated, punctuated, and other endings; the error path from core `validateOwnership` through `ship-page-owner.tsx` (error passed unchanged, dialog closed only on success, `change.reset()` on reopen). No state, async or security change; the reason is still rendered as React text (escaped).
- reuse-placement: searched console and ui for the idiom and for "Nothing changed" builders; the change reuses the `mcp-save-error.tsx:58` idiom as the plan said and adds no new function, type or component. Duplicate across features noted as follow-up above. Placement unchanged (props-only `ui/` organism).
- tests: `Refused` strengthened (exact text, alert, pick, footer, Current owner) and `RefusedWithFullStop` added; both would fail if the fix were reverted (red commit b54c2bf18 before green 64e90b960). Ran the unit layer at b2f0d2f: 536 files, 7593 passed, 1 skipped, 0 failed. The `console:stories` run could not start on this host (Playwright's Chromium is not installed; the profile runs the unit layer only in stages and CI runs stories); the implementor reports all 13 dialog stories green. eslint on both changed files: clean. Console `tsc`: only the two `RouteContext` errors that need `next typegen`, none in the changed files.
- accessibility: copy-only change inside the existing `InlineError` (`role="alert"`); no new controls, focus or layout change.
- api: not applicable (no endpoint, message or schema change; core message untouched).
- project-rules: AGENTS.md conventions over the added lines, one pass each: npm only: none; English: none; no em dashes: none; domain language: none; packages/ports and adapters/contexts/Prisma/tRPC/fleet_id/ids/scopes/events/payload rules: not touched; web layout (feature `ship` already in `ui/`, `state/`, `hooks/`, `services/`): none; red commit labelled `(red)` and only adds the failing test: holds; no `any`, no eslint-disable: none.

```result
decision: approve
blocking: []
```

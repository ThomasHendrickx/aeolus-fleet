## 🧐 Reviewer (round 1)

**Verdict:** approve
**Commit:** 91df849b3c0bea15b69450758fadc919259900ba

**Acceptance criteria**
- [x] AC1: the three missing tests exist and each fails without its behaviour.
  - Assignment and release clearing: `crew-request.ts:258` (assign) and `crew-request.ts:219` (release) set `approvals: null`. They are proven by `report-crew-status.test.ts` "clears stale approval problems on assignment even if the unassigned request holds them" and "clears nonempty approval problems at the transition to releasing". The assignment test saves a sentinel snapshot straight into the unassigned request, so give-back's own reset does not hide the assignment reset. The release test reports nonempty problems right before removal.
  - Newest first: the order is kept on the ship read and the fleet-list read. Proven by the new `listFleet` assertion next to `getShip` in `report-crew-status.test.ts` "stores them, reads them back on the ship...", plus the existing Postgres test `crew-request.integration.test.ts:78`. `ShipCrewRequest` passes approvals through unchanged (`ship-crew-request.tsx:149`). The rendered order is asserted by the `ApprovalsAnswerNotCounted` story (full sequence of line texts). end to end: QA.
  - Full time on hover: `Time` sets its title from `problem.at` through `fullDateTime`. The `ApprovalsAskingFailed` story checks the title against an independently built string with seconds (`:55`). Because `firstAt` is 9 min earlier, the check would fail if the title used the first occurrence.
- [x] AC2: `ApprovalProblemLine` now renders through `Note` with `isHistorical` (`crew-request-card.tsx:111-125, 220-239`). The container classes are no longer copied, and each line has role `note` instead of `alert`. The `ApprovalsAnswerNotCounted` story asserts no `alert` in the Approvals row. The other notes keep their roles, because `isHistorical` defaults to false. `check`: the code was read.
- [x] AC3: `inlineRelativeTime` (`lib/relative-time.ts:81-85`) is now the only `'Just now' ? 'just now'` branch in `packages` (grep). The approval line, `activity.ts`, `ping.ts`, `report.ts`, `harness.ts` and `machine-card.tsx` all call it. Proven by `relative-time.test.ts` "uses sentence casing without changing other relative or absolute times" (absolute date keeps "Sep"), and by the just-now tests in `activity.test.ts`, `harness.test.ts`, `report.test.ts` and `ping.test.ts`. `relativeTime` itself still says "Just now".
- [x] AC4: the card's layout, copy, count, link, states and Guard position are unchanged. The historical lines keep `py-2` and `min-w-0 break-words`, and the test id is the same. The 57 crew request and machine card stories pass, including ApprovalsUnknown, ApprovalsNoneOpen, ApprovalsEachFailedCheck and `checkGuardLayout`.

**Blocking**

None.

**Suggestions**
- `crew-request-card.tsx:111-125`: `Note` now knows the approval-problem test id and padding through `isHistorical`. That is acceptable for one historical caller. If a second kind of historical note comes, pass the test id and the spacing in from the caller instead.
- `machine-card.tsx:61-63`: `lastAnswer` is now a pass-through to `inlineRelativeTime`. Its callers could call the helper directly (follow-up, not needed for this ticket).
- No real-report-to-page end-to-end scenario was added. As the role reserves it, QA can add one that reports ordered problems through the trierarch procedure and reads them on `local-path/:id`.
- The `ApprovalsEachFailedCheck` story fixture already emitted a duplicate React key warning before this change. Outside this change, but worth a small issue.

**Looked at**
- correctness: lifecycle resets in `crew-request.ts` (assign, release, report while releasing), the `Note` role and test id derivation for every tone, the `inlineRelativeTime` boundaries (59 s, 60 s, 1 h, 24 h), and the callers of each changed function. No state, async or escaping change.
- reuse-placement: searched `packages` for remaining "Just now" lowercasing branches (only the new helper is left) and for other copies of the note container (none). The helper sits in the existing `lib/relative-time.ts`, and the presentation reuses the card's `Note`.
- tests: ran the related unit tests at 91df849 (code identical at 16636e2): the console lib tests and `report-crew-status.test.ts` / `request-crew.test.ts`, 141 passed. A wider run of the `console:unit` lib folder and `core:unit` report-crew-status file gave 96 files and 1047 tests passed, and the new tests were seen by name. The `console:stories` runs of `crew-request-card.stories.tsx` and `machine-card.stories.tsx` gave 57 passed. eslint on the changed files is clean. Each new assertion was checked to fail on revert: the sentinel snapshot, the nonempty problems before release, the title built from `at` rather than `firstAt`, and no alert role.
- accessibility: the historical problem lines are now static `note`s instead of up to 20 assertive alerts. The live crew notes keep `alert`/`status`. The full time is still exposed through `time[dateTime]` and `title`, and the link name is unchanged.
- api: not applicable (no schema, procedure or contract change; core production code is untouched).
- project-rules: checked the added lines against AGENTS.md conventions one at a time. No em dashes: none. English and domain language: none. Layering (no logic in components beyond presentation, helper in `lib/`): none. Red commit before green (`d523a19` (red), then `4d70ad3`): followed. No `any` or eslint-disable: none. No project knowledge files edited in the worktree: none.

```yaml
decision: approve
blocking: []
```

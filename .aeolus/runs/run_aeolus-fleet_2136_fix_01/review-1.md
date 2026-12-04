## 🧐 Reviewer (round 1)

**Verdict:** needs-human
**Commit:** aaf22e87cf861d9bdb847ee3a29d01ec3ae3f7b7

**Acceptance criteria**
- [x] AC1: `fleet-table.tsx:323-326` stacks SeenTime above ActivityLine, `activity-line.tsx:32` lets the row variant wrap instead of truncating. Test: `fleet-table.stories.tsx` ActivityLaptop (976 px, the 1280 px window less the 256 px sidebar and 2 x 24 px page gutter) checks the text range of all seven kinds and stale unknown lies inside its label and its Seen cell; it failed on the red commit 2eea232f8 and passes now.
- [x] AC2: `fleet-table.tsx:221-222` (Runs on 21%, Seen 13%). Tests: ActivityLaptop and ActivityWide (1616 px = 1920 px window) assert no sideways scroll of the table container, Seen content inside its cell, the row action to the right of the cell and enabled. end to end: none (QA off).
- [x] AC3: `activity-line.tsx:32` keeps `truncate` for the full variant; null activity still renders nothing. Tests: ActivityLaptop (`triage`, null activity), ActivityPhone, LastSeen, Row Unknown, ship-header Ship Page and Ship Page Unknown stories, all passing.

**Blocking**
- **B1** `packages/console/features/fleet/ui/organisms/fleet-table.tsx:324`: the Seen cell now stacks two text-meta lines (18 px + 2 px gap + 18 px) inside `py-1`, so every desktop row of a ship with activity is 46 px, taller than `--size-row` (40 px), at every width including 1920 px, and rows whose activity wraps grow further; rows with and without activity no longer share a height. `docs/design/console-conventions.md:13` says "FleetTable row: one `--size-row` line". The design planned this stacking (from the issue's own suggestion), so the only compliant fix changes the design. The design must now decide either (a) one line at `--size-row`: age and activity side by side, nowrap, with column widths that fit "now"/"59 min" plus the icon and the longest row text ("answered 59 min") at the 976 px content width, saying which column gives up the width and how its own content then fits, or (b) an amended console convention that lets the Seen cell take two lines on desktop, which is a convention change only Thomas makes (AGENTS.md: new rules and exceptions come only from Thomas).
- **B2** `packages/console/features/fleet/ui/organisms/fleet-table.tsx:323`: `TableCell className="px-2 py-1"` gives the Seen cell 8 px horizontal padding where `docs/design/conventions.md:36` sets table cell padding x to spacing-4 (16 px), and the Seen content now starts 8 px left of its "Seen" header label (TableSortHead px-2 plus its button's px-2 = 16 px), unlike every other column. Fix: drop the padding override and keep TableCell's `px-4`; the row variant already wraps, so the stories still hold. The design planned the tighter padding, so this rides on the same design decision as B1.

**Suggestions**
- `fleet-table.stories.tsx` ActivityLaptop/ActivityWide: whichever layout the design picks, assert the row height against `--size-row` (or the amended rule) so a later change cannot regrow rows unnoticed.
- `fleet-table.stories.tsx:276`: `ACTIVITY_KINDS` repeats `packages/common/src/schemas/activity.ts:10`. The console's browser code may import only types and `@aeolus-fleet/common/rules` from common (aeolus-fleet-console skill), so the copy is allowed today; `follow-up`: expose the kinds list through `common/rules` so a new kind joins the story by itself.

**Looked at**
- correctness: the stacked flex-col cell, the row-variant wrap classes (`min-w-0 wrap-break-word whitespace-normal` override the cell's inherited nowrap), the full variant unchanged, null activity, SeenTime title and nowrap, column percentages still summing with the fixed 56 px action column, row height from tokens (`--size-row` 40 px, `--text-meta--line-height` 18 px), header alignment against TableSortHead padding.
- reuse-placement: no new production function, constant or type; the change reuses ActivityLine's existing `row` variant and TableCell. Story constants only (suggestion above).
- tests: `npm run test:stories -- fleet-table.stories.tsx activity-line.stories.tsx ship-header.stories.tsx` at aaf22e87c: 3 files, 116 passed, 0 failed. eslint on the three changed files: clean. ActivityLaptop would fail if the fix were reverted (red commit 2eea232f8 precedes the fix). Unit layer not rerun: the change touches no unit-tested code; the implementor's `check:push` reports 7569 passed, 1 skipped.
- accessibility: wrapping keeps the activity readable at larger text and zoom; icon stays aria-hidden; title and waiting tone unchanged; no new interactive element; row action stays reachable and enabled (asserted).
- api: not applicable (console layout only).
- project-rules: pass per convention over the added lines. House rules (npm, English, no em dashes, domain words): none. Architecture rules: none (no layout move needed: fleet already uses ui/organisms in the new layout). Design conventions: `fleet-table.tsx:323` (B2, cell padding), `fleet-table.tsx:324` (B1, one `--size-row` line). Quality (red commit labelled, test before fix): none.

```json
{"decision":"blocked","verdict":"needs-human","blocking":["B1","B2"]}
```

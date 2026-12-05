## 🧐 Reviewer (round 3)

**Verdict:** approve
**Commit:** 9c0f6ce8bb6fdae74e23e8f06c866bec1e775782

**Acceptance criteria**
- [x] AC1, at 1280 px the Seen cell shows the activity kind and age (or unknown) with its last-seen age for every kind, without hover: `packages/console/features/fleet/ui/organisms/fleet-table.tsx:227,323-326` (Seen 13%, `px-0`, last seen stacked above the activity line in a `flex-col`). Test: `fleet-table.stories.tsx` `ActivityLaptop` (976 px content, all seven kinds and unknown, `clientWidth > 0`, `scrollWidth <= clientWidth`, both values inside the Seen cell, row still 40 px). It was red on base in `9f4bebb37` and passes at head. end to end: QA.
- [x] AC2, at 1920 px both values still show; a row without activity shows only last seen, a row without a session shows nothing: same cell. Test: `ActivityWide` (1616 px) with the `triage` and `awaiting-ship` assertions, passing. end to end: QA.
- [x] AC3, at 1280 and 1920 px the table fits without sideways scrolling or overlap, every named cell stays usable, and the row menu and Seen sorting stay reachable: `fleet-table.tsx:216-225` (Report back to 18% with `px-1` at line 314, so about 157 px of content at 976 px against 152 px on base; Runs on stays at 25%). Tests: `activityAtWidth` (`fleet-table.stories.tsx:283-322`) checks table width, the row menu, the Runs on tag (B2) and now the Report next step (`fleet-table.stories.tsx:296-300`). That check was red on the round-2 layout in `2d25254d3` (461.9 > 438.1) and passes at head. end to end: QA.
- [x] AC4, ship detail activity and the phone list are unchanged: the diff does not touch `components/molecules/activity-line.tsx` or `PhoneList`. Tests: `activity-line.stories.tsx` (5 stories) plus `ActivityPhone`, `Phone` and `MockupRowsPhone`, all passing. end to end: QA.

**Earlier rounds**
- B1 and B2: stay fixed. Runs on is 230 px at 976 px, and the location-tag assertion still runs.
- B3 (Report next step overlaps Squadron and labels at 1280 px): fixed in `530201701`. I measured the production markup from `ship-actions.tsx:437` (ghost, `-ml-2`, "Get the starting prompt") in a scratch probe at 976 px. It ends 10.8 px inside the Report cell on every awaiting-crew row in `Default`, `CleanOverview`, `FlagshipAndMember`, `Activity`, `Labels`, `SquadronsOn`, `PluginShips`, `ShipStates` and `Alert`. Squadron and labels has nothing painted over it. The disputed points were none.

**Blocking**
- None.

**Suggestions**
- `fleet-table.tsx:314`: with `px-1` on the Report cell, the production next step's `-ml-2` puts the ghost button's left edge 4 px outside the cell, into the Status cell's padding, where its hover background shows. It does not cover any content. Report text now starts about 12 px left of its header label, and the Seen values (`px-0`, line 323) about 16 px left of theirs. If the column alignment matters, consider giving back some padding (for example `px-2` on both, which still fits at 976 px).
- `fleet-table.stories.tsx:296`: the new check uses the story's stand-in "Get starting prompt" button and only checks the right edge. The production label is longer ("Get the starting prompt", ghost, `-ml-2`). It fits by 10.8 px today, so the margin is small. A stand-in that matches the production markup would keep the check honest.
- `TaskAndStep` at 976 px: the `shrink-0` step ("3/5", "1/4") still ends 7 to 13.5 px past the Report cell. That is less than on base (about 24 px), so it is pre-existing: `system follow-up`.
- `Alert` and `ShipStates` at 976 px: the Status cell's Alert badge (`AlertBadge`) ends 24 to 29 px past the cell. Status keeps its 13% from base, so this is pre-existing: `system follow-up`.

**Looked at**
- correctness: the round-3 code diff (`1a09c6874..530201701`: `COLUMN_WIDTHS` Ship 18 to 17, Report 14 to 18, Squadron and labels 15 to 14, Seen 15 to 13; Report `px-1`; Seen `px-0` with a `flex-col` stack), plus `ReportCell`, `ShipActions` layout `next`, `SeenTime`, `ActivityLine` and the table atoms. I added a scratch probe story (Storybook in Vitest browser mode, production next-step markup) that measures every cell's unclipped descendants against the cell edges at 976 and 1616 px. It covers `Default`, `CleanOverview`, `FlagshipAndMember`, `TaskAndStep`, `Activity`, `MockupRows`, `Labels`, `SquadronsOn`, `PluginShips`, `ReportStates`, `TrierarchReport`, `Reported`, `CopilotRunsOn`, `ShipStates` and `Alert`. Columns at 976 px: 156, 119, 165, 129, 230, 119 and 56 px, table 974 px. No new overlap. The narrower Ship and Squadron and labels cells truncate inside their own boxes. Only the pre-existing items under Suggestions remain.
- reuse-placement: no new function, constant, type or component. The layout stays in the organism, and `ActivityLine` and `lib/activity.ts` are reused unchanged. None.
- tests: `vitest run --project console:stories` on `fleet-table.stories.tsx` and `activity-line.stories.tsx` at worktree head `63e894956` (code as `9c0f6ce8b`/`530201701`): 59 passed, 0 failed. eslint is clean on both changed files. The new Report assertion is real: it was red in `2d25254d3`. No end-to-end specs run.
- accessibility: Seen sort and the row menu stay reachable (asserted). The next step no longer covers the Squadron and labels content. No change to names, roles, focus or contrast. The stacked Seen values keep their reading order (last seen, then activity).
- api: not applicable, no interface other code calls changed.
- project-rules: one pass per convention over the added lines (`git diff -U0`): no em dashes (none); English (none); npm only (none); domain words (none); web layout in `features/fleet/ui` per the web-frontend skill (none); tests from scenarios with a `(red)` commit before the green one, `2d25254d3` then `530201701` (none). No knowledge updates.

```json
{
  "task": "run-aeolus-fleet-2136-fix-02-78ae56-7-review",
  "issue": "https://github.com/ThomasHendrickx/aeolus-fleet/issues/2136",
  "status": "done",
  "runId": "run_aeolus-fleet_2136_fix_02",
  "step": 7,
  "stage": "review",
  "decision": "approve",
  "summary": "B3 fixed: Report fits its next step again and Seen stacks last seen above activity; all criteria met, no blocking items.",
  "commit": "9c0f6ce8bb6fdae74e23e8f06c866bec1e775782",
  "criteria": [
    {
      "id": "AC1",
      "criterion": "At a 1280 px window in fleet overview List view, the Seen cell visibly renders the activity kind and age (or the word unknown) alongside its last-seen age, without requiring hover, for every activity kind.",
      "met": true,
      "evidence": "fleet-table.tsx:227,323-326 (Seen 13%, last seen stacked above activity); fleet-table.stories.tsx ActivityLaptop (976 px, all kinds and unknown, text scrollWidth <= clientWidth, within Seen, 40 px rows), red on base in 9f4bebb37, passing at 9c0f6ce8b. End to end: QA."
    },
    {
      "id": "AC2",
      "criterion": "The 1920 px list continues to show both ages and the activity icon/text; a row without observed activity continues to show only its last-seen age, or nothing if it has no session.",
      "met": true,
      "evidence": "fleet-table.stories.tsx ActivityWide (1616 px) with triage and awaiting-ship assertions, passing. End to end: QA."
    },
    {
      "id": "AC3",
      "criterion": "At 1280 and 1920 px the table fits its available content width without horizontal scrolling or overlap, all column headers and the Ship, Status, Report, Squadron and labels, Runs on and Actions cells remain usable, and row menu and Seen sorting remain accessible.",
      "met": true,
      "evidence": "fleet-table.tsx:216-225,314 (Report 18% px-1, Runs on 25%); activityAtWidth asserts table width, row menu, Runs on tag and Report next step (red in 2d25254d3, green at 530201701); scratch probe at 976/1616 px over 15 stories found no new overlap, production next step ends 10.8 px inside Report. End to end: QA."
    },
    {
      "id": "AC4",
      "criterion": "Ship detail activity retains its existing full wording and hover title, unknown tone and null state; the phone list continues to show its existing session metadata and actions.",
      "met": true,
      "evidence": "activity-line.tsx and PhoneList untouched; activity-line.stories.tsx (5) and ActivityPhone, Phone, MockupRowsPhone passing. End to end: QA."
    }
  ],
  "findings": [],
  "blocking": [],
  "worktree": [
    {
      "command": [
        "npm",
        "exec",
        "--yes",
        "--package=node@26",
        "--",
        "npm",
        "ci",
        "--no-audit",
        "--no-fund"
      ],
      "ok": true,
      "attempts": 1,
      "tail": "Generated Prisma Client (7.10.1); added 899 packages in 15s."
    }
  ],
  "pitfalls": {
    "applied": [],
    "repeated": []
  },
  "lessons": [
    {
      "text": "Measure a table layout fix with the production markup of every cell child (ghost buttons with negative margins, shrink-0 labels), not only the story's stand-ins; a scratch Storybook configDir outside the dot folder glob lets a probe story run in Vitest browser mode.",
      "paths": [
        "packages/console/features/fleet/ui/organisms/fleet-table.tsx"
      ]
    }
  ],
  "notes": [
    "Probe at 976 px: columns 156, 119, 165, 129, 230, 119, 56 (table 974). Pre-existing overruns remain: TaskAndStep step 7-13.5 px past Report (less than base), Alert badge 24-29 px past Status (unchanged column).",
    "Stories: 59/59 passed for fleet-table.stories.tsx and activity-line.stories.tsx at 9c0f6ce8b; eslint clean on both changed files. No end-to-end specs run."
  ]
}
```

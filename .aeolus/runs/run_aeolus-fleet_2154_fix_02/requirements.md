## 🔍 Analyst

**Problem statement**
On a ship page, the report note of the crew is cut off with an ellipsis ("…writin…") and the page offers no way to read it in full: the full variant of `ReportLine` gives the note `truncate` (one line, `text-overflow: ellipsis`) inside the narrow Location cell of the meta strip (a quarter of the width on desktop, half on phone). The report is the line a person checks most to see what a ship is working on, so the ship page must show all of it.

**Acceptance criteria**
- [ ] AC1: On the ship page, the report note shows in full at every width (desktop 1280 and phone 375): no ellipsis, no clipped text; a long note wraps onto as many lines as it needs, and a long unbroken word (a URL, an id) breaks instead of overflowing the cell. _(ticket, reworded for testability: "the full report text shows at every width, never cut off")_
- [ ] AC2: With a note of the maximum length (200 characters, `REPORT_NOTE_MAX_LENGTH`), the state word and icon, the task label and step, the "changed … ago" time and the Activity line under the report all stay visible in the Location cell, and nothing overlaps the Crewed since cell beside it or the rows under the meta strip. _(added, must)_
- [ ] AC3: The report in rows stays one line with the note truncated and the full text in its title: the Report column of the fleet overview, the member list of a squadron and the silent members of Health are unchanged. _(added, must)_
- [ ] AC4: The state icon and word align with the first line of the note when the note wraps. _(added, check)_
- [ ] AC5: The doc comment of `ReportLine` and the ReportLine row of the design say the ship page shows the note in full and rows truncate it. _(added, check)_

**Out of scope**
- The ship page redesign (#2151): it moves the report out of the Location cell; this fix only stops the cut-off where the report shows now.
- The task label of the report (`TaskLabel`, capped at `max-w-48` with the full URL or ids in its title) and the row variant: the ticket names the report text; rows truncate by design (docs/design/README.md, ReportLine: "Rows truncate the note").
- The note length limit (200 characters, `packages/common/src/schemas/report.ts`): unchanged.

**Relevant code**
- `packages/console/components/molecules/report-line.tsx`: `FullReport` renders the note as `<span className="min-w-0 truncate text-foreground">`; the cause. Its first line is `flex items-center`, so a wrapped note would centre the state icon against several lines. `RowReport` keeps its `truncate`.
- `packages/console/features/ship/ui/organisms/ship-header.tsx`: `MetaStrip` puts `ReportLine variant="full"` in the Location `MetaCell` of a `grid-cols-4` (phone `grid-cols-2`) strip; the cell has `min-w-0`, so the note gets a quarter (half on phone) of the width.
- `packages/console/components/molecules/report-line.stories.tsx`: the `ShipPage*` stories of the full variant, with play tests (`console:stories`).
- `packages/console/features/ship/ui/organisms/ship-header.stories.tsx`: header stories at desktop and `mobile1` (phone) viewport.
- `docs/design/README.md` (ReportLine row) and `docs/design/console-conventions.md`: already say rows truncate; nothing says the ship page truncates.
- Reuse: the console already wraps long text with `break-words` and `wrap-anywhere` (Tailwind 4.3); no new helper, class or component is needed.

**Reach**
- `ReportLine` (`packages/console/components/molecules/report-line.tsx`), `variant="full"` (`FullReport`, the part that changes): only `ShipHeader` ← `MetaStrip` ← ship page `packages/console/app/(console)/ships/[shipId]/page.tsx` (`/ships/<shipId>`), for agent, plugin and trierarch ships. Tests: `packages/console/components/molecules/report-line.stories.tsx`, `packages/console/features/ship/ui/organisms/ship-header.stories.tsx`, `e2e/ship-page.e2e.test.ts`, `e2e/last-seen.e2e.test.ts`.
- `ReportLine`, `variant="row"` (`RowReport`, unchanged, regression only): `FleetTable` (`packages/console/features/fleet/ui/organisms/fleet-table.tsx`, fleet overview `/`), `MemberList` (`packages/console/features/squadrons/ui/organisms/member-list.tsx`, squadron page), `SilentMembers` (`packages/console/features/health/ui/organisms/silent-members.tsx`, Health). Tests: the row stories in `report-line.stories.tsx`, `e2e/last-seen.e2e.test.ts` (overview report).

**How to reach it**
Console → fleet overview → open an agent ship whose crew reported (`/ships/<shipId>`); the report sits in the Location cell of the meta strip under the title. A crew sets it with the ship call `report` (`{"state":"working","note":"<text>"}`), over MCP, REST or the aeolus-fleet plugin.

**Test data needed**
- A crewed agent ship whose crew reports a note of 200 characters, with long words and a long unbroken token, plus a task and a step - created (the e2e suite commissions and crews ships and calls `report`, as in `e2e/ship-page.e2e.test.ts`).

**Designs**
- none (the redesign #2151 is a separate issue; its AC5 also asks for the report in full)

**Changes** (size small only)
- `packages/console/components/molecules/report-line.tsx`: in `FullReport`, the note span drops `truncate` for wrapping (`min-w-0 break-words` or `wrap-anywhere`, as the console already uses), and its first line aligns to the top (`items-start` or baseline) so the state sits on the first line of the note; the outer `title` may stay. Update the doc comment: the ship page shows the note in full, rows truncate it. `RowReport` and `TaskLabel` unchanged.
- `packages/console/components/molecules/report-line.stories.tsx`: a `ShipPageLongNote` story (200 characters with a long unbroken token, task and step) in a narrow frame, with a play test.
- `packages/console/features/ship/ui/organisms/ship-header.stories.tsx`: `LongReport` and `LongReportPhone` (`mobile1`) stories with play tests.
- `docs/design/README.md`: the ReportLine row adds "the ship page shows the note in full, wrapping".

**Test plan** (size small only)
- AC1 (`console:stories`, red first): the `ShipPageLongNote` play test finds the note by its full text and checks it is not clipped: `getComputedStyle(note).textOverflow !== "ellipsis"`, `note.scrollWidth <= note.clientWidth`, and its height is more than one line. `LongReport` and `LongReportPhone` in `ship-header.stories.tsx`: the same checks on `ship-report` inside the header, at desktop and phone width.
- AC2: the same header stories check `ship-report-task`, `ship-report-step`, `ship-report-changed` and `ship-activity` are visible, and the Location cell does not overflow the meta strip.
- AC3: the existing row stories (`WorkingRow`, `TaskAndStepOverview`, …) stay green; add one play check on a row story that the row note still has `text-overflow: ellipsis` and the full text in the title.
- AC4, AC5: code review (class and comment, design row).
- Existing end-to-end scenarios the change deliberately changes: none. `e2e/ship-page.e2e.test.ts` and `e2e/last-seen.e2e.test.ts` run as regression.
- New scenario for QA: a crew reports a 200-character note with a task and a step; on its ship page at 1280 and at 375 wide, the whole note reads, wrapped, with nothing clipped and the task, step, changed time and activity still visible; the fleet overview row of that ship still shows one truncated line.
- Looks: the meta strip of the ship page with a long report, desktop and phone, light and dark.

**Decision:** analyzed

```result
decision: analyzed
size: small
cause: FullReport in report-line.tsx truncates the note (one line, ellipsis) inside the quarter-width Location cell of the ship page meta strip
```

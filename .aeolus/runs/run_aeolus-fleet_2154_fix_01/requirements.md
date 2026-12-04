## 🔍 Analyst

**Problem statement**
People checking a ship's current work cannot read its complete note in the ship detail header. The note is ellipsized within a narrow metadata cell rather than wrapping.

**Acceptance criteria**
- [ ] The ship page displays the complete report note at every supported viewport width, including narrow phones. Multiword and unbroken text wraps, with no clipping, ellipsis or hover needed. _(ticket)_
- [ ] The growing note does not overlap or clip the report state, task, step, changed time, activity, last-seen or neighbouring metadata, and adds no horizontal page overflow. _(added, must)_
- [ ] Short notes, null notes, no report, and permission-dependent task links remain correct. _(added, must)_
- [ ] Compact report rows in Fleet overview, squadron Members and Health retain their current truncation/title and recency behaviour. _(added, must)_

**Out of scope**
- #2151's broader redesign and owner-controlled release timing.
- API, persistence, report limits and report details JSON; the note already reaches the view intact.
- Changing compact row-note or task-label truncation.

**Relevant code**
- `packages/console/components/molecules/report-line.tsx`: FullReport explicitly uses truncate on the note, next to a non-shrinking ShipState. RowReport independently truncates. Scope the fix to FullReport.
- `packages/console/features/ship/ui/organisms/ship-header.tsx`: MetaStrip renders the full report in Location alongside model, last seen, ping and activity; its grid is four columns on larger screens, two at max-sm, with overflow hidden and min-w-0 cells. Preserve adjacent facts and constrain the note inside the cell.
- `packages/console/features/inbox/ui/organisms/question-reader.tsx`: existing [overflow-wrap:anywhere] pattern for unbroken strings; reuse it without introducing a helper.
- `packages/console/lib/report.ts`: reportText already builds the complete text for the title, no transformation change needed.
- `docs/design/monitoring/monitoring.md` section 5: ship page's task, step, changed time and activity remain separate facts.

**Reach**
- ReportLine full ← ShipHeader/MetaStrip ← /ships/[shipId], for agent, plugin and trierarch. Tests: `packages/console/components/molecules/report-line.stories.tsx`, `packages/console/features/ship/ui/organisms/ship-header.stories.tsx`, `e2e/ship-page.e2e.test.ts`.
- ReportLine row ← FleetTable ← Fleet overview list (/?view=list). Tests: `packages/console/features/fleet/ui/organisms/fleet-table.stories.tsx`, `e2e/last-seen.e2e.test.ts`.
- ReportLine row ← MemberList ← squadron detail Members. Tests: `packages/console/features/squadrons/ui/organisms/member-list.stories.tsx` and shared report-line stories.
- ReportLine row ← SilentMembers ← Health silent-member list. Tests: `packages/console/features/health/ui/organisms/silent-members.stories.tsx` and shared report-line stories.

**How to reach it**
Sign in, select a reporting ship in Fleet overview or open /ships/[shipId]. Read the report in Location at phone and desktop widths and around the responsive breakpoint. No hover is needed on touch devices. For row regression open Fleet overview list, squadron Members and Health silent members.

**Test data needed**
- Signed-in operator and crewed agent with long multiword and long unbroken report notes: existing sign-in fixture; created via crewedOverRest/report helpers in e2e/ship-page.e2e.test.ts.
- Report with task, step and timestamps plus surrounding header facts: created via the existing report helpers and header fixtures.
- No report, null note, short note and compact row reports: created or existing Storybook fixtures.

**Designs**
- None required for this isolated fix. #2151 confirms full report text, not a requirement to implement the redesign.

**Changes**
- `packages/console/components/molecules/report-line.tsx`: FullReport only: replace truncate with wrapping and the existing anywhere-wrap CSS pattern; allow the state/note flex row to put the note on a following line when insufficient room remains. Constrain note width to the parent and allow normal vertical growth. Keep task, step, changed time and state semantics and update the comment distinguishing full wrapping from compact truncation. Leave RowReport intact.

**Test plan**
- AC1/AC2: red first in real browser with existing ship page e2e setup. Report a long multiword note and long unbroken token with final markers. Assert the complete note is drawn without horizontal/vertical clipping using rendered layout, not textContent alone, at phone, breakpoint and desktop widths. Check containment within Location, surrounding metadata visibility/non-overlap and that the note adds no horizontal page overflow.
- AC3: run report-line and header stories, including short, null and no-report variants; add null-note coverage if necessary. Existing ship-page e2e exercises the task link and message progress and remains unchanged.
- AC4: rerun shared row/overview stories and fleet table, squadron member-list and silent-members stories. Add a constrained-row regression asserting unchanged compact overflow/title. Existing last-seen e2e stays unchanged.
- No domain or API tests need changing: this is purely presentational.
- Looks: full long and unbroken notes wrapping legibly on phone and desktop with intact header and compact rows.

**Decision:** analyzed

```json
{"decision":"analyzed","size":"small"}
```
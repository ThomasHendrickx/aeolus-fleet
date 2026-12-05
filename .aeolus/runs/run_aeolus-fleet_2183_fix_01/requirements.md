## 🔍 Analyst

**Problem statement**

An operator viewing a ship at phone width can read the complete report only in a very narrow column, and the same long note in the timeline extends beyond its containing row and is clipped. This makes the current report and the history of work difficult or impossible to read on a 390 px screen.

**Acceptance criteria**

- [ ] AC1: At 390 px on a crewed ship page, a timeline row reading “Reported working: <long unbroken path>” wraps to as many lines as needed; the complete sentence is visible inside the timeline card and does not cause horizontal page scrolling. _(ticket)_
- [ ] AC2: At 390 px on the same page, the full report note uses a usable phone-width text area (the available metadata strip width rather than the existing narrow half-grid cell); the note is readable in full, including an unbroken path, without ellipsis, clipping or horizontal scrolling. _(ticket)_
- [ ] AC3: At phone width, report state, task and step when present, report changed time, location/model, last seen, activity and neighbouring crewed-since, commissioned and ship-id facts remain visible and usable; no overlap, clipping or duplicate report. _(added, must)_
- [ ] AC4: Timeline icon and timestamp remain visible; other event types, including message rows and ship links, retain their sentence, click/navigation behavior and readable wrapping. At desktop width, the full report and timeline remain readable without regression to the existing header arrangement. _(added, must)_

**Out of scope**

- Changing report or event content, API/schema, persistence, report state, timestamps, timeline ordering, or retention.
- Changing the deliberately compact single-line report variants on FleetTable, squadron member list and Health; keep any layout change local to the full ship-page report and timeline row rather than modifying these variants.
- Redesigning unrelated ship-page tabs or navigation.

**Relevant code**

- `packages/console/features/ship/ui/organisms/ship-header.tsx`: MetaStrip has four desktop columns, two phone columns. The only full ReportLine sits inside Location's flex column alongside model, last seen, ping and activity, so even with wrapping enabled its text gets just half the available grid width minus padding and the non-shrinking state indicator. The metadata cells and the full-width responsive Delivery/Expectations/Owner/Statement/Labels rows are the nearby layout patterns to reuse. A phone layout should permit the full report to use the width of the strip, retaining the desktop grouping and all adjacent information.
- `packages/console/components/molecules/report-line.tsx`: FullReport already has min-w-0, whitespace-normal and wrap-anywhere on the note following #2175; the note's wrapping is not absent. RowReport intentionally truncates. Reuse existing wrapping rather than introducing another implementation or affecting row variants.
- `packages/console/features/ship/ui/organisms/ship-timeline.tsx`: Row uses a w-full flex row, fixed/shrink-0 icon and min-w-0 text column. Sentence has no anywhere wrapping; the timeline card has overflow-hidden, so long text may extend beyond the text column and get clipped. Apply the existing wrap-anywhere pattern at the timeline sentence/row's constrained text area and preserve the shared sentence renderer and links.
- `packages/console/features/ship/services/timeline-sentence.ts`: ShipReported builds the single plain text part from state and note, not a clipped string. Existing formatter tests show report text with and without notes; no formatter change needed.
- `packages/console/features/ship/ui/molecules/sentence.tsx`: renders text verbatim and linked ShipName parts; use its existing className seam from ShipTimeline instead of altering all consumers.
- `packages/console/app/(console)/ships/[shipId]/ship-page.tsx`: mounts both ShipHeader and ShipTimeline on the real page; verify the whole page width, not only an isolated component.

**Reach**

- ShipHeader / MetaStrip ← ShipPage (/ships/:shipId, all ship kinds and tabs). Affects Location, Crewed since, Commissioned, Ship id, and subsequent metadata rows. Existing browser coverage `ship-header.stories.tsx` (LongReport, LongReportPhone, Phone and metadata/link/owner states), `e2e/ship-page.e2e.test.ts`, `e2e/last-seen.e2e.test.ts`.
- ShipTimeline / Row ← ShipPage Timeline (/ships/:shipId), all event types on this tab; tests `ship-timeline.stories.tsx` (Phone, OwnerRetired, Default, signed-in account), `timeline-sentence.test.ts`, `e2e/ship-page.e2e.test.ts`, `e2e/ping.e2e.test.ts`, `e2e/console-guide-phone.e2e.test.ts`. Both linked and non-linked rows share the text column.
- Shared ReportLine and Sentence need no code change under the proposed local approach. ReportLine row callers FleetTable (Harbour/Bridge), SilentMembers (Health), MemberList (squadron detail) have their own stories; Sentence also renders MessageThreads, MessageSheet and DeliveryHistory (corresponding stories and ship-page E2E). Keep both shared components and unrelated consumer contracts intact.

**How to reach it**

Sign in to the console, open Harbour, choose a crewed agent ship, open its Timeline at /ships/:shipId, and set viewport to 390 CSS px. Via the ship report call submit state working and a long synthetic unbroken path. Observe both the report in the metadata strip and the new ShipReported entry in the timeline.

**Test data needed**

- A signed-in console operator and crewed agent with a working report containing a long synthetic path; create via existing REST crew/report and browser sign-in helpers in `e2e/ship-page.e2e.test.ts` - created.
- A report with task, step, and activity, plus existing header fixture metadata and timeline entries containing messages and linked ships - existing in `ship-header.stories.tsx`, `ship-timeline.stories.tsx` and `lib/fixtures/ship-page.fixtures.ts`.

**Designs**

- None linked as a design. The ticket references a staging screenshot on the walker's computer; not available in this worktree. Its written expected behavior and code settle scope.
- Existing `docs/design/console-conventions.md` and `docs/design/png/ReportLine.png` / `ShipTimeline.png` govern current state and timeline composition. Reuse established responsive layout and typography.

**Test guidance**

- Extend the existing LongReport browser story (currently checks style, line bounds and 360/375/desktop widths but not useful note width) with a 390 px width assertion comparing report area to available metadata strip width, text Range bounds and metadata visibility. Use the existing responsive component stories rather than adding a parallel test mechanism.
- Add a failing timeline browser story with a ShipReported fixture holding the long unbroken path at 390 px. Assert text Range rectangle containment in the timeline row/card including last line, icon/time visibility and no horizontal overflow; checking textContent alone would pass the clipped version. Test desktop as well and preserve linked message behavior.
- Add an end-to-end ship-page scenario with both occurrences of the same report note using the existing REST report helper at phone width; assert real page and row containment and verify the metadata neighbours. Actual layout (not just CSS classes or textContent) is the criterion. Reuse the existing desktop/message/task link regression scenarios.
- Looks: 390 px ship header and timeline with a long path, desktop ship header and timeline. No manual-only criteria.

**Decision:** analyzed

```result
decision: analyzed
size: standard
```
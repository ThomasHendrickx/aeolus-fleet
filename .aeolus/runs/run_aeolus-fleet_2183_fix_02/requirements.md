## 🔍 Analyst

**Problem statement**
Console operators reading a ship at a 390 px phone viewport cannot read the full timeline sentence for a report containing a long unbroken path. The current report preserves the text after #2175, but its state and note share a narrow location cell, making the path unnecessarily difficult to read.

**Acceptance criteria**
- [ ] AC1: At 390 px, the timeline row for a working report containing a long unbroken path displays the complete sentence, wrapped within the timeline row and viewport without horizontal scrolling or clipping. _(ticket)_
- [ ] AC2: At 390 px, the full current report uses a practical width across the available header space and shows the entire note, rather than a narrow remaining column beside the Working state. _(ticket)_
- [ ] AC3: At phone width, report state, task link, step, changed time, activity, location/model and adjacent meta cells remain readable or operable without overlap; the timeline icon, date and nearby message links/rows remain intact. _(added, must)_
- [ ] AC4: At desktop width, the header and timeline retain their existing arrangement, full report visibility and linked interactions, with no horizontal overflow. _(added, must)_

**Out of scope**
- Report/event persistence, schema, API, timeline wording and ordering: the note is already present in both views.
- No change to row-mode report truncation in fleet, health or squadron lists; those use a distinct ReportLine variant.
- Unrelated phone layout changes beyond those necessary to keep the affected header and timeline in bounds.

**Relevant code**
- `packages/console/features/ship/ui/organisms/ship-header.tsx`: MetaStrip is a four-column grid that becomes two columns on small screens; the report lives inside the Location meta cell. Full report is sharing that cell's width with the location, model, last-seen, ping and activity, and state uses part of the note's line. Existing full-width Delivery and Expectations cells establish a responsive grid-span pattern.
- `packages/console/components/molecules/report-line.tsx`: FullReport already uses min-w-0, whitespace-normal and wrap-anywhere for the note, alongside a shrink-0 state; preserve this behavior and the note/task/step/changed time. RowReport deliberately truncates.
- `packages/console/features/ship/ui/organisms/ship-timeline.tsx`: Row uses a flex icon and min-w-0 sentence column; the sentence has no emergency wrapping and its enclosing card hides overflow. Ensure the actual text wraps rather than hiding it.
- `packages/console/features/ship/ui/molecules/sentence.tsx`: plain text parts are nested spans, with ship names as linked ShipName parts; prefer scoping wrap-anywhere to timeline sentence rather than changing other consumers.
- `packages/console/features/ship/services/timeline-sentence.ts`: Reported event uses the full note in its text. No service change needed.
- `packages/console/features/ship/ui/organisms/ship-header.stories.tsx`: LongReport already checks full range bounds, state, task/step, activity and neighbor cells; its viewport list omits 390 and asserts no minimum effective width.
- `packages/console/features/ship/ui/organisms/ship-timeline.stories.tsx`: Phone and owner-link/actor stories provide nearby regression coverage; add long report fixture.

**Reach**
- ShipHeader / MetaStrip and ShipTimeline: ship detail route `packages/console/app/(console)/ships/[shipId]/ship-page.tsx`. Their stories noted above, `e2e/ship-page.e2e.test.ts`, `e2e/console-guide-phone.e2e.test.ts`, and `e2e/ship-schedules.e2e.test.ts` exercise the header, timeline and its neighboring affordances. Scope the responsive change to those components.
- ReportLine full: only ShipHeader. Row mode reaches FleetTable, SilentMembers and MemberList; do not alter their behavior.
- Sentence is also used in message-threads, delivery-history and message-sheet within the ship feature; use a timeline-local style so those callers are unaffected. Existing `packages/console/features/ship/services/timeline-sentence.test.ts` verifies text and links, not layout.

**How to reach it**
Sign into console, open an active crewed ship via the fleet list or `local-path/<shipId>`, set viewport to 390 CSS px and choose Timeline. Send a working report with a synthetic long unbroken reference, then observe the current report and corresponding timeline entry.

**Test data needed**
- Signed-in fleet operator and commissioned crewed ship: created, using the integration harness in `e2e/ship-page.e2e.test.ts`.
- Working report with a long unbroken path and optionally task/step plus a neighboring message event: created via the existing report call on that fixture; no staging account required.

**Designs**
- No linked design. The local screenshot described in the issue is not accessible; the written expectation and existing report/header and timeline conventions are sufficient.

**Decision:** analyzed

```result
decision: analyzed
size: standard
```
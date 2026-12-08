## 🔍 Analyst

**Problem statement**

At a 1280 px viewport the fleet overview's List view gives the Seen cell too little space for both the last-seen age and the activity line. The icon remains while the activity text collapses to zero width, hiding observed work from operators unless they hover.

**Acceptance criteria**
- [ ] At a 1280 px window in fleet overview List view, the Seen cell visibly renders the activity kind and age (or the word unknown) alongside its last-seen age, without requiring hover, for every activity kind. _(ticket)_
- [ ] The 1920 px list continues to show both ages and the activity icon/text; a row without observed activity continues to show only its last-seen age, or nothing if it has no session. _(added, must)_
- [ ] At 1280 and 1920 px the table fits its available content width without horizontal scrolling or overlap, all column headers and the Ship, Status, Report, Squadron and labels, Runs on and Actions cells remain usable, and row menu and Seen sorting remain accessible. _(added, must)_
- [ ] Ship detail activity retains its existing full wording and hover title, unknown tone and null state; the phone list continues to show its existing session metadata and actions. _(added, must)_

**Out of scope**
- Activity reporting, lease state, report intervals, age calculation, data contract, sort semantics and copy. The issue is layout only.
- Harbour/tile activity rendering: it does not use ActivityLine or the table's Seen cell.

**Relevant code**
- `packages/console/features/fleet/ui/organisms/fleet-table.tsx`: COLUMN_WIDTHS reserves 9% for Seen; DesktopTable is table-fixed and gives SeenTime and ActivityLine a single flex row with gap-2. SeenTime is nowrap. PhoneList is separate.
- `packages/console/components/molecules/activity-line.tsx`: inline-flex min-w-0; icon shrink-0 and inner truncate text. The component can shrink to the icon with no readable text. Keep its full variant and title contract intact.
- `packages/console/components/atoms/table.tsx`: existing TableCell has 16 px horizontal padding; the desktop row design uses the size-row token. Do not change global table sizing for this local layout.
- `packages/console/lib/activity.ts` and `packages/console/lib/activity.test.ts`: existing compact and full text formatting, including text, tool, result, error, refused, asked, answered and unknown. Reuse without modifying.
- `packages/console/features/fleet/ui/organisms/fleet-table.stories.tsx`: existing Activity story has tool, text, unknown and absent fixtures; it only checks text presence, not how much of the text is actually rendered. Extend existing browser story coverage with viewport-specific geometry assertions.
- `packages/console/components/molecules/activity-line.stories.tsx`: Row, RowUnknown, ShipPage, ShipPageUnknown, CrewedByHand baseline.
- `e2e/last-seen.e2e.test.ts`: signed-in fleet and last-seen fixtures; `e2e/fleet-bar-and-sort.e2e.test.ts`, `e2e/overview-pages.e2e.test.ts`, `e2e/ship-page.e2e.test.ts` establish adjacent behaviour.

**Reach**
- FleetTable ← FleetOverview (`features/fleet/state/fleet-overview.tsx`) ← overview-page (`app/(console)/overview-page.tsx`), console root List view; includes DesktopTable normal, empty and filtered states, PhoneList and row actions. Tests: fleet-table.stories.tsx (Activity, ActivityPhone, ActivityDark, LastSeen and other table stories); e2e/last-seen.e2e.test.ts; e2e/fleet-bar-and-sort.e2e.test.ts; e2e/overview-pages.e2e.test.ts; e2e/commission-a-ship.e2e.test.ts.
- ActivityLine row variant ← FleetTable DesktopTable, and full variant ← `features/ship/ui/organisms/ship-header.tsx` on the ship page; tests activity-line.stories.tsx, fleet-table.stories.tsx, lib/activity.test.ts and e2e/ship-page.e2e.test.ts. Shared table atoms are neighbours, not targets of the fix.

**How to reach it**
Sign in to the console, open Fleet overview at /, select List, and size the browser to 1280 px (then 1920 px). Choose a crewed ship with trierarch-observed activity; check the visible Seen cell text and hover title. Open the ship by its name for the full activity view; check phone layout below the existing sm breakpoint.

**Test data needed**
- Signed-in operator and test fleet, crewed ships with recent seen times and activity, each of the seven ActivityKind values and a stale report producing unknown; no activity and no session rows. Created with existing fleet/browser fixture patterns; Activity story already has tool, text, unknown and no activity, and can be extended.
- A representative populated list with long ship/metadata/report content, visible row actions and sortable columns. Existing FleetTable stories and E2E fixtures; extend them to exercise the same width constraint.
- Browser tests available via existing Storybook Vitest browser and E2E projects; no external service or live credentials.

**Designs**
- `docs/design/monitoring/monitoring.md`, sections 4.3 and 4.8: observed activity with last seen, unknown when stale, absent without activity; recent/unknown wording and title preserved.
- `docs/design/fleet-overview/README.md` and existing table conventions: keep the fleet table within the page width; preserve row affordances and the desktop/phone layout.

**Decision:** analyzed

```yaml
decision: analyzed
size: standard
```
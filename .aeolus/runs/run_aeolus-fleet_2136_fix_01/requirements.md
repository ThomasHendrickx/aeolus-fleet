## 🔍 Analyst

**Problem statement**

Operators using Fleet List at 1280px cannot read a crewed ship's latest activity without hovering the terminal icon. The content is in the DOM but the fixed Seen column's width collapses the activity text.

**Acceptance criteria**
- [ ] AC1: At 1280px, desktop Fleet List Seen displays readable activity kind and age alongside or below last-seen age, without hover, for every fresh activity kind and stale unknown. _(ticket)_
- [ ] AC2: At 1920px both ages remain readable; at 1280px Seen does not overlap Runs on or row actions, cause horizontal scrolling, or render adjacent columns or actions unusable. _(added, must)_
- [ ] AC3: Null activity remains absent; last-seen age/title, activity title and unknown tone, phone List, and ship-detail full activity line remain unchanged. _(added, must)_

**Out of scope**
- Changes to activity ingestion, freshness, wording, sorting, APIs, or introducing activity into other view modes.

**Relevant code**
- `packages/console/features/fleet/ui/organisms/fleet-table.tsx`: DesktopTable fixes Seen at 9%, and its nowrap SeenTime and ActivityLine share a single flex row with gap-2. Runs on and row actions are adjacent; phone layout is separate.
- `packages/console/components/molecules/activity-line.tsx`: min-w-0 flex, a non-shrinking terminal icon and truncate span allow the text width to reach zero. Existing row/full variants are a reuse seam.
- `packages/console/components/atoms/table.tsx`: TableCell adds 32px total horizontal padding; keep shared atom unchanged.
- `packages/console/lib/activity.ts`: existing seven activity kinds (text, tool, result, error, refused, asked, answered) and stale unknown. No change needed.
- Existing story only asserts DOM text presence, which does not detect clipping.

**Reach**
- FleetTable ← FleetOverview ← overview-page (root overview, List ready/only-argo/no-match branches and phone fallback). Tests: `packages/console/features/fleet/ui/organisms/fleet-table.stories.tsx` (Activity, ActivityPhone, ActivityDark, LastSeen and header/action cases); `e2e/fleet-bar-and-sort.e2e.test.ts`, `e2e/live-fleet.e2e.test.ts`, `e2e/fleet-toolbar.e2e.test.ts`.
- ActivityLine row ← FleetTable above; full ← ShipHeader ← `packages/console/app/(console)/ships/[shipId]/ship-page.tsx`. Tests: `packages/console/components/molecules/activity-line.stories.tsx`, `packages/console/features/ship/ui/organisms/ship-header.stories.tsx` (fresh and unknown), `packages/console/lib/activity.test.ts`, `e2e/ship-page.e2e.test.ts`.

**How to reach it**
Open root Fleet overview, switch to List, resize to 1280px, inspect Seen on a crewed row. Repeat at 1920px and open the ship page.

**Test data needed**
- Existing: FleetTable Activity story with fresh tool/text, stale unknown, no activity and fixed time.
- Created: extend fixtures to all kinds and representative last-seen ages, populated Runs on metadata and row menu. For running-product QA create a crewed ship and populate activity via the existing report-activity workflow.

**Designs**
- Existing docs/design/monitoring sections 4.3 and 4.8. No new design supplied. Preserve hierarchy, icon, tone and title, and the no-sideways-scroll table convention.

**Changes**
- `packages/console/features/fleet/ui/organisms/fleet-table.tsx`: stack age above activity, tighten Seen-only cell padding and increase its width allocation from 9% to 13% by taking four points from Runs on. Keep fixed table and row menu, headers, sorting and phone branch.
- `packages/console/components/molecules/activity-line.tsx`: allow row-variant text to wrap rather than truncate, preserving full variant classes and semantics; reuse existing variant.

**Test plan**
- AC1: red first in FleetTable browser story at 1280px with all seven kinds and stale unknown. Check actual rendered text bounds/range and cell bounds, not DOM text presence or toBeVisible alone; ensure full text including wrapped lines and last-seen fit.
- AC2: browser at 1280 and 1920 with representative neighbouring metadata; assert no overflow or overlap and menu operability. Keep sorting and toolbar regressions green; add responsive running-product List regression with created activity. Existing e2e scenarios do not deliberately change.
- AC3: existing story and wording tests for absent activity, unknown tone/title, last-seen title, ship-page full variant and phone List; no backend behavior changes.
- Looks: desktop 1280/1920 fresh, unknown, no activity, adjacent columns and menu; phone and ship-page regression states.

**Decision:** analyzed

```json
{"decision":"analyzed","size":"small"}
```
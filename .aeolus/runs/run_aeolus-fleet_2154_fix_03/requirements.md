## 🔍 Analyst

**Problem statement**

People checking a ship's current work cannot read the whole report on its ship page when the Location cell is narrow. The page has the entire note, but the full variant of ReportLine applies single-line ellipsis styling to it.

**Acceptance criteria**

- [ ] AC1: The ship page displays the complete report note at every supported width without clipping, ellipsis, or requiring a hover or other interaction, including long notes and unbroken words. _(ticket)_
- [ ] AC2: A wrapping note does not obscure the report state, task/step, changed time, activity or neighboring meta-strip cells; the page has no new horizontal overflow. _(added, must)_
- [ ] AC3: Report rows in the fleet overview, squadron members and Health silent members retain their current compact single-line behavior. _(added, must)_

**Out of scope**

- Ship page redesign #2151 (context only; this fix is independent).
- Changes to report schema, note length limit, persistence, task permissions, or unrelated report consumers. Compact rows are regression targets, not a redesign.

**Relevant code**

- `packages/console/components/molecules/report-line.tsx`: FullReport gives its note `min-w-0 truncate text-foreground` even though this is the full variant. RowReport separately uses truncation intentionally. Existing full variant keeps the state icon/word, optional task/step and changed time.
- `packages/console/features/ship/ui/organisms/ship-header.tsx`: MetaStrip renders the full report in the Location cell, alongside location/model, last seen, ping and ActivityLine. The strip uses four columns, two at small widths, and overflow-hidden; its neighbor cells must remain usable.
- `packages/common/src/schemas/report.ts`: existing 200-character, single-line note contract; no backend change is needed. Visual wrapping does not alter its stored text.
- Existing `wrap-anywhere` in `packages/console/features/ship/ui/molecules/plugin-read-fact.tsx` handles long unbroken content in the same feature; reuse the utility rather than introduce a helper.

**Reach**

- ReportLine (full) ← ShipHeader ← `packages/console/app/(console)/ships/[shipId]/ship-page.tsx`, /ships/:shipId, for agent, plugin and trierarch ships. Tests: `packages/console/components/molecules/report-line.stories.tsx`, `packages/console/features/ship/ui/organisms/ship-header.stories.tsx`, `e2e/ship-page.e2e.test.ts` (message-task link/progress).
- ReportLine (row) ← FleetTable ← FleetOverview, fleet overview list (/ or /?view=list). Tests: `packages/console/features/fleet/ui/organisms/fleet-table.stories.tsx`, `e2e/fleet-bar-and-sort.e2e.test.ts`, `e2e/live-fleet.e2e.test.ts`.
- ReportLine (row) ← MemberList ← `packages/console/app/(console)/squadrons/[squadronId]/page.tsx`, /squadrons/:squadronId. Tests: `packages/console/features/squadrons/ui/organisms/member-list.stories.tsx`.
- ReportLine (row) ← SilentMembers ← `packages/console/app/(console)local-path/page.tsx`, /fleet-health. Tests: `packages/console/features/health/ui/organisms/silent-members.stories.tsx`, `e2e/fleet-health.e2e.test.ts`.
- Shared report-line stories exercise both branches, their states, no report, task and step. No shared report formatting helper needs change.

**How to reach it**

Sign in to Console, open Fleet, choose a reporting ship or navigate to /ships/:shipId. The report is in the Location cell. Resize from desktop through tablet to narrow mobile.

**Test data needed**

- Signed-in operator and isolated fleet with existing `signedInPage` and `crewedOverRest` E2E helpers: existing.
- Agent ship with a near-limit prose report, including a long unbroken token, task, step and recent changed time: created using the existing report API and fixtures.
- Short note, null note, and no report, with existing ReportLine and ShipHeader story fixtures: existing.
- Compact row consumer with a long note and existing task and age: created using Storybook fixtures.

**Designs**

- No new design linked for this fix. Existing monitoring design, `docs/design/monitoring/monitoring.md` §4.8, defines the report's accompanying fields. Ticket references #2151 as future redesign context, not a dependency.

**Changes**

- `packages/console/components/molecules/report-line.tsx`: replace the FullReport note's truncate styling with normal wrapping and the existing wrap-anywhere utility, retaining min-w-0, state presentation, text tone and vertical growth. Keep RowReport unchanged and update the component comment to distinguish the two variants. Preserve the full variant's existing title (not required to read the text). No new module or contract.
- Keep existing MetaStrip structure; prove its grid cell and adjacent content handle the increased report height using browser regression tests.

**Test plan**

- AC1/AC2: add a failing responsive browser story in ReportLine/ShipHeader stories for a narrow bounded container with a long prose note and unbroken token. Assert actual text layout fits its bounds (no clipping, nowrap, or ellipsis); check the end of text is within the cell. Test desktop and mobile widths. Add a real ship page E2E scenario using the existing REST report fixture, verify full note at wide and narrow widths, visible state/task/step/changed time and adjacent cells, and no horizontal overflow. DOM text alone is insufficient because the existing truncated element already contains the full note.
- AC3: add a narrow row story asserting compact row truncation remains and state/task/age stay visible; run existing FleetTable, MemberList, SilentMembers story coverage and the related E2E tests identified under Reach.
- Existing end-to-end scenario for the message task link retains its behavior; no existing scenarios intentionally change apart from the new full note display. No pure unit or backend integration test is needed for CSS-only behavior; browser component stories and E2E exercise the observable contract. Test first, then implement and rerun the relevant scenarios.
- Looks: wide and narrow ship page with wrapped long report and long token; compact row remains single line. No manual-only criteria.

**Decision:** analyzed

```yaml
decision: analyzed
size: small
```
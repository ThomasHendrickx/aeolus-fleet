## 🔍 Analyst

**Problem statement**

At 1280px, Fleet List's original Seen cell clipped activity text to zero width. The first implementation made the text readable but stacked metadata and reduced horizontal padding, violating the existing single-line row and table padding conventions. Step 4 Lead explicitly requires a single-line replan without an exception.

**Acceptance criteria**
- [ ] AC1: At 1280px, desktop Fleet List Seen shows the complete activity kind and age alongside the last-seen age, without hovering, for all seven fresh kinds and stale unknown. Include longer ages and date forms that the existing formatters produce. _(ticket, clarified by Lead)_
- [ ] AC2: At 1280px and 1920px, desktop Seen fits on one line at the `--size-row` height for rows both with and without activity; standard spacing-4 cell padding aligns content with the Seen header. No horizontal scrolling, clipping or overlap of required adjacent content, header/sort controls or row actions. Ship and Status remain readable, LocationTag stays readable before the model hint truncates, and report/label truncation retains existing affordances. _(added, must; Lead B1/B2)_
- [ ] AC3: Null activity remains absent; existing last-seen age/title, activity title, unknown tone, phone List, and ship-detail full activity line remain unchanged. _(added, must)_

**Out of scope**
- Changes to data ingestion, activity freshness, wording or date formatting, API, sorting semantics, phone or ship-detail layouts, shared TableCell defaults, or design conventions.
- Stacking, wrapping and Seen-specific padding reductions are explicitly rejected by step 4 Lead. Existing commits must not be rewritten.

**Relevant code**
- `packages/console/features/fleet/ui/organisms/fleet-table.tsx`: fixed COLUMN_WIDTHS (currently Seen 13%, Runs on 21%), DesktopTable Seen cell with px-2 py-1 and flex-col; SeenTime, RunsOn, ReportCell, ShipMetadata, HEADS and row actions share the fixed-width layout. Restore default TableCell padding and horizontal single-line metadata.
- `packages/console/components/molecules/activity-line.tsx`: row variant currently wraps; restore nowrap and ensure sufficient intrinsic room for icon and label in Seen. Full variant remains unchanged.
- `packages/console/components/atoms/table.tsx`: TableRow uses --size-row; TableCell uses px-4; TableSortHead uses px-2 plus button px-2. Reuse without changing these shared atoms.
- `packages/console/lib/activity.ts`, `lib/report.ts`, `lib/relative-time.ts`: unchanged existing wording and formats, including seconds, minutes, hours and dates. Use these outputs in fixtures, not substitute shorter copy.
- `packages/console/features/fleet/ui/organisms/fleet-table.stories.tsx`: ActivityLaptop and ActivityWide already check text Range geometry but omit row height, one-line and padding assertions; existing fixtures predominantly use 45 s and omit representative adjacent metadata in those rows.

**Reach**
- FleetTable ← FleetOverview ← root overview-page (List ready/only-argo/no-match branches and phone fallback). Tests: `packages/console/features/fleet/ui/organisms/fleet-table.stories.tsx` (ActivityLaptop/Wide, ActivityPhone/Dark, LastSeen, Reported, SquadronsOn, sort and actions); `e2e/fleet-bar-and-sort.e2e.test.ts`, `e2e/live-fleet.e2e.test.ts`, `e2e/fleet-toolbar.e2e.test.ts`.
- ActivityLine row ← FleetTable; full ← ShipHeader ← ship-page at `packages/console/app/(console)/ships/[shipId]/ship-page.tsx`. Tests: `packages/console/components/molecules/activity-line.stories.tsx`, `packages/console/features/ship/ui/organisms/ship-header.stories.tsx`, `packages/console/lib/activity.test.ts`, `e2e/ship-page.e2e.test.ts`.
- Changed column widths reach ShipName/NameChip, ShipState/AlertBadge, ReportLine/next step, SquadronTag/LabelChips, LocationTag/ModelHint and TableSortHead/row action in FleetTable; no shared component changes other than ActivityLine. Exercise representative occupied rows and sorted/focused headers.

**How to reach it**
Open console root Fleet overview, select List, use 1280px and 1920px desktop viewport. Equivalent story widths are 976px and 1616px after sidebar and gutters. Open an affected ship detail and compare phone List.

**Test data needed**
- Existing: ActivityLaptop/Wide fixtures and fixed NOW, ActivityPhone/Dark, LastSeen, Reported, SquadronsOn and ShipHeader stories.
- Created: extend browser fixtures with fresh all-seven kinds including answered 59 min, stale unknown, longer last-seen and reportAge dates (including fresh reporting of older activity), absent activity, representative ship/status, report, squadron/labels, location and long model hint, sort and action controls.
- Created: running-product regression can use commissioned crewed ships and the existing report-activity workflow; no credentials or extra human data needed. The configured run has QA off; browser component stories remain executable and the corresponding running-product check is described for CI/QA.

**Designs**
- Existing `docs/design/console-conventions.md`, Components (FleetTable one --size-row line and no sideways scroll, Runs on prioritizes LocationTag), `docs/design/conventions.md`, Spacing and density (spacing-4 cell padding), `docs/design/monitoring.md` sections 4.3/4.8. Step 4 Lead replan at `.aeolus/runs/run_aeolus-fleet_2136_fix_01/results/4-lead.json` supersedes previous stacking plan.

**Changes**
- `packages/console/features/fleet/ui/organisms/fleet-table.tsx`: one nowrap flex line of SeenTime and ActivityLine, standard px-4, existing row height. Size Seen from measured intrinsic widths of both age labels and terminal icon, actual gaps and 32px padding. Reserve fixed action width, then distribute remaining budget over the other columns with browser measurements, drawing primarily from already truncating Report/labels/model hint rather than Runs on alone. Protect minimum widths of all required neighboring content and headers. Do not retain the unmeasured 13% allocation. Keep fixed table.
- `packages/console/components/molecules/activity-line.tsx`: remove row-specific wrapping; preserve full variant and all semantic attributes.
- If measured minimum widths conflict at 976px content width, report the conflicting minimum widths rather than clipping, shrinking tokens, changing wording or modifying conventions; only owner can authorize an exception.

**Test plan**
- AC1: first strengthen the existing red geometry stories in a test-only commit. Use Range/client rects and inner content bounds for complete text, not DOM presence; assert same visual line and no truncation for representative longest existing words, date forms, seven kinds and unknown.
- AC2: fail on current 46px stacked rows and 8px override. Assert row height against actual --size-row token for present and absent activity, standard computed horizontal padding and header/cell alignment; no horizontal scrolling at both widths. Check required neighbor content and headers, sorted/focused sort control bounds, visible LocationTag with model hint truncating first, and menu open/usable. Measure actual intrinsic widths before assigning columns. Keep existing e2e scenarios unchanged and add or extend responsive List coverage when running-product QA is enabled.
- AC3: existing activity line, phone, LastSeen, ship-header and wording tests; explicit null and tone/title assertions. Run targeted fleet-table, activity-line and ship-header story files and applicable push checks; do not change existing test commitments or rewrite commits.
- Looks: 1280px and 1920px desktop, fresh/unknown/absent, neighboring content, sorted headers and row action; phone and ship detail regression.

**Decision:** analyzed

```json
{"decision":"analyzed","size":"small"}
```
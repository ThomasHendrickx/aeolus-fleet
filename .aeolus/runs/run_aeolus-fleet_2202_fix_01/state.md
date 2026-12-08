# Run run_aeolus-fleet_2202_fix_01

Issue <https://github.com/thomashendrickx/aeolus-fleet/issues/2202>

## Steps

- **Step 1.** Bug-fix at v1.6.1 started on run/run_aeolus-fleet_2202_fix_01, its work on run/run_aeolus-fleet_2202_fix_01.work. Next: analyse.
- **Step 2.** Analyse ready: Three console rows bypass Markdown text conversion; define a shared, content-type-aware first-line preview and regression coverage. Next: implement.
- **Step 3.** Implement sent back: The result fails its checks: redFirst: b0eb8203ef "refactor(console): place the Not handled list in the ship feature (#2202)" changes production code (packages/console/app/(console)/ships/[shipId]/not-handled.tsx, packages/console/components/organisms/needs-attention-list.tsx, packages/console/features/ship/ui/organisms/needs-attention-list.tsx) with no (red) test commit before it; the result names no redTestFiles; size: 611 changed lines against 58fb1f1ede, over the limit of 400; 7 changed files, within the limit of 10. Next: implement, once more.
- **Step 4.** Implement done: Retained all Markdown preview fixes, reduced the final diff below the size limit, and supplied reproducible red-test evidence. Next: review, round 1 of 3.
- **Step 5.** Review changes: Request changes: a Markdown first line with no words gives an empty preview (Health link loses its name), and the Not handled test was left in the ship feature. Next: fix.
- **Step 6.** Fix done: Fixed both review findings: non-blank wordless Markdown previews retain their first line and shared tests sit beside their component. Next: review, round 2 of 3.
- **Step 7.** Review approve: Approve: both round-1 items fixed (wordless Markdown first line keeps its text; Not handled test sits beside its component); focused tests, typecheck and lint pass. The run is finished.

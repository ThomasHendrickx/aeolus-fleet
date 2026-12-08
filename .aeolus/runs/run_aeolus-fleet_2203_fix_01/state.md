# Run run_aeolus-fleet_2203_fix_01

Issue <https://github.com/thomashendrickx/aeolus-fleet/issues/2203>

## Steps

- **Step 1.** Bug-fix at v1.6.1 started on run/run_aeolus-fleet_2203_fix_01, its work on run/run_aeolus-fleet_2203_fix_01.work. Next: analyse.
- **Step 2.** Analyse ready: Two existing desktop story modules use undefined defaultViewport names; fix using the proven globals/options pattern and width assertions. Next: implement.
- **Step 3.** Implement done: Both desktop story pairs now run at their declared 1440 and 1920 px widths; all 55 stories pass. Next: review, round 1 of 3.
- **Step 4.** Review changes: Request changes: the four desktop stories now prove 1440 and 1920 px, but the new meta viewport options drop mobile1 in the Storybook viewer, so both Phone stories open at 1440 (B1). Next: fix.
- **Step 5.** Fix done: Preserved Storybook's phone and tablet viewport options alongside both explicit desktop viewports, resolving B1. Next: review, round 2 of 3.
- **Step 6.** Review approve: Approve: B1 fixed (MINIMAL_VIEWPORTS spread into both metas, so Phone resolves mobile1 in the viewer again); all three criteria hold, 55/55 stories pass at b7aa4bb1d. The run is finished.

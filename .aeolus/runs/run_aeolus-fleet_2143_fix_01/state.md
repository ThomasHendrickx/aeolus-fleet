# Run run_aeolus-fleet_2143_fix_01

Issue <https://github.com/thomashendrickx/aeolus-fleet/issues/2143>

## Steps

- **Step 1.** Bug-fix at v1.4.0 started on run/run_aeolus-fleet_2143_fix_01. Next: analyse.
- **Step 2.** Analyse ready: Identified duplicated naming in the shared permission chooser and planned a small browser-tested accessibility fix for both consumers. Next: implement.
- **Step 3.** Implement done: Fixed duplicated checkbox names in both permission choosers and verified separate accessible metadata and interactions. Next: review, round 1 of 3.
- **Step 4.** Review changes: Fix is correct and meets AC1 to AC3; one blocking e2e convention item: the changed helper acts on the checkbox by role instead of its test id. Next: fix.
- **Step 5.** Fix done: Resolved B1: commission permission selection now acts through the test ID and retries the full accessible description association assertion. Next: review, round 2 of 3.
- **Step 6.** Review approve: B1 fixed: the commission e2e helper acts via the permissions-choice test id and asserts the description link with a retrying poll; AC1 to AC3 met, no blocking items. The run is finished.

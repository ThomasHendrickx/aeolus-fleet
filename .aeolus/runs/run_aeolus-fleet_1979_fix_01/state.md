# Run run_aeolus-fleet_1979_fix_01

Issue <https://github.com/thomashendrickx/aeolus-fleet/issues/1979>

## Steps

- **Step 1.** Bug-fix at v1.4.0 started on run/run_aeolus-fleet_1979_fix_01. Next: analyse.
- **Step 2.** Analyse ready: Tour already wired conditionally; reproduce with an eligible account guide before changing the console. Next: implement.
- **Step 3.** Implement done: No console or server defect: Take the tour already shows for an account with a guide for it; added account regression tests for skip, finish and restart. Next: review, round 1 of 3.
- **Step 4.** Review changes: Account guide eligibility is covered; AC2 remains unmet because restarting a centred first step does not focus Next or Finish. Next: fix.
- **Step 5.** Fix done: B1 fixed: a tour step now opens with focus on Next, or Finish on the last, centred or anchored. Next: review, round 2 of 3.
- **Step 6.** Review changes: B1 partly fixed: newly displayed steps focus correctly, but restarting an already open first step does not. Next: the Lead, on loop.
- **Step 7.** Lead replan: B1 stands for same-step restart; replan around explicit shared restart intent, not guide progress changes. Next: analyse.
- **Step 8.** Analyse ready: Replan AC2 B1: shared explicit restart intent restores focus even when step 0 stays open. Next: implement.
- **Step 9.** Implement sent back: The result fails its checks: answers: B1 is not a finding of the last review. Next: implement, once more.
- **Step 10.** Implement done: Explicit Take the tour restarts restore primary focus even with an unchanged open first step. Next: review, round 1 of 3.
- **Step 11.** Review approve: Approve: explicit Take the tour restarts refocus Next or Finish on an unchanged first step; B1 fixed, no blocking items. Waiting for green CI before marking the PR ready.
- **Step 12.** Checked CI for the run’s finish. Waiting for green CI before marking the PR ready.
- **Step 13.** Checked CI for the run’s finish. Next: implement.
- **Step 14.** Implement done: Repaired PR #2177's missing Walk section; guard passes and all stage unit tests pass. Next: review, round 2 of 3.
- **Step 15.** Review approve: Approve the finish repair: PR #2177 body now has a valid Walk section; Walk check passes, no product code changed. The run is finished.

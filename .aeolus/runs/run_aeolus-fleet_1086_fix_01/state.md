# Run run_aeolus-fleet_1086_fix_01

Issue <https://github.com/thomashendrickx/aeolus-fleet/issues/1086>

## Steps

- **Step 1.** Bug-fix at v1.4.0 started on run/run_aeolus-fleet_1086_fix_01. Next: analyse.
- **Step 2.** Analyse ready: Both Health row actions are single-ID mutations with no optimistic removal; batch contracts and reconciliation are needed. Next: implement.
- **Step 3.** Implement done: Added single-request batch dismiss and resend with optimistic removal and per-delivery refusal recovery. Next: review, round 1 of 3.
- **Step 4.** Review changes: Request changes: one blocking item (B1, the row selection checkbox is named by its raw delivery ID); the batch contract, composition and optimistic reconciliation are sound. Next: fix.
- **Step 5.** Fix done: Resolved B1: delivery selection checkboxes use the message preview and sender, not opaque IDs. Next: review, round 2 of 3.
- **Step 6.** Review approve: Approve: B1 fixed (row checkbox named by message preview and sender, asserted in SelectedDeliveries); no new blocking items. Waiting for green CI before marking the PR ready.
- **Step 7.** Checked CI for the run’s finish. Waiting for green CI before marking the PR ready.
- **Step 8.** Checked CI for the run’s finish. Next: implement.
- **Step 9.** Implement done: Repaired Guardrails by adding a Walk section to PR #2166; no product code change. Next: review, round 3 of 3.
- **Step 10.** Review approve: Approve finish repair: PR #2166 body now has a Walk section; check-walk-section passes and the Walk replay test passes; repair commit is empty, no product change. The run is finished.

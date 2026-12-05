# Run run_aeolus-fleet_1300_fix_03

Issue <https://github.com/thomashendrickx/aeolus-fleet/issues/1300>

## Steps

- **Step 1.** Bug-fix at v1.4.0 started on run/run_aeolus-fleet_1300_fix_03. Next: analyse.
- **Step 2.** Analyse ready: Identified the loss of retention-setting distinction in fleet.limits and the overview visibility guard; standard cross-layer fix. Next: implement.
- **Step 3.** Implement done: Fleet overview shows explicitly unlimited retention and keeps inherited unlimited retention hidden when no quotas apply. Next: review, round 1 of 3.
- **Step 4.** Review approve: Approve: explicit unlimited retention shows the Limits section; inherited unlimited stays hidden; 251/251 related unit tests, typecheck and lint pass. The run is finished.

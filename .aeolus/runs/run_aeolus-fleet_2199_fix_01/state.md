# Run run_aeolus-fleet_2199_fix_01

Issue <https://github.com/thomashendrickx/aeolus-fleet/issues/2199>

## Steps

- **Step 1.** Bug-fix at v1.6.1 started on run/run_aeolus-fleet_2199_fix_01, its work on run/run_aeolus-fleet_2199_fix_01.work. Next: analyse.
- **Step 2.** Analyse ready: CI confirms a PostgreSQL deadlock in ANALYZE; move all fixture seeding and statistics before app startup. Next: implement.
- **Step 3.** Implement done: Reordered direct-child integration fixture setup before app startup; 20 consecutive fresh runs passed. Next: review, round 1 of 3.
- **Step 4.** Review approve: Approve: fixture seeding and ANALYZE now finish before createApp starts its background work, and all four scenarios pass unchanged. The run is finished.

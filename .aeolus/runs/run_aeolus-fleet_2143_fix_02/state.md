# Run run_aeolus-fleet_2143_fix_02

Issue <https://github.com/thomashendrickx/aeolus-fleet/issues/2143>

## Steps

- **Step 1.** Bug-fix at v1.4.0 started on run/run_aeolus-fleet_2143_fix_02. Next: analyse.
- **Step 2.** Analyse ready: Analyzed: the checkbox name repeats because aria-label plus the wrapping label both name it; fix in PermissionChoices with aria-labelledby/aria-describedby (small). Next: implement.
- **Step 3.** Implement done: Permission checkboxes are named by the permission name once (aria-labelledby), with scope and description as aria-describedby; red stories first, e2e helper picks by name. Next: review, round 1 of 3.
- **Step 4.** Review changes: Request changes: overlapping valid scope names can collide with ARIA/control IDs, and the updated e2e action bypasses the required testid locator. Next: fix.
- **Step 5.** Fix done: B1: permission choice ids put control/name/detail before the scope, so overlapping scopes never share an id (red story first); B2: the e2e pick acts through the permissions-choice testid. Next: review, round 2 of 3.
- **Step 6.** Review approve: Approve: B1 and B2 resolved; all five criteria evidenced. Local diagnostics unavailable because dependencies are not installed. The run is finished.

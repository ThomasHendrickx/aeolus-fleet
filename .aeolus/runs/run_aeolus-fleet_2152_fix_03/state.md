# Run run_aeolus-fleet_2152_fix_03

Issue <https://github.com/thomashendrickx/aeolus-fleet/issues/2152>

## Steps

- **Step 1.** Bug-fix at v1.4.0 started on run/run_aeolus-fleet_2152_fix_03. Next: analyse.
- **Step 2.** Analyse ready: Independent trierarch and location names cause duplicate computer identity on the ship summary; unify its current presentation. Next: implement.
- **Step 3.** Implement blocked: privacy-guard: commit 27a9815 packages/console/features/ship/ui/organisms/ship-header.stories.tsx:211 matches the private list [host] privacy-guard: commit 27a9815 packages/console/features/ship/ui/organisms/ship-header.stories.tsx:213 matches the private list [host] privacy-guard: commit c533b48 packages/console/features/ship/services/ship-location.test.ts:15 matches the private list [host] privacy-guard: commit c533b48 packages/console/features/ship/services/ship-location.test.ts:19 matches the private list [host] privacy-guard: commit c533b48 packages/console/features/ship/services/ship-location.test.ts:23 matches the private list [host] privacy-guard: blocked. Remove it, or mark a line 'privacy-guard: allow <kind>'. error: failed to push some refs to the run branch. The hook remains in place; the committed history has not been rewritten. No work commit was pushed. Next: a card to the owner, on push-refused.
- **Step 4.** The owner answered the card: retry. Next: implement, once more.
- **Step 5.** Implement done: Use the trierarch ship name consistently in the ship summary while preserving reported locations for hand crew. Next: review, round 1 of 3.
- **Step 6.** Review changes: Request changes: B1, a hand crew of a ship still assigned to a trierarch shows the trierarch name as its location. Next: fix.
- **Step 7.** Fix done: Preserve the reported location when argo hand crews a ship assigned to a trierarch. Next: review, round 2 of 3.
- **Step 8.** Review approve: Approve: B1 fixed, a hand crew of an assigned ship keeps its reported location; all four criteria hold. Waiting for green CI before marking the PR ready.
- **Step 9.** Checked CI for the run’s finish. Waiting for green CI before marking the PR ready.
- **Step 10.** Checked CI for the run’s finish. Next: implement.
- **Step 11.** Implement done: Fixed the failing Walk section guardrail by documenting the visible ship-page change on PR #2176. Next: review, round 3 of 3.
- **Step 12.** Review approve: Approve the finish repair: PR #2176 now has a Walk section, Guardrails passes, no product code changed. The run is finished.

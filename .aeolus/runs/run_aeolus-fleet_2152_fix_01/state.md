# Run run_aeolus-fleet_2152_fix_01

Issue <https://github.com/thomashendrickx/aeolus-fleet/issues/2152>

## Steps

- **Step 1.** Bug-fix at v1.4.0 started on run/run_aeolus-fleet_2152_fix_01. Next: analyse.
- **Step 2.** Analyse ready: Identified independent lease-location and trierarch-name presentation; specified one consistent name with fallback and link/state regressions. Next: implement.
- **Step 3.** Implement blocked: privacy-guard: commit 6268703 packages/console/features/ship/ui/organisms/ship-header.stories.tsx:434 matches the private list [private-repo] privacy-guard: commit 6f32953 packages/console/features/ship/ui/organisms/ship-header.stories.tsx:433 matches the private list [private-repo] privacy-guard: blocked. Remove it, or mark a line 'privacy-guard: allow <kind>'. The hook was left in place; the stage's commits were not pushed. Next: a card to the owner, on push-refused.
- **Step 4.** The owner answered the card: retry. Next: implement, once more.
- **Step 5.** Implement blocked: privacy-guard pre-push hook: commit 9f43f9b packages/console/features/ship/services/ship-location-description.test.ts:8 and :12 matches the private list [host]; packages/console/features/ship/ui/organisms/ship-header.stories.tsx:205 and :206 matches the private list [host]. privacy-guard: blocked. The hook remains enabled and the unpushed commit is omitted. A fresh run must use neutral synthetic host names, not existing host fixtures. Next: a card to the owner, on push-refused.
- **Step 6.** The owner answered the card: retry. Next: implement, once more.
- **Step 7.** Implement done: Use the current lease's trierarch name for the ship page location, including the trierarch's own page, while preserving fallback location and delivery presentation. Next: review, round 1 of 3.
- **Step 8.** Review approve: Approve: the ship page names the hosting computer by its current trierarch, falls back to the reported location, and keeps links and states; unit and story checks pass. The run is finished.

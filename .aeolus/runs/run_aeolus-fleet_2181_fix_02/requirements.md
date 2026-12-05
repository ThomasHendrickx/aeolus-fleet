## 🔍 Analyst

**Problem statement**
When an operator selects a descendant as a ship's proposed owner, the console correctly refuses the change, but the core reason runs directly into the reassurance. The two sentences must be properly separated.

**Acceptance criteria**
- [ ] AC1: After selecting a descendant and submitting Change owner, the inline description reads exactly "The proposed owner chain contains an ownership cycle. Nothing changed." _(ticket, reworded for testability)_
- [ ] AC2: The refusal retains the selected owner and open dialog, existing refusal title and alert; the footer actions remain available and current owner remains unchanged. _(added, must)_
- [ ] AC3: A refusal reason already ending in a full stop has exactly one full stop before "Nothing changed.", not two. _(added, must)_

**Out of scope**
- Core ownership validation, eligibility, permissions, API contract and error wording; the issue is console presentation only.
- Other dialogs and shared alert styling, which this local text change does not reach.

**Relevant code**
- `packages/console/features/ship/ui/organisms/change-owner-dialog.tsx:114`: error description interpolates the raw reason and a space before "Nothing changed."
- `packages/core/src/domain/registry/ownership.ts:17`: returns OWNERSHIP_CYCLE with the unpunctuated message; leave unchanged.
- `packages/console/features/ship/state/ship-page-owner.tsx`: passes change.error.message unchanged, closes only on success.
- `packages/console/features/ship/ui/organisms/change-owner-dialog.stories.tsx`: Refused simulates the exact core reason and currently asserts the incorrect punctuation; also checks title and retained pick.
- `packages/console/features/trierarchs/ui/organisms/mcp-save-error.tsx:58`: established pattern removes an optional final full stop and supplies one before the reassurance. Search in console/lib and features for sentence formatting/error suffixes found no general helper. Reuse the idiom, not a new helper.
- Retain InlineError and existing accessible alert semantics, picker and footer.

**Reach**
- `ChangeOwnerDialog` is consumed only by `ShipPageOwner` on `packages/console/app/(console)/ships/[shipId]/ship-page.tsx` (ship detail route /ships/[shipId]); desktop and phone use the same dialog. Direct coverage: `packages/console/features/ship/ui/organisms/change-owner-dialog.stories.tsx` (Refused, Changing, PickingAgent, PickingApp, PickingArgo, Saving, PressShowsSaving, Phone and picker states). Related product coverage: `e2e/commission-a-ship.e2e.test.ts` (Change owner picker live update). `packages/core/test/owners.integration.test.ts` covers ownership-cycle rejection and is unchanged. No shared helper or API changes.

**How to reach it**
Sign in as an operator with fleet:owner, open an active agent ship in Fleet overview, select Change owner on the Owner row, select a descendant and submit.

**Test data needed**
- Operator with fleet:owner: existing (argo in console e2e harness).
- Active agent A owned by a valid root; active agent B owned by A: created with existing commissioning fixtures in isolated e2e fleet.
- Unpunctuated and already-punctuated refusal reasons: created in the dialog story harness.

**Designs**
- `docs/design/ship-owners/mockups/owner-control.html`, scene 6 refused, desktop and phone: separate reason and reassurance sentences; keep inline alert, pick and footer. No new design.
- Ticket screenshot not supplied; exact desired copy is stated in the ticket and the faulty copy corroborated by the existing story.

**Changes**
- `packages/console/features/ship/ui/organisms/change-owner-dialog.tsx`: in the error description only, normalize an optional trailing full stop before appending one full stop, space and the reassurance, following the local idiom in mcp-save-error.tsx. No new helper.
- Tests only: update Refused and add an already-punctuated reason case to its story file, plus an actual descendant selection regression in the existing console e2e suite.

**Test plan**
- AC1: first change Refused's exact assertion to expected copy; it fails on base because the separator is missing. Fix only the dialog description; rerun.
- AC2: keep story assertions for title and selected value, assert alert and available footer. Add a console:e2e scenario to `e2e/commission-a-ship.e2e.test.ts` creating A and B, selecting B on A's ship page, submitting, asserting exact refusal, dialog open and B retained, then cancel and verify the original owner. Run existing picker scenario as related regression.
- AC3: add a second story case with a punctuated reason and assert exact description containing a single full stop. Keep the existing dialog stories green. No separate unit helper or adapter change required.
- Run targeted console:stories and console:e2e, and required check:push for code changes.
- Looks: none (copy-only, layout unchanged).

**Decision:** analyzed

```result
decision: analyzed
size: small
```

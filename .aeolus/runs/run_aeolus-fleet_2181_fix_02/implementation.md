## 🛠 Implementor

**Summary**

The Change owner dialog now removes an optional trailing full stop from the refusal reason, then supplies one before "Nothing changed." This follows the console's existing MCP refusal formatting. Core, the dialog state and shared alert components are unchanged.

**Acceptance criteria**

- [x] AC1: `Refused` in `change-owner-dialog.stories.tsx` fails on the old description and passes with the exact corrected message.
- [x] AC2: `Refused` checks the visible dialog, alert title, retained selection, enabled footer actions and original owner's Current designation.
- [x] AC3: `RefusedWithFullStop` checks the description when the input reason is already punctuated.

**How to verify**

- `npm run test:stories -- --project console:stories change-owner-dialog.stories.tsx`
- Open an active agent ship, select Change owner, choose a descendant and submit; inspect the two sentences. Cancel and verify the original owner.

**End-to-end scenarios affected**

None of the existing scenarios change their expectations. The proposed new descendant-selection regression belongs to QA; implementor did not add or run an e2e scenario under the stage's per-role restriction.

**Notes for reviewer**

The story regression ran red before the fix and all 13 dialog stories ran green after it. The actual descendant refusal round trip remains for QA.

`npm run check:push` passed: 323 database integration tests, typecheck, lint, 7593 unit tests (1 skipped), and query plans.

```result
decision: done
```

## Implementor: finish repair (step 5)

**Summary**

The CI Refused story found the original-owner option in the reopened picker before its opening transition made it visible. Retrying the same visibility assertion with the existing story `waitFor` pattern preserves the acceptance check while allowing the picker to settle. The production dialog is unchanged.

The Guardrails job failed because the draft PR lacked a Walk section. PR #2185 now has numbered manual steps covering the real descendant refusal and the retained original owner.

**Acceptance criteria**

- [x] AC1: Refused asserts the exact corrected message.
- [x] AC2: Refused retains its original checks, including the Current owner marker, now with a retrying visibility assertion.
- [x] AC3: RefusedWithFullStop asserts the same exact message for an already-punctuated reason.

**How to verify**

- Targeted ChangeOwnerDialog stories: 13 passed.
- `npm run check:push`: 323 database integration tests, typecheck, lint, 7593 unit tests (1 skipped), and query plans passed.
- `check-walk-section.ts` with the updated PR body: Walk section: ok.

**End-to-end scenarios affected**

None. The planned real descendant round trip remains for QA.

**Notes for reviewer**

Keep the Walk section when updating the PR body. No change to production behaviour in this repair.

```result
decision: done
```

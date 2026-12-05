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

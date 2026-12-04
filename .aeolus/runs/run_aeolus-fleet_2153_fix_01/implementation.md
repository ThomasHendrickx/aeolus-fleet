## 🛠 Implementor

**Summary**

Strengthened the existing two-ship exchange scenario: the recipient's Timeline names planner, and the sender's Timeline names scout and opens the same request. No production change is warranted by the existing formatter and history test evidence.

**Acceptance criteria**

- [x] AC1: Existing timeline sentence unit test passed; the existing browser scenario now asserts the exact recipient-side sentence and the MessageAccepted event type.
- [x] AC2: Existing timeline sentence unit test passed; the browser scenario now asserts the exact sender-side sentence and event type and checks that opening the row selects the original message ID and displays its payload. Browser execution is not claimed.

**How to verify**

- `npm exec --yes --package=node@26 -- npm run check:push`: passed, including 322 integration tests, typecheck, lint, 7569 unit tests (1 skipped), and query plan checks.
- Targeted formatter unit tests: 126 passed, including the incoming and outgoing cases.
- CI's existing ship-page exchange browser scenario exercises both ship pages; it was not run in this stage.

**End-to-end scenarios affected**

- Updated the existing two-ship exchange scenario to check exact directional wording and open the original message from the sender's Timeline. No new scenario or production behavior change.

**Notes for reviewer**

- The repository's browser locator rule forbids CSS locators. The scenario locates exact sentence text through the existing row test ID and then asserts the row's event type.
- The pre-existing formatter is unchanged. Browser E2E execution remains with CI as required by the stage role.

**Decision:** done

```yaml
decision: done
```

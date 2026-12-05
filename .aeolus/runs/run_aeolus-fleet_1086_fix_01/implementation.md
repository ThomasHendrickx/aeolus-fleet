## 🛠 Implementor

**Summary**

Health's undeliverable drill-down has selection across loaded places, individual and selected actions, and immediate optimistic removal. Both actions use a bounded batch mutation with a per-delivery outcome. The server processes each item through its existing scoped, transactional action and deduplicates IDs. The console restores only refused rows with reasons, keeps successful terminal deliveries hidden from older reads, and requests one fleet refresh per settled mutation.

**Acceptance criteria**

- [x] AC1: Select several or all shown and dismiss in one request. The `SelectedDeliveries` story exercises the selected action; the API integration scenario checks a batch and its individual outcomes.
- [x] AC2: Immediate optimistic removal; individual refusals restore rows with their reasons. The Health view unit tests prove filtering and mixed-outcome reconciliation; `ProcessingDeliveries` and `RefusedDelivery` cover the presentation.
- [x] AC3: Resend shares the selection and optimistic action hook. The API integration scenario checks replacement lineage, while the existing resend unit and Postgres scenarios cover the original sender, refusal, idempotency and locking.

**How to verify**

- `npm run test:unit`
- `npm run test:integration -- --reporter=verbose packages/core/test/needs-attention.integration.test.ts`
- `npm run test:integration -- --reporter=verbose packages/core/test/api.integration.test.ts -t 'Needs attention at the API'`
- `npm run test:stories -- --reporter=verbose packages/console/features/health/ui/organisms/stuck-drilldown.stories.tsx`
- In Health > Undeliverable, select deliveries across places and use Dismiss selected or Resend selected. The rows should disappear before the response, and any refused rows return with a reason.

**End-to-end scenarios affected**

None deliberately changed. Existing individual Resend and Dismiss controls remain, as do the ship-page actions. The new batch journey, held-response timing, and cross-place selection are for QA. No end-to-end spec was run.

**Notes for reviewer**

- Each batch is bounded to the existing maximum page size of 500 deliveries. Larger selections are explicitly refused with feedback before submission.
- A batch is deliberately not one database transaction: the existing per-delivery locks, reach checks, events and resend idempotency remain the source of truth, and an ordinary refusal does not roll back other selected deliveries.
- Resend is unavailable for a selection containing a ping or a message still loading. Dismiss remains available.
- No database query was added or changed; the batch composes the existing transactional use cases.

**Review fix (B1)**

- The delivery checkbox now names the message preview and sender, or the destination while the message is still loading. It no longer announces an opaque delivery ID.
- The Selected Deliveries story asserts the accessible name. It failed on the original label and all 15 drill-down stories passed after the fix.
- The repository push gate passed: typecheck, lint, 323 integration-gate tests, 7575 unit tests (1 skipped), and query plans. There is no change to the planned end-to-end scenarios.

```yaml
decision: done
```

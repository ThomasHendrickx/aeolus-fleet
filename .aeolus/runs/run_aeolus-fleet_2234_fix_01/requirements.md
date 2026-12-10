## 🔍 Analyst

**Problem statement**
A person can see one waiting delivery in the gateway chat tool while their app has no item to act on. A question withdrawal intentionally contains only its question UUID; displaying and counting that control message as a new item creates the phantom.

**Acceptance criteria**
- [ ] AC1: Find which sender path produces a delivery holding only a questionId, and fix it at the source. _(ticket)_
- [ ] AC2: Gateway inbox and app agree: an item the app does not show is not counted as waiting. _(ticket)_
- [ ] AC3: A withdrawal still makes the original unanswered question stale and unanswerable; an ordinary question or a replacement's new question still waits; answered questions stay answered. _(added, must)_
- [ ] AC4: A withdrawal remains durably delivered and in the record; the raw delivery count continues to describe what receive will hand to a crew; do not infer a withdrawal from arbitrary plain JSON text. _(added, check)_

**Out of scope**
- Changing the approved withdrawal format, core delivery guarantees or raw ship inbox count: withdrawal is intentionally a separate durable message under decisions 0038 and 0072.
- Changing general routing or the app's existing separate jobs and display semantics beyond the withdrawal mismatch.

**Relevant code**
- `packages/core/src/domain/messaging/send-formatted-message.ts`: typed withdraw builds exactly {questionId} with WITHDRAWAL_CONTENT_TYPE.
- `packages/core/src/domain/messaging/retired-asker.ts`: retirement transaction builds identical payload and type; creates and notifies a pending delivery. Both are legitimate paths; no evidence of lost question body. Exact historical source cannot be determined from the issue alone.
- `docs/decisions/0038-questions.md` and `docs/design/ask-and-step/ask-and-step.md`: approved withdrawal shape and recipient-side applicability; no new core lifecycle refusal.
- `docs/design/bridge/README.md`: withdrawal is shown on question, not counted; chat pulls routed items.
- `packages/core/src/domain/messaging/check-inbox.ts`, `packages/core/src/adapters/trpc/ship.ts`, `packages/core/src/adapters/prisma/messaging.ts`: raw inbox count matches receive; includes pending, received and handed deliveries.
- Separate gateway repository (read-only source inspection): `src/core/people/read-inbox.ts` (createReadInbox filters only meeting notices and routing; computes chat waiting from that list); `inbox-entry.ts` (titleOf falls back to JSON first line); `read-bridge-home.ts` (isCounted, excludes withdrawal itself); `item-job.ts`, `plain-message.ts`, `stale-item.ts`, `items-to-deal.ts`, `read-waiting-count.ts` (existing classification and stale/count logic). Reuse these semantics; do not add a content-string heuristic.
- Gateway source: https://github.com/ThomasHendrickx/aeolus-fleet-gateway/tree/main/src/core/people

**Reach**
- Core withdrawal acceptance: typed ship withdraw REST/MCP/tRPC and retirement flows; existing `send-formatted-message.test.ts`, `retire-ship-questions.test.ts`, `send-message-sealed.test.ts`, `read-inbox-withdrawals.test.ts`.
- Raw ship inbox/receive: all crew watchers and gateway held-delivery acquisition; `check-inbox.test.ts`, `push-receive-deliveries.test.ts`. Preserve semantics.
- Gateway chat MCP aeolus_inbox ← createReadInbox ← waitingFor/sharedWaiting; app home ← createReadBridgeHome ← waitingFor; app badge and wake count ← createReadWaitingCount/countWaitingOn ← waitingFor/waitingOn and itemsToDeal. Gateway `read-inbox.test.ts`, `read-bridge-home.test.ts`, `read-waiting-count.test.ts`, `person-inbox-wakes.test.ts`, `inbox-entry.test.ts`, `held-deliveries.test.ts` exercise these. Retain opened/held handling and routing.

**How to reach it**
Ask a person ship a question, withdraw via the typed withdraw call or retire its asker, inspect the person app home and call aeolus_inbox for that person. Repeat with an already answered question, a replacement and a normal message; check the withdrawal in the record.

**Test data needed**
- Fresh person ship, asker, open question and withdrawal/replacement, routes enabling chat and Bridge: created in test fixtures.
- Already answered question and retired asker: created.
- Live incident delivery IDs/content types: not available, not required for a deterministic format reproduction. The repository's configured tests use Node, Postgres Testcontainers and Playwright; gateway QA must run against the corresponding gateway test environment.

**Designs**
- Existing approved Bridge design, section 9: https://github.com/ThomasHendrickx/aeolus-fleet/blob/main/docs/design/bridge/README.md
- No new UI design.

**Open questions**
1. Can the runner retarget or dispatch the implementation to aeolus-fleet-gateway? Its chat read model is the source of the count mismatch, not the legitimate core sender. Current run only has the aeolus-fleet checkout.

**Decision:** needs-info

```yaml
decision: needs-info
```
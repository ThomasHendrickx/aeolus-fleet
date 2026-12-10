## 🔍 Analyst

**Problem statement**

An operator viewing a ship with a long Timeline sees incomplete kind counts and filter results because the console only processes pages already fetched. The issue also requests an exact independent open-question count and one batched card read per page. The current checkout already reads questions independently, but reports a page-based lower bound and waits for message cards to classify subtypes. The owner's decision is one exact combined count of readable outstanding questions, with sealing unchanged and independent trierarch approval state preserved.

**Acceptance criteria**
- [ ] AC1: Timeline accepts Show kinds and With ship at the fleet read; filters intersect before pagination, including rare older matches, with stable newest-first pages and no missing or duplicate displayed entries. _(ticket)_
- [ ] AC2: Show counts are exact across retained readable history, independent of loaded pages and selections, preserving the existing message-card/event counting semantics and zero counts. _(ticket)_
- [ ] AC3: The header uses one exact server-derived count of distinct readable outstanding question UUIDs across the entire lifecycle history, irrespective of subtype and beyond the first page. Answered, withdrawn, replaced and retired-recipient questions are excluded as today. No new readable subtype metadata or subtype payload reads are needed for the count; retain the existing lifecycle metadata rules. The independently supplied trierarch approval state is shown separately, never added to or subtracted from this total, and is clearly not an exact disjoint subtype breakdown. The question chip jumps to the oldest readable outstanding question, including an approval request; zero hides the chip. _(ticket)_
- [ ] AC4: A timeline page of up to 20 distinct message cards is retrieved in one bounded batch, keyed by message ID, without one console or core read per message; repeated IDs are deduplicated. _(ticket)_
- [ ] AC5: Filter changes, live events and Load older update the matching stream and counts without stale results; clearing the filter restores folding, message jumps and neighboring header/setup state remain correct. _(added, must)_
- [ ] AC6: Filtering, aggregation and batched cards retain fleet and read-reach boundaries, existing sealed payload handling and message-sheet behavior; hidden entries contribute neither to counts nor visible choices. _(added, must)_
- [ ] AC7: Database-side predicates, aggregates and bounded batch hydration are verified by integration tests against real Postgres with representative history; no client counting of loaded pages or N+1 backend query path. _(added, check)_

**Out of scope**
- A new Timeline design, new kinds or new message presentation. Keep #2151's established interactions.
- Changes to question lifecycle, retention policy, permissions, encryption or the message sheet's detail contract unrelated to the batch. Exact per-subtype counts and new readable approval-subtype metadata are expressly out of scope (owner notes for this replan).
- P1 concerns PR body guardrails; no PR body changes are part of this stage.

**Relevant code**
- `packages/common/src/schemas/history.ts`: existing Timeline and open-question page contracts; `history.test.ts` exercises their schemas.
- `packages/core/src/domain/shared/read-ship-timeline.ts`, `history.ts`, `packages/core/src/adapters/prisma/history.ts`: existing fleet-scoped naming/caused event queries, merge and cursor, batched event enrichment. Read reach currently filters only after the database page; the design must account for readable counts and filtered pages, not count hidden events.
- `packages/core/src/domain/shared/read-ship-open-questions.ts`, `packages/core/src/adapters/prisma/messaging.ts` and `history.ts`: reuse the existing lifecycle predicate and independent question read. The existing lifecycle predicate selects metadata IDs, with its existing clear-payload fallback; keep its lifecycle rules written once and scope readable reach before aggregation. Count each UUID once and return the oldest readable target as needed for the existing jump, regardless of subtype. Do not add a subtype marker or inspect sealed payloads. Preserve retirement's use of the existing predicate.
- `packages/core/src/adapters/trpc/fleet.ts`: fleet.shipTimeline, fleet.shipOpenQuestions, fleet.message routes; existing message detail supplies the card's payload, replies and delivery state. Design a bounded actual batch, not just parallel calls to singleton fleet.message.
- `packages/console/lib/ship.ts`, `packages/console/app/(console)/ships/[shipId]/ship-page.tsx`: URL filter state, infinite query, header, card IDs, jumps; the unfiltered history also feeds statusChangedAt and crew request state, so filtered entries cannot silently replace their source.
- `packages/console/features/ship/services/timeline-category.ts`, `timeline-stream.ts`: seven categories, current With rules, reply and card coalescing. One acceptance/card for a send to several ships, a hand can display both a card and delivery row, and nested replies count once. Counts currently accumulate before filters; preserve meaning rather than naive event-type totals. With options must not disappear merely because the matching ship is older or the selection filters it out. Moving the matching rules to the read must preserve direct, label/type and reply behavior.
- `packages/console/features/ship/hooks/use-ship-message-cards.ts`, `packages/console/lib/ship-message-card-read.ts`, `ship-message-cards.ts`: deduplicated IDs still produce individual console reads; reuse existing card projection and preserve independent card failure/retry, loading and live updates.
- `packages/console/features/ship/services/ship-needs.ts`: lower-bound count, ordinary question/approval split, oldest recipient and age, jump targets. Remove header dependence on question-card reads, including approval classification or classification errors. Use an exact combined total, preserve oldest readable target/age; only name one recipient when known for the entire set. Keep the trierarch approval state from crewRequest.approvals.open with a Setup jump when no independently known target exists. Do not imply disjoint counts.
- `packages/console/lib/live-fleet.ts`, `packages/console/features/ship/hooks/use-ship-schedules.ts`: live invalidation must reach filtered query variants and batches when concerned data changes.

**Reach**
- Fleet timeline read → fleet router → ship Timeline hook → ShipPageFor, timeline, header problem state and crew request/setup; API via tRPC, existing REST/MCP contract. Tests: common history.test.ts; core read-ship-timeline.test.ts, api.integration.test.ts, console-account.integration.test.ts, read-reach.integration.test.ts, history-read-audit-ship-history.integration.test.ts, REST/MCP endpoint tests; console timeline-stream unit tests and ship-timeline/ship-page stories.
- Independent open-question read → ship header needs; existing openQuestionsStatement also serves messaging retirement handling. Tests: core retire-questions.integration.test.ts, open-questions-plan.integration.test.ts, history-reads-sealed.test.ts, history-read-audit-ship-history.integration.test.ts; console ship-needs.test.ts and ship-header/need-chips/ship-page stories.
- Card read → ship Timeline; the previous header question-classification path no longer requires a card read; fleet.message remains independently used by the full message sheet and other callers, retaining its contract. Tests: console ship-message-cards.test.ts, fleet message/reach API integration tests, ship-timeline and ship-page stories.
- Category/filter rules → Timeline toolbar, URL selection, individual message/reply rows, folded and expanded stream. Tests: timeline-stream tests and ship-timeline/ship-page stories.

**How to reach it**

Sign in to the console, open a ship from Fleet overview, select Timeline (or navigate to /ships/<shipId>). Choose Show or With, use Load older, clear the filter; click header question chip and open a message card. Exercise both the unfiltered and filtered timeline, including direct URL navigation and live arrival. Inspect fleet.shipTimeline and batched console reads in an automated browser test.

**Test data needed**
- Fleet with target ship and two other ships, >40 retained events, rare category and With match older than the first page, including multi-recipient/reply and type-claim cases: created through test fixture/API.
- At least 20 distinct card messages on one page, repeated event references and a card that changes delivery state: created.
- More than 20 open questions including old ordinary questions, approval requests, answered/withdrawn/replaced questions and retired recipients: created. Include a first page of approval requests, ordinary questions later, duplicate UUIDs, and a hidden oldest candidate: assert one exact distinct readable count, oldest readable jump and no classification dependency. Test both sealed and unsealed fleets and trierarch state present/absent, including when its value overlaps the combined total; zero and loading/error states must not show a false zero or lower bound.
- Read-restricted caller and separate fleet, sealed and unsealed fixtures: created by integration fixtures; preserve existing read-reach and sealed-history tests.
- Existing story fixtures exercise folds, filters, question chips and cards. Browser QA should automate observable criteria; query plans and batch internals are integration checks.

**Designs**
- Existing ship-page design referenced by the current ship-page source, with existing Show/With, needs chips, loading/error/empty states and message jumps. No new linked design requested. Architect to specify wording that unmistakably includes approval requests in the combined question count and labels trierarch approval state separately. The presentation must retain accessible chip labels and keyboard operation.

**Read budget**
- Target 10,000,000 messages and 3,000 ships per fleet; each read has p95 <100 ms, p99 <500 ms and errors <1% per performance skill. Preserve indexed cursor pagination and bounded card hydration. Verify the combined question count and oldest target via the same lifecycle/reach rules at scale, not by scanning pages in the browser. Include database query-plan checks and measure the finished change on staging as the performance skill requires.

**Decision:** analyzed

```yaml
decision: analyzed
size: standard
```

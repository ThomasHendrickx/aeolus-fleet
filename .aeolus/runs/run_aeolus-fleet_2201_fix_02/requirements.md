## 🔍 Analyst

**Problem statement**
Operators inspecting busy ships get misleading history filter counts, incorrectly empty filtered first pages and incomplete question counts; message cards also create a read fan-out. The supplied checkout already has a separate paginated open-question read, so the original older-than-timeline symptom is partly addressed, but the header still derives its count and approval distinction from at most one page and individual card reads. This is a cross-layer core read change requiring design approval.

**Acceptance criteria**
- [ ] Show and With filter eligible timeline events at the server before pagination, so a rare kind or ship appearing only in older history is returned on its first filtered page; subsequent pages keep the same filters and newest-first order. _(ticket)_
- [ ] The Show menu displays accurate per-kind counts across all retained readable history for the relevant timeline, not just events loaded in the browser; loading another page does not inflate or change totals. _(ticket)_
- [ ] The header gets the exact server count of open questions independently of the timeline and its filters, including older unanswered questions and more than one page; answered, withdrawn or superseded questions and approval requests retain the established distinctions. _(ticket)_
- [ ] The cards associated with one timeline page are obtained by one batched read rather than a separate console read per message ID; the visible cards still render the correct message, payload and delivery information. _(ticket)_
- [ ] Counts, filtered pages and batches obey fleet scope, read reach, retention and sealed payload handling; they disclose no unreadable message or event. _(added, must)_
- [ ] With, Show, URL filter state, Load older, event folds, nested replies, jump-to-message/sheet fallback, and current-turn display continue to work; live events update affected loaded cards, totals and questions without resetting unrelated state. _(added, must)_
- [ ] Keep a single classification rule and reuse existing histories/paging and question lifecycle predicates; prove bounded page-level database/read work rather than a query per referenced message or scanning the entire result in the console. _(added, check)_

**Out of scope**
- Redesigning the Timeline or changing its existing category vocabulary, delivery guarantees, question lifecycle, sealing or retention policy.
- Unrelated PR-body guardrail issue P1; it is not a product change relevant to these reads.

**Relevant code**
- `packages/common/src/schemas/history.ts`: shipTimeline and shipOpenQuestions inputs/outputs currently page-shaped; shared contracts need review.
- `packages/core/src/adapters/trpc/fleet.ts`: shipTimeline, shipOpenQuestions, message and existing messageTaskAccess batch procedure. Preserve scope and output conversion.
- `packages/core/src/domain/shared/read-ship-timeline.ts`, `read-ship-open-questions.ts` and `history.ts` in the same directory: current reach checks happen after the adapter page. Counts/filtering must not leak rows or be distorted by inaccessible rows.
- `packages/core/src/adapters/prisma/history.ts`: existing timeline and openQuestions queries, batched party/label lookup, page shape. `packages/core/src/adapters/prisma/messaging.ts`: existing openQuestionsStatement defines lifecycle semantics; reuse rather than duplicate.
- `packages/console/app/(console)/ships/[shipId]/ship-page.tsx`, `packages/console/lib/ship.ts`: current unfiltered infinite timeline read; separate first page of open questions; individual message IDs combined for card hook; header and stream consumers.
- `packages/console/features/ship/services/timeline-category.ts`, `timeline-stream.ts`, `timeline-filter.ts`: seven Show categories, With matching, URL normalization, existing card-vs-row counting (including duplicate accepted events for label sends, type claims and pings), folds and reply nesting. Design must settle DB representation against these existing semantics, including category totals under With, while retaining alternatives in the Show menu; do not simply count raw event types.
- `packages/console/features/ship/services/ship-needs.ts`: distinguishes approvals from general questions using cards, shows a capped count with a plus sign, names the oldest question and supplies a chip target. Preserve presentation and targeting with exact total; respect existing sealed payload semantics.
- `packages/console/features/ship/hooks/use-ship-message-cards.ts`, `packages/console/lib/console-reads.ts`, `ship-message-card-read.ts`, `ship-message-cards.ts`: per-message console read and card projection; independent loading/retry and previous read reuse. Batch by page and retain individual card identity.
- `packages/console/lib/live-fleet.ts`: timeline/question/card invalidations, including message-specific cache keys. Adjust alongside any batch-key changes.

**Reach**
- Timeline read: common schema → core procedure → domain/history adapter → console useShipTimeline → ShipPageFor → Timeline toolbar, stream, header problem timing and message jump. The REST/MCP fleet procedure contracts and generated clients are also affected. Tests: packages/common/src/schemas/history.test.ts; packages/core/src/domain/shared/read-ship-timeline.test.ts; packages/core/test/history.integration.test.ts, api.integration.test.ts, read-reach.integration.test.ts, rest.integration.test.ts; packages/core/src/adapters/rest/rest-api.test.ts, mcp/mcp-endpoint.test.ts; packages/console/features/ship/services/timeline-category.test.ts, timeline-filter.test.ts, timeline-stream.test.ts; e2e/ship-page.e2e.test.ts, e2e/live-fleet.e2e.test.ts.
- Open questions: messaging openQuestionsStatement → history adapter and existing messaging consumers → read-ship-open-questions → fleet.shipOpenQuestions → useShipOpenQuestions → shipNeedsOf → ship header/report need chips and message jump. Tests: packages/core/src/domain/shared/read-ship-open-questions.test.ts; packages/core/test/retire-questions.integration.test.ts; packages/console/features/ship/services/ship-needs.test.ts; ship-page, ship-header, need-chips and ship-report-card stories; e2e/questions.e2e.test.ts; packages/console/lib/live-fleet.test.ts.
- Message card path: useShipMessageCards → console-reads → ship-message-card-read → existing message procedure and shipMessageCardOf; timeline and nested reply cards plus header chip metadata. Message sheet's single-message read remains a separate entry point; existing live-fleet invalidations refresh cards on delivery changes and session/visibility changes. Tests: packages/console/lib/ship-message-cards.test.ts, live-fleet.test.ts; ship-page stories; e2e/ship-page.e2e.test.ts, e2e/console-reads-apart.e2e.test.ts, e2e/console-reads-session-ended.e2e.test.ts, e2e/live-fleet.e2e.test.ts.

**How to reach it**
Sign into the Console and select a ship from Fleet; open Timeline. Select Show kinds and With ship, use Load older, inspect the header question chip and open a message card or reply. For read-contract tests invoke fleet.shipTimeline, fleet.shipOpenQuestions and the designated batch read with appropriate fleet:read reach.

**Test data needed**
- A ship with at least 40 retained events, including a rare category and a second ship present only beyond the first 20, with mixed message, delivery, turn and setup events (created).
- More than 20 unresolved questions, one old question and at least one answered, withdrawn/replaced question and approval request (created).
- One page containing several distinct message IDs, including direct and label/type sends, replies, pings and delivery changes, plus a sealed payload and restricted viewer for read-reach regression (created).
- Empty ship history and a ship whose loaded current turn is active (created).

**Designs**
- Existing docs/design/ship-page views referenced by timeline-category/stream; no new visual design requested. Preserve existing filter controls and accessibility, chip targets and focus behavior.

**Decision:** analyzed

```yaml
decision: analyzed
size: standard
```

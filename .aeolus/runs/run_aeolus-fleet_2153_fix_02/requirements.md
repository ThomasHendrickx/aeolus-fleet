## 🔍 Analyst

**Problem statement**

Operators looking at a ship's Timeline cannot tell who sent an incoming message if its row reads "Sent a message to <this ship>". A direct message must be described from the perspective of the ship whose page is open.

The supplied base already has direction-aware sentence logic and isolated tests; the reported symptom is therefore not established as a formatter defect on this revision. The gap is that the live ship-page scenario checks for an outgoing sentence but does not assert the incoming accepted-message row. Establish the defect or confirm it is already corrected end to end before changing production code.

**Acceptance criteria**
- [ ] AC1: For a direct message accepted from ship A to a different ship B, the MessageAccepted row on B's Timeline names A as the sender and reads "Received a message from A", rather than "Sent a message to B". _(ticket)_
- [ ] AC2: The same message's MessageAccepted row on A's Timeline reads "Sent a message to B", with B named as the recipient. An outgoing reply from B still reads as sent when viewed on B. _(added, must)_
- [ ] AC3: Incoming and outgoing accepted-message rows retain their existing ship-name rendering, message-opening action and separate delivery-state rows. _(added, must)_
- [ ] AC4: Existing ping and group-recipient formatting remains unchanged, and message direction continues to be determined by the viewed ship's ID rather than its display name. _(added, check)_

**Out of scope**
- Ship-page redesign (#2151); no layout change or redesign of the Timeline.
- Changes to message delivery semantics, persistence or routing unless a reproduced failure demonstrates incorrect party data entering this row.
- Changing the wording of separate delivery lifecycle events, message threads or ping rows.

**Relevant code**
- `packages/console/features/ship/services/timeline-sentence.ts`: MessageAccepted calls messageAccepted(entry, shipId); sender.id === shipId gives "Sent a message to"; otherwise it returns "Received a message from" with the sender. The icon follows the same direction.
- `packages/console/features/ship/services/timeline-sentence.test.ts`: already asserts both directions, a type recipient, pings and an incoming sender as a structured ship part.
- `packages/console/app/(console)/ships/[shipId]/ship-page.tsx`: passes the route's shipId into useShipTimeline and ShipTimeline.
- `packages/console/features/ship/ui/organisms/ship-timeline.tsx`: Row forwards that shipId to timelineSentence and renders the sentence plus the existing message action.
- `packages/console/features/ship/ui/molecules/sentence.tsx`: renders existing ship-name parts; reuse rather than adding another display mechanism.
- `packages/core/src/domain/shared/read-ship-timeline.ts`, `packages/core/src/domain/shared/history.ts`, and `packages/core/src/adapters/trpc/fleet.ts`: existing timeline read and named message parties. No new API field needed on current evidence.
- `e2e/ship-page.e2e.test.ts`: existing two-ship exchange creates the relevant incoming and outgoing messages but only waits for a row containing "Sent a message to" and an acknowledged row. It does not identify the incoming MessageAccepted row or check sender wording.

**Reach**
- `timelineSentence` → `ShipTimeline.Row` → `ShipTimeline` → `ShipPageFor` Timeline tab at `/ships/[shipId]`: unit tests in `packages/console/features/ship/services/timeline-sentence.test.ts`, Storybook cases in `packages/console/features/ship/ui/organisms/ship-timeline.stories.tsx`, live regression in `e2e/ship-page.e2e.test.ts`. The story has both incoming and outgoing fixture rows.
- `Sentence` also renders delivery history; do not change this shared renderer for this issue. Tests in `packages/console/features/ship/services/delivery-history.test.ts` and `packages/console/features/ship/ui/organisms/delivery-history.stories.tsx`.
- If party data is implicated, the existing read boundary is exercised by `packages/core/src/domain/shared/read-ship-timeline.test.ts` and `packages/core/test/history.integration.test.ts` (including named message parties).

**How to reach it**
In a signed-in console, send a normal direct message from A to B. Open B from the fleet view, select Timeline, and inspect the MessageAccepted row; open A and inspect the same message. Use the existing message-opening action to verify row identity. Check before B takes the message as well as after an acknowledgement, since a delivery lifecycle row alone would not prove the accepted-message wording.

**Test data needed**
- A signed-in fleet operator - existing (the E2E sign-in fixture).
- Two distinct crewed ships with different names, and a direct exchange - created using the existing crewedOverRest and send helpers in the two-ship exchange E2E scenario.
- The message and its delivery history - created during the exchange.

**Designs**
- None. The issue refers to #2151 as surrounding context, not a design specification. No new visual component is requested.

**Decision:** analyzed

**Size:** standard, because the formatter already implements the ticket expectation and the remaining question is whether a real end-to-end defect still exists. First extend the existing two-ship scenario to identify MessageAccepted by event type and sender/recipient words and verify both perspectives; avoid matching the delivery-received row. Verify that selecting the row opens that specific message. Run the formatter tests and the focused E2E scenario. If E2E fails, trace the actual route shipId and named message parties through the existing read/render pipeline and change only the proven cause, with a regression at the relevant boundary. If all assertions pass on the supplied base, record that the current revision already satisfies the ticket and retain the missing E2E regression coverage; do not manufacture a production change. No tests were executed during this analysis.

```yaml
decision: analyzed
size: standard
```
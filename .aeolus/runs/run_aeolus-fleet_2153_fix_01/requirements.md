## 🔍 Analyst

**Problem statement**
A console operator reported that a ship's Timeline describes an incoming message as sent to the ship itself, hiding the actual sender. The supplied base already implements the expected directional sentence, so the report is not a confirmed current source defect; the browser-level acceptance coverage is incomplete and should be made precise.

**Acceptance criteria**
- [ ] AC1: On the recipient ship's Timeline, the MessageAccepted row for a direct message from a different ship reads 'Received a message from <sender name>'. _(ticket)_
- [ ] AC2: On the sending ship's Timeline, the same direct message reads 'Sent a message to <recipient name>', and its row opens the corresponding message. _(added, must)_

**Out of scope**
- Ship page redesign (#2151), unrelated message types, API/schema changes, and delivery/acknowledgement semantics.

**Relevant code**
- `packages/console/features/ship/services/timeline-sentence.ts`: `messageAccepted` compares the actual message sender ID with the page ship ID; incoming uses sender name, outgoing uses recipient name. This is already present on the supplied head (58fab0a6).
- `packages/console/features/ship/services/timeline-sentence.test.ts`: existing tests for incoming, outgoing, group messages and ping; includes sender sentence parts.
- `packages/console/features/ship/ui/organisms/ship-timeline.tsx`: passes the page ship ID to the formatter and renders the sentence inside the existing message-opening row.
- `packages/console/app/(console)/ships/[shipId]/ship-page.tsx`: passes the route ship ID to ShipTimeline.
- `packages/core/src/adapters/prisma/history.ts`: timeline read resolves message.sender from message.senderShipId. `packages/core/test/history.integration.test.ts` verifies the history includes the parties.
- `e2e/ship-page.e2e.test.ts`: existing two-ship exchange asserts only a generic outgoing phrase and acknowledgement, not the inbound MessageAccepted row or exact sender/recipient names.

**Reach**
- `timelineSentence` ← `ShipTimeline.Row` ← `ShipTimeline` ← the ship page at /ships/[shipId], Timeline tab. The only production consumer is this row. Relevant tests: timeline-sentence.test.ts, ship-page.e2e.test.ts, ping.e2e.test.ts, ship-schedules.e2e.test.ts. Storybook ship-timeline.stories.tsx exercises the same UI.

**How to reach it**
Sign in to the console; send a direct message from planner to scout using the ship API (before receiving or acknowledging it); open scout's ship page and the Timeline tab. Check the MessageAccepted row for that message, not a subsequent DeliveryReceived row. Open planner's Timeline to check the opposite perspective.

**Test data needed**
- Two distinct crewed ships with known names and an authenticated console viewer allowed to read both histories, plus one direct message created by the suite: created using the existing crewedOverRest and signedInPage fixtures.
- A reply can exercise both directions in the same page, using the existing exchange scenario.

**Designs**
- None. Existing Timeline row structure, message-opening behavior and direction indicators remain unchanged.

**Changes**
- `e2e/ship-page.e2e.test.ts`: extend the existing two-ship exchange to assert the exact inbound and outbound MessageAccepted sentences, selecting rows by event type, and demonstrate the matching message opens. The existing formatter should be preserved as it already expresses the required behavior; do not change production code unless a focused test reproduces an actual discrepancy.

**Test plan**
- Unit: run timeline-sentence.test.ts, including the incoming, outgoing, group and ping cases. The incoming test already asserts the ticket copy.
- Integration: run history.integration.test.ts for sender/recipient projection.
- E2E: extend the existing exchange test with AC1 and AC2; verify against the supplied base before assuming a fix is needed. If the regression passes unchanged, retain the strengthened test rather than inventing a cause. If it fails for a reason outside the identified test-only scope, return the evidence for further design.
- Looks: none (copy correctness and row interaction only).

**Decision:** analyzed

```yaml
decision: analyzed
size: small
```
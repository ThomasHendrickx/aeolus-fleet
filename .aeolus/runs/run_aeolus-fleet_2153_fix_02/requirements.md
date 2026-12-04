## 🔍 Analyst

**Problem statement**

On a ship's Timeline, an accepted incoming direct message must identify its sender rather than read as if the viewed ship sent the message to itself. The current base already contains direction-aware formatting and a named-party read model. The previous implementation was blocked by an E2E-first plan, not by evidence of a production defect. The Lead's step 3 decision requires unit-first verification, reserving live verification for CI or an authorized QA stage.

**Acceptance criteria**
- [ ] AC1: A MessageAccepted row on the distinct recipient's Timeline names the sender and reads "Received a message from A". _(ticket)_
- [ ] AC2: The sender's Timeline describes the same accepted message as sent to B, and B's outgoing reply remains outgoing. _(added, must)_
- [ ] AC3: Both rows preserve ship-name rendering, message-opening and distinct delivery-state rows. _(added, must)_
- [ ] AC4: Ping and group-recipient wording remain unchanged; direction uses viewed ship ID. _(added, check)_

**Out of scope**
- The ship-page redesign (#2151), unrelated timeline wording and layout; no new feature.
- Changes to message routing, persistence or delivery semantics absent a reproduced defect at that boundary.
- Changing the workflow profile, or implementor editing or executing QA-owned E2E, per step 3 Lead decision.

**Relevant code**
- `packages/console/features/ship/services/timeline-sentence.ts`: MessageAccepted delegates to messageAccepted; compares actual message sender.id with viewed shipId, produces sender/recipient ship parts, and selects direction icon. No defect established here by inspection.
- `packages/console/features/ship/services/timeline-sentence.test.ts`: independent outgoing and incoming fixtures, type recipient, ping and structured sender cases exist; missing a single two-message exchange evaluated against BOTH page IDs using the same accepted event and message IDs. DeliveryReceived can have identical wording, so discriminate event type.
- `packages/core/src/domain/shared/read-ship-timeline.test.ts`: existing real use-case/in-memory fixture checks the named sender and recipient on the recipient page and event inclusion on the sender page separately. Missing same accepted event with matching IDs and parties read on both timelines for the original message and reply. Extend existing historyScenario rather than adding a parallel harness.
- `packages/core/src/domain/shared/read-ship-timeline.ts`, `packages/core/src/domain/shared/history.ts`, `packages/core/src/adapters/trpc/fleet.ts`: current read boundary. No new field justified.
- `packages/console/lib/ship.ts`: useShipTimeline takes shipId. `packages/console/app/(console)/ships/[shipId]/ship-page.tsx`: calls it with route shipId, passes shipId to ShipTimeline, and supplies openMessageAt.
- `packages/console/features/ship/ui/organisms/ship-timeline.tsx`: Row receives shipId, renders timelineSentence parts with Sentence, distinguishes entry.type via data-type and opens entry.message.id with the existing button. No console DOM unit testing pattern was found; do not add a UI testing dependency or production abstraction merely to test an unchanged row.
- `packages/console/features/ship/ui/molecules/sentence.tsx`: established ship-part rendering, reused unchanged.
- `e2e/ship-page.e2e.test.ts`: two-ship exchange exists but broad outgoing assertion does not isolate incoming MessageAccepted. Live coverage remains outstanding.
- `.aeolus/workflow.yml`: only unit test project is configured for stages; integration and E2E belong to CI. The step 3 Lead explicitly rules out an E2E gate in implementation.

**Reach**
- timelineSentence → ShipTimeline.Row → ShipTimeline → ShipPageFor, Timeline tab at /ships/[shipId]. Existing tests: `packages/console/features/ship/services/timeline-sentence.test.ts`; UI stories `packages/console/features/ship/ui/organisms/ship-timeline.stories.tsx`; live scenario `e2e/ship-page.e2e.test.ts`.
- Sentence also renders delivery history and should not change: `packages/console/features/ship/services/delivery-history.test.ts` and `packages/console/features/ship/ui/organisms/delivery-history.stories.tsx`.
- readShipTimeline → fleet tRPC → useShipTimeline → ship page. Existing tests: `packages/core/src/domain/shared/read-ship-timeline.test.ts` and `packages/core/test/history.integration.test.ts`. Preserve other read-reach, paging and named parties.
- openMessageAt also serves the message list, ship way and schedules; do not change it for an unproven row defect.

**How to reach it**
In a signed-in console, send a direct message from A to distinct B; inspect the Timeline on B and A, then have B reply and inspect both again. Select the accepted message row, not DeliveryReceived, and verify the message opened is the one selected. Inspect before and after receipt/acknowledgment.

**Test data needed**
- Signed-in operator: existing (E2E fixture).
- Two differently named crewed ships: created with existing two-ship fixture; core unit historyScenario has scout and planner.
- Two messages with separate IDs and any delivery events: created by the exchange.

**Designs**
- None. #2151 is contextual rather than a specification for this change.

**Implementation and verification plan**
1. Unit-first: use the configured unit project; extend the existing timeline formatter test with both page perspectives for the same accepted event and distinct reply event, each with faithful actor/ship and sender/recipient data. Assert structured ship parts, direction words and icons in all four cases, retaining existing delivery, ping and type-recipient assertions. Include separate delivery event assertions so the accepted-message check cannot be satisfied by a delivery event.
2. Extend existing read-ship-timeline unit fixture to send both directions, find each accepted event by message ID and event type in each ship's timeline and assert identical event identity and named sender, recipient and message ID regardless of viewed ship. Check distinct delivery-state entries wherever the fixture supports them. Exercise existing read-reach and pagination tests, without modifying contracts.
3. Run focused unit tests and configured unit gate. If a meaningful red scenario reproduces a defect, fix the narrow proven boundary test-first and rerun it. If green, retain meaningful regression coverage only; do not manufacture a production edit or a red test. Report actual outputs and evidence. Static inspection of button and structured renderer is supporting evidence, not confirmation of interaction.
4. Live verification is a separate authorized QA/CI activity, not an implementation prerequisite or instruction to change the QA suite. The existing broad E2E checks are inadequate for AC1-3; a live check must isolate MessageAccepted, inspect both perspectives and the reply, verify structured ship-name display and open the correct message, and distinguish delivery events. If no authorized path exists, report this evidence as outstanding rather than marking AC1-3 met on unit results alone. No tests executed in this analyst stage.

**Decision:** analyzed

**Size:** standard (unit read and renderer boundaries plus separate live evidence; do not presume a production change).

```yaml
decision: analyzed
size: standard
```
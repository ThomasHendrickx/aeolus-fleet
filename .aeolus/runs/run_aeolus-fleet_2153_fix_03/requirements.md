## 🔍 Analyst

**Problem statement**
The console makes inbound messages appear self-addressed if the receiving ship's Timeline says 'Sent a message to <viewed ship>'. At the supplied HEAD, the formatter already implements the expected incoming sentence, so there is no confirmed production root cause. The end-to-end suite does not specifically assert the inbound MessageAccepted row.

**Acceptance criteria**
- [ ] AC1: On the receiving ship's Timeline, a direct message from another ship names the sender and reads as received from it. _(ticket)_
- [ ] AC2: On the sender's Timeline the same message reads as sent to the recipient; either row opens the same message. _(added, must)_

**Out of scope**
- Ship page redesign #2151; unrelated delivery states, pings, group sends, true self-sends, and schema changes.

**Relevant code**
- `packages/console/features/ship/services/timeline-sentence.ts`: messageAccepted compares message.sender.id to viewed shipId; inbound branch already says 'Received a message from ' and names sender. Icon uses same predicate.
- `packages/console/features/ship/services/timeline-sentence.test.ts`: incoming, outgoing, grouped and ping sentence assertions, including sender as structured ShipName.
- `packages/console/features/ship/ui/organisms/ship-timeline.tsx`: forwards viewed ID, renders Sentence and row action.
- `packages/console/app/(console)/ships/[shipId]/ship-page.tsx`: passes route ID to timeline query and component.
- `packages/core/src/domain/shared/read-ship-timeline.ts`, `read-ship-timeline.test.ts`, `packages/core/test/history.integration.test.ts`: projection of message sender and recipient, with core tests for parties.
- `e2e/ship-page.e2e.test.ts`: two-ship exchange only checks outbound wording and acknowledgement, not the inbound MessageAccepted row.

**Reach**
- timelineSentence ← Row ← ShipTimeline ← ShipPageFor (/ships/:shipId Timeline, both viewpoints); tests: timeline-sentence.test.ts, ship-timeline.stories.tsx, e2e/ship-page.e2e.test.ts, e2e/ping.e2e.test.ts, e2e/console-guide-phone.e2e.test.ts. ShipTimeline also appears in the docs/design/linear-demo mockup.

**How to reach it**
Send planner → scout with the existing API fixture. View scout's Timeline and identify MessageAccepted by data-type (not DeliveryReceived, which can have the same wording). View planner's Timeline and open the corresponding message row on each page.

**Test data needed**
- Two distinctly named crewed ships, a signed-in console viewer, direct text message: created by existing e2e/ship-page.e2e.test.ts API and browser helpers.
- Formatter regression fixtures: existing.

**Designs**
- None linked; docs/design/README.md ShipTimeline requires parties rendered with ShipName and message rows opening their message.

**Decision:** analyzed

```yaml
decision: analyzed
size: standard
```

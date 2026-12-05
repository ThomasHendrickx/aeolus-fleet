## 🧐 Reviewer (round 1)

**Verdict:** request-changes
**Commit:** e340f6057ddf1f678b60422c5c58d3e1d56162ed

The change adds tests only (commit 4561213f8). No production code changed. Reading the current formatter (`timeline-sentence.ts:144-158`, icon at `:471-473`) and the read model (`history.ts`), direction already comes from `message.sender.id` compared with the viewed ship's id. The unit tests do not reproduce the reported symptom. The PR must say so plainly: the symptom was not reproduced and is not "fixed".

**Acceptance criteria**
- [x] AC1: A MessageAccepted row on the recipient's Timeline names the sender: code `packages/console/features/ship/services/timeline-sentence.ts:157` (`Received a message from` + `ship(sent.sender)`), icon `:473`. Tests: `timeline-sentence.test.ts` "words the same accepted message and its reply from each ship perspective" (the `onScout` and `onPlanner` received cases) and `read-ship-timeline.test.ts` "reads the same accepted message and reply with named parties on both timelines" (the same event, with sender and recipient named, on both timelines). End to end: none (QA off: stages run `tests: [unit]`, `qaTests: []`). Judged from the traced path: ship-page route shipId, then `ShipTimeline`, then `Row`, then `timelineSentence(entry, { shipId })` (`ship-timeline.tsx:88`).
- [x] AC2: The sender's Timeline says sent to B, and B's reply stays outgoing: code `timeline-sentence.ts:152-155`. Tests: the same two new cases (`original` on planner, `reply` on scout, both `icon: 'sent'`).
- [ ] AC3: Both rows keep ship-name rendering, message-opening and separate delivery-state rows. Ship-name parts: `timeline-sentence.test.ts` (structured `{kind:'ship'}` parts). Separate delivery rows: `read-ship-timeline.test.ts` (DeliveryHanded and DeliveryAcknowledged ids differ from the accepted event's id). **Message-opening has no test**: `ship-timeline.tsx:126` `onOpenMessage(message.id)` is covered by no unit test, story play or e2e assertion. `e2e/ship-page.e2e.test.ts:192` opens the sheet from the Messages tab, not from a Timeline row. See B1.
- [x] AC4: Ping and group-recipient wording stay the same, and direction uses the viewed ship's id: code `timeline-sentence.ts:149-155`. Tests: the existing ping and type-recipient cases in `timeline-sentence.test.ts`, plus the new two-id cases (a `check` criterion).

**Blocking**
- **B1** `packages/console/features/ship/ui/organisms/ship-timeline.tsx:126`: AC3 (must) needs message-opening proven, and nothing tests that a Timeline row opens its message. The same organism-level gap leaves AC1 proven only below the `Row` (no test shows `Row` passing the viewed ship's id to the sentence). Compliant fix, test only and in scope: add a story with a `play` function to `packages/console/features/ship/ui/organisms/ship-timeline.stories.tsx`, using the pattern that file already has (`storybook/test` `expect`, `fn`, `within`; see `OwnerRetired`, line 25). Render the recipient ship's timeline (`shipId` = the recipient) with an incoming `MessageAccepted` and a `DeliveryHanded` for the same message. Assert:
  - the accepted row (`data-type="MessageAccepted"`) reads "Received a message from <sender>" with the sender as a ship link;
  - the delivery row is a separate row with its own `data-type`;
  - clicking the accepted row calls `onOpenMessage` with that message's id.

  This adds no dependency, because the `console:stories` project already exists (`vitest.config.ts:137`). Stages run only the unit layer, so CI runs this story. Say so in `implementation.md` and do not report it as passing until it has been seen to run.

**Suggestions**
- The PR body should say the reported symptom was not reproduced by unit tests against the current base, and that the existing code already handles direction. The report may have come from the #2151 redesign. Closing the issue as not reproduced, or keeping it open for live confirmation, is the maintainer's call.
- `e2e/ship-page.e2e.test.ts:187` filters on the substring "Sent a message to". That filter cannot tell an incoming row from an outgoing one. This is a follow-up for whoever owns the e2e suite. It is not part of this change.

**Looked at**
- correctness: traced `timelineSentence` for MessageAccepted, its icon, delivery events and the ping and group branches. Also traced `Row` and `ShipTimeline` shipId forwarding and `partiesOf` in `history.ts`. No production change, and no defect found in the existing path. The new test fixtures are correct: the actor and ship match the sender and recipient, and the event types are told apart.
- reuse-placement: the two new tests extend the existing `describe` blocks and fixtures (`anEntry`, `planner`/`scout`, `fromPlanner`/`fromScout`, `plainText`; `scene.send/receive/ack`, `timelineOf`), with no parallel harness and no new helpers.
- tests: ran `npx vitest run --project '*:unit'` on `timeline-sentence.test.ts`, `read-ship-timeline.test.ts` and `delivery-history.test.ts` at e340f6057: 3 files, 186/186 passed. `eslint` on both changed files passed. The new assertions would fail if direction used `actor` or `ship` instead of `message.sender`, or used the wrong page id. Message-opening is untested (B1).
- accessibility: not applicable. No UI code changed.
- api: not applicable. No interface changed.
- project-rules: went over the AGENTS.md conventions one at a time on the added lines (`git diff -U0`): no em dashes, English and domain words (ship, delivery, timeline), no `any`, no eslint-disable, no new rules or files outside the tests. Findings: none.

```yaml
decision: changes
blocking: [B1]
```

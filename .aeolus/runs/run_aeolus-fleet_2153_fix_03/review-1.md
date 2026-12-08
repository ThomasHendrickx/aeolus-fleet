## 🧐 Reviewer (round 1)

**Verdict:** approve
**Commit:** 3fe6b9c6a7225d291c8d7f6a583edbe80fee86f8

The change adds tests only. The formatter at the base already words an accepted direct message from the viewed ship's side, and the change pins that behaviour from both ships' Timelines. No production code changed, and none needed to: the receiving page's `MessageAccepted` row says "Received a message from <sender>".

**Acceptance criteria**
- [x] AC1: On the receiving ship's Timeline, a direct message from another ship names the sender and reads as received from it. Code: `packages/console/features/ship/services/timeline-sentence.ts:144-157` (`messageAccepted` compares `message.sender.id` with the viewed ship id and otherwise says "Received a message from " plus the sender as ShipName) and `:469-473` (icon `received`). The viewed id comes from the route through `ship-page.tsx` into `ShipTimeline` and `Row`. Test: `timeline-sentence.test.ts` "names the other ship on each timeline for the same accepted direct message" (sentence, tone and icon on scout's page), plus `e2e/ship-page.e2e.test.ts:208-222`, which finds scout's `MessageAccepted` row by `data-type` and checks its wording. End to end: none (QA off); the extended scenario is for CI, judged here from the code traced.
- [x] AC2: On the sender's Timeline the same message reads as sent to the recipient; either row opens the same message. Code: `timeline-sentence.ts:152-155` (sender branch: "Sent a message to " plus the recipient), `ship-timeline.tsx` `Row` (a row with a message is a button calling `onOpenMessage(message.id)`), `ship-page.tsx:99-104` (`openMessageAt` puts `?message=<id>` in the URL, which opens the MessageSheet). Test: the same unit test (planner's page: "Sent a message to scout", icon `sent`), and `e2e/ship-page.e2e.test.ts:208-222`, which opens the accepted row on each ship's page and waits for the same payload in the sheet and `?message=<asked>` in the URL. End to end: none (QA off); judged from the code traced.

**Blocking**
- none

**Suggestions**
- The issue reported a reading the base code does not produce. If the report came from a self-send, a group send or the delivery rows ("Took a message from ..."), the reporter may still see it. Worth a note in the PR body that no defect was reproduced, so the owner can close the issue or say where they saw it.

**Looked at**
- correctness: the two changed test files; traced `messageAccepted`, the icon choice, `deliveryAct` (delivery rows on the same page with similar wording), `Row` and `openMessageAt`/`pathOf`. The e2e loop's `.last()` on a newest-first list picks the oldest matching row, which is the `MessageAccepted` row, and the `data-type` check guards it; Playwright's case-insensitive `hasText` cannot match the scout's reply rows ("Sent a message to planner", "Received a message from scout"). Each `page.goto` drops the earlier `?message=` so the sheet starts closed. Timeline is the default tab, so the expected URL `local-path/<id>?message=<id>` is exact. The planner's timeline holds the accepted event because it is caused by the planner (`history.integration.test.ts` "events naming it or caused by it").
- reuse-placement: no new functions, constants, types or components; the unit test reuses the file's `onScoutsPage`, `anEntry`, `plainText` and fixtures, and the e2e reuses the scenario's ships, page and message.
- tests: the unit test fails if either direction branch or the icon predicate is reverted. Ran `vitest run --project '*:unit' packages/console/features/ship/` at 3fe6b9c6: 10 files, 240 passed, 0 failed. ESLint on both changed files: clean. End-to-end specs not run (stage rule).
- accessibility: not applicable (no UI code changed).
- api: not applicable (no interface changed).
- project-rules: AGENTS.md conventions over the added lines, one pass each: npm only: none; English: none; no em dashes: none; domain language (ship, message, delivery): none; architecture rules (packages, ports and adapters, tRPC, fleet_id, ids): none, tests only; skills/test conventions (behaviour-driven Given/When/Then in the unit test): none; no `any` or eslint-disable: none. The red-first rule does not apply: no production code changed.

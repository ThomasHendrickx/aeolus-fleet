## 🧐 Reviewer (round 1)

**Verdict:** approve
**Commit:** e907166c617f86e5f1162d4bba459658a3d476b9

**Acceptance criteria**
- [x] AC1: On the recipient ship's Timeline, the MessageAccepted row for a direct message from a different ship reads 'Received a message from <sender name>'. Code: `packages/console/features/ship/services/timeline-sentence.ts` `messageAccepted` (sender id differs from the page ship: "Received a message from " + ShipName of `message.sender`), rendered by `ShipTimeline` with the route ship id (`app/(console)/ships/[shipId]/ship-page.tsx`, `shipId={shipId}`). Tests: unit `timeline-sentence.test.ts` "says the ship received a message" (ran, passed); end to end `e2e/ship-page.e2e.test.ts` exchange scenario now asserts the exact sentence `Received a message from planner· <suffix>` on scout's page and `data-type="MessageAccepted"` on that row (end to end: QA / CI, not run in this stage).
- [x] AC2: On the sending ship's Timeline, the same direct message reads 'Sent a message to <recipient name>', and its row opens the corresponding message. Code: same `messageAccepted` (sender is the page ship: "Sent a message to " + recipient ShipName); `ShipTimeline.Row` renders a message row as a button calling `onOpenMessage(message.id)`, wired to `openMessageAt` on the ship page. Tests: unit "says the ship sent a message to a ship" (ran, passed); end to end exchange scenario asserts the exact sentence `Sent a message to scout· <suffix>` on planner's page, the MessageAccepted type, clicks the row, and checks the sheet shows the payload and the URL carries `message=<asked id>` (end to end: QA / CI, not run in this stage).

**Blocking**
- None.

**Suggestions**
- The strengthened browser scenario has not been run by any stage yet (end-to-end specs run only in QA/CI). I traced the DOM it relies on: `Sentence` renders text spans plus `ShipName`, whose suffix is `<span aria-hidden>· </span>` + the last 4 id characters, so the element's text content is exactly `Received a message from planner· abcd` (the `uppercase` class is CSS only and does not affect Playwright text matching), the exact match lands on the sentence span only, and the MessageAccepted row's ShipName has no `href`, so clicking the row's centre opens the message rather than navigating. CI's e2e run must still confirm it.
- The ticket's report (an incoming message read as "Sent a message to <this ship>") is not reproduced on the base: the formatter already distinguishes direction. If the reporter saw it on a deployed console, that build may predate the formatter's direction check; worth a note on the issue when the PR closes it.

**Looked at**
- correctness: the changed scenario (`e2e/ship-page.e2e.test.ts:184-206`) against `timeline-sentence.ts` `messageAccepted`, `ShipTimeline.Row`, `Sentence`, `ShipName`, and the ship page's default tab (Timeline) and `openMessageAt`; locators match one row each (scout's reply reads "Sent a message to planner" on scout's page and "Received a message from scout" on planner's page, so no strict-mode clash); relative `page.goto` paths are already used in this file; switching from the Messages tab click to `page.goto(...?tab=messages)` keeps the remaining assertions on scout's page. No production code changed.
- reuse-placement: no new functions, constants, types or components; the scenario reuses the existing fixtures (`crewedOverRest`, `signedInPage`, `messageRow`, `sentSchema`) and test ids.
- tests: the scenario would fail if the formatter used the recipient as the sender or the wrong page perspective (exact sentence on both pages plus event type), and if the row stopped opening its message (sheet payload and `message=` URL). Ran at e907166c6: `npx vitest run --project console:unit packages/console/features/ship/services/timeline-sentence.test.ts`: 126 passed, 0 failed; by name "says the ship received a message" and "says the ship sent a message to a ship" passed. `npx tsc --noEmit -p tsconfig.json` (root project, includes `e2e/**`): no errors. `npx eslint e2e/ship-page.e2e.test.ts`: clean. End-to-end specs not run (QA's).
- accessibility: not applicable (test-only change, no UI touched).
- api: not applicable (no interface changed).
- project-rules: one pass per AGENTS.md convention over the 19 added lines: npm only: none; English: none; no em dashes: none (grep of added lines found none); domain language (ship, message, timeline): none; architecture rules (no production code): none; test conventions of aeolus-fleet-testing (test in a Vitest project, no vi.mock/vi.fn, commit type `test(console)` touches only tests so no `(red)` pairing needed): none; no `any`, no eslint-disable: none. Knowledge files: none created or edited in the worktree.

```json
{
  "task": "run-aeolus-fleet-2153-fix-01-78ae56-3-review",
  "issue": "https://github.com/ThomasHendrickx/aeolus-fleet/issues/2153",
  "status": "done",
  "runId": "run_aeolus-fleet_2153_fix_01",
  "step": 3,
  "stage": "review",
  "decision": "approve",
  "summary": "Approve: the exchange scenario now asserts exact directional MessageAccepted sentences on both ships' Timelines and opening the message; formatter unit tests pass; no blocking items.",
  "commit": "e907166c617f86e5f1162d4bba459658a3d476b9",
  "blocking": [],
  "criteria": [
    {
      "id": "AC1",
      "criterion": "On the recipient ship's Timeline, the MessageAccepted row for a direct message from a different ship reads 'Received a message from <sender name>'.",
      "met": true,
      "evidence": "timeline-sentence.ts messageAccepted (sender differs from page ship) with ShipTimeline given the route shipId; unit 'says the ship received a message' passed at e907166c6; e2e/ship-page.e2e.test.ts asserts the exact sentence and MessageAccepted type on scout's page (end to end: QA / CI)."
    },
    {
      "id": "AC2",
      "criterion": "On the sending ship's Timeline, the same direct message reads 'Sent a message to <recipient name>', and its row opens the corresponding message.",
      "met": true,
      "evidence": "timeline-sentence.ts messageAccepted (sender is page ship) and ShipTimeline.Row button calling onOpenMessage(message.id) wired to openMessageAt; unit 'says the ship sent a message to a ship' passed at e907166c6; e2e asserts exact sentence, type, click opens sheet with payload and message= URL on planner's page (end to end: QA / CI)."
    }
  ],
  "findings": [],
  "worktree": [],
  "pitfalls": {
    "applied": [],
    "repeated": []
  },
  "notes": [
    "The strengthened browser scenario has not been run by any stage; CI's e2e run must confirm it. DOM traced: sentence text content is 'Received a message from planner· <suffix>' and the row's ShipName has no href."
  ]
}
```

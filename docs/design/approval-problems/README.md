# Asking failures and rejected answers in the crew status approvals

Design for [issue 2138](https://github.com/ThomasHendrickx/aeolus-fleet/issues/2138). Purpose approved by Thomas; the seven questions (section 3) answered through orchestrator-1. The detailed design (section 4) follows the answers and is proposed for approval, with the mockups (section 5) as the acceptance criteria of the console part. Design only: nothing is built until it is approved.

## 1. Purpose

A failed approval ask or a rejected answer is stored in core's crew status and shown in the console, so a stuck ship is visible. Today a trierarch that cannot ask a ship's owner, or that refuses an answer, can only log it on its computer: the ship's request stays open and the console shows nothing. The trierarch then raises its minimum core and reports them ([aeolus-fleet-trierarch#697](https://github.com/ThomasHendrickx/aeolus-fleet-trierarch/pull/697) is the context).

Done means: common accepts and refuses the new field by shape, core stores and reads it with the crew status, and the console shows it on the ship (the issue's criteria), all from the answers below.

In: the field in `approvals`, its lifetime and repeats, what a cause may say, where the console shows it.

Not in it: what the trierarch does about a failure (retry, withdraw, ask afresh: [approval path 4.3](../approval-path/README.md#43-asking-and-taking-the-answer-trierarch-plugin-scripts)), the checks an answer must pass ([4.1](../approval-path/README.md#41-the-approval-request-and-its-answer-common-core)), an agent or app owner's own failures (4.4: the plugin reports those on its own ship), any action by core on them.

## 2. Lessons to check against

| # | Lesson | Source |
| --- | --- | --- |
| L1 | The approval record is the crew status `approvals`: `{ open, recent }`, the last 20 outcomes (allowed-once, allowed-session, denied, not-asked, withdrawn). Core stores it with the status and never acts on it. | [Approval path 4.8](../approval-path/README.md#48-the-record-ap10-core-and-trierarch), AP10 |
| L2 | The trierarch reports `asking its owner failed: <cause>` while a send or the whoami before it fails, and `answer not counted: <the failed check>` when an answer fails a 4.1 check; the request stays open in both. Thomas decided on trierarch#697 that both go into the crew status `approvals` beside the outcomes, visible on the ship in the console, and never into the session's own report. | Approval path 4.1, 4.3; trierarch#697 |
| L3 | `approvalsStatusSchema` in common 0.50.0 is a plain `z.object`: core strips any other key without refusing it, so a trierarch on an older core loses the field silently. The trierarch checks a minimum core version at start. | `common/src/schemas/approvals.ts`; [0049](../../decisions/0049-release-trains.md) |
| L4 | Earlier crew status fields keep the last 20 as history (guard refusals, approval outcomes), stored as JSONB on the crew request: an omitted value is unknown, a new settings version, give-back, new assignment and release clear it, and a change of it alone records `CrewStatusChanged`. | [Guard 4.8](../guard/README.md#48-what-is-visible-core-2070-trierarch-617), PR #2133, `crew-request.ts` |
| L5 | A person is never named down the chain: `decidedBy` for a person is the kind alone; a ship sees no more of its chain than its reach. The message thread holds who sent what, to the fleet's retention. | Approval path 4.1, AP11; [0045](../../decisions/0045-owners.md) |
| L6 | The trierarch masks known secrets in what it reports, as it masks its views; payloads are at most 256 KB. | Approval path 4.1 (`action`); [0006](../../decisions/0006-payload-limit.md) |
| L7 | The ship page's crew request card already shows the guard: Rule set, Guard and Refusals as a count ("see session activity"). The console shows no approvals yet (#2133 left them API only). | `crew-request-card.tsx`; Guard Q13, Q15 |
| L8 | Aeolus adds no protective rules and acts on no report: visibility is the whole job. | [0016](../../decisions/0016-no-policy.md) |
| L9 | Before 1.0.0, keep designs minimal: no compatibility layers. | [0013](../../decisions/0013-breaking-changes-before-1-0.md) |
| L10 | A guarantee without a test does not exist. | [0014](../../decisions/0014-tests-from-scenarios.md) |

## 3. Questions

Each question has its context, the options, the pick and why. Each goes to Thomas as its own card; the answers land here.

### A1. What carries a failure

Context: `approvals` holds `open` (a count) and `recent` (final outcomes). An asking failure or a rejected answer happens while the request stays open, so it is no outcome (L1, L2).
Options:
1. A new list `problems` beside `recent`, the last 20: `{ at, action, kind: "asking-failed" | "answer-not-counted", cause }`, with `action` and `trigger` shaped as in `recent`.
2. Two new outcomes in `recent`.
3. A problem on each open request, which means listing the open requests, not just counting them.
None of these.
Pick: 1. It keeps `recent` the record of what was decided, needs no list of open requests, and is the shape the issue and the trierarch already expect.
Answer: option 1 (orchestrator-1). Decision: a list `problems` beside `recent`, the last 20, each `{ at, action, kind: "asking-failed" | "answer-not-counted", cause }`, with `action` and `trigger` shaped as in `recent`.

### A2. How long an entry stays

Context: an asking failure can clear on the next pass; a rejected answer is an event, possibly a spoofing attempt (L2, L5).
Options:
1. History: the last 20, kept after its request is sent, answered or ended, as `recent` and the guard's refusals are (L4); the console shows when each happened, and `open` says whether anything still waits.
2. Current only: the trierarch drops an entry once its request is sent, answered or ended.
3. History with a flag per entry saying whether its request is still open, which the trierarch updates.
None of these.
Pick: 1. It matches every earlier crew status list, keeps a rejected answer visible after the request moves on, and asks the trierarch for no bookkeeping beyond appending.
Answer: option 1 (orchestrator-1). Decision: `problems` is a history of the last 20, kept after its request is sent, answered or ended; the console shows when each happened, and `open` says whether anything still waits.

### A3. A failure that repeats

Context: the trierarch retries a failed send on every pass with the same uuid and key (4.3); a fleet that stays down fails every pass.
Options:
1. One entry per request and kind: `at` is the latest, `firstAt` the first, `count` the number of times; the cause is the latest.
2. Every failure its own entry.
3. The first failure only, until the request moves on.
None of these.
Pick: 1. With 2, one retrying request pushes every other entry out within 20 passes; with 3, the cause shown can be stale.
Answer: option 1 (orchestrator-1). Decision: one entry per request and kind; `at` is the latest, `firstAt` the first, `count` the number of times, and the cause the latest.

### A4. What a cause may say

Context: the issue says an asking failure's cause is the trierarch's reading, masked, and a rejected answer's cause names the failed check, never a person (L5, L6).
Options:
1. `asking-failed`: free text of 1 to 500 characters, masked by the trierarch. `answer-not-counted`: the failed 4.1 check as a fixed value, `question` (check 1), `owner` (check 2), `root` (check 3) or `decided-by` (check 4), and no text.
2. Free text of 1 to 500 characters for both.
None of these.
Pick: 1. A fixed check makes "never a person" hold by shape, and the console words it the same for every trierarch.
Answer: option 1 (orchestrator-1). Decision: an `asking-failed` cause is free text of 1 to 500 characters, masked by the trierarch; an `answer-not-counted` cause is the failed 4.1 check as `question`, `owner`, `root` or `decided-by`, with no text.

### A5. Whether a rejected answer names its sender

Context: an answer from the wrong ship can be a spoofing attempt; the sender may be a person ship, which is never named down the chain (L5).
Options:
1. Never: the entry says which check failed; who sent it is in the message thread, read with the exchange.
2. The sender's ship name when it is an agent or app, the kind alone for a person.
None of these.
Pick: 1. It keeps 4.1's rule whole and adds nothing the thread does not already hold.
Answer: option 1, with an addition (orchestrator-1, relaying Thomas). Decision: no entry names a ship or a person. An `answer-not-counted` entry carries `messageId`, the id of the answer that was not counted, and the console links the entry straight to that message (`/messages/<messageId>`), whose sheet shows the sender by its ship id, so the sender is one click away when investigating a possible spoof. Ship names can change; ids are traceable, so the entry keeps the id, never a name. An `asking-failed` entry carries no `messageId`: no message went.

### A6. Where the console shows them

Context: the crew request card shows the guard's refusals as a count (L7); the console shows no approvals yet.
Options:
1. An Approvals row on the crew request card, under Refusals: the open count, then one line per entry of `problems`, newest first (when, "Asking failed" or "Answer not counted", the action, the cause), in the attention tone. The outcomes stay API only.
2. As 1, plus one line per outcome of `recent`.
3. As 1, plus an attention note under the card's head while `open` is above zero and the newest problem is newer than the newest outcome.
None of these.
Pick: 1. It shows exactly what the purpose asks, where the guard already reports; showing the outcomes is a separate want.
Answer: option 1 (orchestrator-1). Decision: an Approvals row on the crew request card under Refusals: the open count, then one line per problem, newest first (when, "Asking failed" or "Answer not counted", the action, the cause, and for a rejected answer a link to its message, A5), in the attention tone. The outcomes stay API only.

### A7. Whether `problems` is optional on the way in

Context: raised by the detailed design (4.1). A trierarch on #697's build already reports `approvals` without `problems` to core 0.50.0; a required field would refuse its whole crew status, not just the field, until its follow-up ships. Decision 0013 says no compatibility layers before 1.0.0.
Options:
1. Optional: an omitted `problems` is accepted, stored as omitted and read back as `[]`.
2. Required: every running trierarch's crew status refused from the core release until the trierarch follow-up ships.
None of these.
Pick: 1. A required field turns a missing visibility feature into refused crew statuses for every running ship; the tolerance costs one default.
Answer: option 1 (orchestrator-1). Decision: `problems` is optional on the way in; omitted reads back as `[]`.

## 4. Detailed design

Proposed, from the answers. Each part names where it is built.

### 4.1 The field (common)

`approvalsStatusSchema` gains `problems`, an array of at most 20 (`APPROVALS_PROBLEMS_MAX`), newest first, each entry one of:

```json
{ "kind": "asking-failed", "at": "<ISO>", "firstAt": "<ISO>", "count": 4,
  "action": "Bash: rm -rf build", "trigger": { "kind": "harness-permission" },
  "cause": "The fleet did not answer whoami." }

{ "kind": "answer-not-counted", "at": "<ISO>", "firstAt": "<ISO>", "count": 1,
  "action": "Bash: git push origin main", "trigger": { "kind": "guard-ask", "rule": "ask.commands git push", "set": "no-push", "commit": "8d41e07" },
  "cause": "owner", "messageId": "msg_..." }
```

- A discriminated union on `kind`, each entry a strict object, so a stray key (a name, a ship id) is refused, not stripped.
- `action` and `trigger` as in `recent` (1 to 500 characters; the same trigger union).
- `count` an integer of at least 1; `firstAt` no later than `at` (A3).
- `asking-failed`: `cause` a string of 1 to 500 characters, masked by the trierarch (A4); no `messageId` (A5).
- `answer-not-counted`: `cause` one of `question`, `owner`, `root`, `decided-by` (the 4.1 checks 1 to 4, A4); `messageId` the id of the answer not counted, a `msg_` id (A5).
- `problems` is optional on the way in (A7): an omitted `problems` is stored as omitted and read back as `[]`.

### 4.2 Store and read (core)

- No migration: `approvals` is already a JSONB column of `crew_requests`; `problems` lives inside it.
- `reportCrewStatus` stores `problems` with the rest of `approvals` and never acts on it (0016). Everything else is as `approvals` is today (L4): an omitted `approvals` is unknown; a new settings version, give-back, new assignment and release clear it; a change of `problems` alone records `CrewStatusChanged`, as the whole `approvals` is compared.
- The ship read and the fleet list return it inside `crewRequest.approvals`. The fleet list carries up to 20 more small entries per ship; no new query, join or index (performance: the same row, the same column).

### 4.3 The card (console)

- `CrewRequestCard` takes `approvals` (null while unknown). Null: no Approvals row. Otherwise an Approvals row under Refusals, as in section 5: "N open", then one line per entry of `problems`, newest first, in the attention tone.
- A line: "Asking failed" or "Answer not counted"; when, relative with the full time on hover (as the card's other times); ", N times" when the count is above 1; the action in mono; the cause.
- A rejected answer's cause is worded by the console from its check: `question` "Not an answer to an open question of this ship."; `owner` "Not from the owner it was asked of."; `root` "No person at the root of this ship's owner chain."; `decided-by` "Who decided does not match who answered." It ends with "Open message", a link to `/messages/<messageId>`, whose sheet names the sender with its ship id (A5).
- The outcomes in `recent` stay API only (A6).

### 4.4 The trierarch (aeolus-fleet-trierarch, after the core release)

A follow-up to #697 there: it raises `MinimumCoreVersion` to the release that carries `problems`, and reports from its request state one entry per request and kind (A3), the cause masked as its views are, the not-counted answer's message id, the last 20 kept as history (A2). Until then it logs them, as today.

### 4.5 Tests

- Common: each kind accepted; refused for an unknown kind, a stray key, a `messageId` on `asking-failed` or missing on `answer-not-counted`, a cause outside the check values, a count of 0, more than 20 entries; `approvals` without `problems` accepted.
- Core, use case with in-memory ports: `problems` stored and read; a change of `problems` alone records `CrewStatusChanged`, the same `problems` none; cleared with `approvals`. Postgres: stored and read on the ship and the fleet list.
- Console: a story per state of section 5 with play checks (no row while null; "0 open"; an asking failure with its count; a rejected answer with its worded check and its link to `/messages/<id>`).

### 4.6 Build issues

After approval: one in aeolus-fleet (common, core and console, one slice) and one in aeolus-fleet-trierarch (the follow-up of 4.4), the second after the core release.

## 5. Mockups

The crew request card alone, before from `main` (the same running card: an ask failing shows nothing) and after with A6 and A5 drawn in. States after: 1 running, nothing open, no problems ("0 open"); 2 running, 1 open, its ask failing (4 times); 3 running, 1 open, an answer not counted with its Open message link (A5), then an older asking failure since cleared. Names are placeholders.

Drawn with the console's own parts (CrewRequestCard and its SettingsGrid) and `@aeolus-fleet/ui`, rendered in the console's Storybook in Chromium at 375 and 1440 wide, light and dark.

| | Light | Dark |
| --- | --- | --- |
| Before, 1440 | ![before 1440 light](mockups/before-1440-light.png) | ![before 1440 dark](mockups/before-1440-dark.png) |
| After, 1440 | ![after 1440 light](mockups/after-1440-light.png) | ![after 1440 dark](mockups/after-1440-dark.png) |
| Before, 375 | ![before 375 light](mockups/before-375-light.png) | ![before 375 dark](mockups/before-375-dark.png) |
| After, 375 | ![after 375 light](mockups/after-375-light.png) | ![after 375 dark](mockups/after-375-dark.png) |

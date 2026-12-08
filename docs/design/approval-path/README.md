# The approval path: one way for every session to ask its owner, in a tree of ships

Design for the approach Thomas approved, "Guard Q9: one approval path for every session, in a tree of ships". Purpose and the twelve questions answered by Thomas (section 3); the detailed design (section 4), the owner-root and owner-kind facts in whoami (section 4.9) and the flow (section 5) are proposed for his approval. Design only.

## 1. Purpose

A person who owns ships, directly or through agent or app owners, answers every "may this session do X?" in one place and one shape, whatever started it: Claude Code asking permission, or a guard `ask` rule ([guard 7.4](../guard/README.md#74-ask-first-46)). No session sits blocked on a pane nobody watches: it is refused at once, told its owner was asked, and told to retry when a yes arrives, even when it ended its turn meanwhile. An agent or app owner answers for its ships or passes the request up its own chain; the person sees only what reaches the top, and the record shows which owner allowed or refused what. A ship with no person at the root of its owner chain is refused at once with a clear reason, so no request loops or waits for nobody.

Done means: this design with every question answered by Thomas, a full flow (section 5), and build issues in aeolus-fleet and aeolus-fleet-trierarch that together deliver one approval request shape (ship, exact action, why, trigger); requests travelling up the owner tree and answers back down; grants (once or for the session) held by the trierarch and withdrawn on release; one entrance per harness through the trierarch's approval check (Claude Code: the permission tool and guard rules; Codex: guard rules, its own approvals off; Copilot: guard rules); the Claude Code permission tool moved onto it with no 30-minute hold and any owner kind; guard ask-first as its first piece.

In: the request and answer shapes, how they travel the owner tree, the grant and its life, telling and waking the session, the record of who decided, a chain without a person, the entrances per harness, moving the permission tool.

Not in it: what the guard rules are and how they match (the [guard design](../guard/README.md)), which actions need asking (the fleet's rules, decision [0016](../../decisions/0016-no-policy.md)), an operating-system sandbox, harnesses no trierarch crews.

## 2. Lessons to check against

| Lesson | Source |
| --- | --- |
| Aeolus adds no protective rules. The approval path is mechanism: which actions ask is the fleet's rule set or the harness's own permission mode. | [0016](../../decisions/0016-no-policy.md) |
| A question goes to the asker's owner's ship, open until answered whatever its delivery's state; withdrawn on retire; only the asker withdraws or replaces it. Person apps already answer it. | [0038](../../decisions/0038-questions.md) |
| Every ship but argo and the viewer has one owner; ownership is acyclic, person ships self-rooted; a child sends to its direct owner only, with no reach further up. Questions, trouble and gates go to the owner. | [0045](../../decisions/0045-owners.md), [0034](../../decisions/0034-network-rules.md) |
| argo is the fail-safe, where a failure becomes visible and the way out, never a normal path. Today an argo-owned ship's permission ask is refused at once. | [0057](../../decisions/0057-actors.md), [permission asks](https://github.com/ThomasHendrickx/aeolus-fleet-trierarch/blob/main/docs/design/permission-asks.md) |
| Nobody watches a session's pane; nothing may wait there. A tool call that holds the turn makes the session deaf to every message, its owner's too. | [Trierarch runtime](https://github.com/ThomasHendrickx/aeolus-fleet-trierarch/blob/main/docs/trierarch.md), [ship protocol](../../guide/ship-contract.md) |
| A session holds no fleet credential; the trierarch asks for it over the ship's socket, and reaches the plugin only through its scripts (`aeolus-ask.sh`, `aeolus-push.sh`). | [0026](https://github.com/ThomasHendrickx/aeolus-fleet-trierarch/blob/main/docs/decisions/0026-trierarch.md) |
| Hand-over: an answer to an open ask is taken out of the plugin's store and never handed as a prompt; a line is handed only when the turn marker says idle. | [0040](../../decisions/0040-delivery-protocol.md), [trierarch architecture](https://github.com/ThomasHendrickx/aeolus-fleet-trierarch/blob/main/docs/architecture.md#claude-code-permission-tool) |
| Only an answer from the owner whoami names when it arrives counts; after an owner change the old ask is withdrawn and the new owner asked. | [Permission asks](https://github.com/ThomasHendrickx/aeolus-fleet-trierarch/blob/main/docs/design/permission-asks.md) P2 |
| The guard's exact-call comparison stays local to the trierarch; what the owner is shown is a separate choice. | [Guard 7.4](../guard/README.md#74-ask-first-46) |
| Claude Code's permission tool sees only calls that would ask; its session rules end with the process; a `Bash` rule with a redirection asks again. | [Trierarch architecture](https://github.com/ThomasHendrickx/aeolus-fleet-trierarch/blob/main/docs/architecture.md#claude-code-permission-tool) |
| Codex and Copilot run headless with their own asking off (`--no-ask-user`, no request_user_input); Codex's guard is proven per version; Copilot's guard is not built yet. | [Trierarch architecture](https://github.com/ThomasHendrickx/aeolus-fleet-trierarch/blob/main/docs/architecture.md), [trierarch.md, Codex](https://github.com/ThomasHendrickx/aeolus-fleet-trierarch/blob/main/docs/trierarch.md) |
| The guard already reports refusals in crew status (count and last 20) and as session activity; core stores them and never acts on them. | [Guard 4.8](../guard/README.md#48-what-is-visible-core-2070-trierarch-617) |
| Payloads are at most 256 KB; a message is the ticket. | [0006](../../decisions/0006-payload-limit.md) |
| Before 1.0.0, keep the design minimal: no compatibility layers. | [0013](../../decisions/0013-breaking-changes-before-1-0.md) |
| A guarantee without a test does not exist. | [0014](../../decisions/0014-tests-from-scenarios.md) |

## 3. Questions

Each question has its context, the options, the pick and why. Thomas answers them; the detailed design follows the answers.

### AP1. What carries an approval request

Context: the approach fixes a shape (ship, exact action, why, trigger), and an agent owner must read and forward it. Person apps (Bridge, the gateway, the console) already answer 0038 questions.
Options: 1 a 0038 question with an optional typed `approval` field `{ ship, action, why, trigger, chain }`, schema in common, shape-checked by core; 2 a new content type with its own answer type; 3 a plain 0038 question, the shape only in its text; 4 none of these.
Pick: 1. One request every owner app already answers, and typed fields an agent owner forwards without parsing text.
Answer: option 1.

### AP2. What the request discloses of the action

Context: deferred here by guard 7.4. Tool inputs can hold secrets or be large; today the whole input goes, cut at 4 KB.
Options: 1 the tool and whole input, known secrets masked as the trierarch masks its views, cut at 4 KB saying how much was cut, the grant still comparing the unmasked call locally; 2 the same unmasked; 3 a one-line summary; 4 none of these.
Pick: 1. The owner decides on the exact action, and a secret in a command never leaves the computer in a message.
Answer: option 1.

### AP3. Where the request's why comes from

Context: neither Claude Code's permission prompt nor a guard `ask` rule gives a reason.
Options: 1 the trierarch fills it: the handed task (headline and message id) and the trigger (rule, set and commit, or Claude Code's permission prompt); 2 the session states it through a plugin call, the request waiting for it; 3 no why; 4 none of these.
Pick: 1. It needs nothing from the session, so the request goes at once.
Answer: option 1.

### AP4. How an agent owner passes a request up

Context: an agent owner decides or asks its own owner carrying the original; a person is the top, never named; the answer travels back down. A child reaches its direct owner only; ownership is acyclic.
Options: 1 each agent asks its own owner through a plugin call, a new request carrying the original unchanged and the chain of ships passed, and answers its child with the answer and who decided; 2 core forwards up the owner tree; 3 the asking ship's trierarch asks each owner up the tree directly; 4 none of these.
Pick: 1. The owner stays just a ship within today's reach, and each agent can decide on its own level.
Answer: option 1, "clearly, the cost is deliberately an accepted side effect": every agent owner must handle an approval request, deciding or passing it up, an instruction the plugin carries; an agent that does neither leaves the request visibly stuck at its ship (AP10, AP11).

### AP5. What an allow for the session covers

Context: today Claude Code's session rule is the exact command, the exact path, else the whole tool; the guard compares the exact call.
Options: 1 the exact action (same tool and input), any number of times, in every harness; 2 Claude Code's native rule as today, guard rules the exact action; 3 none of these.
Pick: 1. Never wider than what the owner was shown, and one comparison for every entrance.
Answer: option 1, "agreed with learn first in this case": start with the strict exact-action match; if the record (AP10) shows many near-identical repeat requests, a wider match is designed then, on that evidence.

### AP6. How long a grant lives

Context: withdrawn on release (the approach). A session restarts under the same lease (`--continue`, a crash, an upgrade); today's session rule ends with the process.
Options: 1 until used (once) or release, across restarts, kept in the ship's state outside the worktree; 2 until the harness process ends; 3 none of these.
Pick: 1. The owner said yes to the ship's work, not to a process.
Answer: option 1.

### AP7. Whether a request or an unused yes expires

Context: deferred here by guard 7.4. No timeout allows anything; today the permission tool withdraws after 30 minutes.
Options: 1 neither expires: a request stays open until answered or withdrawn on release or retire, an unused once-grant until used or release; 2 both after a set time; 3 only the request; 4 none of these.
Pick: 1. A refusal stands while nobody answers, so a timer adds no safety.
Answer: option 1.

### AP8. A retry while the request is still open

Options: 1 one open request per ship and exact action: a retry is refused with `still waiting for your owner` and asks nothing new; 2 every refusal asks again; 3 none of these.
Pick: 1. One request per action, not a flood from a looping session.
Answer: option 1.

### AP9. Telling the session the answer

Context: a session that ended its turn while waiting must be woken. The trierarch hands lines when the turn marker says idle.
Options: 1 the trierarch takes the answer out of the store and hands its own line for a yes (allowed once or for the session: retry this exact action) and for a no (denied, with the owner's note), after a busy turn as any message; 2 a line for a yes only; 3 hand the owner's answer message itself; 4 none of these.
Pick: 1. The session learns either way, and one line says exactly what to retry.
Answer: option 1.

### AP10. The record of who decided

Options: 1 the answer carries `decidedBy` and the chain, each relay checking it against the answer it received; the trierarch reports each outcome in crew status (count and last 20: at, action summary, trigger, outcome, decidedBy, chain) and as session activity; 2 a core table of approvals with events; 3 the message thread only; 4 none of these.
Pick: 1. It reuses what the guard already reports, with no new core store.
Answer: option 1.

### AP11. A chain topped by an agent with no person above

Context: it must stay visibly stuck and never loop. argo is the fail-safe, never a normal path. Thomas's direction while this card is open, on a proposal that whoami answer the owner chain's root: "ok but with that logic it just needs to know human owned or not, and it should not even see name or shipid. They cant go directly to the human ship, they need to go through the escalation path". So any such fact a ship may read is only whether a person is at the root of its owner chain, yes or no: no name, no ship id, no chain. A ship reaches the person only through its owner.
Options: 1 the top agent keeps the request open; both ships report `stuck at <agent>: no person above`; argo gets one notice per stuck request, not the request; a ship already in the chain never forwards it again; 2 the same without the notice; 3 asked of argo as a question; 4 refused at once; 5 none of these.
Pick: 1. Stuck and visible where failures surface, without making argo an approver.
Answer: option 5, none of these, with this note Thomas agreed to: "For the runner, the person-at-root rule makes this case impossible: whoami tells the ship only the type of owner at the root (person or argo), and the runner doesn't start when it isn't a person. For any other ship, a request whose chain ends at argo is refused immediately with a clear reason." whoami returns only the type at the root, never its id or name, so a ship sees no more of its chain than its reach allows; that core change gets its own short design for his approval (section 4.9). A person at the root is the fire alarm, not a person in the loop. Decision: no request is kept open for a chain without a person; the asking ship's trierarch refuses it at once (section 4.2).

### AP12. A ship argo owns directly

Context: today refused at once: `this ship's owner is argo: nobody is asked`.
Options: 1 refuse at once, as today, recorded as AP10; 2 ask argo; 3 stuck as AP11; 4 none of these.
Pick: 1. Nobody can say yes there, so an open request would wait for ever.
Answer: option 1.

## 4. Detailed design

Proposed for Thomas's approval, from the answers above.

### 4.1 The approval request and its answer (common, core)

An approval request is a 0038 question whose payload carries an optional `approval` object (AP1). Its schema lives in common beside the question's; core shape-checks it as it checks every new question, and never acts on it.

```json
{
  "id": "<question uuid>",
  "title": "Approve: Run `rm -rf build` (ship build-7)",
  "context": "<the same facts as text, for a person's app>",
  "options": [
    { "key": 1, "label": "Allow once", "detail": "This exact action, one time." },
    { "key": 2, "label": "Allow for this session", "detail": "This exact action, as often as the ship needs it, until it is released." },
    { "key": 3, "label": "Deny" }
  ],
  "pick": { "option": 3, "why": "Nothing runs without your yes." },
  "approval": {
    "requestId": "<uuid, the same through the whole chain>",
    "ship": { "id": "shp_...", "name": "build-7" },
    "action": { "harness": "claude-code", "tool": "Bash", "input": { "command": "rm -rf build" }, "cutBytes": 0 },
    "why": { "task": { "messageId": "msg_...", "headline": "Clean and rebuild the site" } },
    "trigger": { "kind": "guard-ask", "rule": "ask.commands rm -rf", "set": "no-destructive", "commit": "8d41e07" },
    "chain": ["build-7"]
  }
}
```

- `action`: the tool and its whole input, known secrets masked as the trierarch masks its views, cut at 4 KB with `cutBytes` saying how much was cut (AP2). The grant compares the unmasked call, kept on the computer (4.3).
- `why`: the handed task, or `null` when none is handed (AP3).
- `trigger`: `{ "kind": "guard-ask", rule, set, commit }` or `{ "kind": "harness-permission" }` for Claude Code's permission prompt (AP3).
- `chain`: the names of the ships the request passed, the asking ship first, each agent adding its own as it passes it up (AP4).
- The options are fixed: 1 allow once, 2 allow for this session, 3 deny. The pick is deny (permission asks P1).

The answer is a 0038 answer. It may carry `approval: { requestId, decidedBy, chain }`, where `decidedBy` is `{ "kind": "agent", "name": "<ship name>" }`, `{ "kind": "app", "name": "<ship name>" }` or `{ "kind": "person" }`: a person is never named down the chain, as a ship sees no more of its chain than its reach (AP11). A note alone denies, with the note. Which person decided stays in the exchange between the person ship and the ship it owns.

**Checking an answer, at every hop.** Proposed (AP10 says each relay checks what it received; how is new here). Whoever receives an answer to a request it asked, the asking ship's trierarch or a relaying agent or app owner (4.4), counts it only when all of these hold, checked when it arrives:

1. It answers (inReplyTo) a request this receiver asked and still holds open, and its `approval.requestId`, when present, is that request's.
2. Its sender is the receiver's direct owner as whoami names it now, the same owner the open request was sent to.
3. The receiver's `ownerRoot` (4.9), read now, is `person`. When it reads `argo`, the answer does not count and the request ends as `not-asked` (4.3, 4.4).
4. Its `decidedBy` is consistent with the sender's kind, whoami's `ownerKind` (4.9), read now, never the answer's fields:
   - The sender is a person ship: `decidedBy` is `{ kind: person }`, whatever the answer carries.
   - The sender is an agent or app with no `approval` in its answer: `decidedBy` is the sender itself (`{ kind: agent|app, name: <sender> }`). A bare answer from an agent or app never reads as a person's.
   - The sender is an agent or app whose answer carries `approval`: its `chain` starts with the chain the receiver sent up, and `decidedBy` is `{ kind: person }` or names the sender or a ship the answer's chain lists after it. That is the sender's claim for the ships above it, which only it can check (each hop checks the one below its own owner).

An answer that fails a check is not counted: the request stays open, the receiver's report says `answer not counted: <the failed check>`, and nothing is relayed or granted. A failed check 2 after an owner change is handled as in 4.3.

**What the answer carries of a person.** Proposed. No field the path fills names a person or carries a ship id of one: `decidedBy` for a person is the kind alone, and `chain` lists only the agents and apps a request passed. The note is the decider's own words, relayed verbatim and unparsed; a person's app shows, beside the note field, that the note travels down to the asking ship, so the person decides what it says.

### 4.2 The approval check (trierarch)

One check in the trierarch, replacing `go/internal/permissions`, behind every entrance (4.6). For a call of a ship it answers allow or refuse, at once, and never calls the fleet while the session waits:

1. A grant for this exact call (same harness, tool and unmasked input): allow. A once-grant is used up (AP5, AP6).
2. The ship's owner chain has no person at its root, as the stored `ownerRoot` (4.9) says: refuse with `no person at the root of this ship's owner chain: nobody is asked` (AP11, AP12). Nothing is sent. The stored value is the last whoami the trierarch read; the check never reads it afresh, as it never calls the fleet. Proposed: the refusal also starts a background read of whoami, so a value gone stale the other way (an ancestor's owner changed from argo to a person's chain) is put right without holding the call (4.3).
3. An open request for this exact call: refuse with `still waiting for your owner on this exact action` (AP8).
4. Otherwise it records an open request in the ship's state and refuses with `asked your owner; a yes lets you retry this exact action`. The trierarch's loop sends it (4.3).

The state lives in `<state>/ships/<shipId>/approvals/` (requests and grants), outside the worktree and protected by the guard as its own state is (guard Q11). A restart keeps it (AP6).

### 4.3 Asking and taking the answer (trierarch, plugin scripts)

- Proposed: before each send the trierarch reads whoami afresh, in its loop, never while a call waits, and stores the `ownerRoot` it reads. `argo`: nothing is sent; the request ends `not-asked` and the session is handed the no-person line (4.7). `person`: it sends the request to the direct owner that whoami names. The fleet not answering whoami counts as a failed send.
- The trierarch sends each recorded request to the ship's direct owner with `aeolus-ask.sh ask` and the `approval` object, stating the session's model. A refused or unanswered send is retried with the same uuid and key (0038's retry rule); the request stays open meanwhile, and the ship's report says `asking its owner failed: <cause>` until it goes.
- The answer is taken out of the plugin's store before hand-over, as the permission answer is today (`aeolus-push.sh`, renamed from `permission-receive` and `permission-finish` to `approval-receive` and `approval-finish`). It counts only when it passes the checks of 4.1 (from the owner whoami names when it arrives, root still a person, `decidedBy` from the verified owner kind); the whoami those checks read is read in the loop, and the fleet not answering it leaves the answer in the store, uncounted, until a read succeeds. Option 1 makes a once-grant, option 2 a session grant, option 3 or a note alone a refusal.
- The owner changed while the request was open: the trierarch withdraws it and asks the current owner afresh (permission asks P2); with no person at the new root, it withdraws, records `not-asked` and hands the session the no-person line (4.7). Nothing is retried after a denial or a `not-asked`; only an allow says retry.
- Proposed: an ancestor's owner change writes `OwnerChanged` for that ancestor only, so the trierarch is never told of it. No stored `ownerRoot` is trusted to act on: the trierarch reads whoami afresh before every send (above), at every answer (4.1 check 3), on start, on every `OwnerChanged` it sees for its ship, and after every refusal by check step 2 (4.2). A stale `person` therefore at worst lets a call record a request that the send step then ends `not-asked`; a stale `argo` refuses at most until that refusal's background read lands, after which the session's next retry of the action is asked. The guard's `guard check` reads the same stored value (4.6).
- Every request is withdrawn, and every grant removed, when the ship is released, its request given back or no longer assigned here, or the ship retired (0038 withdraws a retired ship's questions in core too). Nothing expires by time (AP7).

### 4.4 An agent or app owner (the aeolus-fleet plugin, an app's own client)

An agent or app owner receives the request as a question with `approval`. 0045 makes both handle the questions and permission asks their ships send them. It decides or passes the request up, every time (AP4, the accepted cost). An agent does it through the plugin, whose crew skill tells it to. Proposed: an app does the same through its own client, by the same rules, since no plugin crews an app ship; the steps below are the contract its client keeps.

- **Decide**: answer as any question, adding `approval.decidedBy` `{ kind: agent|app, name: <its own> }` and the chain.
- **Pass up**: `aeolus-ask.sh pass <questionId>` (for an app, its client's equivalent) asks its own owner a new question with the same `approval`, its own name added to `chain`, and keeps the link (the child's question, its asker, the `requestId`, the passed question and the owner it went to) in the plugin's store. A withdrawal of the child's question withdraws the passed one.
- **Relay the answer**: when an answer to the passed question arrives, it counts only when it passes the checks of 4.1, read for this owner's own ship; only then does the plugin answer the child's question with the same option and note, and `decidedBy` as check 4 sets it. The session sees it as a handled message, not a task.

Proposed, the direct-owner and root checks at every hop:

- Before deciding or passing up, the owner calls `isDirectChild` with the delivery's `senderShipId` (not the request's `approval.chain`) and requires `isDirectChild: true` (0045's direct reach). It also checks that its own whoami, read now, says `ownerRoot: person`. Both reads are current at their respective instants and neither grants approval by itself; a false result or failed ownership read never permits deciding or passing. With `argo` it neither decides nor passes: it answers the child with option 3 and the note `no person at the root of this ship's owner chain: nobody is asked`, `decidedBy` itself, and the child records `not-asked`. The asking ship's chain and the owner's share their root, so this ends a request whose root changed after the asking ship read it.
- It passes up only to the direct owner its whoami names at that moment. Its owner changing while the passed question is open: it withdraws the passed question and passes afresh to the new direct owner, or answers the child as above when its root is now `argo`.
- The fleet not answering whoami leaves the request open at this owner, its report saying `asking its owner failed: <cause>`, until a read succeeds; no tool call anywhere waits on it.

An owner that does neither leaves the request open at its ship; the asking ship's report says `waiting for its owner: <title>`, and the chain shows where (AP10). Ownership is acyclic (0045) and every hop checks the root before it asks, so a request never loops.

### 4.5 A person owner

The person answers in whatever app crews their person ship (Bridge, the gateway's page), as any question: the title and context say the ship, the action, why and the trigger; the three options are one tap each. A person is never named in a rule or a request.

### 4.6 The entrances, one per harness

| Harness | Entrance | Change |
| --- | --- | --- |
| Claude Code | The permission tool (`mcp__aeolus-permissions__ask`) | Answers the approval check at once: allow, or deny with the check's text. No 30-minute hold, no progress stream, any owner kind. No native session rule is added: a session grant answers allow each time Claude Code asks. |
| Claude Code, Codex, Copilot | A guard `ask` rule (guard 7.4) | `guard check` runs the approval check's steps 1, 3 and 4 against the ship's state and step 2 from the stored `ownerRoot`, so it still never calls the fleet within its 5-second deadline. In a container, through the ship's socket, as the guard's check goes. |
| Codex | Its own approvals | Off: the trierarch launches every Codex turn with approvals never asked, and `config check` refuses a flag that turns them on; only guard rules ask. |
| Copilot | Its own asking | Off already (`--allow-all-tools`, `--no-ask-user`); guard rules ask once Copilot's guard exists. |

### 4.7 Telling the session (AP9)

When an answer counts, the trierarch hands the session one line through `aeolus-push.sh`, when its turn marker says idle, so a session that ended its turn is woken; a busy turn gets it after, as any message:

- `Your owner allowed once: <action>. Retry this exact action.` (or `for this session`)
- `Your owner denied: <action>. <note>`
- `No person at the root of this ship's owner chain: <action> was not asked.` (a root read at the send, an owner change or a relay, 4.3, 4.4)

### 4.8 The record (AP10, core and trierarch)

- `fleet.reportCrewStatus` gains `approvals`: `{ open: <count>, recent: [<the last 20: at, action summary, trigger, outcome (allowed-once, allowed-session, denied, not-asked, withdrawn), decidedBy, chain>] }`, written by the trierarch from its state. Core stores it with the status, never acts on it.
- Session activity gains the kinds `asked` and `answered`, with the tool's name.
- The messages themselves stay the thread of who asked whom (kept to the fleet's retention, an open question never pruned).

### 4.9 The owner-root fact in whoami (core): short design for approval

Thomas: "it just needs to know human owned or not, and it should not even see name or shipid. They cant go directly to the human ship, they need to go through the escalation path".

- `whoami` gains `ownerRoot`: `"person"` or `"argo"`, the kind at the root of the ship's owner chain, walking owners as 0045 defines them (person ships are self-rooted). Nothing else: no id, no name, no chain.
- It is computed on read from the owner rows the fleet already holds, under no new lock; ownership is acyclic, so the walk ends.
- Who may read it: the ship itself, as every whoami field. It changes when any owner on the chain changes, an ancestor's too, which writes no event for this ship; so it is never pushed, and every reader reads it afresh at the points where it acts (4.3, 4.4).
- Proposed: `whoami` also gains `ownerKind`: `"person"`, `"agent"`, `"app"` or `"argo"`, the kind of the direct owner it already names by `ownerName` and `ownerShipId`. It discloses nothing past the direct owner, and lets every hop take `decidedBy` from the verified owner kind, never from the answer (4.1 check 4).
- Not in it: reaching the root ship, which stays only through the owner.

### 4.10 Tests (each child)

- Common: the `approval` field and the answer's field accepted and refused by shape.
- Core: `ownerRoot` for a person-owned ship, an agent under a person, an agent under an app under a person, an agent under argo, after its own owner change and after an ancestor's owner change either way; `ownerKind` for each kind; crew status `approvals` stored and read.
- Trierarch: each check outcome (grant once used up, session grant reused, no person at the root, still waiting, asked); a send retried with the same key; whoami read before each send, a root turned `argo` ending the request `not-asked`; a stale `argo` refusal followed by a read that lets the retry ask; each 4.1 check failing (wrong question, wrong `requestId`, former owner, root now `argo`, a bare agent answer not attributed to a person, an inconsistent `decidedBy`); an answer from a former owner not counted and the request re-asked; withdrawal and grant removal on release, give back and retire; grants kept across a restart; the line handed to an idle session and after a busy turn; the permission tool answering without a hold; `guard check` within its deadline with no fleet call; Codex approvals off and the refusing `config check`.
- Plugin: an agent passing a request up, the answer relayed down with `decidedBy`, and a withdrawal relayed up; each 4.1 check failing at the relay; a relay whose root reads `argo` answering `not-asked`; a relay's owner change re-passing the request.

## 5. The flow

```mermaid
flowchart TD
  C[a call of a session] --> E{entrance}
  E -->|Claude Code permission tool| K[approval check]
  E -->|guard ask rule, any harness| K
  K -->|grant for this exact call| A[allow; a once-grant is used up]
  K -->|stored ownerRoot: argo| R0[refuse: nobody is asked; recorded not-asked]
  K -->|request open for this exact call| R1[refuse: still waiting for your owner]
  K -->|otherwise| R2[record the request; refuse: asked your owner, a yes lets you retry]
  R0 --> G[the session goes on]
  R1 --> G
  R2 --> G
  R0 -.->|background, proposed| RR[read whoami afresh; store ownerRoot]
  RR -.->|now person: the next retry is asked| G
  R2 --> WS{trierarch loop, proposed: whoami read afresh}
  WS -->|fleet does not answer| SF
  WS -->|ownerRoot argo| NA[end not-asked; hand the no-person line]
  WS -->|ownerRoot person| S[send the request to the direct owner whoami names]
  S -->|send fails| SF[retry with the same uuid and key; report: asking its owner failed]
  SF --> WS
  S --> O{direct owner kind}
  O -->|person| P[the person answers in their app]
  O -->|agent or app, proposed for app| HC{hop check, proposed: asked by a ship it owns directly; its own ownerRoot read afresh}
  HC -->|ownerRoot argo| HN[answer its child: option 3, no person at the root, decidedBy itself]
  HC -->|whoami unreadable| HW[request stays open; report: asking its owner failed]
  HC -->|ownerRoot person| AG{the agent or app}
  AG -->|decides| D[answer with decidedBy itself]
  AG -->|passes up to the direct owner whoami names now| U[asks its own owner, carrying the request and the chain]
  U --> O
  AG -->|does neither| ST[request stays open; report: waiting for its owner; the chain shows where]
  P --> D2[answer]
  D --> AC
  D2 --> AC
  HN --> AC
  AC{answer check at the receiving hop, 4.1, proposed: open question and requestId, sender is the current direct owner, ownerRoot person, decidedBy from the verified owner kind}
  AC -->|fails: wrong question, request or decidedBy| NC[not counted; request stays open; report: answer not counted]
  AC -->|fails: direct owner changed| W[withdraw; ask the current direct owner afresh]
  W --> WS
  AC -->|fails: ownerRoot now argo| NA
  AC -->|passes, at a relay| RL[relay answers its child with the same option and note, decidedBy as checked]
  RL --> AC
  AC -->|passes, at the asking trierarch| V{option}
  V -->|1| G1[once-grant]
  V -->|2| G2[session grant]
  V -->|3 or a note alone| DN[denied, or not-asked when a relay found no person at the root]
  G1 --> H[record; hand the session one line, waking it when idle]
  G2 --> H
  H --> RT[the session retries the exact action] --> K
  DN --> HD[record; hand the session the denial line; no retry]
  NA --> HD
  X[release, give back, no longer assigned, retire] --> XW[withdraw every open request, up the chain too; remove every grant; recorded withdrawn]
```

```mermaid
sequenceDiagram
  participant SE as session (build-7)
  participant TR as trierarch
  participant F as fleet
  participant AO as agent owner (orchestrator)
  participant PO as person ship
  SE->>TR: call matches an ask rule
  TR-->>SE: refused: asked your owner
  Note over SE: the session goes on, or ends its turn
  TR->>F: ask (question with approval, chain [build-7])
  F->>AO: the request
  AO->>F: pass: ask its owner, chain [build-7, orchestrator]
  F->>PO: the request
  PO->>F: answer: 1 allow once
  F->>AO: the answer
  AO->>F: answer its child: 1, decidedBy a person
  F->>TR: the answer, taken before hand-over
  TR->>TR: once-grant; record
  TR->>SE: line: allowed once, retry this exact action (wakes it)
  SE->>TR: the same call
  TR-->>SE: allowed; the grant is used up
```

## 6. Build issues

Listed when filed, in build order.

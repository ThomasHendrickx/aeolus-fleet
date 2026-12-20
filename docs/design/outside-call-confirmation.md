# Outside call confirmation in core

A ship can use an outside tool that pauses for confirmation. Aeolus creates one question across retries, prevents a delayed send from opening it after the send is sealed, and accepts an offered choice only from the addressed ship while that ship has authority and the question is open and within its deadline. The answer applies to the same outside call.

## Lessons to check against

- Core owns reach, ownership and delegation. The gateway uses the public ship contract and waits for durable acceptance before treating a send as complete.
- Under [0038](../decisions/0038-questions.md), the first accepted answer closes a question. Confirmation checks must happen before storage so a refused reply leaves an otherwise open question answerable.
- The gateway owns the outside invocation and the mapping from question options to tool responses. Interop I-7 distinguishes a safely repeatable call from a call that may have run before its result was lost. See the [gateway form design](https://github.com/ThomasHendrickx/aeolus-fleet-gateway/blob/main/docs/design/mcp-form-elicitation.md).

## Decision 0038

[0038](../decisions/0038-questions.md) assigns applicability to the receiver and gives raw answers and withdrawals ordinary-send handling. Thomas approved an exception for outside-call confirmations. Core checks confirmation replies before storage and confirms whether an answer or an original-sender withdrawal closed the question. Ordinary questions keep the 0038 rules. The original sending ship may withdraw its open confirmation to the stored recipient under the same registration and question identity even after live send reach changes. See [0034](../decisions/0034-network-rules.md).

## Core contract

**Send and resolve a question by key.** The original sending ship supplies a stable send key for each question. Core scopes it by fleet and authenticated sending ship. It stores the key, question and delivery in the same transaction. An identical retry returns the original question identity. Reuse for a different question is refused. The sending ship can resolve the key to its stored question and current state, or seal the key if no question was stored. Creation and resolution serialize on that key, including while a send is in flight. If creation wins, resolution returns the stored question. If sealing wins, creation is refused. Retry after a lost response returns the same result. Keep the durable record of a used or sealed key even when exchange history is pruned. If the question was pruned, the record still returns its identity and prevents another creation. Resolving a stored question allows the original sending ship to request confirmed closure.

**Withdraw a confirmation and confirm closure.** Core looks up the confirmation by its stored question identity and verifies that the authenticated ship is the original sender. In one transaction it serializes withdrawal with answer acceptance. An open confirmation is closed and its withdrawal is stored. If an answer already won, core returns the answered outcome and the accepted answer while its message is kept. Core keeps the selected option and answer message identity with the outcome. The note follows normal message retention. After pruning, core returns the option and identity and says whether the note was deleted. If withdrawal already won, core returns the withdrawn outcome without sending a second withdrawal. Retrying after a lost receipt returns the recorded outcome. Another ship cannot issue or confirm the withdrawal.

**Check confirmation answers before storage.** An outside-call confirmation carries an absolute deadline and a reference to the call as part of its core-enforced policy. The gateway registers the call under its authenticated ship and binds the question to it when sending. Every answer entry point uses the same core checks. The authenticated responder must be the addressed ship and still have authority for that call. The reply must reference the stored question message and carry its question ID. The question must be open, with core time strictly before the deadline, and the answer must select an offered number. A note may accompany the number. Core serializes validation and storage with withdrawal, replacement, competing answers and authority changes. It stores the first valid answer and closes the question in one transaction. Refusal stores no answer. Ordinary questions keep the 0038 rules, including note-only answers.

**Check delegation for this call.** The person responsible for the call can grant or revoke an agent ship's authority to answer that call. Core resolves that person from the authenticated calling ship and its owner chain and checks the current relationship when granting or using delegation. The gateway identifies the call, and core binds delegation to that call and the named agent ship within the fleet. Answering as an agent requires an explicit grant covering the call, even if the agent is itself an owner. Core binds a grant to the person who made it. Each responsible person can grant and revoke only their own grant for that call and agent. An unrevoked grant authorizes an answer only while that same person is responsible for the call, including if responsibility returns to them. Core checks again when accepting an answer, so a grant revoked after the card was sent cannot authorize a reply. Authority cannot come from a message payload. A person reached on the authorized owner chain can answer for the call they are responsible for. If there is no eligible responder or permitted owner hop, the gateway cancels the confirmation.

**Relay through immediate owners.** The gateway's authenticated ship sends the first question to the calling ship and remains the sender of each relay question. Core authorizes the first recipient against the registered call and authorizes every later recipient against the current owner of the previous question's addressed ship. An agent that cannot answer can relay, and a delegated agent can choose to relay. Core checks that a requested relay from a recipient came from that authenticated ship. The gateway may advance past an agent core finds ineligible, after that agent's question is durably stored. A relay names the same registered call, previous stored question, and unchanged deadline, with a new question ID and stable send key for the next hop. The gateway records these identities before each send, and advances only on durable acceptance. Core serializes the advance with answer acceptance on the previous question. If the answer won, the gateway uses that answer. If the relay won, the previous question closes and core stores its withdrawal and the next question together. The gateway, as original sender at every hop, can retry, resolve or withdraw each of its questions after restart.

The same ship procedures serve REST and MCP. Core uses indexed lookups scoped by fleet for the send key, question and call delegation. At 10 million messages and 3,000 ships per fleet, each read targets p95 below 100 ms, p99 below 500 ms and errors below 1%. Authority resolution follows the relevant owner chain. No check scans exchange history. Core writes state changes and their events together.

## Flow

```mermaid
flowchart TD
    A["Outside tool asks for confirmation"] --> B["Gateway records call, deadline, question ID and send key"]
    B --> REG{"Core registers the call"}
    REG -->|Refused| T["Stop waiting and reply to caller"]
    REG -->|Registered| E{"Core authorizes recipient and stores question by send key"}
    E -->|Stored or already stored| F["Gateway records stored hop and waits"]
    E -->|Receipt lost while still waiting| E
    E -->|Previous answer won during relay| H
    E -->|Sealed, refused or wait ended| J["Reconcile outstanding send keys"]
    F -->|Ineligible agent or authenticated relay request| D{"Core authorizes immediate owner and checks previous question"}
    D -->|Authorized| P["Record next question and key with same call and deadline"]
    P --> E
    D -->|Answer already won| H["Read the accepted answer"]
    D -->|No permitted hop| J
    F -->|Reply| G{"Core checks correlation, authority, open state, deadline and option"}
    G -->|Refused while still open| F
    G -->|Refused because closed| R{"Read recorded closure"}
    R -->|Answered| H
    R -->|Withdrawn| T
    G -->|Accepted and stored| H
    H --> I{"Same invocation still waiting?"}
    I -->|Yes| K["Apply the chosen option and reply when the call ends"]
    I -->|No| J
    F -->|Deadline, cancellation, lost authority or lost invocation| J
    J --> T
    J --> L{"Original sender resolves key"}
    L -->|Unavailable| M["Persist cleanup and retry independently"]
    M --> L
    L -->|Stored and open| N{"Original sender withdraws and confirms outcome"}
    N -->|Receipt lost or unavailable| M
    N -->|Withdrawn or answer already won| O["Cleanup complete"]
    L -->|Closed or sealed| O
    S["Gateway restarts"] --> U{"Same invocation live and within deadline?"}
    U -->|No| J
    U -->|Yes| V{"Recover saved hop and read its question and answer"}
    V -->|Accepted answer| H
    V -->|Open question| F
    V -->|Send unconfirmed| E
    V -->|Withdrawn with a stored next hop| W["Read the next stored hop"]
    W --> V
    V -->|Closed without a next hop| J
```

On restart, the gateway resumes only an invocation that is still live. It retries an unconfirmed send with the same key and checks the stored question and answer before waiting again. If the invocation is gone, it reconciles and withdraws any open question, and applies I-7 when reporting the outcome.

The acceptance walk covers a person and an explicitly delegated agent, relay through immediate owners, and a chain with no eligible responder. It exercises a lost receipt and both outcomes of a delayed creation racing with sealing. It also covers refused registration, an owner change before a relay commits, restart with an accepted answer or with a lost invocation, an unauthorized withdrawal and retry after a lost closure receipt. Answer checks cover wrong ship, mismatched question ID or reply, an unknown option, a note alone, revoked delegation, duplicate answers, withdrawal and expiry racing with a reply. A valid reply after an invalid one can close a still-open question. After a deadline or lost invocation, an answer cannot be applied to another call. Follow-up issues cover [typed forms](https://github.com/ThomasHendrickx/aeolus-fleet-gateway/issues/495), [URL elicitation](https://github.com/ThomasHendrickx/aeolus-fleet-gateway/issues/492) and [input-required continuations](https://github.com/ThomasHendrickx/aeolus-fleet-gateway/issues/493).

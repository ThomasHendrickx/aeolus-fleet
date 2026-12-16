# Outside call confirmation in core

A ship can use an outside tool that pauses for confirmation. Aeolus creates one question across retries, prevents a delayed send from opening it after the send is sealed, and accepts an offered choice only from the addressed ship while that ship has authority and the question is open and within its deadline. The answer applies to the same outside call.

## Lessons to check against

- Core owns reach, ownership and delegation. The gateway uses the public ship contract and waits for durable acceptance before treating a send as complete.
- Under [0038](../decisions/0038-questions.md), the first accepted answer closes a question. Confirmation checks must happen before storage so a refused reply leaves an otherwise open question answerable.
- The gateway owns the outside invocation and the mapping from question options to tool responses. Interop I-7 distinguishes a safely repeatable call from a call that may have run before its result was lost. See the [gateway form design](https://github.com/ThomasHendrickx/aeolus-fleet-gateway/blob/main/docs/design/mcp-form-elicitation.md).

## Core contract

**Send and resolve a question by key.** The original sending ship supplies a stable send key for each question. Core scopes it by fleet and authenticated sending ship. It stores the key, question and delivery in the same transaction. An identical retry returns the original question identity. Reuse for a different question is refused. The sending ship can resolve the key to its stored question and current state, or seal the key if no question was stored. Creation and resolution serialize on that key, including while a send is in flight. If creation wins, resolution returns the stored question. If sealing wins, creation is refused. Retry after a lost response returns the same result. Keep the durable record of a used or sealed key even when exchange history is pruned. If the question was pruned, the record still returns its identity and prevents another creation. Resolving a stored question leaves withdrawal to the existing ship contract.

**Check confirmation answers before storage.** An outside-call confirmation carries an absolute deadline and a reference to the call as part of its core-enforced policy. The gateway registers the call under its authenticated ship and binds the question to it when sending. Every answer entry point uses the same core checks. The authenticated responder must be the addressed ship and still have authority for that call. The reply must reference the stored question message and carry its question ID. The question must be open, with core time strictly before the deadline, and the answer must select an offered number. A note may accompany the number. Core serializes validation and storage with withdrawal, replacement, competing answers and authority changes. It stores the first valid answer and closes the question in one transaction. Refusal stores no answer. Ordinary questions keep the 0038 rules, including note-only answers.

**Check delegation for this call.** The person responsible for the call can grant or revoke an agent ship's authority to answer that call. Core resolves that person from the authenticated calling ship and its owner chain and checks the current relationship when granting or using delegation. The gateway identifies the call, and core binds delegation to that call and the named agent ship within the fleet. Ownership permits an authorized hop to the immediate owner. Answering as an agent requires an explicit grant covering the call, even if the agent is itself an owner. The gateway checks eligibility before selecting the next recipient. Core checks again when accepting an answer, so a grant revoked after the card was sent cannot authorize a reply. Authority cannot come from a message payload. A person reached on the authorized owner chain can answer for the call they are responsible for. If there is no eligible responder or permitted owner hop, the gateway cancels the confirmation.

The same ship procedures serve REST and MCP. Core uses indexed lookups scoped by fleet for the send key, question and call delegation. At 10 million messages and 3,000 ships per fleet, each read targets p95 below 100 ms, p99 below 500 ms and errors below 1%. Authority resolution follows the relevant owner chain. No check scans exchange history. Core writes state changes and their events together.

## Flow

```mermaid
flowchart TD
    A["Outside tool asks for confirmation"] --> B["Gateway records call, deadline, question ID and send key"]
    B --> C{"Can the current ship answer?"}
    C -->|No| D{"Can the gateway relay to the immediate owner?"}
    D -->|Yes| C
    D -->|No| T["Stop waiting and reply to the caller"]
    C -->|Yes| E{"Core creates question by send key"}
    E -->|Stored or already stored| F["Gateway confirms pending status to caller and waits"]
    E -->|Receipt lost while still waiting| E
    E -->|Sealed or refused| J["Stop waiting and reconcile the send key"]
    E -->|Deadline or call ends with receipt unknown| J
    F -->|Reply| G{"Core checks correlation, authority, open state, deadline and option"}
    G -->|Refused while still open| F
    G -->|Accepted| H["Core stores the answer and closes the question"]
    H --> I{"Same invocation still waiting?"}
    I -->|Yes| K["Gateway applies the selected option and replies to caller when call ends"]
    I -->|No| T
    F -->|Deadline, cancellation, lost authority or lost invocation| J
    J --> L{"Core returns stored question or seals the key"}
    L -->|Unavailable| M["Gateway persists cleanup and retries independently"]
    M --> L
    L -->|Stored and open| N["Withdraw and confirm withdrawal"]
    N -->|Receipt lost or unavailable| M
    N -->|Confirmed or already closed| O["Cleanup complete"]
    L -->|Closed or sealed| O
    J --> T
```

On restart, the gateway resumes only an invocation that is still live. It retries an unconfirmed send with the same key and checks the stored question and answer before waiting again. If the invocation is gone, it reconciles and withdraws any open question, and applies I-7 when reporting the outcome.

The acceptance walk covers a person and an explicitly delegated agent, relay through immediate owners, and a chain with no eligible responder. It exercises a lost receipt and both outcomes of a delayed creation racing with sealing. It also covers wrong ship, mismatched question ID or reply, an unknown option, a note alone, revoked delegation, duplicate answers, withdrawal and expiry racing with a reply. A valid reply after an invalid one can close a still-open question. After a deadline or lost invocation, an answer cannot be applied to another call. Follow-up issues cover [typed forms](https://github.com/ThomasHendrickx/aeolus-fleet-gateway/issues/495), [URL elicitation](https://github.com/ThomasHendrickx/aeolus-fleet-gateway/issues/492) and [input-required continuations](https://github.com/ThomasHendrickx/aeolus-fleet-gateway/issues/493).

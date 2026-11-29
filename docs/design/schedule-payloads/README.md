# A ship reads its own schedules' payloads

Purpose proposed, awaiting Thomas's approval. For workflow-runner's backup and restore ([workflow-runner #265](https://github.com/ThomasHendrickx/workflow-runner/issues/265), draft [workflow-runner #331](https://github.com/ThomasHendrickx/workflow-runner/pull/331)). Docs only: purpose, the lessons and decisions to check against, and the questions. No detailed decision is taken here before the purpose is agreed.

## 1. Purpose

A ship can read back the whole message it scheduled, payload included, so it can keep a copy of what is still waiting to be sent and schedule it again after a loss.

The first user is workflow-runner: its fleet timers are schedules it made for itself ([0062](../../decisions/0062-scheduled-messages.md)). Its `runner backup` writes each waiting timer with its payload and send time; `runner restore` schedules each again. Today `ship.schedules` answers a schedule without its payload, so a backup cannot hold what a timer would send.

Thomas's direction (29 Nov, his card on workflow-runner Dist 9): core exposes a ship's own schedules with their payloads, scoped to the ship that owns them.

The outcomes:

1. A ship reads the payload of each schedule it owns, as it would be sent at its next send time.
2. No other actor reads a schedule's payload through this: not a manager with `fleet:manage`, not argo, not the console.
3. Every read stays inside the payload limit and the read budgets at the target scale.

Not the purpose: changing a stored schedule (no edit, 0062 S10: cancel and create); backing up or restoring anything in core; reading another ship's schedules' payloads; moving schedules between fleets.

## 2. Lessons and decisions to check against

| # | What to check | Source |
| --- | --- | --- |
| K1 | **Scopes and reach.** Every call is authorised for an actor by scopes and reach, read from the server, never from the request. Which scope a payload read needs, and that "own" means the caller's ship id from its crew token, never a ship id in the input | [0057](../../decisions/0057-actors.md), [0034](../../decisions/0034-network-rules.md) |
| K2 | **Payload limit.** Payloads at most 256 KB; a schedule's payload at most 64 KB. A page of `ship.schedules` holds up to 500 schedules (`PAGE_SIZE_MAX`), so 500 payloads can be 32 MB in one answer, far past the 256 KB a message may carry | [0006](../../decisions/0006-payload-limit.md), 0062 S3, [timings-and-limits](../../timings-and-limits.md) |
| K3 | **Every query fleet-scoped.** The read filters on `fleet_id` and the caller's ship id, as `ship.schedules` does today | AGENTS.md, architecture rules |
| K4 | **Sealed fleets.** In a sealed fleet a schedule's payload is stored sealed; reading it means unsealing through the `KeyVault`, a call to the company's KMS per data key, and `KEY_UNAVAILABLE` when the key is gone | [0068](../../decisions/0068-sealed-fleets.md) |
| K5 | **The schedule stays as given.** A stored send input is never changed (0062 S3); a read changes nothing and writes no event | [0062](../../decisions/0062-scheduled-messages.md) |
| K6 | **Read budgets.** Lists are paged and stay inside their budget at 3,000 ships and 10 million messages per fleet | [performance design](../performance/performance.md), `performance` skill |
| K7 | **Restore is an ordinary create.** Scheduling again goes through `ship.schedule` with its checks at creation (scope, timing in the future, schedules-per-ship limit, reach), so nothing new is needed on the write side | 0062 S1, S5, S12 |
| K8 | **A manager's list.** `fleet.schedules` lists a ship's schedules for `fleet:manage` "as it lists its own"; the payload must not follow it there | 0062 S10 |
| K9 | **Breaking changes are allowed before 1.0.0**, so the shape may change without a compatibility layer | [0013](../../decisions/0013-breaking-changes-before-1-0.md) |
| K10 | **One door.** tRPC holds the logic; REST and MCP map onto the same ship procedure | AGENTS.md |

## 3. Questions, for after the purpose is agreed

Each becomes a question card once Thomas approves the purpose.

1. **Which call.** A flag on `ship.schedules` (the draft PR's `includePayload: true`), or a read of one schedule by its id with its payload, listed ids first?
2. **Which scope.** `messages:send`, as listing one's own schedules needs today, or a scope of its own?
3. **Which schedules.** Active and paused only, or any state the caller names?
4. **How big an answer.** With payloads, a smaller page (by count or by bytes), or one payload per call (K2)?
5. **Sealed fleets.** Unseal on the way out as a receive does, refusing the read with `KEY_UNAVAILABLE` when a key is gone (K4)?
6. **What else a restore needs.** The payload alone, or with it everything else a create takes that the list does not answer today (the send input is answered but the payload; the model stated at creation, 0062 S13)?
7. **Docs.** The ship contract, the guide's schedule page and 0062's line name the payload read.

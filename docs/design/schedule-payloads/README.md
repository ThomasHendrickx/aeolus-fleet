# A ship reads its own schedules' payloads

Purpose approved by Thomas. For workflow-runner's backup and restore ([workflow-runner #265](https://github.com/ThomasHendrickx/workflow-runner/issues/265), draft [workflow-runner #331](https://github.com/ThomasHendrickx/workflow-runner/pull/331)). Docs only: purpose, the lessons and decisions to check against, and the questions, each a card to Thomas. No detailed decision is taken yet.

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
| K11 | **A repeated create is answered, not doubled.** A schedule's idempotency key is unique per fleet and ship. `ship.schedule` with the same key and the same request answers the existing schedule, whatever its state (active, paused, ended, cancelled); the same key with a different request is refused `IDEMPOTENCY_KEY_REUSED` | 0062 S1, [schedule-message.ts](../../../packages/core/src/domain/messaging/schedule-message.ts), `schedules` unique `(fleet_id, ship_id, idempotency_key)` |
| K12 | **Schedules have no retention of their own.** The pruning pass never removes a schedule: an ended or cancelled one, with its key, is kept while its ship is. A ship's schedules are cancelled when it is retired and go only when the retired ship is removed, after the fleet's retention (none by default, then kept for good). A new ship has an empty key space of its own | [0066](../../decisions/0066-retention.md), [0070](../../decisions/0070-retired-ships.md) D2, `history-pruner.ts` |
| K13 | **The runner fires a past timer at once.** Restore schedules each timer again, and a send time already past fires now (runner design 4.9) | [draft workflow-runner #331](https://github.com/ThomasHendrickx/workflow-runner/pull/331) |

## 3. Questions

Each question is a card to Thomas, titled "Schedule payloads n/7".

1. **Which call.** A flag on `ship.schedules` (the draft PR's `includePayload: true`), or a read of one schedule by its id with its payload, listed ids first?
2. **Which scope.** `messages:send`, as listing one's own schedules needs today, or a scope of its own?
3. **Which schedules.** Active and paused only, or any state the caller names?
4. **How big an answer.** With payloads, a smaller page (by count or by bytes), or one payload per call (K2)?
5. **What else the read answers for a restore.** Beside the payload, each schedule's idempotency key and the model stated at creation (0062 S13). Restore then creates each schedule again with its original key and the same request, so a schedule that still exists, active, paused, ended or cancelled, is answered as it is and nothing is doubled (K11). Asked: answer the key and model with the payload, or the payload alone and the restore gives new keys (every restore then makes new schedules)?
6. **Sealed fleets.** Unseal on the way out as a receive does, refusing the read with `KEY_UNAVAILABLE` when a key is gone (K4)?
7. **An old backup.** The key stops a double only while the original schedule is kept. Core keeps ended schedules while their ship lives (K12), so on the same ship any backup, however old, restores without a double. On a new ship, after the old one was retired or removed, or in a new fleet, every key is free: a one-shot in the backup that already fired, or whose time passed, fires again at once (K13). Asked: what restore does with such one-shots: refuse a backup older than a set age; warn and go on; skip one-shots whose send time is past and whose key the ship does not hold, and list them; or skip them only when the backup comes from another ship?

When decided, the ship contract, the guide's schedule page and 0062's line name the payload read.

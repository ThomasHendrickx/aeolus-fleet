# A ship reads its own schedules' payloads

Ready for build. Approved by Thomas: purpose, the decisions and the flow below. For workflow-runner's backup and restore ([workflow-runner #265](https://github.com/ThomasHendrickx/workflow-runner/issues/265), draft [workflow-runner #331](https://github.com/ThomasHendrickx/workflow-runner/pull/331)).

## 1. Purpose

A ship can read back the whole message it scheduled, payload included, so it can keep a copy of what is still waiting to be sent and schedule it again after a loss.

The first user is workflow-runner: its fleet timers are schedules it made for itself ([0062](../../decisions/0062-scheduled-messages.md)). Its `runner backup` writes each waiting timer with its payload and send time; `runner restore` schedules each again. Today `ship.schedules` answers a schedule without its payload, so a backup cannot hold what a timer would send.

Thomas's direction: core exposes a ship's own schedules with their payloads, scoped to the ship that owns them.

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

## 3. Decisions

| # | Decision | Checked against |
| --- | --- | --- |
| D1 | **One schedule per read, listed ids first.** A new ship call, `ship.readSchedule` with `{ scheduleId }`, answers one schedule with its payload. `ship.schedules` stays as it is, without payloads: a ship lists its schedule ids there, then reads each. REST and MCP map onto the same procedure | K2, K10 |
| D2 | **Scope `messages:send`**, as listing one's own schedules needs. "Own" is the caller's ship id from its crew token: the read filters on `fleet_id` and that ship id, and a schedule id of another ship, or of none, is refused `SCHEDULE_NOT_FOUND`, as `cancelSchedule` refuses it. No other actor reads a payload: `fleet.schedules` and the console stay without it | K1, K3, K8 |
| D3 | **Any state.** The read answers a schedule in any state: active, paused, ended or cancelled. The list takes the states the caller names, as `states` does today (active and paused unless it names others) | 0062 S10 |
| D4 | **One payload per answer.** A schedule's payload is at most 64 KB, so one read stays inside the 256 KB a message may carry; paging stays on the list | K2, K6 |
| D5 | **The read answers what a restore needs.** Beside the list's fields for that schedule: its payload as stored, its idempotency key and the model stated at creation (none when none was stated). A restore creates each schedule again with its original key and the same request, so a schedule the ship still holds, in any state, is answered as it is and nothing is doubled | K11, 0062 S13 |
| D6 | **Sealed fleets.** The read unseals the payload on the way out through the `KeyVault`, as a receive does, and is refused `KEY_UNAVAILABLE` when the data key is gone (0068) | K4 |
| D7 | **An old backup skips past one-shots.** A once schedule whose send time is past and whose key the ship does not hold is skipped by the restore and listed, never fired again. The restore learns it from core: the same key and request are answered when the ship holds the key, and a once in the past is refused `INVALID_TIMING` when it does not. This is the restore's behaviour in workflow-runner; core adds nothing on the write side | K7, K11, K12, K13 |
| D8 | **A read changes nothing**: no event, no state, no stored send input touched | K5 |

## 4. Flow

```mermaid
flowchart TD
  subgraph backup["Backup (workflow-runner)"]
    list["ship.schedules, states active and paused, page by page"] --> listScope{"Holds messages:send? (D2)"}
    listScope -->|no| listRefused["Refused: no schedule listed"]
    listScope -->|yes| ids["The ship's own schedule ids, no payloads (D1)"]
    ids --> read["ship.readSchedule, one id (D1, D4)"]
    read --> readScope{"Holds messages:send? (D2)"}
    readScope -->|no| readRefused["Refused: nothing read"]
    readScope -->|yes| own{"A schedule of the caller's own ship, in this fleet? (D2)"}
    own -->|no| notFound["Refused SCHEDULE_NOT_FOUND: another ship's schedule is never read"]
    own -->|yes| sealed{"Sealed fleet? (D6)"}
    sealed -->|no| answer["Answered: the schedule, its payload as stored, its idempotency key and model, in any state (D3, D5); no event (D8)"]
    sealed -->|yes| key{"Data key in the KeyVault?"}
    key -->|yes| answer
    key -->|no| keyGone["Refused KEY_UNAVAILABLE: the backup lists the schedule as not saved"]
    answer --> more{"More ids?"}
    more -->|yes| read
    more -->|no| written["Backup written: each schedule with payload, key, model, timing and send time"]
  end

  subgraph restore["Restore (workflow-runner)"]
    entry["Each schedule in the backup"] --> create["ship.schedule with the original idempotency key and the same request (D5)"]
    create --> held{"Does the ship hold that key? (K11)"}
    held -->|"yes, same request"| existing["Answered: the existing schedule, whatever its state; nothing doubled"]
    held -->|"yes, another request"| reused["Refused IDEMPOTENCY_KEY_REUSED: listed as not restored"]
    held -->|no| past{"A once whose send time is past? (D7)"}
    past -->|yes| skipped["Refused INVALID_TIMING: skipped, listed as an old one-shot, never fired again"]
    past -->|no| checks{"Scope, timing, limits, reach pass? (K7)"}
    checks -->|yes| created["Created: a new schedule with the original key"]
    checks -->|no| refused["Refused with its code (SCHEDULE_LIMIT_REACHED, SCHEDULE_INTERVAL_TOO_SHORT, INVALID_TIMING, KEY_UNAVAILABLE, reach): listed as not restored"]
  end

  written -.->|after a loss| entry
```

## 5. Docs

Decision 0062 names who may read a schedule's payload, beside who may list and cancel. Ships learn `ship.readSchedule` from the ship contract; people learn it from the guide's schedule page.

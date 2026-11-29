# 0062 Scheduled messages

A ship schedules its own message (`sch_`); core sends it at its time as that ship, exactly once per send time, or records why it did not. Timing is `once`, `every` or `cron` in an IANA zone; the calls, strategies, states and events are in [the scheduled messages design](../design/scheduled-messages/scheduled-messages.md) and the blueprint.

- Each send time is a send by that ship at that time: its scopes, reach (0034) and limits now, refused as a send is, the refusal recorded on the schedule and handled by the creator's strategy.
- Exactly once rests on three guards: the claim takes a due schedule with `FOR UPDATE SKIP LOCKED`, due by the database's `now()`; the message, the outcome and the advanced send time commit in one transaction; the message's idempotency key `schedule:<schedule id>:<send time>`, a prefix a live send may not use.
- Each core server's timer is told by `NOTIFY` after commit; the 30 second pass sends what a timer missed.
- A ship lists, pauses, resumes and cancels its own schedules. An actor with `fleet:manage` and manage reach may list, pause and cancel them.
- Only the ship's crew may read a schedule's payload, with `messages:send`, in any state. See the [ship contract](../guide/ship-contract.md#read-a-schedule).
- A retire cancels the ship's schedules in its transaction.
- One unit of work handles at most 100 send times of a schedule, oldest first, each sent or recorded as missed by the creator's strategy; the rest wait for the next pass.
- Schedules per ship (active and paused) and the minimum interval (seconds) are 0020 limits, refused at creation naming the limit: the interval of an every is its duration, of a cron the shortest gap between its send times over the next year read in UTC; a once has none.
- A cron's wall time that summer time skips sends at the first valid minute after it; one it doubles sends once, at its first.

Why: a schedule is an OK for something not yet sent, so its send time must give one message or a recorded reason, across restarts and servers (0003).

Rejected: an extra scheduler ship (clutter, the ship limit); a notice to argo on a refusal (S8); edit in place (S10).

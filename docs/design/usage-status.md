# Usage status: how much of each subscription is used, and how far its window is

Purpose, lessons and questions only. The detailed design follows once Thomas agrees the purpose and answers the questions; nothing is built before that.

## 1. Purpose

In Thomas's words: "i want the trierarch plugin to be able to report the usage status, for each subscription. Goal is that a ship that can, can see how much is used up already and how far we are in that usage window. --> 90% of claude is used, 70% of codex is used, but claude is already at 98% of its window and codex only at 50%. That clearly shows that claude usage is the one to use up now."

A ship that chooses what work runs on can ask one place how much of each subscription's weekly window is used and how much of that week has passed. The two numbers together tell it what one alone cannot: Claude at 90% used with 2% of its week left has usage that is lost at the reset, while Codex at 70% used with half its week left has to last. Only the weekly window counts, as Thomas said both Claude Code and Codex use only that one. The ship makes the choice; the trierarch plugin only reports.

## 2. Lessons to check against

| # | Lesson | Source |
| --- | --- | --- |
| L1 | The numbers exist. Each trierarch reports, per harness, `readAt` and `windows[]` with `windowMinutes`, `usedPercent` and `resetsAt`. The start is `resetsAt` minus `windowMinutes`, which Thomas confirmed for both: Claude's week starts Wednesday 00:00 UTC, Codex's at first use after a reset. | `packages/common/src/trierarch/report-details.ts`, `subscriptionReadingSchema` |
| L2 | The same reading goes two ways. The trierarch's report holds only the latest one, as status. A usage message carries the readings to the trierarch plugin once an hour, and the plugin keeps them as history. So the history can be an hour behind the report. | [0028](../decisions/0028-report-details.md); [usage design](usage/usage.md), U12 and U13 |
| L3 | Every fact has one source of truth; everything else points to it. The start and the elapsed percent follow from L1, so nobody needs to report or store them. | [AGENTS.md](../../AGENTS.md), "Source of truth" |
| L4 | A reading names a harness and comes from one computer. It does not name the subscription, so two computers on one subscription report the same windows twice, and nothing tells that apart from two subscriptions. | `subscriptionReadingSchema`; [usage design](usage/usage.md), L6 |
| L5 | A reading can be old. The trierarch reads at start, then only when 30 minutes have passed and its ships did work since. Use elsewhere does not trigger a read. Each Claude Code read costs a short turn. | aeolus-fleet-trierarch `go/internal/usage/usage.go`, `SubscriptionReadEvery` |
| L6 | `readAt` can look newer than the numbers. Codex's come from the last count in its newest session logs, but `readAt` is when the trierarch read the log, not when Codex wrote it. | aeolus-fleet-trierarch `go/internal/codex/usage.go`, `go/internal/usage/usage.go` |
| L7 | A reading can outlive its window. The trierarch's docs say it reads again once `resetsAt` has passed, without needing work. The Go code does not do that: until its ships work again, the report keeps last week's percent. | aeolus-fleet-trierarch `docs/trierarch.md`, "What a trierarch reports", against `go/internal/usage/usage.go`, `readSubscription` |
| L8 | A ship can already call a plugin. `fleet.callPlugin` (REST and MCP) passes the caller and its scopes to a procedure the plugin exposes, and core knows nothing of what it means. The trierarch plugin already exposes its repository procedures this way. Core's `PLUGIN_TARGETS` must name the plugin. | [Plugin calls](../plugin-calls.md); [actor contract](plugin-actor-contract.md) |
| L9 | A ship can also ask a plugin by message. The trierarch plugin answers an ask for the fleet's rule set names that way. An ask and its answer are two messages, both under the daily message limit, and the asker waits for the answer to be delivered. | aeolus-fleet-trierarch-plugin `src/core/guard/answer-rule-sets-asks.ts`; [0020](../decisions/0020-installation.md) |
| L10 | Scope says what, reach says where. A plugin enforces its own scopes. `fleet:read` on core is filtered by read reach: outside it, a ship sees only another ship's name, type and status, not its report details. | [0034](../decisions/0034-network-rules.md), [0046](../decisions/0046-scope-catalogue.md) |
| L11 | Thomas settled who sees usage on the Usage page: everyone who holds `fleet:read`, for the whole fleet. | [usage design](usage/usage.md), U1 |
| L12 | Aeolus adds no policy: it does not choose for a ship. | [0016](../decisions/0016-no-policy.md) |
| L13 | Release order is core, then the trierarch plugin, then the trierarch. Common's report schemas are strict, so a new reported field is refused until core and the plugin know it. | [Compatibility](../compatibility.md); [0049](../decisions/0049-release-trains.md) |
| L14 | Before 1.0.0: minimal designs, no compatibility work. | [0013](../decisions/0013-breaking-changes-before-1-0.md) |

## 3. Questions

The order matters: Q1 decides what the others apply to.

### Q1. Where does a ship read the usage status?

1. **A call to the trierarch plugin (recommended).** The ship calls one new read procedure through `fleet.callPlugin` and gets the answer at once.
2. **The trierarchs' reports.** The ship reads each trierarch ship's report details itself. This works today for a ship that can read them.
3. **A message.** The ship asks the plugin's ship and receives the answer as a message.

Why 1: it is what Thomas asked for, the plugin reporting. Every ship gets the same calculation, and only the trierarch plugin changes (L8). With 2, each ship has to find every trierarch and work out the week itself. With 3, a simple read costs two messages and a wait (L9).

### Q2. Which reading does the plugin answer from?

1. **The latest one in each trierarch's report (recommended).**
2. **The latest one in the plugin's usage history.**

Why 1: the report is where the latest reading lives, and the plugin already reads every trierarch's report to place crews. The history can be an hour behind (L2).

### Q3. Which ships may read it?

1. **Ships holding `fleet:read` (recommended).**
2. **Ships holding a new scope of the plugin, such as `trierarch:usage`.**
3. **Every ship of the fleet.**

Why 1: it is the rule Thomas already set for the same numbers on the Usage page (L11), and it adds nothing to grant. The catch: a ship that needs only this also gets everything else `fleet:read` allows. If such ships should see it, 2 is the better pick.

### Q4. Does a ship see every computer's subscriptions, or only those in its read reach?

1. **Every computer of the fleet (recommended).**
2. **Only computers whose trierarch ship the asking ship can read.**

Why 1: the Usage page already shows them all to whoever holds `fleet:read` (L11). The catch: it shows a ship numbers that core would keep from it when it reads that trierarch's report directly (L10). 2 closes that, but the plugin needs a way to check the asking ship's read reach, which it does not have today.

### Q5. What is one subscription when several computers share it?

1. **One entry per computer and harness, naming the computer (recommended).** A shared subscription appears once per computer.
2. **One entry per harness for the fleet.** The newest reading counts for all computers.
3. **One entry per real subscription.** The trierarch also reports which subscription it is signed in to, as an id that shows no email.

Why 1: it says only what is known (L4) and needs no change to the trierarch. Entries of a shared subscription still point to the same choice. 2 gives the shortest answer but is silently wrong once two computers use different subscriptions. 3 matches "for each subscription" best, but it changes all three releases (L13), and whether both harnesses offer such an id on every computer is not checked yet. It can follow later.

### Q6. How fresh must a reading be?

1. **Any age within its window, always with `readAt` (recommended).** The ship judges the age.
2. **At most a set age, such as 6 hours.** Older counts as unknown.
3. **Read again when a ship asks.**

Why 1: used percent only rises within a window unless the vendor resets it early, so an old reading still says "at least this much". 2 needs a limit nobody has a basis for yet, and would hide the numbers of a computer whose ships were idle. 3 costs a Claude Code turn per read, makes the ship wait on a computer, and cannot refresh Codex, whose numbers change only when Codex runs (L5, L6). With 1, `readAt` for Codex should become the time Codex wrote the count, a small fix in the trierarch.

### Q7. What does a ship see when there is no reading, or its window has already reset?

1. **The entry stays, marked unknown (recommended).** It has no percentages, and keeps `readAt` if there was a reading.
2. **The entry is left out.**
3. **The last numbers stay, marked old.** After a reset, that is last week's percent.

Why 1: a ship can tell "not known" from "does not exist", and never acts on last week's number or on a guessed 0%. 2 hides a subscription that may be completely unused, the one most worth knowing about. 3 invites the wrong choice (L7).

### Q8. What does each entry hold?

1. **Used percent, elapsed percent, the window's start and reset, and `readAt` (recommended).** The plugin works out the start, and the elapsed percent at the moment it answers.
2. **Only what the trierarch reports.** Used percent, window length, reset and `readAt`; the ship works out the rest.
3. **Option 1 plus which subscription to use up first.**

Why 1: it is exactly the comparison in Thomas's example, readable without arithmetic. 2 leaves the same sum to every ship. 3 makes the choice for the ship, which Aeolus does not do (L12).

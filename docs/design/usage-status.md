# Usage status: how much of each subscription is used, and how far its window is

Status: Thomas answered every question on 23 December 2026. The detailed design below awaits his approval; nothing is built.

## 1. Purpose

In Thomas's words: "i want the trierarch plugin to be able to report the usage status, for each subscription. Goal is that a ship that can, can see how much is used up already and how far we are in that usage window. --> 90% of claude is used, 70% of codex is used, but claude is already at 98% of its window and codex only at 50%. That clearly shows that claude usage is the one to use up now."

A ship that chooses what work runs on asks one place how much of each subscription's weekly window is used and how much of that week has passed. The ship makes the choice; the trierarch plugin only reports ([0016](../decisions/0016-no-policy.md)). Only the weekly window counts, as Thomas said both Claude Code and Codex use only that one.

## 2. Decisions

| # | Question | Thomas's answer |
| --- | --- | --- |
| Q1 | Where a ship reads it | One new read procedure of the trierarch plugin, through `fleet.callPlugin` |
| Q2 | Which reading the plugin answers from | The latest reading in each trierarch's report |
| Q3 | Which ships may read it | Ships holding `fleet:read` |
| Q4 | What a ship sees | Every subscription of the fleet |
| Q5 | What one entry is | One real subscription, in his words below |
| Q6 | How fresh a reading must be | Any age within its window, always with its read time. Codex's read time becomes when Codex wrote the count |
| Q7 | No reading, or its window already reset | The entry stays, marked unknown |
| Q8 | What an entry holds | Used percent, elapsed percent, the window's start and reset, and the read time |
| Token logins | How a stored setup token names its subscription | The operator names it, the same name on every server; the trierarch reports that name hashed, like the ids |

Q5, verbatim: "A trierarch should be able to identify the login. For example, there are people (with allot of money) that have 20 ultra subscriptions and power many many sessions that way. If we map that to an example of 4 subscriptions, they then have 16 trierarchs, across 4 VPS'es. So each subscription is available on each VPS. In the report I then would want to have just 4 subscriptions with usage. That is what matters, not the 16, and you cant just add them all up or not."

So trierarchs on one login report one subscription, and the answer holds it once. Its readings are never added up: each already states the use of the whole subscription, so the newest one is the answer.

## 3. How it works

```mermaid
flowchart TD
  subgraph T[Each trierarch, on its own]
    T1[Read the login of the harness's sessions] --> T2{What login?}
    T2 -- "API key only" --> T3[Report no subscription for this harness]
    T2 -- "/login or ChatGPT login" --> T4[Hash the two ids]
    T2 -- "setup token with a name" --> T5[Hash the operator's name]
    T2 -- "subscription, but no id or name" --> T6[Report the reading without an id]
    T4 --> T7{Did the harness say its windows?}
    T5 --> T7
    T7 -- yes --> T8[Report id, read time and windows]
    T7 -- no --> T9[Report id with no windows]
  end
  T6 --> R[(Latest report of each trierarch, in core)]
  T8 --> R
  T9 --> R

  A[Ship calls fleet.callPlugin, usage.status] --> C{Core: lease valid, plugin reachable by the ship?}
  C -- no --> CX[Core refuses; the plugin is not called]
  C -- yes --> D{Plugin: serves the fleet and is connected?}
  D -- no --> DX[FORBIDDEN or PRECONDITION_FAILED]
  D -- yes --> E{Input empty?}
  E -- no --> EX[BAD_REQUEST]
  E -- yes --> F{Ship holds fleet:read?}
  F -- no --> FX[FORBIDDEN]
  F -- yes --> G[Read every trierarch's latest report]
  R -.-> G
  G -- "a read fails" --> GX[BAD_GATEWAY, no partial list]
  G -- "all read" --> H{Reading has an id?}
  H -- no --> HX[List its trierarch and harness under unidentified]
  H -- yes --> I[Group by id]
  I --> J{A weekly reading whose reset is still ahead?}
  J -- no --> JX[Entry marked unknown]
  J -- yes --> K[Entry from the newest one; work out start and elapsed percent]
  HX --> Z[Answer to the ship]
  JX --> Z
  K --> Z
```

If the answer is lost or late, core says `BAD_GATEWAY` or `TIMEOUT`, as for any plugin call. This is a read, so the ship can safely ask again.

## 4. The parts, in release order

The order is core with common, then the trierarch plugin, then the trierarch. It is not optional: common's report schema refuses unknown fields. A plugin built on the older common would drop the whole report of a trierarch that sends the new one, and place no crews on it. The trierarch checks only core's version at start, so the operator upgrades the plugin first.

### 4.1 Common

**The report.** `subscriptionReadingSchema` (`packages/common/src/trierarch/report-details.ts`) gains one optional field:

```ts
/** Which subscription it is: a SHA-256 in hex the trierarch makes, the same on every trierarch of the fleet on that subscription. None when the trierarch cannot tell. */
subscriptionId: subscriptionIdSchema.optional(), // z.string().regex(/^[0-9a-f]{64}$/)
```

- `readAt` changes meaning: when the numbers were true, so for Codex when Codex wrote the count. With empty `windows` it says when the trierarch last tried.
- Empty `windows` with a `subscriptionId` means: this subscription exists, its use is not known. The schema already accepts an empty list.
- The hourly usage message uses the same schema, so it carries the id too. The plugin's usage history and the Usage page ignore it and stay per computer and harness.
- One id adds about 90 bytes to a report, within its 16 KB ([0028](../decisions/0028-report-details.md)).

**The answer.** A new `packages/common/src/trierarch/usage-status.ts`, so the plugin and any reader share one shape:

```ts
export const usageStatusSchema = z.strictObject({
  subscriptions: z.array(
    z.discriminatedUnion('state', [
      z.strictObject({
        state: z.literal('known'),
        subscriptionId: subscriptionIdSchema,
        harness: harnessSchema,
        usedPercent: percentSchema,
        elapsedPercent: percentSchema,
        startsAt: z.iso.datetime(),
        resetsAt: z.iso.datetime(),
        readAt: z.iso.datetime(),
      }),
      z.strictObject({
        state: z.literal('unknown'),
        subscriptionId: subscriptionIdSchema,
        harness: harnessSchema,
        /** The last weekly reading's time, null when there was none. */
        readAt: z.iso.datetime().nullable(),
      }),
    ]),
  ),
  /** Trierarchs that run a harness on a subscription they cannot name. */
  unidentified: z.array(z.strictObject({ trierarchShipId: idSchema('ship'), harness: harnessSchema })),
});
```

Thomas's own example, asked on Friday 25 December at 12:00 UTC, with a third subscription not read since its reset:

```json
{
  "subscriptions": [
    { "state": "known", "subscriptionId": "3f1c...", "harness": "claude-code", "usedPercent": 90, "elapsedPercent": 98, "startsAt": "2026-12-18T15:21:36.000Z", "resetsAt": "2026-12-25T15:21:36.000Z", "readAt": "2026-12-25T11:42:00.000Z" },
    { "state": "unknown", "subscriptionId": "77d0...", "harness": "claude-code", "readAt": "2026-12-23T22:10:00.000Z" },
    { "state": "known", "subscriptionId": "a92b...", "harness": "codex", "usedPercent": 70, "elapsedPercent": 50, "startsAt": "2026-12-22T00:00:00.000Z", "resetsAt": "2026-12-29T00:00:00.000Z", "readAt": "2026-12-25T09:05:00.000Z" }
  ],
  "unidentified": []
}
```

`unidentified` is the one part of the answer Thomas has not seen. Without it, a setup token nobody named would be missing without a word. Counting it as an entry of its own could show one subscription twice, which Q5 rules out.

### 4.2 Core

Core's code does not change. It stores report details without meaning and passes plugin calls on without knowing what they are for ([plugin calls](../plugin-calls.md)). Its release carries the new common, and [compatibility](../compatibility.md) names that release as the minimum for both packages below. `PLUGIN_TARGETS` must name the trierarch plugin, as its repository procedures already need.

### 4.3 The trierarch plugin

**The procedure.** `usage.status`, input `{}`, exposed on the plugin's internal dispatch next to `repositories.list`. It changes nothing and keeps nothing.

**Who may call it.** The plugin checks `fleet:read` in the scopes core verified for this call. The asking ship's read reach does not narrow the answer (Q4).

**What it does:**

1. It reads the fleet's trierarchs and their latest reports with the existing `ListMachines`. Retired ships are left out. A silent trierarch counts, since a reading of any age within its window does (Q6).
2. If the fleet refuses any of these reads, the call answers `BAD_GATEWAY`. A partial list would look complete.
3. Readings without a `subscriptionId` go to `unidentified`.
4. The others are grouped by `subscriptionId`.
5. In each group it looks only at the weekly window (`windowMinutes` 10,080) of each reading, and only where `resetsAt` is after now. The one with the newest `readAt` wins; at the same `readAt`, the higher used percent. Nothing is added up or averaged. The newest wins even when an older one says more, as after an early reset by the vendor.
6. From that reading:
   - start = `resetsAt` minus the window's length
   - elapsed percent = (now minus start) / the window's length x 100, held between 0 and 100 and rounded to one decimal, worked out when it answers
   - used percent, `resetsAt` and `readAt` as reported
7. A group with no such reading is `unknown`, with the newest `readAt` of its weekly readings that have reset, or null. It never shows last week's percent or a guessed 0%.
8. The list is sorted by harness, then `subscriptionId`, so two answers compare easily.

A trierarch with no report, or a harness on an API key only, adds nothing.

**Cost.** One fleet read for the list and one per trierarch, over the internal network. Core gives the call at most 30 seconds.

### 4.4 The trierarch

**The subscription id.** SHA-256, in lowercase hex, over these parts as UTF-8, joined by a newline:

| Login of the harness's sessions | Parts |
| --- | --- |
| Claude Code `/login` | fleet id, `claude-code`, the organisation id (`orgId`), `oauthAccount.accountUuid` from `.claude.json` |
| Codex ChatGPT login | fleet id, `codex`, account id, user id |
| Setup token | fleet id, `claude-code`, the operator's name for the subscription |
| API key | none: it is not a subscription |

- The fleet id makes one subscription's id differ between fleets, so nobody can follow it from one to another. Every trierarch of one fleet makes the same id.
- Two ids, not one: one organisation can hold several people's subscriptions, and one person can be in several organisations.
- The trierarch reads only the named fields. It never reads, logs or reports an email or a person's name, and never puts the unhashed ids in the report or a log.
- `.claude.json` is the one in `CLAUDE_CONFIG_DIR` when that is set, else in the home folder.

**Id and numbers belong together.** The trierarch reads the id with each reading and keeps the two together. On each pass it compares the current login's id with the kept one. When they differ, it reads the subscription again at once, without waiting for 30 minutes or for work, and never reports the old numbers under the new id. A failed read keeps the previous reading only when the id is the same.

**When the harness says nothing.** Today such a harness is left out of the report. With a subscription login whose id is known, it is reported with that id and empty `windows`.

**The token name.** A new setting in the trierarch's `config.json`: `logins.tokenSubscription`, a trierarch name such as `claude-1`. `aeolus-trierarch login claude-code --token-subscription <name>` sets it, keeps every other key and restarts the service, as `login --default` does.

- It is used only for the setup token in `model-token`, never for a `/login`.
- The operator gives the same subscription the same name on every server. The trierarch cannot check that: two names for one subscription show as two entries, and one name for two shows as one.
- When the token is stored but has no name, sessions run as before, the reading goes out without an id, and `config check` and `status` say which command names it.
- A name can be guessed from its hash by trying likely names, so the setup guide says not to use an email.
- A subscription reached by `/login` on one server and by a setup token on another shows as two entries, since the token gives no ids to match. The setup guide says to use one kind of login per subscription.

**Codex's read time.** `readAt` becomes the time on the token count the numbers come from. Without this, "newest" in 4.3 would pick whichever trierarch last opened an old log. The 30-minute interval keeps its own clock.

**Prerequisites.** Both are wrong numbers today, and under a subscription id they would be wrong numbers with a name on them:

- [#761](https://github.com/ThomasHendrickx/aeolus-fleet-trierarch/issues/761): the Claude Code reading runs on the login its sessions use. Where sessions run on the setup token, the reading's own turn gets that token too, and the id comes from the token's name.
- [#763](https://github.com/ThomasHendrickx/aeolus-fleet-trierarch/issues/763): the Codex reading takes only session logs whose `creator_account_id` and `creator_user_id` in `session_meta` are the current login's. A log without them is skipped. Of the logs left, the newest token count wins.

Which login host sessions get is open in [#762](https://github.com/ThomasHendrickx/aeolus-fleet-trierarch/issues/762), where the doc and the code disagree. This design holds either way: the id follows the login the sessions use.

[#760](https://github.com/ThomasHendrickx/aeolus-fleet-trierarch/issues/760), reading again after a reset without waiting for work, is not needed first: until it is fixed, an idle subscription shows as unknown after its reset. The trierarch's doc also says Codex reports 0% used after a reset. That goes against Q7, so the build removes it from the doc.

## 5. Tests that prove it

**Common** (unit)

1. A report with a valid `subscriptionId` parses, one without it parses, and one with an email or a short id there is refused.
2. A `known` entry without a percent is refused, and so is an `unknown` entry with one.

**The trierarch plugin** (unit with in-memory ports, except 10 and 11)

1. Thomas's example: 16 trierarchs on 4 servers, each server with one trierarch per subscription, each with its own read time and percent. The answer holds exactly 4 entries, each with the numbers of its newest reading and none with a sum.
2. Claude at 90% used and 98% elapsed, Codex at 70% and 50%: the answer shows exactly those numbers.
3. An older reading at 80% and a newer one at 5% with a later reset: the entry says 5%.
4. The newest reading has no windows and an older one is still in its window: the entry is `known`, from the older one.
5. Every reading's window has reset: `unknown`, with the last `readAt`. One second before the reset it is still `known`.
6. An id with no windows on any trierarch: `unknown`, `readAt` null.
7. A reading with only a 5-hour window: `unknown`.
8. A reading without an id: in `unidentified`, not in `subscriptions`.
9. One trierarch's report cannot be read: `BAD_GATEWAY`, no list. A silent trierarch still counts, a retired one does not.
10. Without `fleet:read`: `FORBIDDEN`. With it, a ship that cannot read any trierarch's report itself still gets every subscription. A non-empty input: `BAD_REQUEST`. (integration)
11. A crewed ship calls `usage.status` through core's `fleet.callPlugin` over REST and gets the answer. A second fleet's subscriptions never appear in it. (integration)

**The trierarch** (unit on captured files, except 9)

1. The same login on two trierarchs of one fleet gives the same id; in another fleet, a different one.
2. Two people in one organisation, and one person in two, give different ids. So do Claude Code and Codex with the same two ids.
3. A login file with an email and names: neither they nor the unhashed ids appear in the report or the log.
4. A setup token with a name gives that name's id, the same on two trierarchs. Without a name, the reading goes out with no id, and `config check` names the command.
5. A harness on an API key only reports no subscription.
6. #761: with sessions on the setup token and the operator signed in to another subscription, the reading's turn runs on the token.
7. #763: the newest log is another login's: its numbers are not used. With no log of the current login, the id goes out with empty `windows`.
8. A login switch: the next pass reads again at once, and no report ever pairs the old numbers with the new id. `readAt` for Codex is the time on its token count.
9. Contract test: the report as the trierarch sends it parses with common's schema, with and without an id.

Before the trierarch's release, one check by hand on a real computer: a turn on a real setup token states the subscription's weekly window. Unit tests on captured output cannot show that. Without it, subscriptions on a setup token stay `unknown`.

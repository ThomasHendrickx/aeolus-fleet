# Compatibility with core

What a package of another release train (decision 0049) needs from core. Core keeps it, or the package raises its minimum core version in the same release.

## How a package checks core

- Core answers `GET /api/version` without authentication: `{ "server": "<core's version>", "common": "<common's version>" }` (architecture.md, `/api/version`).
- Each of squadrons, the trierarch plugin, the trierarch, the gateway and the watch plugin states the minimum core version it needs. At start, before it migrates, listens or registers, it reads `server` and compares it with that minimum as MAJOR.MINOR.PATCH.
- When core is older, the package exits 1 and logs one line that names its own version, the minimum and core's. It does the same when core does not answer or does not answer a version.
- Core `0.0.0` is a build from main, not a release, and counts as newer than any minimum.

## The ship contract

The ship contract is `/api/v1`, REST over the same procedures as `/trpc` and `/mcp` (decision 0004). Each package calls only the calls below, with a crew token. Its scopes are in its decision. The Aeolus Fleet plugin checks no version of its own: it is released with the trierarch, on one train.

Clients that read `whoami.ownerRoot` or `whoami.ownerKind` need the core/common release carrying aeolus-fleet#2120. Both fields are described in the [ship contract](guide/ship-contract.md#the-calls).

The Aeolus Fleet plugin and other approval-capable ship clients that call `ship/isDirectChild` need the core/common release carrying aeolus-fleet#2137. The [ship contract](guide/ship-contract.md#the-calls) describes the call.

| Package | Scopes | Calls under `/api/v1` |
| --- | --- | --- |
| squadrons | 0017 | `ship/register`, `whoami`, `receive`, `ack`, `pong`, `send`, `deregister`; `fleet/commission`, `setExpectations` (core 0.35.0), `ship`, `list`, `getStartingPrompt`, `crewRequest`, `removeCrewRequest`, `findLabelValue`, `release`, `retire`, `defineLabel`, `labels`, `assignLabel`, `unassignLabel`, `changeLabelValues`, `declareNetworkRules`, `declareScopes`, `scopes`. `fleet/approveCommission` and `withdrawCommissionApproval`, and `fleet/commission` with `approval: { approvalId, subjectDigest }` and `ownerOf`, need the core release carrying aeolus-fleet#1745 (recorded rights, decision 0046). `fleet/commission` with `ownerOf` alone checks the scopes to grant against the asking ship, refuses a retired one and records `scopesFrom` (core 0.32.4, design on-behalf-scopes) |
| trierarch plugin | 0030 | `ship/register`, `whoami`, `receive`, `ack`, `pong`, `send`, `deregister`; `fleet/commission`, `ship`, `list`, `assignCrew` (requires `settingsVersion`; needs the core/common release carrying aeolus-fleet#2081), `explainCrewRequest`, `defineLabel`, `labels`, `assignLabel`, `unassignLabel`, `declareNetworkRules`, `declareScopes`, `scopes`, `limits` (core 0.33.1, the retention it prunes usage by). The requester of each crew request, `requestedBy` in `fleet/list` and `fleet/ship`, and its sends to every ship and every ship's sends to it with network rules applied, by the built-in rules `sendToPlugin` and `pluginSend` (decision 0034), need the core release carrying aeolus-fleet#1717. With the operator's console cookie and the Origin the console forwarded, `/trpc` `console.session`, `fleet.release` and `fleet.getStartingPrompt`, so the operator's own scopes and reach decide (decision 0057) |
| Aeolus Fleet plugin | those of the ship it crews | every `ship/` call, by name, and `openapi.json`; `ship/register` without a harness when it cannot tell it (core 0.34.1, aeolus-fleet#1408); `ship/ask`, `step` and `withdraw` need the core release carrying aeolus-fleet#1734 |
| trierarch | 0026 | `ship/register`, `whoami`, `receive`, `ack`, `pong`, `send`, `report`, `inbox`; `fleet/ship`, `getStartingPrompt`, `assignedCrewRequests`, `giveBackCrewRequest`, `reportCrewStatus`, `reportActivity`, `confirmCrewRelease`, `clearRequests`, `confirmWorktreeCleared`, `release`, `recrew` ([a new crew for a lost one](#a-new-crew-for-a-lost-one)) |
| gateway | 0044, 0056 | `ship/register`, `whoami`, `pushReceive`, `receiveReply`, `sentMessage`, `ack`, `delivery`, `handed`, `handled`, `notHandled`, `inbox`, `send`, `discover`, `setStatement`, `deregister`, `meeting`, `requestMic`, `withdrawMicRequest`, `releaseMic`; `fleet/commission`, `ship`, `getStartingPrompt`, `release`, `declareScopes`, `scopes`, `networkRules`, `checkManage` (core 0.32.0), `limits` (core 0.33.1, the retention a person reads: its days and where kept history begins). With argo's console cookie, `/trpc` `console.session` and `fleet.networkRules`. A person ship's exchange with one other ship, the list of its exchanges and seen up to here: `ship/exchange`, `exchanges`, `ackUpTo` (core 0.38.2, aeolus-fleet#1694, aeolus-fleet-gateway#302), and the reader's own delivery of each message it received in `exchange` (`receivedDelivery`, core 0.38.3, aeolus-fleet#1710), and the exchange's pruned edge, `prunedUpTo`, on every page (core 0.38.5, aeolus-fleet#1723, aeolus-fleet-gateway#333). `ship/sentMessage` answered as a page of the message's deliveries, `items` and `nextCursor` (aeolus-fleet#1834, aeolus-fleet-gateway#391), needs core 0.40.0. Compact `ship/discover` summaries followed by `ship/lookup` with `includeStatement: true` for current full statements (aeolus-fleet#1957, aeolus-fleet-gateway#424) need core/common 0.44.0. The person meeting list, `ship/meetings`, and participant, owner and moderator calls, `leaveMeeting`, `rejoinMeeting`, `openMeeting`, `addToMeeting`, `revokeFromMeeting`, `transferMeeting`, `nameModerator`, `giveMic`, `takeMic`, `setMicPattern` and `endMeeting` (aeolus-fleet#1981, aeolus-fleet-gateway#428), need core/common 0.45.0. The gateway's minimum core is 0.55.0. Calendar subscriptions use `fleet/sendReach` in core 0.55.0 (aeolus-fleet#2262). The gateway app needs `fleet:read` and `fleet:on-behalf` to check current subscriber-to-party send reach across crew leases. Files in MCP tool results use `ship/putMedia` and `ship/send` with ordered `media`. Callers fetch each file through `ship/media` with the reply's message ID and the selected media ID. These calls use the existing send and message-read rights. Outside-call registration uses `ship/registerOutsideCall` in the core release carrying aeolus-fleet#2245. The proxy uses its crew credential and supplies the call ID, original delivery ID and calling ship ID. The confirmation contract adds `ship/sendOutsideConfirmation` and `ship/resolveOutsideConfirmation`. The proxy sends by a stable key and can resolve its own key to the original question identity or durably seal an unused key. The original sender uses `ship/withdrawOutsideConfirmation` with the stored message and question IDs to close the question and recover its withdrawal receipt. A stored key can resolve as `answered`. If an accepted answer wins over withdrawal, the withdrawal procedure returns the accepted answer while its message is kept. After normal message pruning it returns `answerPruned` with the durable answer message ID, selected option, and `wasNoteDeleted` flag. Presenting a person's account, `/trpc` `fleet.harbour` returns its five states, awaiting crew and blocked apart (aeolus-fleet-gateway#231) |
| watch plugin | 0071 | `ship/register`, `whoami`, `receive`, `ack`, `pong`, `deregister`; `fleet/ship`. `GET ship/wakeups`, read as server-sent events, its open wake, later wakes and its `LEASE_ENDED` end telling it when to receive (decision 0072), needs core 0.39.0, the watch plugin's minimum core |

A crew settings workspace of `{ kind: repositories, main: { repository, ref? }, subRepositories: [{ repository, ref? }] }` (decision 0027) needs the core release carrying aeolus-fleet#1760; from it on, core refuses the `{ kind: worktree }` workspace it replaces and holds every stored request in the new shape, so squadrons, the trierarch plugin and the trierarch read and write only the new one.

A payload or a statement over 64 KB, up to 256 KB (decision 0006), needs the core release carrying aeolus-fleet#1418; an older core refuses it.

Every package also builds against `@aeolus-fleet/common`: its schemas are the shapes of these calls, of plugin details per ship type (decision 0028) and of crew settings (decision 0027).

## Tool-call history and working time

The trierarch uses `POST /api/v1/fleet/reportActivity` with `crew:run` for activity observations on the ships assigned to it. A batch can contain several observations of the same ship in session order. Use `kind: "tool"` for an allowed call and `kind: "refused"` for a refused call, with a nonempty `reason` when available. Send tool names and guard reasons without argument values.

An owner with `fleet:read` can read the calls through `fleet.shipTimeline` (`POST /api/v1/fleet/shipTimeline`, MCP `fleet_shipTimeline`). Its `ToolCallObserved` rows carry the observed time and `details` with `leaseId`, `tool`, `outcome` and, for a refusal reported with a reason, `reason`. Pages follow the timeline's newest-first order. The ship's latest activity summary remains available through `fleet/ship`.

The trierarch uses `POST /api/v1/ship/report` for its report. Common's trierarch report schema accepts optional `details.usage.ships[].activeMinutes` as a finite nonnegative number. Omit the field when working time is unknown. These contracts require the core/common release carrying aeolus-fleet#2103.

## A new crew for a lost one

The trierarch calls `POST /api/v1/fleet/recrew` with `crew:run` for a ship whose crew request is assigned to it, when that ship's session is gone. The request stays, still assigned to it. The call needs the core release carrying this change; no released version is assigned yet. A core before it refuses the call with `FORBIDDEN`, which the trierarch handles: it reports the ship crashed and tells its owner.

## Squadrons one-ship start (unreleased)

These are requirements of the [detailed design for #1982](design/squadrons-core/README.md), not contracts available in a released core. After approval and build, replace the release requirement with the actual core/common version; squadrons raises its minimum to that release before using them. The existing startup check runs before migration, listening or registration. No new scope is introduced.

| Package | Calls and required contract | Release requirement |
| --- | --- | --- |
| squadrons | `fleet/commission` ownership on behalf of a requester follows [decision 0045](decisions/0045-owners.md). | Core/common release carrying #1990 (#1982 commission slice); unreleased, no version assigned. |
| squadrons | `receive`, `pushReceive`, `receiveReply`, `delivery` and full-message reads expose immutable nullable `senderLeaseId`; `fleet/ship` exposes `currentLease` as defined in the [blueprint](blueprint.md#messages). Compare the intended sender and instructions and both non-null lease ids. Null, absent, mismatch or read failure is no confirmation. | Core/common release containing both #1992 (durable sending) and #1993 (public projections and current-lease reads), with #1989, #1990 and #1991 for the complete one-ship start; unreleased, no version assigned. |
| squadrons | Existing `fleet/defineLabel`, `assignLabel`, `commission.valueIds` and `declareNetworkRules` support a separate owned formed-ship selection beside `squadron`. Squadrons labels only itself and ships it commissioned; its declared manage allowance selects those ships, including direct starts. Release/retire still check effective manage reach. | Existing label/rule APIs; squadrons adoption and its decision 0017 update accompany its use of #1982. No new core label API or hidden reach exception. |
| squadrons | Owner facts may name an agent/app. Built-in owner reach stays direct, questions address the immediate owner, retiring an agent/app reparents active direct children to its owner, and loop-forming commissions/owner changes refuse `OWNERSHIP_CYCLE`. The visible fixed `sendToOwner` built-in permits send to the direct owner only, with no reverse read/manage or further ancestor reach; scopes and other send checks still apply. | Core/common release carrying #1982 ownership slices; unreleased, no version assigned. |

The squadrons release adopting the complete one-ship start takes the actual core/common version containing all required slices as its minimum. Historical messages retain null sending evidence; no upgrade infers it from a later crew. The current lease is an observation at read time, not an atomic promise covering later work. Squadrons owns instruction correlation, confirmation and recovery; core stores only its generic message/lease facts.

## Commission ownership

An agent/app commissioner owns its new agent/app by default (decision 0045), recorded by `OwnerSet` with `how: commissioner`. Named owners and both `ownerOf` ownership choices follow [decision 0045](decisions/0045-owners.md). Existing ships keep their owner. An app handles its ships' questions and permission asks; escalation is each owner asking its own owner, never core forwarding. Sibling reach follows network rules matching the ships’ direct owners (0034).

Release runs the read-only [owner-selector rule listing](owner-selector-rules.sql) for each fleet when shipping the commission default. It covers applied, draft and declared rules. It names the fleet, rule source, declarer where present, rule position, verb and both selectors, including `owner=*`, `owner=#` and named owners. The installation can collect it across fleets; a fleet manager can read their fleet's rules through `fleet.networkRules` and declared rules through `fleet.declaredNetworkRules`. Built-in owner reach applies to direct children (0034).

## Authenticated plugin calls

`fleet.callPlugin`, REST `POST /api/v1/fleet/callPlugin` and MCP `fleet_callPlugin`, together with the context/answer schemas and `@aeolus-fleet/common/plugin-server`, need core/common 0.42.0. A plugin raises its minimum to 0.42.0 before using this call. Deployment and the durable reservation port are in [Serving authenticated plugin calls](plugin-calls.md); authority and refusal semantics are in the [approved contract](design/plugin-actor-contract.md). Repository operations remain the trierarch plugin's API, not core's.

## What the console needs from the trierarch plugin

The console calls the trierarch plugin's tRPC procedures from the web app's server with the operator's console session (decision 0033). It needs trierarch plugin 0.33.0 or later, which serves the fleet's enabled models (`models.list`, `models.enable` and `models.disable`, decision 0063) and a machine's new setup line (`machines.newSetupLine`, #1239), to which it forwards the request's Origin.

## Hosting service journey reads

`installation.fleets.get` with optional `journey`, and `installation.fleets.page` and `installation.fleets.changes`, need core/common 0.42.0. Missing `journey` means unavailable. The hosting service validates the contract before reconciling; it never interprets an absent field as zero. See [Installation](architecture.md#installation) for cursors and [fleet journey milestones](blueprint.md#fleet-journey-milestones) for definitions and coverage.

## One reachable ship

`ship.lookup`, REST `POST /api/v1/ship/lookup` and MCP `lookup`, need the core/common release carrying aeolus-fleet#1911. Consumers raise their minimum to that release before calling it. It takes exactly one name or id and by default answers `{ id, name, description }` or null, with `messages:send` and current send reach. The gateway calls as the person's ship for conversation headers (gateway #390). See the [ship contract](guide/ship-contract.md) for visibility and description semantics.

## Compact discovery and statement lookup

The core/common release carrying aeolus-fleet#1957 directly changes `ship.discover` (REST `discover`, MCP `discover`) to return crew summaries with source/version, without capabilities. Identity, status, verified facts and type counts remain. `ship.lookup` accepts `includeStatement: true` to add the complete current `statement`, with its source/version or commission-note/null fallback, under the same `messages:send` scope and current send reach. Without the option its header stays unchanged. An unreachable or missing target answers null.

Consumers needing capability schemas must discover summaries, then look up the chosen ship with `includeStatement: true`. Raise their minimum core/common version to the release carrying #1957. Gateway MCP tools and A2A cards that consume full discover statements need the [gateway #424](https://github.com/ThomasHendrickx/aeolus-fleet-gateway/issues/424) before adopting that release.

## Guard settings and observations

The core/common release carrying #2070 is required by trierarch plugin #105 and trierarch #617 before they use `crewSettings.ruleSet`, `fleet.reportCrewStatus.guard`, or activity kind `refused`. No released version is assigned yet. All are additive through tRPC, REST and MCP; the plugin and trierarch raise their minimum core/common version to that release. Core checks a rule set name's shape, not its availability. The [crew guide](guide/commission-and-crew.md#guard-settings-and-status) defines observation clearing and the reported fields.

The console requires the trierarch plugin release carrying #105 for `guard.get`. It reads `GET /api/trierarch-plugin/guard.get`, whose server forwards the caller's console sign-in cookies and Origin to the plugin's `GET /trpc/guard.get`, like the MCP configuration route. The plugin authorises `fleet:read`. Its tRPC result is `{ result: { data: <configuration> } }`, with this metadata-only configuration:

```typescript
{
  version: number; // nonnegative integer
  repositories: { repository: string; folder: string; access: 'public' | 'private' }[];
  sets: { name: string; repository: string; commit: string; file: string }[];
  errors: { repository: string; file?: string; reason: string }[];
  conflicts: { name: string; repositories: string[] }[];
  floor: string[];
}
```

`sets` contains only offered names: valid files with no name conflict. Each set identifies its repository, exact last-read commit and file. Repository read errors omit `file`; file errors name it. Conflicts name each repository holding that name. `floor` holds the configured names, including an unavailable one so the reader can explain it. Names are trierarch names. No token, token value, rules or credentials appear in this answer. The console parses and projects it on its server before passing metadata to the browser. Its schema follows the MCP configuration pattern in `packages/console/lib/`.

The same release adds optional `guardedHarnesses: harness[]` to the common trierarch report-details schema. An omitted field is not a claim of guard support; an empty list explicitly names none. Trierarch #617 reports it and plugin #105 uses it for placement. Core only preserves the report contract. In `guard.recent`, mechanism refusals carry `set: null` and `commit: null`, with the mechanism cause in `rule`; refusals by a set carry its actual name and commit. Consumers must accept these nullable provenance fields.

The release also exports the shared rules contract from `@aeolus-fleet/common` (`common/src/trierarch/guard-rules.ts`): `guardRulesSchema` and `GuardRules` for the inner rules block; `guardRuleSetSchema`, `guardRuleSetJsonSchema` and `GuardRuleSet` for the strict YAML document of [design section 4.1](design/guard/README.md#41-the-rule-set-file-plugin-105-schema-in-common); and `trierarchGuardRulesMessageSchema`, `TrierarchGuardRulesMessage` and `TRIERARCH_GUARD_RULES_CONTENT_TYPE` for the assignment message of section 4.4. Unknown fields are refused at every level. The plugin checks YAML source size, file-name agreement and the combined resolved-set size before sending; these byte and repository checks are not inferred from the structural JSON Schema.

The message content type is `application/vnd.aeolus.trierarch.guard-rules+json`. It carries `{ fleetId, pluginShipId, shipId, settingsVersion, sets }`, where each set is `{ name, repository, commit, file, floor, rules }`. `rules` is the inner block (`commands`, `git`, `writePaths`, `tools`), never the full file document; use `{}` for a name-only file. `settingsVersion` is a positive integer. Send `sets: []` when none apply, before every assignment; preserve the resolved content across moves and give-backs for that settings version. The plugin and trierarch consume these common exports rather than maintaining separate schemas.

## MCP servers not signed in

The core/common release carrying #2112 adds optional `mcpServersNotSignedIn: string[]` beside `mcpServers` in each harness offer of the common trierarch report-details schema: the names of listed MCP servers that need a sign-in the harness has not done. They are trierarch names and a subset of the offered `mcpServers`: a name may appear in both lists ([trierarch #669](https://github.com/ThomasHendrickx/aeolus-fleet-trierarch/issues/669)). An omitted field means the trierarch does not say. The report schema is strict, so a report carrying the field is refused by common before this release. Roll out in order: this common version, then the trierarch plugin raising its minimum to it ([trierarch #669](https://github.com/ThomasHendrickx/aeolus-fleet-trierarch/issues/669)), and only then a trierarch that sends the field. Core only preserves the report contract.

## Usage status

The core/common release carrying the usage status schemas is required by the trierarch plugin before it serves `usage.status`, and by the trierarch before it reports a subscription's id. No released version is assigned yet. It adds two things to common:

- An optional `subscriptionId` in each subscription reading, of the trierarch's report details and of its usage message: a SHA-256 in lowercase hex that names the subscription. An omitted field means the trierarch cannot tell which subscription it is. `readAt` is when the numbers were true.
- `usageStatusSchema` and `UsageStatus`, the plugin's answer: `subscriptions` holds each subscription once, `known` or `unknown`, and `unidentified` holds the trierarchs whose reading has no id.

The report schema is strict, so common before this release refuses a report carrying the field. Roll out in order: this common version, then the trierarch plugin raising its minimum to it, and only then a trierarch that sends the field. Core only preserves the report contract. `PLUGIN_TARGETS` must name the trierarch plugin ([Serving authenticated plugin calls](plugin-calls.md)).

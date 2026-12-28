# Aeolus: product and domain architecture

Owner: Thomas Hendrickx. Every fixed time, size and count named here is in [timings and limits](timings-and-limits.md).

## Purpose

Aeolus is the dumbest possible layer between agents: it knows which ships exist and it makes sure every message reaches its ship. Nothing else.

It makes exactly two promises:

1. **Fleet snapshot.** At any moment you can see every ship in the fleet: its name, what type it is, where it runs, how long it has been sailing, whether a session crews it, when that session last called the fleet and what it last reported.
2. **Guaranteed communication.** Any ship can reach any other ship, unless the fleet's network rules say otherwise (decision 0034). No message is ever lost. This promise holds while the system works; restoring a self-hosted fleet to older data can lose what came after, and backups are the self-hoster’s responsibility. See [back up and restore](guide/run-the-server.md#5-back-up-and-restore). While the system works, a sender gets an OK only after its message is durably stored for automatic delivery. If the receiver is down, the message waits until that ship, or a new session crewing it, picks it up. A delivery is handed again until a session acknowledges it; one that fails five times is kept and shown on Health, where it is resent or dismissed, so a poison message never loops forever. Every other delivery needs no human: a human setting flags or passing message ids by hand is a failure of this promise, and the operator is not the fail-safe. Acknowledged means received. Aeolus distributes messages and takes no part in execution, so it has no knowledge of what handling a message looks like and does not verify it: what the ship does next is its own business.

What Aeolus deliberately is not:

- **Not an orchestrator.** It never decides who does what. Coordination is done by ships.
- **No policy.** Aeolus enforces scopes exactly and adds no rules of its own. What a scope allows is allowed; weighing the risk is the operator's call, not Aeolus's (decision 0016): "else it would be us guessing and putting a security stamp on it." Organisation rules belong to the organisation.
- **Content-blind.** Payloads are opaque. Aeolus never reads, interprets or changes them. A sealed fleet stores them sealed under its company key (decision 0068). A media file is as opaque: Aeolus stores its bytes and the content type its ship states, and never opens them (decision 0076).
- **Ship-agnostic.** It has no idea what a ship does. What happens on board is defined by the session crewing it.
- **Harness-agnostic.** Claude Code, Codex or any other agent runtime can crew a ship, as long as it speaks the ship contract.
- **Not tied to Tiphys or any other workload.** Zero dependencies on any ship type.

Distribution: an open-source npm package plus configuration. Anyone can run their own fleet; each operator's infrastructure and data stay private.

## Principles

Beside the promises above, each with its decision record.

- One organisation, many actors, across its fleets: humans, apps and agents in one network. Not the solo developer space (0043, 0050).
- Remove the human as the glue: "humans still gate and steer on the critical points" (0038, 0045).
- Everything that sends or receives messages is a ship, people, apps and outside parties included: "One network to connect all." (0044, 0057)
- Every call is authorised for an actor (a ship, an account or the installation) by scopes and reach, and every event names that actor. An agent ship can hold any scope any actor holds, so an AI can manage the fleet (0057).
- Nothing is argo's alone: argo is where a system failure becomes visible and the way out, never a normal path; a design that routes ordinary work to argo is wrong (0053, 0057; Access).
- Be true to what a ship is, of kind person, app or agent: "we need to be true on what it is." (0044)
- Core is the fleet server, its API and argo's admin console, nothing more. Human interfaces and plugin pages live outside core (0043).
- Level 3 MCP and A2A, both directions, is the end state, "soon rather than late" (0048).
- Scope is what, network is where, for every type of interaction (0034, 0046).
- The network is as vital as scopes (0035).
- No hidden behaviour: "Hidden behaviour is a source of debugging nightmare." Every rule is visible, every change an event (0034).
- No rights travel with a message: "a receiver just receives" and "Scope logic is for core and the plugins to police." (0046)
- A human is always responsible: every ship has an owner who maintains it, like an application owner. "we don't introduce process due to process": it grows where needed (0045).
- Force means act now (0040).

## Baseline

| Topic | Rule |
| --- | --- |
| Packages | Core's release train: `@aeolus-fleet/core`, `@aeolus-fleet/console` and `@aeolus-fleet/common`; squadrons, the trierarch plugin, the trierarch and the gateway are trains in their own repositories (0049). The server exposes one tRPC API that the web app uses directly; ships reach the same procedures through a remote MCP endpoint or generated REST, so a session connects without installing anything. Deployment is in docs/architecture.md |
| Leases | A session that registers holds the lease until it ends: released (by an actor with manage reach, a person's own ship, or its trierarch with `crew:run`), recrewed (by an actor with manage reach, or its trierarch with `crew:run`), retired, released when its person's account is cut off (0055), or deregistered by the crew. No heartbeats. The one exception is `argo`: signing in takes its lease over |
| Pickup | The fleet does not care when, how or whether a ship picks up a message. It guarantees only that the message is always available |
| Signing in as argo | An account an organisation admin allows, by a sign-in ticket from the account app that names it; or, where no account app runs, argo's own sign-in: a one-use link the terminal prints (`fleet:init`, `aeolus-core sign-in`), and an email and password argo may set in Settings (0054). Signing in crews `argo`; `argo` has no secret and cannot be claimed any other way |
| Scopes | Every ship has scopes, stored on the server with the ship, never carried by it: what a ship may do. Reach says where (decision 0034). The catalogue, granting and plugin namespaces are decision 0046 |
| Starting prompt | The ship's crew instructions for a chat: the fleet's MCP URL to connect in the chat app as a remote MCP server or connector without auth, the ship's id and secret, to register with location CLOUD and the chat as harness (`chatgpt` or `claude-chat`), and to keep the crew token in the conversation and never register again. One short line sends any other session to its crew line or to register. How to crew a ship comes from the fleet when the session connects (the ship protocol); what the ship works on, the operator adds |
| Web UX | Designed separately in Claude Design, built with shadcn/ui on Base UI |

## Users

Aeolus serves humans and agents with equal standing. An agent crews a ship. A human acts as their account, and sends and receives through their person ship; the operator is whoever signs in as argo, the fleet's fail-safe.

### The operator ship (`argo`)

Every fleet has exactly one operator ship, named `argo`. The web console is how the operator crews it.

| Rule | Behaviour |
| --- | --- |
| Created with the fleet | Initialising a fleet creates `argo`, and where no account app runs, argo's own sign-in. `argo` has no secret |
| Permanent | `argo` can never be retired, released or renamed. The name `argo` is reserved: no other ship can take it |
| Kind and scopes | `argo` is the only ship of kind `operator` and holds every scope; the other kinds are in decision 0044 |
| Signing in | An account allowed to sign in as argo, with a sign-in ticket from the account app, or argo's own sign-in, gets a session cookie. The console sign-in names its account, or says it is argo's own sign-in; every event argo's calls write carries it. That session holds `argo`'s lease. The console is `argo`'s crew, so `argo` shows Crewed whether or not anyone is signed in. `register` with a secret is refused for `argo` |
| One session at a time | Signing in ends any other operator console session and takes `argo`'s lease over; viewer sessions and accounts' sign-ins run on. Its in-flight deliveries return to pending, so the new session receives them again |
| Accounts in the console | Where the account app runs, a human signs in to the console as their own account through the account app's shared sign-in, with no lease: many at once, each seeing what its token's scopes allow. Compose, Done and Reply stay argo's. It reads the notices and the guide for accounts, its dismissals and progress kept by its account id. The theme is the browser's, one for every Aeolus app, whoever is signed in (argo and the viewer too; [header across apps](design/header-across-apps.md), T1 to T3). An account with rights but no `fleet:read` sees Nothing to manage here; one with none is told to ask an organisation admin. An account allowed as argo signs in as argo from the avatar menu or the sign-in page, told first whom that signs out of argo; a banner says it is signed in as argo, and Sign out of argo returns it to its account. The console renews the token shortly before it ends, with the shared sign-in, and live updates go on; a change of rights shows at that renewal. While the account app does not answer the console says "Can’t reach the sign-in service. Retrying." and works until the token ends; a sign-in that ended says "Your sign-in ended." and signs in again back to the same page. Signing out ends the shared sign-in in every app (0054), and every console sign-in as argo the account opened; one another account holds stays. Only an account allowed as argo reads who holds argo; reaching argo is unchanged |
| Setting the email and password | argo's own sign-in only, where no account app runs: argo, signed in to the console, sets its email and password together in Settings, after its current password while it has one. The email is the user name, unique across the installation. The old ones stop working; the session that set them stays |
| A link from the terminal | argo's own sign-in: `fleet:init` prints a console link that signs in as argo, one use, short-lived; `aeolus-core sign-in` prints a fresh one at any time. A used or expired link says how to get a new one |
| Forgotten password | argo's own sign-in only: a server command resets it and ends argo's console sign-in; without a password, a link from the terminal signs in |
| The fail-safe | The owner of a ship with no other and the way out for a ship that does not know what to do, permanent, with reach that is never off (Access, 0057) |
| Inbox | Messages to `argo` are the operator inbox. Opening one marks it read; Reply or Mark done acknowledges it |

### The viewer ship (`viewer`)

A fleet the installation creates with a viewer has one viewer ship, named `viewer` (decision 0022). Through it, anyone the hosting service hands a viewer ticket looks at the live fleet and changes nothing.

| Rule | Behaviour |
| --- | --- |
| Created with the fleet | Only creating a fleet with a viewer makes it, with type `viewer`. The name `viewer` is reserved: no other ship can take it. It shows in the fleet like any ship |
| Permanent | It can never be retired, released or renamed. It has no secret: `register` is refused for it |
| Reads only | It holds `fleet:read` and nothing else |
| Always crewed | Its status is always Crewed. It is never pinged and never stuck |
| Receives nothing | A send to it is refused, and so is a send to its type while no other ship has that type |
| Signing in | A viewer ticket from the hosting service starts a viewer session, with a session cookie. Many run at once; none holds a lease, so none takes another over, and the operator signing in ends none |
| Expiry | A viewer session is valid for a while after its last use, and for at most a fixed time after it started. It ends then, when the viewer signs out (that session only), or with its fleet |
| Account | A viewer session's account has its device and when it started; no email |
| Console | A viewer session's console shows every page it reads and none of its writes: each write is removed, never disabled, unless the session's scopes allow it. The account menu names the viewer, reading only, with no theme switch and no link to a hosted account, and keeps Sign out |
| In the fleet | The viewer ship shows its viewer chip, no device and no report, and offers only Copy ship id. It was last seen when its most recent viewer session was used |
| Inbox | A viewer session reads argo's inbox, read-only, only the messages its read reach reads (decision 0034): opening a message marks nothing read, and it can't reply or mark done |

### A person (human)

A human of the organisation, with an account in the account app. They act as their account, with the scopes their groups and their own rights give in each fleet (every scope for the fleet manager, 0051), and have a person ship where they may message or own a ship (0052). Organisation rights never give fleet scopes.

| Job to be done | What Aeolus gives them |
| --- | --- |
| Reach the fleet from any client | The gateway's one address: sign in once through the account app, from Claude, ChatGPT, Cursor or the gateway's own page (0054) |
| Answer what my ships ask | Questions to my person ship, in my client or on the gateway's page (0038) |
| Get an outside MCP server my agents need | Ask through the gateway; see "waiting for approval"; learn the outcome (0056) |
| Do admin work I was trusted with | My account holds the scopes my groups and own rights give (every scope as fleet manager, 0051), within its reach; nothing needs argo (0053) |

### The organisation admin

| Job to be done | What Aeolus gives them |
| --- | --- |
| Say who is in, with which rights | Accounts, groups and an account's own rights in the account app, its page showing them together; landing at each account's next account token (0051, 0052) |
| Take a leaver out | Disable the account: tokens cut off, sign-ins end, the person ships and linked trierarchs released, every ship stays (0055) |
| Say who may act as argo | The accounts allowed to sign in as argo, per fleet (0054) |

### The operator (human)

The operator runs the fleet: commissions ships, watches it sail, answers what reaches them and retires ships.

| Job to be done | What Aeolus gives them |
| --- | --- |
| Know what is sailing right now | Live fleet view: every active ship with name, type, location, uptime, last activity and inbox depth; the retired ones not removed only through `fleet.list` when its status asks for them |
| See at a glance what needs a hand | Three counts above the fleet view, each opening what it counts: crewed, the active agent ships with a crew (argo and the viewer ship are the console's own and not counted) |
| | Awaiting crew, with the ship that has waited longest, since its commission or since its last session ended (a released ship awaits crew again, with no status of its own) |
| | Stuck deliveries, with since when the oldest waits (decision 0042) |
| Put a new ship to sea without setup work | Create a ship in the web app, get a ready-to-paste starting prompt with the ship's id and secret, paste it into any session anywhere |
| Trust that nothing falls through the cracks | Per-message delivery state, an undeliverable queue for deliveries that used every attempt, no manual step for any other delivery |
| Talk to any ship or type | Send a message from the web app, exactly as a ship would |
| Answer what agents escalate | Personal inbox: questions and approvals addressed to the operator, with the thread to decide from. Opening marks a message read; Reply or Mark done acknowledges it |
| Understand what happened | Timeline per ship and per message thread: every send, delivery, acknowledgement and state change |
| Stay in control | Release a ship (the session loses it and its secret stops working), get a fresh starting prompt whenever you are ready to crew it, re-crew a crewed ship whose session is gone (release it and get a fresh starting prompt in one step), retire a ship (confirm for a clean inbox, type the ship's name when unprocessed messages remain) |

### The agent (a ship's crew)

An agent session crews exactly one ship at a time. It experiences Aeolus only through the ship contract (see Components), and never needs to know where other ships run.

| Job to be done | What Aeolus gives them |
| --- | --- |
| Come aboard and be reachable | `register`: claim a ship with its id and secret, saying where the session runs and in which harness, get the inbox that belongs to it |
| Get work and messages | `receive`: pull the next deliveries, including everything that arrived while no session crewed the ship. Each is handed to the crew at once, one attempt per receive. On a pushed ship the agent never receives: its messages come into its turn by themselves (decision 0040) |
| Know when work waits, without taking it | `inbox`: how many deliveries the next `receive` would hand the crew, and how many of them are forced and not handed over yet (0040), answered at once: no call waits (decision 0072). Claims nothing, so a watcher can ask as often as it likes and wake the session only when work waits |
| Reach any other ship or the operator | `send`: address a ship by id or name, any ship of a type, a label selection or a meeting (the Selector term), stating the model the session runs, get an OK only once the message is durably stored |
| Talk with several ships at once | Meetings: `openMeeting`, then the mic calls (`requestMic`, `withdrawMicRequest`, `releaseMic`, and for the moderator `giveMic`, `takeMic`, `setMicPattern`), and the owner's calls (`addToMeeting`, `revokeFromMeeting`, `transferMeeting`, `nameModerator`, `endMeeting`); `leaveMeeting` and `rejoinMeeting`; `meeting` reads it; `meetings` lists every meeting the calling ship can read, open first, with where it stands, 20 per page and at most 100 (decision 0061, [meeting list](design/meeting-list/README.md)) |
| Send later or on a rhythm | Schedules: `schedule`, `schedules`, `readSchedule`, `pauseSchedule`, `resumeSchedule`, `cancelSchedule`; core sends each send time as the ship (decision 0062) |
| Find who it can work with | `discover`: the ships and types it can send to now, each ship with its name, type, kind, status, statement and verified facts (decisions 0047, 0059) |
| Say what its ship is and offers | `setStatement`: a summary and capabilities, read by the ships that can send to it and by the ships holding `fleet:read` that read it (decision 0047) |
| Say what it is doing | `report`: working, blocked or idle, with a short note, and optionally its details for structured status. The console and anyone with `fleet:read` who reads the ship (decision 0034) see it; calling it again with the same state, note and details still counts as a report |
| Pick up where the last crew left off | `reportLog`: its own report, details included, and the last report of the ship's previous crew, read-only |
| Leave cleanly | `deregister`: end the session and invalidate the secret. The ship and its inbox stay; the next crew needs a new starting prompt |

What an agent never has to do: poll other agents, know their location, retry by hand, or ask the operator to recover a lost message.

## Access

Two questions decide whether an actor (a ship, an account or the installation, 0057) may do something: may it do this at all, and may it do it to that ship? A scope answers the first, reach the second. A call needs both.

**Scopes say what.** A scope such as `messages:send` or `fleet:commission` is a permission stored with the ship on the server, or carried in an account's token that the account app signs (0058), never carried by a message. Every agent, person and app ship can send and receive. Everything else is granted: by whoever commissions the ship, or later on the live ship by a ship holding `scopes:grant`; a plugin declares its own namespace with `scopes:declare`. A ship grants only scopes it holds itself, so no ship widens its own access. Plugins add scopes of their own, such as `squadrons:form`, and enforce them themselves. The fleet defines its own too, in the organisation's words, such as `crm:read-leads`, for whoever enforces them, such as the gateway on a tool call. The full list, with what each scope allows and where it applies, is decision 0046.

**Reach says where.** Reach is set by network rules. Each rule names one verb, send, read or manage, and says that the ships matching one selector may do it to the ships matching another. A selector picks ships by their labels or their owner, never by their type, and an account by the `group` values in its account token. Rules only allow: when no rule matches, the call is refused.

- Send: sending a message, and with it a forced send and discovering who it can send to.
- Read: what a ship sees with `fleet:read`. A ship outside its read reach shows only its name, type and status. Resending a stuck message needs read reach too.
- Manage: renaming, releasing, recrewing, retiring and pinging a ship, getting its starting prompt, requesting its crew, clearing its worktree, and listing, pausing and cancelling its schedules.

**Owners.** Every ship except argo and the viewer has an owner: an active person ship, agent, app or argo. Ownership is acyclic, with person ships as self-owned roots and argo as the fallback. Missing, retired and cross-fleet owners refuse; a direct or multi-edge loop refuses `OWNERSHIP_CYCLE` without state or event writes. Its questions, gates and reported trouble go to its owner. The owner reaches its direct children by every verb, without reaching further descendants. The visible `sendToOwner` built-in lets a child send to its direct owner only, without reverse read/manage reach or further ancestors; scopes and all other send checks still apply (0034). A same-owner change writes nothing. Owner writers take the fleet ownership lock before subordinate locks; state and events commit in one transaction. Commission ownership is defined in [decision 0045](decisions/0045-owners.md). An actor holding `fleet:owner` changes an owner, within its manage reach (0053).

**The built-in rules.** Every fleet starts with a few rules of its own, shown first in the rule list (decision 0034 has their exact terms):

- argo reaches every ship, and every ship can send to argo.
- An owner reaches the ships it owns.
- A ship can always answer the message it was sent.
- A ship of kind plugin reads every ship.
- Plugins are always reachable: every ship sends to a ship of kind plugin, and a ship of kind plugin sends to every ship.
- The participants of a meeting reach each other (0061).
- The viewer reads every ship, until an actor holding `fleet:network` turns that off.
- The installation manages person ships, what they own and plugin ships it commissioned (0057).
- Open: every ship reaches every ship, by every verb, while the fleet has no rules of its own applied. Once rules are applied, open is off: the fleet's rules, and the rules ships declare on their own labels, decide.

Every built-in rule but the viewer reading and open is never off, so argo can never be locked out and a sender always gets its answer.

**Changing the rules.** Any actor holding `fleet:network` edits the fleet's rules as a draft, sees what the draft gains and loses per verb and the reach it would give a ship, and then applies it. Nothing is checked against the draft, so someone working on the rules sees what breaks before it breaks (0035). The applied rules and the labels they use export as one file, which a check and an import read back into this fleet or another, filling its draft (0035, docs/design/network-io).

**argo is the fail-safe.** A message that reaches argo is a failing of the system, visible through argo. argo holds every scope and reaches every ship by a rule that is never off, so a fleet can always act; any other actor may hold every scope too. Nothing is argo's alone: commissioning a person ship (`fleet:person`), changing an owner (`fleet:owner`), naming a new ship's owner (`fleet:on-behalf`), explaining reach and reading refusals (`fleet:explain`), connecting a plugin (`fleet:connect`), assigning any label (`labels:any`), resending and dismissing (`messages:resend`), the sealing keys (`fleet:keys`) and verified facts (`fleet:verify`) are scopes, granted like any other, and a plugin's page checks the actor's scopes, not whether it is argo (0053). A grant, a change of owner and every manage call are checked against manage reach on the target. A commission grants only scopes the commissioner holds and gives only label values it defined or carries, so a new ship never reaches further than its commissioner can make it. A refused caller learns only that it was refused, so a refusal never maps the rules.

**A worked example.** An organisation wants Charlotte and Thomas, but not Burak, to use its CRM, and gives Charlotte an agent that writes PRDs.

1. argo commissions a person ship for each of Charlotte, Thomas and Burak, and an app ship for the CRM.
2. argo defines the label `crm` with the values `app` and `user`, labels the CRM ship `crm=app`, and labels Charlotte's and Thomas's ships `crm=user`.
3. argo drafts one send rule, from `crm=user` to `crm=app`, sees that it gains Charlotte's and Thomas's sends to the CRM and loses every other reach open gave, and applies it. Open is off from then on.
4. Charlotte and Thomas send to the CRM, and the CRM's answers reach them through the answer rule. Burak's send is refused: his ship carries no `crm` label. argo sees the refusal, and asking how Charlotte reaches the CRM names the send rule.
5. argo commissions the PRD agent with only sending and receiving, and makes Charlotte's ship its owner. Charlotte reaches it by every verb through the owner rule. It answers Charlotte and can always reach argo, and any other ship only through a rule. It cannot commission ships, because it does not hold `fleet:commission`: its commission is refused, whatever its reach.

With the account app, step 1 is an organisation admin putting Charlotte, Thomas and Burak's accounts in groups that let them message; the installation commissions their person ships, labelled by group (0052).

## Domain language

One meaning per term in code, database, API, UI and talk (decision 0050). Other docs point here and never redefine a term. Held by names the component that stores it; "to build" marks one that does not exist yet.

### Organisation and humans

| Term | Meaning | Held by |
| --- | --- | --- |
| Organisation | the account app's tenant: its accounts, its fleets and its directory. Not a fleet | the account app (to build) |
| Account | A human's account in an organisation, by email. The only account: no operator, viewer or ship account. Not an identity | the account app |
| Identity | A login at an identity provider (Google, Microsoft) that signs an account in. Not an account | the account app (to build) |
| Identity provider | A service such as Google or Microsoft whose logins an organisation accepts as its accounts' identities | the account app (to build) |
| Directory | The organisation's list of accounts, its own or read from its identity provider | the account app (to build) |
| Organisation admin | An account that manages its organisation: its accounts, groups, fleets and directory. The account created first is one. Its rights sit on the account, the one place a right is not a scope. Not argo, which is a fleet's | the account app (to build) |
| Group | A set of an organisation's accounts; in each fleet it yields scopes and reach for its accounts' person ships | the account app (to build) |
| App admin | The human who manages the Aeolus application and all fleets (the account app's `APP_ADMIN_EMAIL`). Not an owner | the account app |
| Fleet manager | The account that manages one fleet and its ships, holding every scope the fleet offers: at first the account that created or brought it; deleting it requires naming a new one (0051). Not an owner | the account app |
| Operator | The human who signs in as argo, with their own account or by argo's own sign-in; there is no operator account | core |
| Sign-in | A human logging in: console sign-in (as argo, as the viewer, or as their account), the account app sign-in, gateway sign-in. Not a session | core, the account app, gateway |
| argo's own sign-in | Core's way to sign in as argo with no organisation: a one-use link the terminal prints, and an optional email and password. The one-line self-hosted setup, and a way in that depends on nothing. Not an account | core |
| Sign-in ticket | One use and short-lived, for a console sign-in: from the hosting service, as argo or as the viewer (a viewer ticket) (0020, 0022); on a self-hosted server, from `fleet:init` or `aeolus-core sign-in`, as argo, inside a sign-in link (0012) | core |
| Sign-in link | A one-use link that signs a human in: the account app mails one to sign an account in (0054); on a self-hosted server, `fleet:init` and `aeolus-core sign-in` print one carrying a sign-in ticket for argo (0012) | the account app, core |
| Link | Joining an account to a person ship, so the human acts as that ship, or to a trierarch's ship, whose computer is that human's. Not connect | to build |

### Fleet and ships

| Term | Meaning | Held by |
| --- | --- | --- |
| Installation | One server and the fleets it hosts; a hosting service drives it with the installation token, a self-hosted server has none (0020) | core |
| Hosting service | What runs an installation for others: the account app for hosted Aeolus | the account app |
| Feature flag | Whether a fleet is offered a feature, on or off per fleet, set by the installation; off, the fleet sees nothing of it (0069) | core |
| Fleet | core's tenant: one set of ships, messages and history; every record has `fleet_id` (0007). Not an organisation | core |
| Ship | A durable, addressable actor with an inbox; outlives any session. Everything that sends or receives messages is a ship. Has a name, type, kind, scopes, owner and status | core |
| Ship id | `shp_…`, with its fleet's `flt_…` the public reference `{ shipId, fleetId }` | core |
| Ship name | A handle: lowercase letters, digits, hyphens, colons (a prefix groups, as in `helix:planner`), of limited length; unique among active ships, reusable after retirement, removed or not; a rename never redirects a sent message | core |
| Ship type | A handle with the ship name's rule (`reviewer`), shared by any number of ships, for addressing, never interpreted. Not a kind | core |
| Kind | What a ship is, by lifecycle, never by power: rights come only from scopes (0044) | core |
| operator | Kind of argo alone, crewed by the operator's sign-in | core |
| viewer | Kind of the viewer alone | core |
| person | A human's ship for messaging and owning, linked to their account and owning itself, crewed by their own app, a chat or the gateway; commissioned with `fleet:person` (0052) | core |
| agent | An AI session's ship, commissioned, crewed by a trierarch or a harness; the only kind that states a model | core |
| trierarch | A computer’s process crewing its assigned ships; displayed as Trierarch, distinct from its free type | core |
| app | Software in one fleet, commissioned: the gateway's proxy ships, own integrations | core |
| plugin | Software installed once per installation, serving many fleets: squadrons, the trierarch plugin, the gateway. argo connecting it is its commission. Its active ship carries the [counted plugin reads](design/monitoring/plugin-read-failed.md#41-the-fact-core) | core |
| argo | The operator ship: one per fleet, permanent, every scope, no secret, name reserved; messages to it are argo's inbox (0012) | core |
| Viewer | The ship `viewer` of a fleet created with one: permanent, `fleet:read` only, receives nothing; anyone with a viewer ticket signs in as it. A named person who reads only gets a person ship with `fleet:read` (0022) | core |
| Owner | The person ship, or argo, that answers for a ship: its questions, gates and trouble go there, and it reaches the ships it owns. Only a ship has an owner (0045) | core |
| Status | Awaiting crew, crewed or retired, derived from the lease | core |
| Commission | Create a ship with its kind, scopes and owner | core |
| Release | End a ship's lease; its secret stops working and it awaits crew | core |
| Recrew | Release a crewed ship whose session is gone and get a fresh starting prompt, in one step; its crew request stays | core |
| Retire | End a ship for good: its id never claimed or addressed again | core |
| Remove | Past the fleet's retention, turn a retired ship into a remnant: its id, name, type, kind and dates kept, the rest of its own data gone, still retired and listed nowhere (0070) | core |

### Crew

| Term | Meaning | Held by |
| --- | --- | --- |
| Crew | What holds a ship's lease: an agent session, a person's app, an app's adapter, argo's or the viewer's console sign-in | core |
| Session | One agent run crewing a ship; replaceable, a new one inherits the inbox. Not a human's sign-in | core, trierarch |
| Lease | One crew's exclusive right to a ship until it is released, recrewed, retired or deregistered; argo's sign-in takes argo's over (0010) | core |
| Last seen | When the crew last called the fleet; observation only | core |
| Report changed | When the crew's report last changed its state, note, task or step; details alone do not move it (0028) | core |
| Alert | What the watch raised on a ship when a fact and its signal parted (crew request unassigned, delivery unacknowledged or overdue, ping unanswered, report unchanged, task not done): one per ship, signal and occurrence, naming the ship's owner at raise; open until cleared (0071) | core, watch |
| Cleared | An alert's end: the watch saw its fact move back, or its ship retired; a cleared alert leaves the lists and its occurrence is never raised again (0071) | core, watch |
| Expectation | What a ship's owner, or a ship that manages it, expects of the ship, standing on it, at most one of each: its report changes within some minutes while it says working or blocked, and a task done by a time while its report names that task; each keeps who set it. Set through the ship API; a retire removes them; the crew is not told (0071) | core, watch |
| Activity | What the assigned trierarch last observed of the session crewing a ship: the latest event's time and kind (text, tool, result, error, refused), never content; unknown past twice the report interval the trierarch states with it; none for a ship crewed by hand (0029, 0071) | core, trierarch |
| Register | Claim a ship with its id and secret, stating location and, when the session can tell it, harness; answers the crew token once | core |
| Deregister | The crew ends its lease and the secret; ship and inbox stay | core |
| Ship secret | `aeolus_sk_v1_<random>`, shown once, stored as a hash, one valid per ship, used only to register (0002) | core |
| Crew token | `aeolus_ct_v1_<random>` from register, stored as a hash, names one crew on every later call, ends with the lease (0015) | core |
| Starting prompt | Crew instructions for a chat: the fleet's MCP URL, ship id and secret, how to register and keep the crew token; a new one ends the outstanding one (0019) | core |
| Crew line | The same in one line per harness with the Aeolus Fleet plugin: `/aeolus-fleet:crew <fleetUrl> <shipId> <secret>`, `$aeolus-fleet-crew …` for Codex, `/aeolus-fleet:crew …` again for Copilot (0019) | core |
| Ship protocol | How a crew works a ship from register to the end of its turn, sent by the fleet to every connecting session | core |
| Location | Where the session runs: `DEVICE`, `CLOUD`, `SERVER`, or `OTHER` with a description; never interpreted | core |
| Harness | What the session runs in: free text, known `claude-code`, `claude-code-cloud`, `claude-chat`, `codex`, `copilot`; read with the location (0018). A session that cannot tell it states none, and it stays unknown, never a default: the console shows an agent ship crewed with no harness as Harness unknown, a fault (aeolus-fleet#1408) | core |
| Model | The exact model id stated on every agent send, or `auto` when the harness chooses the model per request, never on a ping or resend; self-reported, the last stated is the ship's (0018) | core |
| Report | A crew's latest word: working, blocked or idle, a short note, an optional task and step, optional details; on the lease (0028) | core |
| Task | What a crew works on, in its report: a typed reference to where the work lives (a URL, a message), never its content (0028) | core |
| Step | Where a crew is in its task: step at of of (0028) | core |
| Details | A report's JSON part, size-limited, versioned; its shape per ship type in common (0028) | core |
| Statement | What a ship is and offers: a summary and capabilities, stated by its crew (0047) | core |
| Verified fact | A fact an actor checked about a ship, stored as its writer wrote it, naming the writer (0059) | core |
| Discovery | A ship asking which ships and types it can send to now (0047) | core |
| Ping | argo's `application/vnd.aeolus.ping` to a crewed ship, at most one open per ship; proves its model reads | core |
| Pong | The answer to a ping: acks it and marks last seen | core |
| Pushed | A lease whose computer side receives for it from its first push receive; its agent never receives (0040) | core |
| Waker | What wakes a pushed crew: trierarch, plugin watcher, person app, gateway or adapter (0040) | core |
| Turn | A pushed session's state, idle or busy, as its hooks report it (0040) | core |

### Access

| Term | Meaning | Held by |
| --- | --- | --- |
| Actor | Whoever a call is authorised for and an event names: a ship, an account (by its account token) or the installation. Not a ship: only what sends or receives messages is a ship (0057) | core |
| Account token | A short token the account app signs for one account in one fleet, with the scopes and labels its groups and own rights give there (every scope for the fleet manager, 0051); core checks it on every call and stores no account. Not a crew token (0058) | the account app, core |
| Scope | What an actor may do, `<namespace>:<action>`, stored with a ship or carried in an account token, never in a message; the only source of rights (0046, 0057) | core |
| Scope namespace | The first part of a scope; it holds core's scopes, one plugin's, declared once for good and enforced by the plugin, or the fleet's own (0046) | core |
| Defined scope | One of the fleet's own scopes, defined, described and removed with `scopes:define`, never retired with whoever defined it (0046) | core |
| Grant | Give a ship a scope, at commission or live with `scopes:grant`; a ship grants only scopes it holds (0046) | core |
| Reach | Where a ship may act: whom it may send to, read or manage, by network rules (0034) | core |
| Verb | send (with force and discovery), read (with resend), manage (rename, release, recrew, retire, ping, crew request) | core |
| Network rule | Lets ships matching one selection reach ships matching another by one verb; a selection is of label and owner terms, never type; allow-only (0034) | core |
| Built-in rule | A rule every fleet starts with, shown first: argo, the owner, an answer, a ship of kind plugin reading every ship, and participants of one meeting reaching each other, never off; the viewer reading, switchable; open, on while no rules are applied (0034, 0061) | core |
| Declared rule | A rule a ship declares on labels it defined; in force beside the fleet's own (0037) | core |
| Network settings | A fleet's applied rules, the viewer reading's switch and a version | core |
| Draft | The fleet's one draft of its own rules: looked at, then applied or discarded; never checked against (0035) | core |
| Reach refusal | The record of a refused send, read with `fleet:explain`; the sender learns only that it was refused | core |
| Label | A key with defined values (`os`: `macos`, `linux`) for selecting ships; never membership, status, configuration or secrets (0031) | core |
| Definer | The ship that defined a label: it alone changes, deletes and assigns it, and the label retires with it. Not an owner | core |
| Label selection | The ships carrying every given label value, exact and AND | core |

### Messages

A message stores immutable nullable `senderLeaseId` from the authenticated sending crew, including a console crew with a lease. Caller input cannot supply it. Ordinary, formatted, reply, meeting and label sends retain that lease; scheduled, management resend and core-generated sends without that authenticated sending crew store null. Historical messages stay null, without inference or backfill. Duplicate requests preserve the first message's evidence after re-crew; the lease is no part of the request hash. It is provenance, never authority or a secret, and survives lease/history pruning without a lease foreign key. It is retained with the message.

Full message reads, including received/redelivered messages, exchanges, meeting contributions, the operator inbox and Needs attention, project that same `senderLeaseId`. Count and preview reads do not. `fleet.ship` includes `currentLease: { id, startedAt } | null` only with `fleet:read` and the target's read reach. Null means no open lease at that read, including retired and remnant ships; omission means unavailable, including the `crew:run`-only path. On-behalf reads use the named ship's reach. Compare both non-null ids with the intended sender and instruction exchange; missing evidence, a mismatch, rejected auth or a failed read cannot confirm a crew. A replacement after the observation remains possible: this is no atomic work gate.

| Term | Meaning | Held by |
| --- | --- | --- |
| Message | An immutable envelope with an opaque payload of at most 256 KB and a content type, from one ship to a selector; may reply to or resend another, and may name up to 10 media files (0076) | core |
| Selector | Who a message is for: `ship` (id, or name resolved at send), `type`, `meeting`, or `label`, the ships carrying every value of a label selection, one delivery each (0065). Not a rule's selection | core |
| Delivery | One message to one recipient, with its state: pending, received, handed, acknowledged, handled, not handled, undeliverable, dismissed, abandoned (0040) | core |
| Acknowledgement | The receiver taking a delivery on receipt; Aeolus distributes, never executes (0001) | core |
| Forced | A send with `messages:force`: comes first, stopping a busy turn (0040) | core |
| Undeliverable | A delivery that used every attempt, kept until an actor holding `messages:resend` resends or dismisses it | core |
| Overdue | A pushed delivery whose overdue clock ran out (0040) | core |
| Stuck | A delivery waiting on what only a ship, a crew or the operator can change, one cause each (0042) | core |
| Inbox | A ship's deliveries; argo's is the operator's | core |
| Exchange | What one ship and one other ship said to each other: every message one of them sent that reached the other, by name, by type once the other claimed it, or by label; meetings and pings are not in it (docs/design/exchange-read) | core |
| Question | A message of `application/vnd.aeolus.question+json` to the asker's owner's ship, open until answered (0038) | ships |
| Answer | The owner's reply of `application/vnd.aeolus.answer+json` (0038) | ships |
| Step | A message of `application/vnd.aeolus.step+json` asking a person for what only a human can do (its title, why, the link where it is done), answered with a step outcome of `application/vnd.aeolus.step-outcome+json`: done or cannot, with an optional note (docs/design/bridge, CC14) | ships |
| Notice | A message of `application/vnd.aeolus.notice+json` telling a person something without asking (a headline, a Markdown body, an optional link), such as a PR opened or a release out (docs/design/bridge, CC15) | ships |
| Media file | One file a ship put in its fleet: opaque bytes of any type, at most 25 MB, with the content type and the name its ship stated, `med_…`; never part of a payload. A message names media files on its envelope, and whoever may read the message may fetch them (0076) | core |
| Put, fetch | A ship stores a media file; a reader of a message that names it gets its bytes (0076) | core |
| Media store | Where the bytes of media files live: the installation's S3-compatible object storage, behind the `MediaStore` port (0076) | core |
| Event | The record of a state change, written in its transaction, naming its actor | core |
| Sealed fleet | A fleet that turned sealing on: it stores no payload readable (0068) | core |
| Company key | The key in the company's own KMS that wraps a sealed fleet's data keys, named by its reference; core never sees it (0068) | the company |
| Data key | A 256-bit AES key, `dky_…`, that seals payloads; kept only wrapped, unwrapped only in memory and briefly (0068) | core |
| Recovery key | An optional offline key pair the company keeps; core holds its public half and wraps each data key to it too (0068) | the company |
| Seal, unseal | Encrypt, decrypt a payload with a data key (0068) | core |

### Meetings

| Term | Meaning | Held by |
| --- | --- | --- |
| Meeting | One moderated conversation of ships, `mtg_…`, opened with `meetings:open` and an optional short title: what a participant says reaches every other participant, one delivery each (0061) | core |
| Participant | A ship in a meeting, never a type; the owner reaches each by send when it joins, then participants reach each other whatever their own reach; present, left (keeping its right to rejoin) or revoked (0061) | core |
| Meeting owner | The participant that answers for a meeting, its opener at first; its reach decides who joins (0061) | core |
| Moderator | The participant that decides who speaks, its opener at first; it always contributes (0061) | core |
| Contribution | A message to a meeting: no reply, never forced (0061) | core |
| Call | A moderator's question to a fixed expected list of present participants, with a deadline; one call open at a time. An answer to a call is a contribution naming its call, one per expected ship without the mic, distinct from an owner's answer to a question (0038, 0061) | core |
| Round (round state) | A call's fixed expected ships, deadline, opening and closing times and collected answers; closes once every expected ship has answered, with one collected result for the moderator. The call stores its question independently of its opening message. The meeting read adds the call's `question` (null only for old calls whose question could not be recovered) and one-based `number`, and the meeting's `closedCalls` count, independently of the contribution page (0061) | core |
| Mic | What a participant holds to contribute; the moderator gives and takes it | core |
| Mic request | A participant's place on the meeting's list for the mic, with its time; one per ship | core |

### Scheduled messages

| Term | Meaning | Held by |
| --- | --- | --- |
| Schedule | A ship's own message, `sch_…`, that core sends at its time as that ship: a whole send input with its timing; active, paused, ended or cancelled (0062) | core |
| Send time | When a schedule sends: the message carries it on its envelope beside the schedule's id (0062) | core |
| Refusal strategy | What a refused send time does, the creator's choice: `skip`, `retry` within a retry window, or `pause` (0062) | core |
| Missed send time | A send time the fleet reaches later than its schedule's grace, a default unless the creator says (0062) | core |
| Missed strategy | What missed send times do, the creator's choice: `each` sends every one, `once` the latest only, `skip` none (0062) | core |

### Plugins and the gateway

| Term | Meaning | Held by |
| --- | --- | --- |
| Connect | Connecting a plugin to a fleet (`fleet:connect`): its commission. Nothing else connects; an account is linked | core |
| Connection | A plugin's stored side of connect: its ship and crew token per fleet | each plugin |
| Switch | A hosting service turning a plugin on or off for a fleet (0021) | each plugin |
| Gateway | The plugin that speaks MCP and A2A with the outside (0048) | gateway |
| Outside party | An approved outside MCP server or client, or A2A agent or client (0060) | gateway |
| Approve | An actor holding the gateway's approving scope admitting an outside party to a fleet, naming its owner; the gateway then commissions its proxy ship (0056) | gateway |
| Proxy ship | The app ship the gateway commissions for an outside party once it is approved (0044) | core |
| Pending request | An outside MCP client's authorize request, or a person's request for an outside MCP server, kept by the gateway until an actor approves or denies it, or 7 days pass (0056) | gateway |
| Bridge | A person's one place in the gateway's web app to work with their fleet: everything their person ship receives, what waits on them with one count, and the record of what they did, wherever they did it; Slack, a chat, web push and email are other places that show a job too, as views of the same record (docs/design/bridge) | gateway |
| Basket | Answers to questions a person chose in Bridge and has not sent yet, one per question, kept by the gateway per fleet and person ship; Send sends each as its own answer (docs/design/bridge, CC21) | gateway |

### Squadrons

| Term | Meaning | Held by |
| --- | --- | --- |
| Squadron | Ships formed together from a squadron blueprint by a forming ship, led by a flagship (0017) | squadrons |
| Squadron blueprint | Roles, ships per role, their template versions and hand-offs ([squadrons.md](https://github.com/ThomasHendrickx/aeolus-fleet-squadrons/blob/main/docs/squadrons.md)) | squadrons |
| Ship template | A reusable role: charter, check-in interval, crew settings, scopes, hand-offs | squadrons |
| Forming ship | The ship holding `squadrons:form` that formed the squadron | squadrons |
| Flagship | The squadron's lead ship: members check in with it, it proxies to the forming ship | squadrons |
| Member | A squadron's ship, with a role | squadrons |
| Role | A member's part in its squadron, from a template. No human has a role: a human's rights are their ship's scopes | squadrons |
| Charter | A role's instructions, given at check-in | squadrons |
| Hand-off | A name a template declares and a blueprint binds to a role or the flagship | squadrons |
| Check-in | A member's first message to its flagship, answered with its role; then a report each interval, late after one missed, silent after three | squadrons |
| Stand-down | The flagship ending the squadron: members finish, say stood-down and are retired | squadrons |

### Trierarch

| Term | Meaning | Held by |
| --- | --- | --- |
| Trierarch | A plain process per computer, not an AI, crewing a ship of kind `trierarch` with `crew:run`; starts, restarts, wakes and stops sessions, never picks, commissions or retires (0026, [trierarch.md](https://github.com/ThomasHendrickx/aeolus-fleet-trierarch/blob/main/docs/trierarch.md)) | trierarch |
| Trierarch plugin | The plugin that brings computers in and assigns crew requests (0030), placing only the fleet's enabled models when the fleet enables any (0063) | trierarch plugin |
| Computer | The laptop or server a trierarch runs on, labelled from its report. Not "machine" | trierarch plugin |
| Crew request | Declared state on a ship: keep it crewed with these settings; written by its requester, the trierarch plugin and the assigned trierarch (0029) | core |
| Crew settings | Harness, workspace, squadron, first prompt, options, MCP servers and rule set name, size-limited (0027) | core |
| Workspace | Where a crew request's ship works, by name, never a path: a main repository, which says how the ship works, and the sub-repositories it works on beside it, each at an optional ref; or a configured folder used as it is (0027) | core |
| Assignment | Which trierarch crews a ship, the trierarch plugin's part of the crew request | core |
| Clear request | A request that a trierarch clear a worktree it kept, by ship and repository (0032) | core |
| Worktree | A ship's git worktree a trierarch crews it in | trierarch |

### Installation

| Term | Meaning | Held by |
| --- | --- | --- |
| Notice | The installation's text above every console page for an audience: everyone, argo's sign-ins, the viewer's or accounts' (0023) | core |
| Guide | The installation's steps through the console for an audience (0024) | core |
| Limits | A fleet's ship, daily message, schedules per ship, minimum schedule interval and media storage limits, from configuration (0020, 0062, 0076) | core |
| Retention | The days a fleet keeps its finished history, from configuration beside the limits; none is kept for good (0066) | core |
| Health | A fleet's stuck and overdue deliveries, read from delivery states (0041, 0042) | core |

## Domain architecture

Three bounded contexts sit behind one API, with a shared kernel (docs/architecture.md). Each owns its own data and exposes it only through its public interface, never through shared tables.

```mermaid
flowchart LR
  op["Operator<br/>web app"] --> api["Aeolus API<br/>one tRPC router<br/>(REST and MCP for ships)"]
  ag["Agent session<br/>crewing a ship"] --> api
  api --> reg["Registry<br/>ships, leases"]
  api --> msg["Messaging<br/>messages, deliveries"]
  api --> idn["Identity<br/>ship secrets, operator"]
  msg -- "resolve selector,<br/>is ship retired?" --> reg
  reg --> db[("Postgres")]
  msg --> db
  idn --> db
```

The operator and the agents use the same API. Messaging asks Registry who a selector resolves to, whether a ship is retired, a sender's current name, type and status, and holds a crew's lease during a receive. Identity checks Registry's leases to authenticate a crew and ends them to cut off an account. A retire reaches Identity to revoke the secret and Messaging to leave meetings and cancel schedules; turning a feature flag off asks Messaging whether the fleet is sealed. The web app owns no domain logic: it reads projections and calls the same operations an agent could.

### Aggregates and invariants

| Context | Aggregate | Invariants |
| --- | --- | --- |
| Registry | Label | A key is unique among the fleet's labels. Its values are 1 to 50, each once; keys and values are lowercase letters, digits and hyphens, at most 63 characters. Only its definer changes its values, deletes it, assigns and unassigns its values, on any ship, its own included. A value keeps its id while the label has it. A value a ship carries is never removed, and a label a ship carries a value of is never deleted. A ship carries at most 20 label values; a retired ship carries none. A label retires with its definer, after every assignment of it |
| Registry | Ship | `argo` exists once per fleet and can never be retired, released or renamed; its name is reserved. Scopes are set at commission and change only by a grant or revoke checked on manage reach, or with the namespace that declared them. Name is a handle, unique among active ships and reusable after retirement. Renaming is allowed: messages always store the resolved id, so a rename or reuse never redirects a sent message. At most one session holds the lease. A retired ship can never be claimed or addressed again, removed or not (0070); nothing lists a removed ship, and a link to it opens its remnant. Status (awaiting crew, crewed, retired) is derived from the lease, never set by hand; `argo` and the viewer ship, the console's own, are always crewed |
| Messaging | Message | Immutable once accepted. Accepted only if its selector resolves to at least one non-retired ship, and, with network rules set, a rule or a fixed exception lets its sender reach it (decision 0034); otherwise the sender gets a rejection, never an OK. Stored in the same transaction that returns the OK |
| Messaging | Meeting | One owner and one moderator, both participants; a participant is a ship, never a type, once per meeting; every participant was reached by the owner by send when it joined; a present person, the moderator and the mic's holder contribute; at most one holder, never the moderator, and one request per participant; owner, moderator and holder are present participants; an ended meeting never changes (0061) |
| Messaging | Schedule | Belongs to the ship that made it and sends only as that ship; its send input never changes; each send time gives at most one message, or a recorded refusal or miss, in the transaction that advances it; a paused schedule sends nothing, and its resume skips the send times passed; a cancelled or ended schedule never sends again (0062) |
| Messaging | Delivery | Created together with its message, one per resolved recipient (for a `meeting` selector: one per participant but the sender; for a `type` selector: one delivery, handed to the first ship of that type to receive it; if that ship is released before acknowledging, any ship of that type can receive it; with network rules set, only the ships of the type its sender could reach at send time). A receive takes it in flight; a lost lease returns it to pending. It ends only acknowledged, undeliverable (then resent or dismissed), or abandoned by its ship's retire. Handed again by every `receive` of the same crew while it holds it, one attempt each, and redelivered after a lease is lost, until acknowledged, so receivers treat the delivery id as an idempotency key |
| Registry | Crew request | One per ship, written by its requester; assigned to at most one trierarch, which gives it back or confirms its release; removed with its ship's retire (0029) |
| Registry | Network settings | One per fleet: the applied rules, or none while open, the viewer reading's switch, the declared rules in force and a version every change moves. One draft, never checked against; apply refuses once the version moved past the one looked at (0034, 0035, 0037) |
| Registry | Scope namespace | Declared once by one ship; its scopes held only by ships granted them; released, its scopes taken from their holders, when the declaring ship retires. The fleet's own defined scopes belong to the fleet (0046) |
| Registry | Verified facts | Per ship and writer, stored as the writer wrote them, a limited number each; removed when the ship or the writer retires (0059) |
| Registry | Feature flag | On or off per fleet, set only by the installation; never off while the fleet uses its feature (0069) |
| Messaging | Fleet sealing | Off until turned on, then never off. One current data key, replaced by age; every data key wrapped by the company key, and to the recovery key when the fleet has one. A key change or recovery rewraps every data key or changes nothing (0068) |
| Identity | Ship credential | Only the hash of the secret is stored. At most one valid secret per ship. Releasing the ship or deregistering invalidates it. Getting a starting prompt creates a new secret and invalidates any earlier one, and is only possible while the ship awaits crew. An invalid secret fails on the next `register`; a session already crewing keeps its crew token until the lease ends |

### Domain events

Every state change emits an event. Events feed the timeline, push live updates to the web app, and wake the wake streams. They are also the audit trail.

Each event records its type and time, who caused it (a ship, `argo` included, or the system), which ship, message and delivery it concerns, and a small set of details. Kept minimal on purpose: before 1.0.0, breaking changes are allowed.

| Event | Emitted by | Triggers |
| --- | --- | --- |
| `ShipCommissioned` | Registry | Starting prompt generated, ship appears in the snapshot |
| `StartingPromptIssued` | Registry | A new secret is out; the snapshot shows the prompt as unclaimed until a session claims the ship |
| `ShipClaimed` | Registry | Lease starts, pending deliveries become receivable; details hold the session's location and harness |
| `LeaseRevoked` | Registry | Ship awaits a new crew, its in-flight deliveries return to pending |
| `TurnReported` | Registry | The hooks of a pushed ship reported its session's turn changed, idle or busy (decision 0040): kept with the lease, written at the time the hooks saw it; details hold the lease and the turn |
| `StatementSet` | Registry | The crew stated what its ship is and offers, or changed it (decision 0047): details hold the lease, the statement's version and how many capabilities, never the statement. The same statement again writes none |
| `ShipReported` | Registry | The crew's report changed: details hold its state, its note, its task (as its JSON text) and step, whether the report itself changed (false when only the details did) and the version of its details, never the details themselves. A report with the same state, note, task, step and details only moves when it was reported, with no event |
| `OwnerSet` | Registry | A ship got its owner at commission; see [decision 0045](decisions/0045-owners.md) for how it was set |
| `OwnerChanged` | Registry | An actor holding `fleet:owner` changed a ship's owner, or its owner retired and it inherited the immediate parent (argo for a retired person): the old and new owner and why (decision 0045) |
| `ScopesDeclared` | Registry | A plugin declared its namespace and scopes: the declaring ship, the namespace, how many scopes (decision 0046) |
| `CommissionApproved` | Registry | An actor approved exact scopes for a permitted commissioner and immutable subject, until withdrawn (0046) |
| `CommissionApprovalWithdrawn` | Registry | A recorded approval was withdrawn, stopping new commissions without changing existing ships (0046) |
| `ScopesChanged` | Registry | A live ship's scopes were granted or revoked: added, removed, by whom (decision 0046) |
| `ScopeDefined` | Registry | The fleet defined a scope of its own: the scope, its description, by whom (decision 0046) |
| `ScopeDescribed` | Registry | One of the fleet's own scopes got a new description: the scope, the description, by whom (decision 0046) |
| `ScopeRemoved` | Registry | One of the fleet's own scopes was removed: the scope, by whom (decision 0046) |
| `PluginConnected` | Registry | The ship was commissioned as kind plugin, its connect: it reads every ship, whatever the rules (decisions 0034, 0050) |
| `PluginDisconnected` | Registry | A plugin ship's read ended: why, its ship retired (decisions 0034, 0050) |
| `VerifiedFactsSet` | Registry | A writer set its verified facts about the ship, or withdrew them: details hold how many, never their values; the actor is the writer (decision 0059) |
| `AlertRaised` | Registry | An actor holding `fleet:alert`, the watch, raised an alert on the ship: details hold the alert, its signal and its occurrence key, never a payload; the actor is the raiser (decision 0071) |
| `AlertCleared` | Registry | An open alert on the ship cleared: details hold the alert, its signal and why, `cleared` by its raiser's kind of actor or `retired` with its ship (decision 0071) |
| `PluginReadFailed` | Registry | A counted read started an outage on the plugin ship. The actor recorded the read, and the details name the read and its failure reason |
| `PluginReadRecovered` | Registry | A counted good read ended an outage on the plugin ship. The actor recorded the read, and the details name the good read and the first failure's reason |
| `ExpectationsSet` | Registry | An actor with `fleet:manage` within manage reach set or cleared expectations on the ship: details hold what holds after, the minutes report changes within, the time the task is done by and its task's kind; the actor is the setter (decision 0071) |
| `VerifiedFactsRemoved` | Registry | A writer's verified facts about the ship went with a retire: the writer, how many, and why, the ship or the writer retired (decision 0059) |
| `CrewRequested` | Registry | A requester asked that the ship be kept crewed, or replaced the settings of its request: details hold the settings version, never the settings |
| `CrewRequestExplained` | Registry | The trierarch plugin wrote why no trierarch can take the ship's unassigned crew request, or cleared it: details hold the reason |
| `CrewAssigned` | Registry | The trierarch plugin assigned the ship's crew request to a trierarch: details hold the trierarch ship |
| `CrewRequestGivenBack` | Registry | The assigned trierarch gave the ship's crew request back before its crew was final: the request is unassigned and its lease ended. Details hold the trierarch ship, the settings version and the reason |
| `CrewStatusChanged` | Registry | How the ship's crew stands changed: written by its trierarch, or `releasing` when the requester removed an assigned request. Details hold the status |
| `ToolCallObserved` | Registry | The assigned trierarch reported a tool call of the ship's lease. Details hold the lease, tool name, guard outcome and the reason for a refusal. Tool arguments stay with the session |
| `CrewRequestRemoved` | Registry | The ship's crew request is gone: its requester removed it while unassigned, its trierarch confirmed the release, the ship was released (by anyone but the trierarch of a releasing request, whose confirmation removes it) or retired. Its release report replaces the ship's last one; the event carries its state and counts, never the files (docs/design/guard, section 8) |
| `WorktreeClearRequested` | Registry | A ship asked the trierarch to clear a worktree it kept: on the trierarch's ship, details hold the worktree's ship id and repository |
| `WorktreeCleared` | Registry | The trierarch confirmed a clear request: details hold the worktree's ship id and repository, and the outcome, `removed` or `not-kept` |
| `WorktreeClearRemoved` | Registry | A clear request went with its retired trierarch: details hold the worktree's ship id and repository |
| `LabelDefined` | Registry | A label was defined, its definer the ship it names: by that ship itself, or by an import of network rules for the definer it picked, the importer as its actor (decision 0031). Details hold the label id and key, and its values and their ids |
| `LabelValuesChanged` | Registry | The definer gave its label the values it has now: details hold the label id and key, and the values and their ids |
| `LabelRetired` | Registry | The label's definer retired, so the label is gone and its key free: details hold the label id and key. Written after a LabelUnassigned for every ship that carried it |
| `LabelDeleted` | Registry | The definer deleted its label, which no ship carried, so its key is free: details hold the label id and key |
| `LabelAssigned` | Registry | The definer gave the ship a value of its label, beside the values it carries: details hold the label id and key, and the value id and value |
| `LabelUnassigned` | Registry | The ship no longer carries the label: its definer took it off, the ship retired, or the label retired. Details hold the label id and key, and the value id and value it carried |
| `ShipRenamed` | Registry | The ship goes by its new name; details hold the name it had and the name it has. Its id, history and session stay |
| `ShipRetired` | Registry | Unprocessed direct deliveries marked abandoned, id blocked forever |
| `DeliveryAbandoned` | Registry | One per direct delivery a retire abandoned, written with `ShipRetired`; it stays in the timelines and its sender can see it |
| `MessageAccepted` | Messaging | Deliveries created, receivers woken; details hold nullable `senderLeaseId` from the message and the model the sender stated, and `forced` for a forced send (0040). One per delivery of a contribution, each with its meeting (0061). A scheduled send's names its schedule and send time (0062). A message that names media files carries their ids (0076) |
| `CallOpened` | Messaging | The moderator opened a call with a fixed expected list and deadline; details name its meeting and call |
| `CallAnswered` | Messaging | An expected ship answered once; names its answer message, meeting and call |
| `CallClosed` | Messaging | Every expected ship answered or is silent (awaiting crew at opening or unanswered at the deadline), or a present person closed the call with the remaining ships not asked; the moderator receives one collected round |
| `MeetingOpened` | Messaging | A ship opened a meeting, owner and moderator itself (0061): details hold the meeting and how many participants |
| `ParticipantAdded` | Messaging | The ship joined a meeting, one per participant, the opener included (0061): details hold the meeting |
| `MicRequested` | Messaging | The ship requested the mic of its meeting (0061): details hold the meeting |
| `MicRequestWithdrawn` | Messaging | The ship withdrew its mic request (0061): details hold the meeting |
| `MicGiven` | Messaging | The ship got the mic, from the moderator, by its pick or first in line (0061): details hold the meeting and the pattern |
| `MicReleased` | Messaging | The ship released the mic it held (0061): details hold the meeting |
| `MicTaken` | Messaging | The moderator took the mic from the ship, back or to give it on (0061): details hold the meeting |
| `MicPatternSet` | Messaging | The moderator set how the meeting's free mic passes (0061): details hold the meeting and the pattern |
| `ParticipantLeft` | Messaging | The ship left a meeting, keeping its right, by itself or as it retired (0061): details hold the meeting |
| `ParticipantRejoined` | Messaging | The ship that left a meeting rejoined it (0061): details hold the meeting |
| `ParticipantRevoked` | Messaging | The owner revoked the ship's right to a meeting (0061): details hold the meeting |
| `OwnershipTransferred` | Messaging | The ship became the owner of a meeting, from its owner (0061): details hold the meeting |
| `ModeratorNamed` | Messaging | The ship became the moderator of a meeting, named by the owner or as the moderator went (0061): details hold the meeting |
| `MeetingReadUpTo` | Messaging | A participant acknowledged its outstanding contribution deliveries through one contribution, including pending, received and handed deliveries, one event for the whole change: meeting, cutoff, count and lease |
| `MeetingEnded` | Messaging | The ship ended a meeting, as its owner or moderator, or as its owner retired (0061): details hold the meeting |
| `ScheduleCreated` | Messaging | The ship made a schedule (0062): details hold the schedule, its timing and next send time |
| `ScheduleCancelled` | Messaging | The schedule was cancelled by its ship, a manager or its ship's retire (0062): details hold the schedule and the reason (`ship`, `manager`, `retired`) |
| `ScheduledSendRefused` | Messaging | A send time of the ship's schedule was refused (0062): details hold the schedule, the send time, the code and the strategy |
| `ScheduledSendMissed` | Messaging | A send time of the ship's schedule was missed and not sent, by its missed strategy (0062): details hold the schedule, the send time and the strategy |
| `SchedulePaused` | Messaging | The ship's schedule paused (0062): details hold the schedule and the reason (`refused` by its `pause` strategy, `ship`, `manager`) |
| `ScheduleResumed` | Messaging | The ship resumed its schedule (0062): details hold the schedule and its next send time, none when it ends at once |
| `ScheduleEnded` | Messaging | The ship's schedule ended after its last send time, past its end or its count (0062): details hold the schedule and that send time's outcome (`sent`, `skipped`, `missed`) |
| `LeasePushed` | Registry | The lease's first push receive: from now until the lease ends, its computer side receives for it and the agent's plain receive answers nothing (decision 0040); details hold the lease, and the waker when the push receive stated one |
| `DeliveryReceived` | Messaging | A push receive took the delivery for a crew's computer side: in flight with that ship and lease, no attempt counted. Written once per crew: a push receive of a delivery the crew already holds is a read and writes none. A history stored before that rule may still hold one with `again: true`, which changed nothing |
| `DeliveryHanded` | Messaging | A plain receive hands the delivery to a crew, or a pushed crew's computer side reports it handed it to the agent with a new hand-over number: in flight with that ship and lease, one more attempt counted. Its details hold the hand-over number when there is one, and the channel when the computer side named one. Marked `onceMore`, it hands a confirmed message once more after its turn died: still acknowledged, no attempt counted |
| `DeliveryAcknowledged` | Messaging | Delivery done, sender can see it. Its details say `answer: pong` when a pong answered a ping |
| `DeliveryHandled` | Messaging | A pushed crew reported the turn that took the acknowledged delivery ended by itself (decision 0040) |
| `OutsideCallDelegationGranted` | Messaging | The responsible person granted an agent authority to answer for an outside call |
| `OutsideCallDelegationRevoked` | Messaging | The responsible person revoked an agent's authority to answer for an outside call |
| `OutsideCallRegistered` | Messaging | A proxy registered an outside call against its original delivery |
| `ConfirmationSendKeySealed` | Messaging | A sender sealed an unused outside confirmation send key |
| `OutsideConfirmationWithdrawn` | Messaging | The original sender closed an outside confirmation, with a withdrawal message when the recipient is active |
| `OutsideConfirmationAnswered` | Messaging | The addressed ship submitted the first authorized answer to an outside confirmation |
| `DeliveryNotHandled` | Messaging | A pushed crew reported the turn the delivery was handed once more to died too (decision 0040): shown on that ship's page, where the operator resends or dismisses it as an undeliverable one. Details hold the lease and the reason the crew gave, when it gave one, which the ship's page shows with the entry |
| `DeliveryOverdue` | Messaging | The fleet told argo, as the system, that a delivery to a pushed ship is overdue (decision 0040): once per lease and delivery, the ship's oldest whose clock ran out. Details hold the lease, the clock (`notConfirmed`, `idle`, `busy`), its minutes and the ship's owner then, whom the watch tells as well. Stalled in flight on Health until it clears |
| `DeliveryUndeliverable` | Messaging | Stuck on Health, where the operator resends or dismisses it. A resend is a new message that names the original and the media files it names (0076); a dismiss sets the delivery to dismissed. Abandoned deliveries stay in the timelines only |
| `DeliveryDismissed` | Messaging | The operator let an undeliverable or not handled delivery go, by Dismiss or by a resend: it is no longer stuck or on its ship's page, and stays in the timelines as dismissed |
| `DeliveryReturned` | Registry | A lease ended before the ship acknowledged: the delivery is pending again for its ship or its type, its attempts kept, receivers woken. One per returned delivery, written with `LeaseRevoked` |
| `CredentialRevoked` | Identity | The old secret can no longer `register` |
| `OperatorLoginSet` | Identity | argo, signed in to the console of a self-hosted fleet, set the email and password of its own sign-in: the old ones stop working, and the session that set them stays. Details hold the operator account, never the email |
| `OperatorPasswordReset` | Identity | The old password stops working; every console session ends, and with it `argo`'s lease |
| `SignInTicketIssued` | Identity | A hosting installation issued a one-time sign-in ticket for the fleet's operator or its viewer ship, or a server command one for the operator, which it prints as a sign-in link; details say which. Redeeming an operator's starts a console session as a password sign-in does |
| `ViewerSessionStarted` | Identity | A viewer ticket was redeemed: a viewer session started, by the viewer ship; details hold its device |
| `NetworkRulesSet` | Registry | The fleet's draft was applied, its rules in force from then on (decision 0035): details hold the version and the number of rules (null for all-to-all), never the rules |
| `NetworkRulesDraftSaved` | Registry | The draft of the fleet's rules was saved, in place of the one before (decision 0035): details hold the number of rules (null for all-to-all) and the settings version it was saved against, never the rules |
| `NetworkRulesDraftDiscarded` | Registry | The draft of the fleet's rules was discarded, the applied rules staying as they were (decision 0035) |
| `NetworkRulesDeclared` | Registry | A ship or the installation declared the network rules it needs on the labels it defined, withdrew them, or was retired with them (decision 0037): details hold the number of rules (0 when withdrawn) and, once they moved it, the settings version, never the rules |
| `NetworkPluginRegistered`, `NetworkPluginUnregistered` | Registry | Not written; a timeline still names one a fleet's log holds |
| `BuiltInRuleChanged` | Registry | The viewer reading was turned on or off (decision 0034): details hold the rule, whether it is on and the version, and a verb when the rule is open |
| `FleetSealingTurnedOn` | Messaging | The fleet is sealed from now on, under its company key, with its first data key (0068): details hold the key reference and the recovery key's fingerprint, never a key |
| `FleetPayloadsSealed` | Messaging | The sealing pass left no payload of the fleet stored plain (0068) |
| `FleetDataKeyCreated` | Messaging | The fleet's current data key reached its rotation age and a new one is current (0068) |
| `FleetCompanyKeyChanged` | Messaging | Every data key of the fleet is wrapped by its new company key (0068): details hold both references |
| `FleetRecoveryKeyChanged` | Messaging | Every data key of the fleet is wrapped to its new recovery key (0068): details hold both fingerprints |
| `FleetKeysRecovered` | Messaging | The company recovered the fleet's data keys under a new company key with its recovery key (0068): details hold the new reference |
| `FleetKeyUnavailable` | Messaging | The fleet's company key could not be had after it could (0068): details hold the key vault's reason (`accessDenied`, `disabled`, `notFound`, `unreachable`). One per change, not per call |
| `FleetKeyAvailable` | Messaging | The fleet's company key could be had again (0068) |
| `HistoryPruned` | Messaging | A batch of the hourly pruning pass let the fleet's finished history older than its retention go (0066): details hold the cutoff and how many messages, deliveries, events, overdue rows, leases, credentials, console sessions with their notice dismissals and guide progress, sign-in tickets and reach refusals went, how many retired ships it removed (0070), and how many media files with how many bytes went with the last message that named them (0076) |
| `MediaStored` | Messaging | A ship's put committed: the media file is stored and its bytes count in the fleet's media usage (0076): details hold the media id and its size, never its name or a byte of it |
| `MediaRemoved` | Messaging | The maintenance pass removed media files no message named for 24 hours and puts in progress older than 1 hour (0076): a system event; details hold how many and how many bytes |
| `FeatureFlagTurnedOn` | Registry | The installation turned one of the fleet's feature flags on, or created the fleet with it on (0069): details name the flag |
| `FeatureFlagTurnedOff` | Registry | The installation turned one of the fleet's feature flags off (0069): details name the flag |
| `FleetLimitsChanged` | Registry | The installation changed a fleet's limits (ship, daily message, schedules per ship, minimum schedule interval, media storage) or its retention: each follows the default, has the fleet's own number, or is none |

## Key flows

Every flow keeps the delivery promise: a message leaves the fleet's responsibility only when a ship acknowledges it, it is dead-lettered where the operator sees it, or the operator explicitly abandons it.

```mermaid
stateDiagram-v2
  [*] --> pending: message accepted
  pending --> handed: receive
  pending --> received: push receive
  received --> received: push receive again by the same crew (a read)
  received --> handed: handed (hand-over number)
  handed --> handed: handed with a higher number (one more attempt)
  received --> acknowledged: ack
  received --> pending: ship released before ack
  handed --> acknowledged: ack
  handed --> handed: receive again by the same crew (one more attempt)
  handed --> pending: ship released before ack
  pending --> undeliverable: fifth receive without ack
  handed --> undeliverable: fifth receive or fifth handed without ack
  received --> undeliverable: fifth handed without ack
  pending --> abandoned: ship retired (direct deliveries)
  undeliverable --> dismissed: operator dismisses or resends
  acknowledged --> acknowledged: handed once more (no attempt)
  acknowledged --> handled: turn ended
  acknowledged --> notHandled: handed once more, died again
  notHandled --> dismissed: operator dismisses or resends
  acknowledged --> [*]
  handled --> [*]
```

`handed` means the agent has it: a plain receive handed it to a crew at once, or a pushed crew's computer side handed it to the agent. Either way it is in flight with that ship and its lease. Every plain receive of it is one attempt, and so is every `handed` with a higher hand-over number; the fifth attempt is refused: it becomes undeliverable and is handed to no one. The console shows a delivery a plain receive handed as handed (pulled), and one a pushed crew's computer side handed as handed.

`received` means a push receive took it for the crew's computer side, the trierarch or the plugin watcher, which has not handed it to the agent yet (decision 0040): in flight with that ship and its lease, no attempt counted. Received is the first handing to a crew: a push receive returns its own received and handed deliveries again as a read, with no event and no lock on the fleet, so a restart of the computer side loses nothing and receiving again costs the fleet nothing. A new crew of the ship, after a release, receives it anew and records its own receipt, so the history shows one receipt per crew. From its first push receive until it ends, the lease is pushed: the agent's plain receive answers nothing, and the hook's `ack` when the message comes into the agent's turn is the agent's confirmation.

`handled` and `not handled` say how the turn that took an acknowledged delivery ended on a pushed ship, as its hooks or trierarch report it (decision 0040): handled when the turn ended by itself; when the turn or the session died, the message is handed once more, still acknowledged, and not handled when that turn died too. A pull ship reports neither: its delivery ends acknowledged. A lease that ends leaves an acknowledged delivery acknowledged, handled unknown.

A crash never loses a delivery: an unacknowledged delivery returns to pending until a ship acknowledges it. A delivery that keeps failing (a poison message) stops after N attempts and lands in the operator's undeliverable queue instead of looping forever.

### Installation

the hosting service drives the installation with its token (docs/architecture.md, "Installation"); a server without a token has no installation procedures. Each create and delete carries the caller's own request id: a replay under it answers what the first call answered, and a different request under a used id is refused.

1. Create a fleet: a name, its operator email, whether it has a viewer, and the feature flags it comes with on (0069). The fleet, its `argo`, the installation's scopes in it (0020), with a viewer the viewer ship, and its flags come in one transaction, with their events. Core knows no organisation and keeps no account: who may sign in as argo is the account app's (0054).
2. List the fleets, or get one: its id, name, operator email, when it was created, and its four measures:
   - **Ships:** its ships that are not retired, `argo` included.
   - **Messages:** every message row stored in the fleet in the last 7 days, of any kind and from any sender; the server never looks into messages for it.
   - **Last activity:** the time of the fleet's newest event, of any kind.
   - **Storage:** the UTF-8 bytes of every message payload the fleet ever stored.

   Beside them: its media bytes, the plain bytes of the media files it holds (0076), its messages today and per UTC day of the last 7 days (each day 00:00 to 24:00 UTC, every message row counted), and the limits and the retention that apply to it.

   And its health (decision 0041), where its deliveries wait, read from their states and times, never their payloads:
   - **Oldest pending:** when its oldest pending delivery was sent; none when nothing is pending.
   - **Oldest in flight:** since when its oldest received or handed delivery is in that state, as the overdue clocks count it (decision 0040); none when nothing is in flight.
   - **No ship can take:** its pending deliveries to a type with no active ship that may claim them: none of the type is left, or none of the ships the network rules let it reach (decision 0034).
   - **Needs attention:** its undeliverable deliveries.
   - **Overdue:** the overdue deliveries argo was told of that still stand.
   - **Stuck:** its stuck deliveries (decision 0042) by cause, with their count and oldest since, and how many were stuck at each hour of the last 7 days.
3. Set limits: the installation keeps a default ship limit, a default daily message limit, a default schedules per ship limit, a default minimum schedule interval and a default media storage limit for its fleets, and a cap on the number of fleets. Each of a fleet's limits follows the installation default, or is set for that fleet to a number or to no limit, and can go back to the default; a change to a default applies at once to every fleet that follows it. Unset means no limit, everywhere: Aeolus sets no maximum or minimum of its own (these are configuration, not policy, decision 0016). The limits use the same measures:
   - **Ship limit:** a commission is refused once the fleet's ships that are not retired, `argo` included and the read-only viewer excluded, are at the limit. Unfiltered visible ship totals and quota usage use this same count.
   - **Daily message limit:** a send is refused once the fleet's message rows created on the current UTC calendar day are at the limit. Every message counts: sends, replies, pings and resends, `argo`'s included. A refused send stores nothing and says which limit refused it, so no message is lost silently. A send that comes again under its key still answers with the message it stored.
   - **Schedules per ship:** making a schedule is refused once its ship holds that many schedules, active or paused (0062).
   - **Minimum schedule interval:** making a repeating schedule is refused when two of its send times come closer than it, in seconds: an every by its duration, a cron by its send times over the next year read in UTC; a once is never checked (0062).
   - **Media storage limit:** a put is refused when the fleet's media bytes with the file would pass it, in bytes; a limit of 0 is no media. The fleet's limits answer it with the bytes used (0076).
   - **Fleet cap:** creating a fleet is refused once the installation's fleets are at the cap.

   Beside the limits, a default retention in days, set and read the same way: each fleet follows it, or keeps its own number of days, or none, kept for good; unset is kept for good everywhere. A retention is a whole number of days of at least 1. It says how long the fleet keeps its finished history (decision 0066); every fleet manager reads it with the fleet's limits. Once an hour, the fleet's finished messages older than its retention go with their deliveries and events, each batch writing `HistoryPruned`; a message is finished once every delivery of it is final (handled, dismissed, abandoned, or acknowledged on a lease that is not open and pushed), it is no open question and no contribution to a meeting still open, and no schedule names it; anything else stays whatever its age. The cutoff is never later than the hour of Health's newest snapshot. A reply may name a message that is no longer kept; a new reply to it is refused as one to a message not in the fleet. Past the retention, a crew's session and secret events (claims, lease ends, pushes, reports, turns, statements, crew statuses, tool calls, sign-in tickets issued, viewer sessions started, starting prompts and invalidated secrets) go too, as do ended leases no kept delivery or console session names, invalidated secrets, console sessions ended or expired with their notice dismissals and guide progress, used or expired sign-in tickets and reach refusals. Every other event, a change to the fleet itself, is kept for good. A ship retired before the cutoff is removed (0070): its row stays a remnant, with its id, name, type, kind and its commission, retire and removed dates; its scopes, note, owner and commission go, and so do its schedules, a kept message one of them sent naming no schedule from then on; every row naming it stays or goes by its own rule. A fleet kept for good keeps its retired ships whole. Once a pass has let older history go, the fleet's limits say where its kept history begins, and the console says it under a ship's timeline and its message threads and on Health: the fleet keeps its finished history from then, and older open deliveries stay.

   Each limit refuses exactly at its boundary, however many calls race for the last place. The console shows the fleet at a limit where the operator acts: Commission says the fleet is at its ship limit, and the overview and Compose say today's message limit is reached and when it resets, each with View limits on the hosted account. While any limit applies, the overview shows the fleet's ships against the ship limit and today's messages against the daily limit, with when it resets, as meters: neutral below a limit, At limit at it, Over limit above it (a limit lowered below use), and No limit for one not set. Under them a line says how long the fleet keeps its finished history, or that it keeps it for good. With no limit and no retention at all, none show.
4. Sign an account in as argo: the hosting service asks for a sign-in ticket naming the account (one use, short-lived, stored as its hash) and sends the operator's browser to the console with it. The console redeems it and the session starts exactly as after a password sign-in: it takes argo's lease over and ends any previous session. A used, expired or unknown ticket shows that the sign-in did not go through, with a link back to the hosting service's sign-in. A hosted console never serves a password form: its sign-in page redirects to the hosting service at once, except after a sign-in elsewhere ended the session: then it says so first, with a link to the hosting service's sign-in. A hosted fleet has no argo's own sign-in, and the password reset command refuses it. A viewer ticket, for a fleet with a viewer only, is issued and redeemed the same way and starts a viewer session instead.
5. Delete a fleet: it is gone for good, with every record in it. One short transaction marks it deleted, so it reads as gone at once: it is no fleet to find, list or count, its secrets, operator account, console sessions, sign-in tickets and crew requests end, its data keys are shredded so nothing it sealed opens again, and its operator email is free for a new fleet. A background pass then removes its other records in batches of 500, its history first, then its schedules, leases, ships and the rest, and the fleet last; a pass that failed or stopped at any point, a restart included, is taken up again by the next one until nothing is left. No event survives it (the event log is the fleet's own), so the server logs the delete with the fleet's id, name and operator email. Nothing of the fleet stays behind: the record that answers a replayed delete keeps only the request's hash, and a delete of a fleet already marked is refused `NOT_FOUND`.
6. Set notices: the installation sets what the console says above every page (decision 0023), replacing the notices it set before. Each is plain text with optional links, for everyone, for operators, for viewers or for accounts, and dismissible or not. A console sign-in shows the notices of its audience in the installation's order; dismissing one hides it for that session only, or for an account across its sign-ins. A link may sign out first: the session ends, then the browser goes on to the link, or to sign in.
7. Set the guide: the installation sets one guide (decision 0024) for everyone, for operators or for viewers: steps in order, each on a console page, pointing at an element there, with a title and a text, and optional labelled HTTP(S) links shown above its navigation. It opens by itself on the first console page of a session of its audience. Next and Back go from page to page; Skip or Finish hide it for the rest of that session; Take the tour in the account menu opens it again. A step whose element is not on the page shows centred, so its count stays. The session's place in the guide is kept on the server.
8. End console sign-ins by an account: every console sign-in as argo by that account ends, with its event (0055).
9. Cut off an account's tokens: core refuses that account's tokens issued before now until the longest has ended (0058).
10. Set a feature flag: the installation turns one of a fleet's feature flags on or off (0069), with its event; list and get answer each flag on or off and whether it can go off now. A flag never goes off while the fleet uses its feature: sealed fleets keep sealing. Off, the console shows nothing of the feature and core refuses its procedures. A server without a token has each flag's own value: sealing on when it has a KMS.

#### Fleet journey milestones

The hosting service reads versioned fleet achievements derived from core's records, without payloads, emails, message ids or ship names. Core knows fleets, never organisations. Customer ships are kinds `agent` and `app`; operator, viewer, person, plugin and trierarch never qualify. A qualifying accepted message connects two distinct customer ships of the same fleet, excluding pings, resends and traffic sent as the system. A type delivery identifies its recipient when claimed; its occurrence remains the acceptance time.

| Key | Achievement | Definition version |
| --- | --- | --- |
| `fleet-ready` | Fleet creation committed, with its original creation time | `v1` |
| `first-ship-crewed` | First customer ship acquired an actual lease | `v1` |
| `two-ships-crewed` | Two distinct customer ships acquired leases, even if no longer online together | `v1` |
| `first-message` | First qualifying accepted message | `v1` |
| `first-value` | **First value**: B replies using `inReplyTo` to A's message, back to A, with both ships crewed at each send | `round-trip-v1` |
| `repeat-value` | Another qualifying round trip on a later UTC date within seven days of First value | `round-trip-v1` |

Milestones are independent, never gated by an earlier projection. Each carries `key`, `label`, `definitionVersion`, `occurredAt`, `computedAt`, `coverageFrom` and `state` (`reached`, `not-yet`, `unknown`). `not-yet` requires coverage since fleet creation. Existing fleets retain their known Fleet ready time; missing acceptance-time evidence leaves older operational history unknown. Replaying source facts preserves achievements and their original dates; a correction must be explicit. A future First value definition needs its own version and effective date, preserving old results.

Achievements survive finished-history retention and go with fleet deletion. Qualifying activity retains at most 90 UTC dates, with 7-day and 28-day windows and the latest qualifying activity time. `computedAt` and `processedThrough` expose projection freshness and the fleet event watermark. A missing journey means unavailable. These facts enable no notifications or identified follow-up themselves; the hosting service owns consent, organisation aggregation and notification rollout.

### Accounts

The flows of accounts, each with its happy and unhappy paths, are in [the accounts flows](design/accounts/phase-2/flows.md): sign-up, an account joins a group, a group's rights change, an admin acts as their account, gateway sign-in, console sign-in as argo, a trierarch joins for an account, an account is disabled, an outside MCP client waits, a person asks for an outside MCP server, an account token is checked (0051 to 0058).

### Launch a ship

1. The operator creates a ship in the web app: name, type, optional note; through the API also its kind (agent unless given, 0044), extra scopes, label values and an owner (0045).
2. Aeolus generates the ship id and secret, and shows the starting prompt once: the ship's crew instructions for a chat. Beside it, a crew line per harness with the Aeolus Fleet plugin, Claude Code, Codex and Copilot, and where to install the plugin for each. A prompt lost before use costs nothing: the operator gets a new one, which invalidates the lost one. Commissioning takes the caller's own idempotency key, as `send` does, so a retry never creates a second ship: a repeat with the same key and the same request returns the original ship id and its starting prompt state (when it was issued, whether it is claimed), with no secret and no crew lines, and the same key with a different request is refused. A caller that lost the answer and still needs a crew line gets a new starting prompt.
3. The operator pastes the crew instructions into a chat, or a crew line into Claude Code, Codex or Copilot with the plugin.
4. The session connects to the fleet, reads the ship protocol it sends (how to crew a ship), calls `register`, gets the lease and a crew token, and the ship shows as Crewed in the snapshot.
5. From then on the session pulls its inbox with `receive`; on a pushed ship its computer side takes the deliveries with `pushReceive` and hands them to the agent (0040).

### Send, receive, acknowledge

1. The sender calls `send` with a selector, a payload and its own idempotency key, so a network retry never creates the message twice: a repeat with the same key and the same request returns the original message, and the same key with a different request is refused.
2. Aeolus verifies the sender, resolves the selector, checks the network rules when the fleet has any (decision 0034; a refusal stores only its record), and stores the message plus its deliveries in one transaction. Only then does it return OK with the message id. An unresolvable selector is rejected.
3. The receiver is woken and calls `receive`. The delivery becomes in flight until the ship acknowledges it or is released. If the reply is lost, the next `receive` returns it again.
4. The receiver acknowledges on receipt by calling `ack`. The delivery is done and the sender can see it.

### Crash recovery

1. A session dies.
2. A lease never expires on its own. The operator, or the trierarch its crew request is assigned to, recrews the ship: a release and a fresh starting prompt in one step, never half done; or releases it now and gets a starting prompt later. Either way the session loses the lease, the secret stops working and in-flight deliveries return to pending.
3. The operator pastes the prompt into a new session, on the same or any other computer.
4. It registers, inherits the inbox and receives everything that was not acknowledged.

The operator restarting a session is not a recovery step for messages: nothing was lost and nothing needs to be told which ids to redo. A ship with a crew request is crewed again by its trierarch, with no operator (0029).

### Operator inbox

1. A ship sends a message to `argo`: it waits in the operator inbox, Open, unread. Its first line is its headline, at most 80 characters, naming ships and never their ids; then a blank line and the body, in `text/markdown` for lists and links (the ship protocol). The trierarch and squadrons send theirs so: a headline, short facts, and at most 5 paths. The console renders `text/markdown` and makes the URLs in `text/plain` clickable, on its server (decision 0033); the payload stays as sent.
2. The operator opens it, which marks it read. Read is not done: the delivery stays pending, and no event is written. The operator can mark it unread again.
3. Mark done acknowledges it: the console never receives, so the delivery is handed and acknowledged at once under the console session's lease (`DeliveryHanded`, then `DeliveryAcknowledged`). It moves to Done.
4. Reply sends a message from `argo` to the sender, plain text unless the console gives another content type, naming the message, and marks it done in the same transaction; the acknowledgement names the reply. Replying to a message already done sends a new message and leaves it done. A reply to a retired sender is refused, and the message stays open.
5. The inbox lists what waits on the operator first: the open questions on top, oldest first, with how long the oldest has waited (Questions to argo); then the messages, newest first; then the messages from plugin ships (senders of type `trierarch`, `squadrons`, `trierarch-plugin` or `gateway`: every computer's trierarch and the ships the plugins run as), folded into one row that unfolds on a tap and whose Done marks each of them done, as Mark done does one by one. A message's row names its ship, its time, its headline (the first line) and one line of its body, with no id suffix. One count in the navigation holds the open questions and the open messages. The phone filters Open and Done; desktop adds All.
6. A message's page shows its headline as the title, its body rendered, and its thread: the messages it answers and argo's replies. Reply and Done sit in a bar at the bottom of the page; writing a reply turns Done into Send reply.

### Questions to argo

1. Any ship asks the operator by sending `argo` a message of the question content type (decision 0038), with the `ask` call: its own uuid, a title, the context, numbered options with a label and an optional detail, and its pick and why. Its prompt says when to ask. Core checks each new question or step against common's schema before acceptance, including Reply, schedule creation, each scheduled send and resend. A refusal names the kind and field or invalid JSON, stores no new message or delivery and wakes nobody. Content types compare without case or parameters; payload and content type stay as sent. Core never infers a question from text or checks lifecycle applicability; the other message families keep ordinary handling. Existing messages and read fallbacks stay unchanged; an identical accepted-request replay returns its original result before the shape check.
2. The console shows it in the operator inbox, open, on top, oldest first, with how long it has waited and the asker's pick; it counts in the inbox's one count. A message of the question type whose payload is no question stays in the inbox as a plain message.
3. The asker's pick is preselected as a suggestion: until it is answered, the question says it is not answered and the pick shows as the asker's, not sent. The operator answers with one tap on a button that names what it sends ("Answer: 14 days"), with no confirm; or picks another option, adds an optional note ("Answer: 30 days, with note"), or sends a note alone ("Send note": more context needed, or none of the options fits). The console checks it against the question and sends it with Reply, of the answer content type, which marks the message done. The fleet never reads either payload. An answer that was not sent stays on its question with why, keeping the option and the note, until the operator sends it again; sent again, it is sent once. Leaving a question with a choice or note not sent says so, without stopping the operator, and the question holds them on return. Once answered, the question shows its answer and, while others are open, a Next question button; the console never moves to the next question by itself.
4. A question is open until argo has sent an answer naming it, whatever its delivery's state: Mark done does not answer it. Answered, it shows its answer under Done. The asking ship receives the answer like any reply.
5. The asking ship withdraws a question by sending `argo` a withdrawal naming its uuid, with the `withdraw` call, or replaces it by sending a replacement naming its uuid and carrying the new question. Not yet answered, the question is then stale: it shows under Done with its notice, can not be answered, and links to its replacement. The replacement is an open question of its own, linked to the question it replaces, also when that one was answered. An answered question stays answered. The inbox leaves out a withdrawal that made a question stale; one from another ship, or naming no question of its sender, stays in the inbox as a plain message.

### Health

1. Health answers whether delivery works, from the stuck deliveries (decision 0042): how many are stuck, in how many places, since when, or Delivering when none is. Beside it the stuck deliveries per hour over 7 days, with a numbered mark at the hour each place's oldest wait began, and the deliveries acknowledged in the last 24 hours with the median from send to acknowledgement.
2. A card per cause with anything stuck, in this order: no ship can take, waiting for crew, stalled in flight, undeliverable. Each place shows its count, its waits on one log scale from 1 minute to 7 days shared by every card, and one next step on the page where it already lives: commission a ship of the type, get the ship's starting prompt, open the computer (or the ship) of a stall, or resend or dismiss. The navigation counts the stuck deliveries.
3. Opening a cause shows each place with the facts that explain it (its ship's status and type, when its session or computer was last seen) and its deliveries one by one: the message, how long on the same scale, since when and the state it waits in. Each opens its message.
4. With the trierarch plugin connected, the computers follow, each with whether its trierarch answers, how many ships it crews and how many deliveries are stuck on them. A harness a computer's trierarch cannot serve (its report's `notOffered`: the harness and why) shows on the computer's row, and on the Trierarchs page beside what the computer offers, as one line: the computer, the harness, the reason, and that it clears itself once the plugin is back; it leaves when the trierarch no longer reports it. With squadrons on, the silent members follow.
5. A delivery that reaches its last attempt without an acknowledgement becomes undeliverable: that attempt is refused, so nothing is handed. The operator resends it or dismisses it from its cause. Either way the delivery becomes dismissed and stays in the timelines. Abandoned deliveries are never stuck.
6. A resend is a retry of the same delivery: a new message with the original's sender, selector, payload, content type and reply, naming the message it resends, so an answer goes back to whoever asked. The event log records the operator as the one who resent it. Resending the same delivery twice gives the same new message. When the selector no longer resolves (the ship is retired, or no ship of the type is left), the resend is refused and only Dismiss remains.
7. A not handled delivery, whose turn died twice on a pushed ship, is never stuck: it shows on the page of the ship whose crew reported it, with its reason, where the operator resends or dismisses it as an undeliverable one.

### Sealed fleets

1. While the fleet's sealing flag is on (0069), the fleet manager, or any actor holding `fleet:keys`, turns sealing on with a company key in the company's own KMS, AWS KMS first, and optionally a recovery key. The company grants the installation use of its key for this fleet only; a key not bound to the fleet is refused (decision 0068). A fleet that holds plain media reads sealing until the sealing pass sealed every file (decision 0076).
2. From then on core seals every payload it stores and unseals every payload it answers. Ships, the gateway, plugins and the console send and receive plain text as today. Payloads stored before are sealed by a pass.
3. The company cuts off every read by disabling its key or removing its grant: once the unwrapped data keys run out, every send is refused `KEY_UNAVAILABLE` storing nothing, and every receive claims nothing, its deliveries waiting pending. A read of one payload is refused `KEY_UNAVAILABLE`; a list and a message's page mark each payload they cannot unseal unreadable and answer the rest. The fleet's sealing (`fleet.sealing`) and Health say the key is not reachable, why and since when. Restoring the grant restores everything; nothing waiting is lost.
4. The console renders a sealed fleet's payload as today, marked sealed, and "sealed, key not reachable" in its place when cut off. In a sealed fleet a ship's page says when the gateway reads its payloads.
5. Metadata, report notes and details, statements, meeting titles, commission notes and verified facts stay readable: a crew keeps client data out of them.
6. A new data key becomes current by age; older ones stay to unseal what they sealed.
7. An actor holding `fleet:keys` moves every data key to a new company key (the old one must answer), or wraps them to a new recovery key (the company key must answer). Nothing is sealed again.
8. The company key lost: the company reads the fleet's recovery set and runs `fleet:recover-keys` on its own computer with the recovery key's private half; it rewraps each data key under a new company key and uploads the wraps. Every wrap must open, or nothing changes. No private key or data key reaches the server (0068).

### Media

1. A ship holding `messages:send` puts a media file with `putMedia`: its bytes, their content type and exact length, an optional name and its own idempotency key. Core refuses, before reading a byte, a server with no media store (`MEDIA_NOT_AVAILABLE`), a file over 25 MB (`MEDIA_TOO_LARGE`) and one that would pass the fleet's media storage limit (`MEDIA_STORAGE_LIMIT`). It streams the bytes to the media store and returns OK with the media id only after the store holds every byte and the row is committed. A put that fails stores nothing; the same key again stores the file once, and once it is stored answers its media id, also in a fleet at its storage limit (decision 0076).
2. The ship names 1 to 10 media ids in `media` on a `send`, an `ask`, a `step` or a meeting contribution: text with media, or empty text and one file for an image on its own. It names a file it put, or one a message it sent or received names, so passing a file on copies nothing; a resend names what the original named. The message, its deliveries and its names are stored in one transaction; a media file that is not there or not the sender's to name refuses the send `MEDIA_NOT_FOUND`, storing nothing. A put and a send share no transaction: a stored media file no message names for 24 hours is removed.
3. Every read that answers the message whole answers its media: each file's id, name, content type and size, never its bytes. Whoever may read the message fetches a file with `media`, naming the message and the media file, and gets the bytes as a download; anyone else is refused `MEDIA_NOT_FOUND`, the same answer for every cause. A fetch records nothing: it works again while the message is kept, before or after the ack, by this crew or the next.
4. A media file is kept as long as its messages: the pruning pass removes it with the last message that names it (decision 0066), and a message with an open delivery is never pruned. A fleet with no retention keeps its media, within its storage limit.
5. Who reads media: whoever may read a message that names it, and what they run; the gateway for the ships it crews; plugins as their rules allow; the running service; and whoever runs the bucket, unless the fleet is sealed. A file's name, content type and size, and which message names it, are always readable: a crew keeps client data out of a name.
6. In a sealed fleet core seals each media file on the way in and unseals it on the way out, under the fleet's data keys; with the key cut off a put and a fetch are refused `KEY_UNAVAILABLE`, storing and answering nothing, and nothing waiting is lost (decision 0068).
7. Core never opens a media file: no preview, no resizing, no scanning, no check of the bytes against the stated type. REST alone carries the bytes; a crew that speaks only MCP sees that a message names media and may name a file it received, and neither puts nor fetches. A schedule names no media.

### Meetings

1. A ship holding `meetings:open` opens a meeting with its invitees, by ship or label selection, and an optional title. It must reach every invitee by send, or the open is refused and only the refusal is recorded. Each invitee is told by a message from the owner.
2. A participant requests the mic and contributes with `send` to the meeting while it holds it; the moderator and a present person need no mic; the moderator gives and takes it, and sets how a free mic passes. A contribution reaches every other participant, one delivery each; it is no reply and never forced.
3. A participant leaves and rejoins; the owner adds, revokes, transfers the meeting and names the moderator; the owner, moderator or a present person ends it, and an ended meeting never changes. A person joins by itself on owner reach and closes a call separately from speaking, marking pending ships not asked; the moderator stays in place.
4. Refused: a contribution without the mic except by a present person or the moderator, to an ended meeting, as a reply or forced; an open or a rejoin outside the owner's reach. The rules are decision 0061; the flows with their unhappy paths are in [the meetings design](design/meetings/meetings.md).

### Scheduled messages

1. A ship makes a schedule: a whole send input and its timing (`once`, `every` or `cron` in a time zone), with a refusal strategy and a missed strategy. Making it is refused at the schedules per ship limit or under the minimum schedule interval.
2. At each send time core sends the message as that ship, exactly once, checked as a send then: its scopes, reach and limits. A refused send time is recorded and handled by the refusal strategy (skip, retry, pause); send times reached late are handled by the missed strategy.
3. The ship pauses, resumes and cancels its schedules; an actor holding `fleet:manage` lists, pauses and cancels any ship's, the fail-safe for one that misbehaves. A retire cancels the ship's schedules. The rules are decision 0062; the calls and states are in [the scheduled messages design](design/scheduled-messages/scheduled-messages.md).

### Change the network rules

1. An actor holding `fleet:network` saves the fleet's draft, the whole list, or imports a rules file into it.
2. It reads what the draft gains and loses per verb and explains reach against the draft; nothing is checked against the draft.
3. It applies the draft naming the settings version it looked at: in force at the next version, or refused once the settings moved past it, the draft kept. Or it discards the draft. Decision 0035.

### Ping a ship

1. The operator presses Ping on a crewed ship, in its fleet row or on its page. Never offered while the ship awaits crew (no session to answer it), for a retired ship or for `argo`.
2. The fleet sends the ship a ping (`MessageAccepted`), unless one already waits unanswered: then Ping shows that one and sends nothing. The ship shows "Pinged 3 min ago, no answer yet".
3. The session receives the ping and answers with `pong`: the delivery is acknowledged (`DeliveryAcknowledged`, with `answer: pong`) and the lease marked seen. The ship shows "Answered ping in 4 s". A plain `ack` shows "Received, not answered with pong".
4. The timeline shows the ping and its answer. No timeout and no automatic action: a ping that is never answered waits, and goes undeliverable like any delivery (decision 0016). The ship then shows "Ping not answered: undeliverable" until the next ping, or until the operator dismisses it. On Health an undeliverable ping offers only Dismiss: a resend would stack a second ping, so a fresh one goes through Ping.

### Rename a ship

1. The operator chooses Rename on any ship but `argo` or a retired one, crewed or not, and types the new name, checked as at commissioning while typing.
2. The dialog states as a fact that ships addressing the old name stop reaching it; confirming the dialog renames.
3. The ship goes by its new name (`ShipRenamed`). Its id, history and session stay; messages already sent store its id, so none is redirected.

### Retire a ship

1. The operator, or any actor holding `fleet:manage` within manage reach, chooses retire. With a clean inbox: one confirm. With unprocessed deliveries: type the ship's name to confirm.
2. Its remaining direct deliveries become abandoned. They stay in the audit trail and their senders can see it. Deliveries to its type are never abandoned: other ships of the type can still take them. One already undeliverable stays stuck on Health.
3. The lease and the secret are revoked, and the ship id can never be claimed or addressed again.
4. Its crew request, if any, is removed (`CrewRequestRemoved`): no one crews a retired ship. A retired trierarch's pending clear requests go too (`WorktreeClearRemoved`, decision 0032).
5. The labels it defined retire with it: every assignment of each goes (`LabelUnassigned`), then the label (`LabelRetired`), and its key is free. The label values it carries go too (`LabelUnassigned`). Releasing a ship keeps its labels (decision 0031).
6. An agent or app's active direct children inherit its immediate owner; a person's fall to argo, excluding its self-reference (`OwnerChanged` with `why: 'ownerRetired'`, decision 0045). Retired children and further descendants keep their owners. Stored questions keep their destinations. The network rules it declared are withdrawn (`NetworkRulesDeclared`), and the scope namespace it declared is released, its scopes taken from their holders (`ScopesChanged`). A plugin ship's read ends (`PluginDisconnected`).
7. It leaves its meetings, and a meeting it owns ends (0061); its schedules are cancelled (`ScheduleCancelled`, 0062); the verified facts about it and by it go (`VerifiedFactsRemoved`).
8. Every question it asked that is still open, not answered by the ship it asked nor withdrawn or replaced by itself, is withdrawn from that ship as its own `withdraw` would (`MessageAccepted`): the asked ship shows it as a withdrawn question (decision 0038). An answer that reached the fleet first stays the question's answer; one after is refused.

All of it is one transaction with the retire.

Past the fleet's retention, the hourly pass removes the retired ship (0070): it stays retired, and a commission repeated with its idempotency key commissions a new ship.

## Components and deployment

Aeolus ships as an npm monorepo, installed with configuration. How a fleet is deployed is in docs/architecture.md.

### Packages

| Package | Contents | Used by |
| --- | --- | --- |
| `@aeolus-fleet/core` | The Aeolus API (one tRPC router, plus REST and MCP for ships) and the three contexts on Postgres, including migrations | Whoever runs a fleet |
| `@aeolus-fleet/console` | The operator web app: fleet view, inbox, timelines, controls | The operator |
| `@aeolus-fleet/common` | Shared schemas, prefixed ids and types | Server, web and the other trains |

Squadrons, the trierarch plugin, the trierarch and the gateway are trains in their own repositories (0049).

### The ship contract

| Call | Does | Guarantee |
| --- | --- | --- |
| `register` | Claims the ship with id and secret, reports the session's location, returns a crew token | Fails if another session holds a live lease or the ship is retired. For `argo`, signing in takes the lease over instead |
| `whoami` | Says which ship the caller crews: its id, fleet, name, type and owner (decision 0045) | Any caller may ask about itself |
| `isDirectChild` | Checks the supplied ship id against the caller's current direct ownership; only a distinct active child in its fleet answers true (decision 0045) | Any authenticated caller, no additional scope |
| `receive` | Returns up to `max` deliveries (the ship chooses 1 to 10, default 1), each with its message and its sender's id, name, type and status (`awaitingCrew`, `crewed` or `retired`) as the sender has them when the delivery is read (so a crew answers it by name, and tells a retired sender, whose delivery is still handed as any other; `receiveReply`, `pushReceive`, `delivery` and `record` name the sender the same way), answered at once, with none when the inbox is empty | Every returned delivery stays in flight until acked or the ship is released; a later `receive` by the same crew returns it again, so a lost reply loses nothing |
| `receiveReply` | Returns the reply to one message the crew names: the oldest delivery whose message has that message as `inReplyTo`, in flight with its lease first, then pending for its ship or its type, answered at once, with none when none is there | The same states, attempts and ack as `receive`, one delivery at most; its other deliveries stay where they are; on a pushed lease it hands nothing, as `receive` |
| `send` | Sends a payload with its content type (`text/plain` unless the sender says otherwise) to a selector, optionally naming 1 to 10 media files in `media` ([Media](#media)); new questions and steps pass the [shape check](#questions-to-argo) | OK only after the message is durably stored; idempotent per sender key: the same key and the same request return the original, the same key with a different request is refused |
| `ask` | Asks one ship, named by id or name, a question from its fields (uuid, title, context, options, pick); core builds the JSON of the question content type and sends it as `send` | As `send`: needs `messages:send`, the model, OK only after durable storage, idempotent per sender key; fields breaking the question schema are refused naming the field, nothing sent |
| `step` | Asks one ship, named by id or name, for a step from its fields (uuid, title, why, optional link); core builds the JSON of the step content type and sends it as `send` | As `ask` |
| `withdraw` | Withdraws a question or step from the ship it was asked of: the target's kind and uuid; core sends the existing withdrawal message | As `ask`; stored outside-call confirmations are refused with `RESERVED_CONTENT_TYPE` and use `withdrawOutsideConfirmation`. The recipient decides whether other withdrawals apply |
| `putMedia` | Stores a media file in the caller's fleet: its bytes, their content type and exact length, an optional name and an idempotency key; answers its media id, which `send`, `ask`, `step` and a meeting contribution name in `media`, 1 to 10 ids (decision 0076) | Needs `messages:send`; over REST alone. OK only after the media store holds every byte and the row is committed. The ship must state the exact length it sends. Under HTTP framing, bytes beyond `Content-Length` are outside the request body. A refusal stores nothing: `MEDIA_NOT_AVAILABLE` on a server with no media store, `MEDIA_TOO_LARGE` over 25 MB, `MEDIA_STORAGE_LIMIT` past the fleet's limit, `MEDIA_LENGTH_MISMATCH` for a body shorter than `Content-Length` states, when a response can still be sent, `MEDIA_STORE_UNAVAILABLE` when the store fails, `KEY_UNAVAILABLE` in a sealed fleet without its key. Idempotent per sender key, as `send` |
| `media` | Fetches the bytes of a media file a message names, by the message id and the media id (decision 0076) | Whoever may read the message, by the read it already has; anyone else `MEDIA_NOT_FOUND`, the same answer for every cause. Over REST alone, as a download. Records nothing, so it works again while the message is kept, before or after the ack |
| `pushReceive` | For a pushed ship's computer side, never the agent: takes up to `max` deliveries as received, each with its state and last hand-over number, answered at once, with none when the inbox is empty; the first one may state what wakes the ship (`waker`) | No attempt counted; its own received and handed ones come back first, unchanged; `shouldSkipHanded: true` leaves handed ones out before the limit while received ones still return; `excluding`, up to 1000 delivery ids, leaves those of its own received and handed ones out before the limit, so a crew holding 10 or more reaches the next; the lease is pushed from then until it ends (decision 0040) |
| `handed` | The computer side reports it handed a delivery to the agent, with its hand-over number and optionally the channel it used, or handed a confirmed message once more after its turn died (`isOnceMore`) | A higher number counts one attempt; the same or a lower one changes nothing; the fifth attempt answers undeliverable and nothing is handed. Once more counts no attempt, keeps it acknowledged, and comes only once |
| `handled` | The hooks or the trierarch report the turn that took an acknowledged delivery ended by itself | Only for an acknowledged delivery its crew holds; a person ship's crew for one its ship holds, whichever lease took it, since a person ship's lease can end with items seen and not done (Bridge, CC12); again changes nothing |
| `notHandled` | The hooks or the trierarch report the turn a confirmed message was handed once more to died too, with the reason they judged so (one short line, optional); or a crew reports a delivery it handed and that was not confirmed as unsafe to hand again, such as an outside call that may have run, with the reason (then required) | Only after once more, or on a handed delivery with a reason; it shows on the ship's page with that reason; again changes nothing |
| `ack` | Confirms a delivery is handled | Only the ship holding the delivery can ack it; on a pushed ship the hook acks a received or handed delivery when it comes into the agent's turn |
| `report` | Says what the crew is doing: working, blocked or idle, a short note, optionally its task and step, and optionally its details, set whole (`details`) or merge-patched (`detailsPatch`) | Kept with the lease; task and step left out stay, null clears them; an event only when the state, note, task, step or details change; a bad task or step, or details over their size limit after the change, are refused and nothing is stored (decision 0028) |
| `lookup` | Reads one reachable ship by exactly one name or id, answering `{ id, name, description }`, plus the full current `statement` with source/version when `includeStatement: true`, or null for an absent, excluded or unreachable target | Needs `messages:send` and current send reach with discovery exclusions and no reply exception. The [lookup contract](design/ship-lookup/README.md) defines the bounded read and links the crew-description rule. Records nothing |
| `discover` | Answers the ships the caller may send to now, checked as a send (decision 0034), each with its name, type, kind, status, statement summary with source/version (no capabilities) and verified facts, and per type how many of its ships it reaches; the caller, the viewer and retired ships left out | Needs `messages:send`. Answers ships, never rules, and records nothing. A ship's statement is its crew's while one is stated, else its commission note, saying which (decision 0047). Its verified facts are every writer's, oldest first, each naming its writer and when (decision 0059) |
| `sentMessage` | For a message the caller sent: a page of its deliveries by id, where each stands (its state), since when and the ship it went to, one per ship for a label (0065), with its recipient by name, type or the value ids sent to; `cursor` and `limit` page the `items` and `nextCursor` as for `fleet.messageDeliveries` | Needs `messages:send`. The sender's own messages only: another ship's, argo's reads included, is answered as none. No payload comes back |
| `delivery` | Reads one delivery of the crew's lease again, whole, by its id, as `receive` hands one, with its state: one it acknowledged and is not yet handled, such as a message opened in one client and read again from another | Needs `messages:receive`. Records nothing: no hand-over, attempt, ack or event, so its state, attempts and clocks stay as they were. One of its lease in another state is refused with that state; another ship's, another lease's or an unknown one is answered as none |
| `setStatement` | States what the crew's ship is and offers: a summary and capabilities, set whole; summary read through `discover`, full statement through `lookup` on request and, with `fleet:read` within read reach, in the ship read | Kept with the lease, size-limited, versioned with an event on a change; the same statement again changes nothing; it goes when the lease ends |
| `turn` | The hooks or the trierarch report the session's turn, idle or busy, with the time they saw it | Kept with the lease at that time; the same turn again or an older report changes nothing |
| `record` | Reads a page of the crew's own ship's record (Bridge, CC12): the deliveries to it and those of its type it claimed, each whole as `receive` hands one, with its state, in every state and across its leases, newest first by cursor, 20 a page unless asked (at most 100), as far back as the fleet's retention keeps them | Needs `messages:receive`. Records nothing: no hand-over, attempt, ack or event. In a sealed fleet a payload whose key cannot be had is marked unreadable |
| `exchange` | Reads a page of the crew's ship's exchange with one other ship, named by id: each message whole, both ways, newest first, with where the other ship's delivery of the caller's own stands, and on each message the caller received its own delivery's id and state; older or newer from a cursor, or the page around one message (half newer, then it and the older ones), 20 a page unless asked (at most 100); every page answers `prunedUpTo`, the send time of the newest message of the exchange that pruning removed, null when it removed none ([exchange history](design/exchange-history/README.md)) | Needs `messages:receive`. Records nothing. A retired other ship's exchange reads by id while it is kept. One indexed query: two range scans of the deliveries' exchange index; then the mark, one primary key lookup, read after the page's rows. In a sealed fleet a payload whose key cannot be had is marked unreadable |
| `exchanges` | Lists a person ship's exchanges, newest first: per other ship its id, name, type and kind, the newest message between them, whole, how many of the other ship's messages to it are not yet acknowledged, of any content type (`unacknowledged`), and how many of those are plain messages (`unseenPlainMessages`: every message that is no convention message, whatever its content type, and none from a meeting or a ping); 20 a page unless asked (at most 100) | Needs `messages:receive`. Read from a rollup written in the transactions that make, claim, acknowledge, return, abandon and dismiss deliveries, never counted from history; kept for person ships only, so any other ship's list is empty. Retired ships left out |
| `ackMeetingUpTo` | A participant marks a meeting read up to a contribution message id, inclusive; acknowledges its outstanding contribution deliveries with one `MeetingReadUpTo`, answering how many | Needs `messages:receive`. Pending, received and handed contributions included. Calls, mic, added and ended notices stay unchanged. Former participants may mark read. An unknown meeting or non-participant is refused as not found, a non-contribution cutoff as `MESSAGE_NOT_FOUND`. A repeat changes nothing and answers 0 |
| `ackUpTo` | Seen up to here: a person ship's crew acknowledges the other ship's deliveries to its ship up to and including one message, pending, received or handed, and answers how many | Needs `messages:receive` and a person ship's crew. One transaction, its deliveries locked in id order, one `DeliveryAcknowledged` each; a pending one is acknowledged with no attempt and no hand-over (0040). Questions, steps, alerts and notices, and their withdrawals, replacements, answers and outcomes, stay as they are. Again changes nothing. A message that is not the other ship's to the caller is refused as not found |
| `inbox` | Says how many deliveries the crew's next `receive` would hand it, and how many of them are forced and not handed over yet (pending, or received and not handed), answered at once | Claims nothing |
| `reportLog` | Reads the crew's own report and the last report of the ship's previous crew, details included | No scope beyond being the crew; the previous crew's report is read-only |
| `pong` | Answers a ping: acknowledges its delivery and marks the lease last seen | Only for a ping delivery the calling ship holds; answering again is OK and changes nothing |
| `deregister` | Ends the session cleanly, releases the lease and invalidates the secret | Ship and inbox stay; the next session needs a new starting prompt |
| Meeting calls | `openMeeting`, `openCall`, `closeCall`, `meeting`, the mic calls, `addToMeeting`, `leaveMeeting`, `rejoinMeeting`, `revokeFromMeeting`, `transferMeeting`, `nameModerator`, `endMeeting` | `openMeeting` needs `meetings:open`, `meeting` `messages:receive`, the rest `messages:send`; each change holds the meeting, so changes take turns (0061) |
| Schedule calls | `schedule`, `schedules`, `readSchedule`, `pauseSchedule`, `resumeSchedule`, `cancelSchedule` | Need `messages:send`; a ship reaches only its own schedules (0062) |

Every call after `register` carries the crew token, not the secret: in a header for REST and tRPC, as a tool argument for MCP. The crew token belongs to one session and one lease, and stops working when the lease ends. This is what lets many conversations share one MCP connection while each crews its own ship (decision 0015).

`ack` is part of `receive`'s lifecycle rather than a separate promise. It is listed on its own because the guarantee depends on it.

A ship whose scopes allow it also calls the fleet actions over REST and MCP, the procedures the console uses (decision 0004); the list is `FLEET_ACTIONS` in `packages/core/src/adapters/trpc/ship-contract.ts`.

## Deferred on purpose

Designed for, not built.

| Deferred | What already allows it |
| --- | --- |
| Stored orders: the fleet prepares a ship from a stored definition, the session fetches its order and sets sail | Ship type and the generated starting prompt |
| Per-message signing with HMAC-SHA256 | Versioned key format `aeolus_sk_v1_` |
| Short-lived JWTs for third parties, exchanged for the ship key | Opaque key stays the root credential |
| Usage and limit tracking for Claude and OpenAI subscriptions | Designed in [the usage design](design/usage/usage.md), not approved |

## Open decisions

- **Heartbeats.** Whether and how a crew proves it is alive, so a silent lease could end on its own. Waking a crew is decision 0040.

Technical decisions: docs/architecture.md and docs/decisions/README.md.

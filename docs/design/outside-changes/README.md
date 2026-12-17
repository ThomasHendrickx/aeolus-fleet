# Outside changes reach subscribed ships

## Purpose

When Google Calendar, Google Drive or Home Assistant changes, a subscribed ship receives a fleet message. Ships can act on changes without the cost and lag of polling the outside party. The design covers provider push and reads needed to retrieve or recover changes.

## Lessons to check against

- The fleet stores a message before answering a send successfully. Retry the same request under the same idempotency key. Core decides send reach. Recovery before a message exists depends on the provider's history. [Blueprint](../../blueprint.md)
- The approved outside party has its own proxy ship and core holds its owner. The gateway crews it through the public ship contract. An outside grant authorizes provider access. Fleet scopes and reach authorize fleet calls. The message carries a reference within the 256 KB limit. [Decisions 0006, 0034, 0056, 0067 and 0074](../../decisions/README.md)
- Interop I-3 and I-5 keep the outside-parties switch and approval at the fleet boundary. Apply the stored-before-OK rule to eligible sends caused by an HTTPS notification. [Interop design](https://github.com/ThomasHendrickx/aeolus-fleet/blob/design/interop/docs/design/interop/interop.md)
- Use the gateway's existing public HTTPS boundary, its own database and its custody of outside credentials. [Gateway documentation](https://github.com/ThomasHendrickx/aeolus-fleet-gateway#readme)

## Who receives a change?

A ship subscribes itself to a calendar, Drive folder or Home Assistant entity on an approved outside party. The authenticated request supplies the ship identity. The gateway binds the subscription to that fleet, ship, party, filter and outside authority. Several ships may subscribe independently. A ship can remove its subscription, and retirement ends it.

At setup and before sending, require the outside party to be enabled, the ship to be able to reach it, and current authorization for the ship to learn that the filtered resource changed. For a party using person sign-in, use the subscribing ship owner's current grant under 0067. For a shared credential, require the party's approved access and verify that it covers the ship and filtered resource. Refuse when that authority cannot be established. A resource id alone confers no authority.

Send directly from the party's proxy ship to each eligible recipient's ship id. Core enforces current send reach on each send. Provider input never chooses a fleet, sender, recipient or filter. Recheck authority before retry, and stop sending after unsubscribe, retirement, revocation or loss of reach. A change of owner requires a fresh subscription under the new authority. Already stored messages follow the fleet's delivery and retention rules.

## Which proxy ship and sign-in does the gateway use?

One approved outside party has one proxy ship for both MCP tools and changes from its provider API. Reuse an outside grant only if the provider authorizes both uses for the same party, audiences and scopes. If the event API requires its own grant, obtain explicit consent and bind that grant to the same approved party. Refuse unsupported access without borrowing another person's grant.

## Where do notifications land and how does recovery work?

| Provider | Notification | Filter and recovery |
| --- | --- | --- |
| Google Calendar | `events.watch` sends a signal to the gateway's HTTPS address. | Establish a baseline with `events.list`, then read changes including cancellations with the saved sync token. If the token is invalid, report the gap and rebuild the baseline. [Push](https://developers.google.com/workspace/calendar/api/guides/push) · [Sync](https://developers.google.com/workspace/calendar/api/guides/sync) |
| Google Drive | `changes.watch` signals changes to the feed the grant can read. | Read `changes.list` from the saved page token. Check current and previously authorized parent membership to match folder moves and removals. Withhold the reference if membership cannot be proved. [Push](https://developers.google.com/workspace/drive/api/guides/push) · [Changes](https://developers.google.com/workspace/drive/api/guides/manage-changes) |
| Home Assistant | The gateway opens and authenticates a WebSocket and subscribes to state changes. | Match the chosen entity. Reconnect and refresh authorized current state after a disconnect. The event subscription supplies no replay for transitions during the gap. |

Bind each Google channel id, opaque verification value and provider resource to its fleet, party and grant. Match incoming notifications to that binding. A setup signal can arrive before the watch reply, so stage the binding before registering and verify the resource before processing changes. Read changes under the bound grant. Renew channels before expiration and reconcile from the saved position across overlap, renewal and restart. Stop an unused provider watch where supported and reject late callbacks.

Recover provider history where possible. If history is unavailable, record the missed window and its cause for an authorized viewer, rebuild the baseline and resume. Recovery reads are driven by notification, renewal or interruption. Providers without push are outside this design.

## What does the ship receive?

Send the minimum resource reference and the change kind when known. Fetching details is a separate action under current fleet reach and the applicable outside grant. Provider payloads and credentials stay at the gateway or provider. For removals, send only a previously authorized reference whose disclosure remains authorized.

Keep pending sends and the provider position together before advancing the position. Use a stable key and request per change and recipient through retry, channel overlap and restart. Use the provider's change version or position where available. Overlapping filters for one ship produce one send for the same authorized change. Google feeds can summarize intervening updates, and missing Home Assistant transitions may be unrecoverable.

## When does the gateway answer a webhook?

A valid webhook that causes eligible sends receives success after core accepts those sends. A valid callback with no eligible changes can succeed after processing. On a transient failure or deadline, retain pending sends, return failure where possible, and retry under the same keys after rechecking authorization. A definite refusal ends the send and leaves a visible reason for an authorized viewer. Recovery from the saved position must work when Google does not retry the callback. Home Assistant's stream has no per-event response.

## Flow

```mermaid
flowchart TD
    A["Ship subscribes itself with a resource filter"] --> B{"Party enabled, authority and reach valid?"}
    B -->|No| C["Refuse subscription"]
    B -->|Yes| D["Bind subscription and start provider watch or stream"]
    D --> E{"Setup succeeds?"}
    E -->|No| F["Show setup failure and retry transient failures"]
    F --> D
    E -->|Yes| G["Establish baseline and await changes"]
    G --> H["Google HTTPS notification or Home Assistant stream event"]
    G --> R["Renewal, restart or disconnect"]
    H --> I{"Matches bound channel or authenticated connection?"}
    I -->|No| J["Reject without sending"]
    I -->|Yes| K["Read provider changes or accept stream event"]
    R --> S{"Provider history available from saved position?"}
    S -->|Yes| K
    S -->|No| T["Report missed window and cause, rebuild baseline"]
    T --> G
    K --> L{"Authorized active subscription matches?"}
    L -->|No| M["Suppress reference and finish valid callback if no sends remain"]
    M --> G
    L -->|Yes| N["Save stable send requests with provider position"]
    N --> O["Proxy ship sends to each recipient through core"]
    O --> P{"Core accepts send?"}
    P -->|Timeout or transient refusal| Q["Keep pending send and recheck authority before retry"]
    Q --> L
    P -->|Definite refusal| U["Show refusal and fail callback where applicable"]
    P -->|Yes| V["Core stores message and delivery"]
    V --> W["Complete webhook after all eligible sends accepted"]
    V --> X["Ship receives and acknowledges through its normal crew"]
    X --> Y["Ship may fetch details under current access"]
    G --> Z["Unsubscribe, retirement or authority ends"]
    Z --> AA["Stop sends and release unused provider watch"]
```

## Acceptance scenarios

- Two ships subscribe with different filters. Only the matching authorized ship receives the resource reference. The same change matching two filters for that ship creates one message. Fetching details requires current access.
- A callback names a different fleet, an unknown channel, a different resource or an arbitrary ship. The gateway discloses nothing about subscriptions or resources and creates no send.
- A grant ends, a ship changes owner, a subscription is removed, a ship retires or the network refuses reach before send. The affected subscription discloses no new resource reference.
- Core stores a send and its reply is lost. After restart the gateway retries the same request and key. The recipient has one fleet message.
- Two Google channels overlap at renewal. The gateway reconciles duplicates from the feed. On an invalid position or a stream disconnect without replay, it records the missed window and cause and resumes from a baseline.
- Core is unavailable during a valid Google callback. The callback receives no successful answer for an outstanding send. Once service resumes, saved work and reconciliation recover eligible changes where the provider allows it.

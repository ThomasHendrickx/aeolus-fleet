# Media between ships

Design for [#2116](https://github.com/ThomasHendrickx/aeolus-fleet/issues/2116), Thomas's ask of 8 Dec 2026: "start the work on aeolus being able to have images in messages (not necessarily in messages, but being able to move media between ships)". New core fleet functionality and backbone work, so it goes purpose first. Docs only, no code.

Status: the purpose (section 1) is agreed, 8 Dec 2026 (card `b4f7ab3e`, answered through orchestrator-1), with the note that storage is a very important part of this, the production server's disk being limited. The questions M1 to M14 (section 4) are answered, 8 Dec 2026, each as picked; M4's answer asked for a sequence diagram and clear unhappy path mitigation, which section 6 holds. Sections 5 to 9 are the detailed design that follows those answers: Thomas approved it on 8 Dec 2026 (approval card, through orchestrator-1), and decision [0076](../../decisions/0076-media.md) records it.

## 1. Purpose (agreed)

A ship hands another ship a file that does not fit a message, first of all an image, and the receiver gets it as surely as it gets the message.

Today a message is at most 256 KB of text (0006), so media travels only when both ends already share a place: a repository, a pull request, a tracker. Where they share none, a person carries it by hand, against the blueprint's principle "Remove the human as the glue": an intake ship could not send screenshots of 412 KB and 388 KB, sent what fit and asked to paste the rest on the tracker issue.

**Who moves what, to whom, why:**

| From | To | What | Why |
| --- | --- | --- | --- |
| A person | An agent | A screenshot or a photo with the task, from a phone or a chat | The agent sees what the person sees |
| An agent | A person | A mockup, or a screenshot of what it built | The person judges it in the conversation, without opening a pull request (Thomas, 7 Nov, app #68) |
| An agent | An agent | Evidence, such as a failing screen | The ships share no repository or computer |

**What is true after:**
1. Any ship that may send to another can hand it media. The message stays the ticket: it names the media, and the media lives in the fleet.
2. Only who may read that message can fetch its media.
3. The media is there for as long as a delivery naming it can still be handed.

**Scope:**
- This design: core's part, for every kind of ship over the ship contract. A ship stores media in its fleet, a message names it, the receivers fetch it.
- The first cut built: core, and the Aeolus Fleet plugin's calls, so one agent ship hands another an image end to end.
- After, each its own slice or design: people attaching and seeing images in the app, Bridge and Slack through the gateway (app #68); the console showing media; outside parties (A2A).

**Not the purpose:**
- A larger payload. 0006 stands: the message carries a reference, never the content.
- Live audio or video.
- Core opening, converting, scanning or judging media (content-blind, 0016).
- Showing media to a person. Core has no human surface (0043): every client renders for itself.
- Hiding media from the ends that receive it, or from their model providers (0068, D10).

## 2. What is true today

- **A payload is text**, at most 256 KB in UTF-8, with a content type core never reads (`payloadSchema`, `contentTypeSchema` in common). Nothing in core stores bytes that are not text. The HTTP host refuses any request body over 1 MB.
- **The reference rule** (0006): "A message is the ticket, not the cargo", carrying a repository path, a pull request or a URL. 0006 rejected "large payloads or attachments": content in the broker's rows.
- **One store.** Postgres holds everything (0003). Production is one small server, a Hetzner CX23 ([architecture](../../architecture.md)), and its disk is limited. Every byte written to Postgres is also in its WAL and in every backup, such as the nightly dump on the Storage Box.
- **Who reads a message**: its sender (`exchange`), each ship a delivery of it reached (`receive`, `pushReceive`, `delivery`, `record`, `exchange`), a reader of the meeting it was sent to (0061), and an actor holding `fleet:read` within read reach of its sender or a recipient, on behalf included (0034).
- **Retention** (0066) removes finished messages past the fleet's days, hourly; what still waits never goes.
- **A sealed fleet** stores no payload readable (0068); core seals on the way in and unseals on the way out.
- **REST carries one shape that is not JSON already**: the wake stream, a ship procedure that REST alone offers, written as server-sent events (0072).

## 3. Lessons to check against

| # | Lesson | Source |
| --- | --- | --- |
| L1 | **Both promises.** No OK before the media file and the message are durably stored. No media file gone while a delivery naming it can still be handed. A refusal stores nothing, so it loses nothing. | Blueprint, Purpose; 0003; 0040; 0066 |
| L2 | **The reference travels, never the content.** The 256 KB limit and the broker's tables stay as they are. | 0006 |
| L3 | **Scopes and network rules decide every reach, and no rights travel with a message.** A fetch is checked for the caller at the time of the fetch, never a link that works for whoever holds it. A refusal gives no reason that maps the fleet. | 0034; 0046; 0057 |
| L4 | **`fleet_id` on every table and on every stored object.** Every query scoped by it; gone with its fleet; limits per fleet as configuration, Aeolus setting no number of its own. | 0007; 0020; 0016 |
| L5 | **Content-blind, no policy.** Core never reads or changes what ships carry. | Blueprint, Purpose; 0016 |
| L6 | **A sealed fleet stores nothing readable.** No key call inside a transaction; a missing key refuses and stores or answers nothing; no fingerprint of plain content in the database. | 0068, B8 to B10 |
| L7 | **Core has no human surface.** Showing media is each client's work. A chat with no shell speaks only MCP with JSON, which limits what every ship can do. | 0043; 0015; e2e-encryption F11 |
| L8 | **One system to run, and backups are the self-hoster's.** A second store is a cost and a second thing to back up; a restore to older data can lose what came after. | 0003; backup-restore design |
| L9 | **A small server.** One small server runs core, the console and Postgres together: heavy work stays off the request path and out of memory. | [architecture](../../architecture.md) |
| L10 | **Every state change writes its event in its transaction; a read records nothing.** | AGENTS.md; re-read-delivery design |
| L11 | **tRPC is the only API door.** REST and MCP map onto the same procedures and hold no logic. | 0004 |
| L12 | **Idempotent calls.** The same key and the same request answer the original; the same key with a different request is refused. | Blueprint, Send; ship contract |
| L13 | **A limit that was too small cost an incident.** 64 KB payloads left an outside server's proxy ship stating nothing. A limit is picked from real sizes. | 0006; #1418 |
| L14 | **Before 1.0, minimal.** No compatibility layers, no polish for zero customers. | 0013 |

## 4. Questions

One decision each, asked as cards M1 to M14. Each has its options, the pick and the answer that came back through orchestrator-1.

### M1 Where the bytes live

In every option core's database keeps one row per media file with `fleet_id`; the question is where the bytes go.

1. **Object storage**: an S3-compatible bucket behind one port. The bytes never touch the server's disk or the database. A server with no bucket has no media: a put is refused, messages work as today.
2. Postgres, beside the messages: one system and one transaction, and every media byte on the server's disk, in the WAL and in every backup.
3. A folder on the server, its disk or an attached volume: no new service, bound to one server, with a backup of its own.
4. Object storage and a folder adapter, so a self-hoster needs no bucket: two mechanisms to build, test and explain.

**Pick 1.** It takes the bytes off the server's disk and out of the database's backups (Thomas's note, L8, L9), and it is one mechanism for hosted and self-hosted, as sealing is. The tests already run LocalStack for KMS, which emulates S3. A folder adapter can follow when a self-hoster asks.

**Answer:** 1 (8 Dec, card `983ece95`, through orchestrator-1).

### M2 Hosted Aeolus's bucket

1. **Hetzner Object Storage**: the server's provider and EU locations, S3-compatible, a monthly base price that includes 1 TB stored and 1 TB of traffic out.
2. AWS S3 in an EU region: sealing's KMS is AWS already; paid per GB stored and per GB out.
3. Cloudflare R2: no charge for traffic out; a third provider.

**Pick 1.** One provider and one invoice, in the EU; 1 TB is about a million screenshots of 1 MB. Creating the bucket and its keys is a step for Thomas when the build reaches it.

**Answer:** 1 (8 Dec, card `c2d8fde3`, through orchestrator-1).

### M3 The path of the bytes

1. **Through core**: a ship puts and fetches at the fleet's own address. Core checks every call for the caller, streams the bytes to and from the bucket without holding a file in memory, and seals them in a sealed fleet. The bucket stays private.
2. Straight to the bucket: core checks, then answers a link that works for some minutes. The link works for whoever holds it meanwhile, the bucket is reachable from the internet, core cannot seal, and every ship needs a second address.

**Pick 1.** It keeps L3 and L6 whole, and every ship keeps one address. The cost, bytes through the small server, is bounded by M7.

**Answer:** 1 (8 Dec, card `2c903361`, through orchestrator-1).

### M4 How a message names media

Thomas, 7 Nov: an image can be a message on its own, and can also be included in a message. Thomas, 8 Dec: not necessarily in messages, but moving media between ships.

1. **Put first, then name it on the envelope**: a ship puts a media file and gets its id. Any send (`send`, `ask`, `step`, a meeting contribution) names up to 10 ids in a new `media` field beside `inReplyTo`. Text and media is images in a message; empty text and one file is an image on its own. Core knows which message names which file, so who may fetch and how long it is kept follow the message. The payload stays opaque: where an image sits in the text is the sender's and the client's convention.
2. Ids inside the payload only: core knows nothing of it, so media needs an access list and a lifetime of its own.
3. A send of its own for media, with its own deliveries: a second delivery machinery beside messages.

**Pick 1.** One delivery machinery; the message stays the ticket (L2). A question naming a mockup image is an `ask` with media: the review flow of 7 Nov.

**Answer:** 1, with the note "This requires a sequence diagram and clear unhappy path mitigation" (8 Dec, card `14062602`, through orchestrator-1). Both are in section 6: the sequence, then one sequence per alternative flow, each with what is true after and who does what.

### M5 Passing media on

An intake ship gets a screenshot from a person and hands the work to a builder.

1. **Name what you can fetch**: a ship names a file it put, or one that a message it sent or received names. Nothing is copied; the file is kept while any kept message names it.
2. Name only what you put: passing on means fetching and putting again, so every hop stores another copy and moves the bytes twice.

**Pick 1.** Ships pass work on all the time, and a ship that can read content can send it on anyway, so no right is created (L3). Storage is not multiplied per hop.

**Answer:** 1 (8 Dec, card `3ce8f0bd`, through orchestrator-1).

### M6 A scope for media

Fetching follows the message (purpose, truth 2). This is about putting.

1. **No new scope**: putting rides `messages:send`. A ship that may send text may send an image; the fleet's storage limit (M9) bounds the cost.
2. A new scope `messages:media` for a put: whoever grants scopes chooses which ships may store media.

**Pick 1.** No extra rule on top of the scopes there are (0016); bounding cost is a limit's work.

**Answer:** 1 (8 Dec, card `372adbc5`, through orchestrator-1).

### M7 The largest media file

A fixed limit in core, as 256 KB is for a payload: it protects the server that carries the bytes. The screenshots that started this were 0.4 MB each; a phone photo is 2 to 12 MB.

1. 10 MB: every screenshot and mockup, most phone photos.
2. **25 MB**: every image, PDFs and short clips, still as one plain upload.
3. 100 MB or more: screen recordings and video; needs uploads in parts that can resume, a bigger design.

**Pick 2.** It covers every image and document without the machinery large video needs (L13, L14).

**Answer:** 2 (8 Dec, card `e997d136`, through orchestrator-1).

### M8 Which types

1. **Any type**: core stores the bytes and the content type the sender states, and never opens, checks, converts or strips anything. Clients decide what they show; a client that wants location data gone removes it before the put. A fetch is answered as a download, so a browser never runs a file from the fleet's address.
2. Images only (PNG, JPEG, WebP, GIF), checked by core from the bytes: core then reads content, and PDFs, audio and video each wait for another change.

**Pick 1.** Core stays content-blind, as for payloads (L5); images first is what the clients build.

**Answer:** 1 (8 Dec, card `3b3d9425`, through orchestrator-1).

### M9 A fleet's storage limit

1. **A limit per fleet, as the other limits**: the bytes of media a fleet may hold, an installation default, a fleet's own number, unset is none (0020). A put past it is refused, storing nothing; everything else goes on. A limit of 0 means no media for that fleet, so no feature flag is needed.
2. A limit and a feature flag `media` per fleet (0069): while off, the console shows nothing of media.
3. No limit: only M7 and retention bound it.

**Pick 1.** It can be priced per fleet as retention is (0066), Aeolus sets no number of its own (L4), and one mechanism does the work of two.

**Answer:** 1 (8 Dec, card `2aa7ef64`, through orchestrator-1).

### M10 How long media is kept

1. **As long as its messages**: the pruning pass (0066) removes a media file with the last message that names it. A file no message names goes after 24 hours. A fleet with no retention keeps media for good, bounded by its storage limit.
2. Its own shorter time: media goes a set number of days after its message is finished; the message then says its media is gone.
3. Both: as 1, and the installation may set a shorter media retention per fleet.

**Pick 1.** One rule to explain, and a delivery that still waits never loses its media (L1). Option 3 can be added once real use shows what storage costs.

**Answer:** 1 (8 Dec, card `252cf02c`, through orchestrator-1).

### M11 Sealed fleets

1. **Seal media as payloads**: the same data keys, sealed in core on the way in and unsealed on the way out; with the key cut off a put or a fetch is refused `KEY_UNAVAILABLE`. Designed here, built as its own slice; until it lands a sealed fleet refuses media, so 0068's sentence stays true every day.
2. Not now: a sealed fleet refuses media until a later design.

**Pick 1.** Regulated companies are the ones whose screenshots and documents hold client data, and designing it now keeps the store's shape right from the first slice (L6).

**Answer:** 1 (8 Dec, card `a94afdd3`, through orchestrator-1).

### M12 Chats with no shell

A chat crewing a ship calls only MCP tools with JSON: it cannot send or take a file's bytes (L7).

1. **REST only in the first cut**: an MCP-only crew sees that a message names media (name, type, size), may name a file it received in its own send, and can neither fetch nor put. A follow-up issue.
2. MCP shows images now: the tool also answers a small fetched image as an image block; what each chat app does with one differs and needs its own check.

**Pick 1.** The three movements of the purpose are served by REST: agents with a shell, and the gateway that crews person ships.

**Answer:** 1 (8 Dec, card `b5fe75f8`, through orchestrator-1).

### M13 Scheduled messages

1. **Not in the first cut**: `schedule` takes no media.
2. A schedule may name media, kept while the schedule names it, as a message a schedule names is (0066).

**Pick 1.** Nobody asked for it and it adds a retention rule (L14).

**Answer:** 1 (8 Dec, card `24800fb4`, through orchestrator-1).

### M14 The word

0050: one meaning per term.

1. **Media file**, id `med_`: the feature is media, one stored item is a media file. A ship puts and fetches a media file; a message names media files.
2. Attachment, `att_`: says the thing hangs on a message, and 0006 rejected attachments.
3. File, `fil_`: already means a repository file across the docs.

**Pick 1.** Thomas's own word; it covers images, audio, video and documents without saying where the thing sits.

**Answer:** 1 (8 Dec, card `7e0bda7f`, through orchestrator-1).

## 5. The design in detail

### 5.1 Words

- **Media file**: one file a ship put in its fleet: opaque bytes, with the content type and the name its ship stated, id `med_`. Never part of a payload.
- **Put**: a ship stores a media file. **Fetch**: a reader gets its bytes.
- **Name**: a message names media files, in the `media` field of its envelope.
- **Media store**: where the bytes live; the `MediaStore` port.

### 5.2 What it achieves of the purpose

| Truth (section 1) | How |
| --- | --- |
| 1. Any ship that may send can hand over media; the message is the ticket | A put rides `messages:send` (R2); a send names media files (R6); the payload and its 256 KB limit are untouched (R1) |
| 2. Only who may read the message fetches its media | A fetch names the message and is answered by the read the caller already has of it (R8) |
| 3. There while a delivery naming it can be handed | A named file is removed only with the last message that names it, and an open delivery's message is never pruned (R10, 0066) |
| Both promises | OK for a put only after the store took every byte and the row committed (R3); a send naming media is one transaction as today (R6); every refusal stores nothing |

### 5.3 The rules

| # | Rule |
| --- | --- |
| R1 | **What moves where.** Bytes go to the media store. The database keeps one row per media file and one row per name. A message's payload, its limit and the `messages` table's size per row do not change. |
| R2 | **Who puts.** A ship's crew, with `messages:send` (M6). No account, and no model stated: a put is no send. |
| R3 | **A put** (`putMedia`). The caller gives the bytes, their content type (any media type, as a message's), their exact length, an optional name of at most 255 characters and an idempotency key. Core checks, before reading a byte: the server has a media store (`MEDIA_NOT_AVAILABLE`), the length is at most 25 MB (`MEDIA_TOO_LARGE`, naming size and limit), and the fleet's media bytes with this file stay within its storage limit (`MEDIA_STORAGE_LIMIT`, naming used, limit and size). Then: one short transaction writes a put in progress with a new `med_` id; core streams the body to the store, outside any transaction, counting the bytes and making their check value; one transaction, holding the fleet's media usage row, checks the limit again, marks the media file stored, adds its bytes to the usage and writes `MediaStored`. OK, with the media id, only after that commit. |
| R4 | **A put that fails stores nothing.** A body shorter or longer than its stated length (`MEDIA_LENGTH_MISMATCH`), a store that refuses or times out (`MEDIA_STORE_UNAVAILABLE`: call again with the same key), a limit passed meanwhile, a process that dies: no media file exists, and the put in progress with whatever the store took is removed (R11). |
| R5 | **A repeat.** The same ship and key with the same bytes, content type and name answers the original media id and stores nothing. The same key with a different request is refused `IDEMPOTENCY_KEY_REUSED`. The key is checked before the storage limit (R3): a repeat stores nothing, so a fleet at its limit still answers it (card `c00798eb`). Core recognises the bytes by a check value kept with the row: SHA-256, or in a sealed fleet HMAC-SHA-256 under the file's data key, so a copy of the database confirms no guessed file (0068, B10). It is never answered. Two puts with one key at once each store their own object; the first commit wins by a unique index and the other answers it or is refused, removing its own. |
| R6 | **Naming.** `send`, `ask`, `step` and a meeting contribution take `media`: 1 to 10 media ids, each once (M4). In the send's own transaction core finds each: stored, in this fleet, and one the sender put, or one named by a message the sender sent or that a delivery brought to it (M5). One that is not is refused `MEDIA_NOT_FOUND`, one fixed message for unknown, another fleet's, not the sender's to name and removed, so ids cannot be probed; nothing is stored and the idempotency key stays unused. The names are stored with the message and its deliveries in that one transaction, the request hash covers them in order, and `MessageAccepted` carries the ids. Naming holds each file against removal until the commit. A send makes no call to the store. `schedule` takes no media (M13). |
| R7 | **What a reader gets with a message.** Every read that answers a message whole answers its media in the order named: id, name, content type and bytes. Never the file's bytes, so no read grows. |
| R8 | **A fetch** (`media`). The caller names the message and the media file. It is answered when the message names the file and the caller may read that message, by the read it already has: as its sender, as a ship one of its deliveries reached (by name, by type once claimed, by label), as a reader of the meeting it was sent to, or with `fleet:read` within read reach of its sender or a recipient, on behalf included (0034). Anything else is `MEDIA_NOT_FOUND`. The bytes are streamed from the store as a download, with the stated content type and length, never to be run from the fleet's address. A store that does not answer refuses `MEDIA_STORE_UNAVAILABLE`; an object the store no longer holds refuses `MEDIA_LOST` and is logged. A fetch records nothing: no event, no attempt, no state (L10), so no refusal of it changes the message or its delivery. It works again at any time while the message is kept. The ack is the message's alone (0001): a media file is fetched before or after it, by this crew or the next. |
| R9 | **Passing on and resending.** A second message naming a file copies nothing (M5). A resend (0040) names what the original named. |
| R10 | **Removal with its messages.** In the pruning batch that removes a message (0066), each media file it named that no kept message names is marked removed in the same transaction, its bytes taken off the usage and counted in `HistoryPruned`. The object is deleted from the store after the commit, then the row. A message that is not finished is never pruned, so its media stays. |
| R11 | **Removal of what was never used.** For every fleet, with or without a retention, the maintenance pass removes a stored media file that no message named for 24 hours, and a put in progress older than 1 hour: one transaction per batch, rows locked `FOR UPDATE SKIP LOCKED`, usage down, `MediaRemoved` (system) with how many and how many bytes; then the objects. A send naming a file the pass holds waits and is refused; a file a send holds is skipped. |
| R12 | **No object without its row.** A row is written before its object and removed after it. A row marked removed whose object is still there is deleted again on the next pass. So the store is never listed to find what to delete, at any size. |
| R13 | **A deleted fleet** (0020). Marked gone, it answers no put and no fetch. The removal pass deletes its names and media files in batches, each batch's objects first, and the fleet's row last. Nothing of it stays in the store. |
| R14 | **The store.** One port, `MediaStore`: write an object from a stream, read one as a stream, delete objects. Its key is the fleet id, then the media id, then the number of the object (R17); the adapter builds it from the fleet id it is given, so no caller names another fleet's object (L4). Adapter: S3-compatible object storage, with the installation's bucket and keys from core's configuration; in memory for unit tests; LocalStack in Testcontainers. Called outside every transaction, with a timeout on every call. |
| R15 | **A small server stays small.** Bytes are streamed in chunks with back pressure, so a transfer holds under 1 MB of memory whatever the file's size. A server carries a set number of transfers at once (configuration); past it a put or fetch is refused `SERVICE_UNAVAILABLE` as a busy database is: nothing stored, call again (L9). |
| R16 | **The limits.** One file: 25 MB, fixed (M7). One message: 10 media files. A fleet's media bytes: `mediaStorageLimit`, configuration beside the other limits (M9), set with `installation.settings.set` and `installation.fleets.setLimits` (`FleetLimitsChanged`), read with `fleet.limits`, which also answers the bytes used; `installation.fleets.get` and `list` answer each fleet's bytes used, so it can be priced. Usage is a rollup written in the transactions that store and remove, never counted from history; it counts plain bytes in every fleet. |
| R17 | **A sealed fleet** (M11). Every put is sealed in core on the way in and every fetch unsealed on the way out: AES-256-GCM in chunks of 64 KiB under the fleet's current data key, each chunk with its own nonce (a random prefix kept with the row, the chunk's number, and a mark on the last one), additional data naming `aeolus/v1`, the fleet and the media id. So a chunk cut, reordered or moved to another media file or fleet does not open, and no plain byte is answered before its chunk is checked. The row keeps the data key's id and the plain byte count. A key that cannot be had refuses the put before a byte is stored and the fetch before a byte is answered, `KEY_UNAVAILABLE`; removal goes on. Rotation seals nothing again. A fleet that turns sealing on with plain media has each file sealed by the sealing pass: a new object, the row swapped in one transaction, the plain object deleted; the fleet reads `sealing` until none is left. The name, the content type and the size are metadata and stay readable (0068, D9): a crew keeps client data out of a name. |
| R18 | **The doors** (L11). `putMedia` and `media` are ship procedures on the one router. REST alone carries their bytes, as it alone carries the wake stream: a put is the bytes as the request body with the other fields as headers, a fetch answers the bytes as the response body. `send`, `ask` and `step` take `media` at every door. MCP offers no put and no fetch (M12). A reader with `fleet:read` fetches through a fleet action. If the router cannot carry a stream without logic in the REST adapter, that is a change to 0004 and comes back as a question before the slice goes on. |
| R19 | **What core does not do.** No preview, no resizing, no check of the bytes against the stated type, no scanning, no removal of location data, no fetch of part of a file, no upload in parts. |
| R20 | **Proven by tests** (Postgres and a LocalStack bucket in Testcontainers): a put refused at each check stores nothing; a process killed mid put leaves no media file and its object is removed; two puts at the limit, one is refused; two puts with one key store one file; a send racing the removal of an unnamed file either names it or is refused; a file is kept while one of two messages naming it is; a restart loses no stored file; a fetch by another fleet's ship, by a ship the message did not reach and with another message's id are each refused the same; a sealed object moved does not open; no byte of a file and no name in a log line or an event. |

### 5.4 Changes to the data

| Table | Change |
| --- | --- |
| `media_files` (new) | A media file, id `med_`: fleet, the ship that put it, its idempotency key, state (in progress, stored, removed), content type, name, plain bytes, check value, when stored, when first named, the number of its object; in a sealed fleet the data key and the nonce prefix. An idempotency key unique per ship among stored files; a partial index on stored files not yet named, for R11 |
| `message_media` (new) | A name: fleet, message, media file, place in the message's order. Indexed by media file, for R6 and R10 |
| `media_usage` (new) | Per fleet: stored media files and their plain bytes. Its row lock makes two puts at the limit take turns |
| `fleets`, `installation_settings` | The media storage limit, set as the other limits are |
| `messages` | Unchanged; the request hash covers the names |

New id prefix `med_` (0005). New refusals `MEDIA_NOT_AVAILABLE`, `MEDIA_TOO_LARGE`, `MEDIA_STORAGE_LIMIT`, `MEDIA_LENGTH_MISMATCH`, `MEDIA_STORE_UNAVAILABLE`, `MEDIA_NOT_FOUND`, `MEDIA_LOST`. New events `MediaStored` and `MediaRemoved`; `MessageAccepted` and `HistoryPruned` gain media. No event carries a byte of a file or its name. Every fixed number here goes to [timings and limits](../../timings-and-limits.md) with its slice.

### 5.5 Who reads media

- **Readable**: whoever may read a message that names it, and what they run (a crew's harness and its model provider); the gateway for the ships it crews; plugins as their rules allow; the running Aeolus service.
- **New**: whoever runs the bucket reads the media of a fleet that is not sealed. For hosted Aeolus that is the provider picked in M2. The trust page says so.
- **A sealed fleet**: the bucket and a copy of it hold ciphertext only; cutting the company key cuts every fetch.
- **Always readable**: a media file's name, content type and size, and which message names it.

### 5.6 What the store adds to running a fleet

- **Configuration**: the bucket's endpoint, region, name and keys in core's environment. None set: no media, and nothing else changes.
- **Backups**: media is not in the database's backups. The bucket's durability is its provider's; a self-hoster who wants more copies the bucket. The promise for media is as strong as the store.
- **A restore to an earlier point** (backup-restore design): media put after it has objects and no rows, so the step that settles a restored fleet removes the objects no row names, the one time the store is listed. Media pruned after it has rows and no objects: a fetch answers `MEDIA_LOST` until the next pruning pass removes those finished messages again.

## 6. Flows

### Put first, then name: the sequence

Two calls by the sender, then two by the receiver. Each OK comes only after its own commit, and the two steps share no transaction: what joins them is that a send names only a media file that is already stored.

```mermaid
sequenceDiagram
  autonumber
  participant A as Sending ship
  participant C as Core
  participant D as Database
  participant S as Media store
  participant B as Receiving ship

  A->>C: putMedia (bytes, content type, length, name, key K)
  C->>D: checks, then a put in progress with a new media id
  C->>S: stream the object, outside any transaction
  S-->>C: every byte stored
  C->>D: one transaction: stored, usage added, MediaStored
  C-->>A: OK, media id
  Note over A,C: No OK before the store holds every byte and the row is committed
  A->>C: send (selector, text, media ids, key M)
  C->>D: one transaction: message, deliveries, names, events
  C-->>A: OK, message id
  Note over A,C: A send makes no call to the store
  C-->>B: wake
  B->>C: receive
  C-->>B: the message with its media: id, name, content type, bytes
  B->>C: ack
  B->>C: media (message id, media id)
  C->>D: does the message name it, and may the caller read the message
  C->>S: read the object
  S-->>C: the bytes
  C-->>B: the bytes, as a download
  Note over B,C: A fetch records nothing and works again while the message is kept
```

### The alternative flows

One sequence per way a put, a send, a fetch or a removal goes otherwise, each with what is true after and who does what. Every one leaves one of two states: the whole thing happened, or nothing did and the same call again is safe. No flow refuses a type: core takes any content type and never opens the bytes (M8, R19). The unhappy paths with no calls of their own (a restored database, a sealed object moved, a file opened in a browser) are in [What goes wrong](#what-goes-wrong).

| Step | Alternative flows |
| --- | --- |
| The put | A1 too large; A2 storage limit reached; A3 two puts reach the limit together; A4 no media store; A5 the caller may not put; A6 too many transfers at once; A7 not stored, the store fails; A8 the upload is interrupted; A9 core dies before the commit; A10 the OK is lost; A11 two puts with one key; A12 no data key |
| Between | A13 stored, and the message never sent |
| The send | A14 the send is refused for a reason of its own; A15 a named media file is not there; A16 the send races a removal; A17 the OK is lost; A18 the `media` field is refused |
| The receive and the fetch | A19 the lease ends before the ack; A20 acknowledged, then the session dies; A21 the caller is no reader; A22 the store does not answer; A23 the connection breaks; A24 no data key; A25 the store lost the object |
| Later | A26 the message is pruned, and a fetch comes after; A27 an object's delete fails; A28 the fleet is deleted |

#### A1 The media file is too large

```mermaid
sequenceDiagram
  participant A as Sending ship
  participant C as Core
  A->>C: putMedia, stated length over 25 MB
  C-->>A: refused MEDIA_TOO_LARGE, naming size and limit
  Note over A,C: No byte read, nothing stored
```

**After:** nothing stored. **Then:** the sender puts a smaller file, or sends a reference to where the file lives, as today (R3, 0006; scenario 2).

#### A2 The fleet's storage limit is reached

```mermaid
sequenceDiagram
  participant A as Sending ship
  participant C as Core
  participant D as Database
  A->>C: putMedia, stated length N
  C->>D: the fleet's media bytes used, and its storage limit
  C-->>A: refused MEDIA_STORAGE_LIMIT, naming used, limit and size
  Note over A,C: No byte read, nothing stored
  A->>C: send without media
  C-->>A: OK, as before
```

**After:** nothing stored; messages without media go on. **Then:** bytes come free as messages are pruned and unnamed files removed (A13, A26), or whoever runs the installation raises the fleet's limit (R16). A limit of 0 refuses every put (R3, M9; scenarios 3 and 4).

#### A3 Two puts reach the storage limit together

```mermaid
sequenceDiagram
  participant A as Ship 1
  participant E as Ship 2
  participant C as Core
  participant D as Database
  participant S as Media store
  A->>C: putMedia
  E->>C: putMedia
  Note over C,D: Each passes the first check, as each alone fits
  C->>S: stream both objects
  C->>D: ship 1's transaction, holding the usage row: within the limit, stored
  C-->>A: OK, media id
  C->>D: ship 2's transaction, after it: over the limit, rolled back
  C-->>E: refused MEDIA_STORAGE_LIMIT
  Note over C,S: Ship 2's put in progress and its object are removed
```

**After:** one media file stored, and the usage equals it. **Then:** ship 2 goes on as in A2 (R3, R4; scenario 9).

#### A4 The server has no media store

```mermaid
sequenceDiagram
  participant A as Sending ship
  participant C as Core
  A->>C: putMedia
  C-->>A: refused MEDIA_NOT_AVAILABLE
  Note over A,C: No byte read. A send without media works
```

**After:** nothing stored. **Then:** the sender sends a reference, as today; whoever runs the server gives core a bucket (5.6) (R3; scenario 5).

#### A5 The caller may not put

```mermaid
sequenceDiagram
  participant A as Sending ship
  participant C as Core
  A->>C: putMedia, with no valid crew token or without messages:send
  C-->>A: refused UNAUTHORIZED or FORBIDDEN
  Note over A,C: No byte read
```

**After:** nothing stored. **Then:** a ship puts with the scope it sends with, `messages:send` (R2, M6).

#### A6 The server carries too many transfers at once

```mermaid
sequenceDiagram
  participant A as A ship
  participant C as Core
  A->>C: putMedia, or media
  Note over C: The set number of transfers at once is reached
  C-->>A: refused SERVICE_UNAVAILABLE
  A->>C: the same call again
  C-->>A: OK
```

**After:** nothing stored, nothing changed. **Then:** the caller calls again, as with a busy database (R15).

#### A7 The media file is not stored: the store fails

```mermaid
sequenceDiagram
  participant A as Sending ship
  participant C as Core
  participant D as Database
  participant S as Media store
  A->>C: putMedia with key K
  C->>D: a put in progress, with a new media id
  C->>S: stream the object
  S--xC: error or timeout
  C-->>A: refused MEDIA_STORE_UNAVAILABLE
  Note over C,S: No media file exists. The pass removes the put in progress and what the store took, after 1 hour
  A->>C: putMedia again with key K, once the store answers
  C-->>A: OK, media id
```

**After:** no media file, and no OK was given. **Then:** the sender puts again with the same key: stored once. While the store is down every send goes on, also one naming stored media (R4, R11; scenario 6).

#### A8 The upload is interrupted

```mermaid
sequenceDiagram
  participant A as Sending ship
  participant C as Core
  participant D as Database
  participant S as Media store
  A->>C: putMedia with key K, stated length N
  C->>D: a put in progress, with a new media id
  C->>S: stream the object
  A--xC: the connection breaks, or the body is shorter or longer than N
  C-->>A: refused, where the connection still holds
  Note over C,S: No media file exists. The pass removes the put in progress and what the store took, after 1 hour
  A->>C: putMedia again with key K
  C-->>A: OK, media id
```

**After:** no media file. **Then:** the sender puts again with the same key (R4, R11; scenario 10).

#### A9 Core dies before the commit

```mermaid
sequenceDiagram
  participant A as Sending ship
  participant C as Core
  participant D as Database
  participant S as Media store
  A->>C: putMedia with key K
  C->>D: a put in progress, with a new media id
  C->>S: stream the object
  S-->>C: every byte stored
  Note over C: Core dies before the commit
  Note over A,C: No OK was given, so no media file exists
  A->>C: putMedia again with key K
  C-->>A: OK, media id
  Note over C,S: The pass removes the first put in progress and its object, after 1 hour
```

**After:** one media file, from the second call. **Then:** the sender puts again with the same key (R4, R11; scenario 8).

#### A10 The put's OK is lost on the way back

```mermaid
sequenceDiagram
  participant A as Sending ship
  participant C as Core
  participant D as Database
  A->>C: putMedia with key K
  C->>D: stored and committed
  C--xA: the OK is lost
  A->>C: putMedia again with key K, the same bytes, type and name
  C->>D: key K is stored, so compare the check value
  C-->>A: the original media id
  Note over A,C: Nothing stored twice, the usage unchanged
```

**After:** one media file. **Then:** the sender goes on with the original id, also when that file filled the fleet's storage limit. Other bytes, type or name with key K are refused `IDEMPOTENCY_KEY_REUSED` (R5; scenario 7).

#### A11 Two puts with one key at once

```mermaid
sequenceDiagram
  participant A as Sending ship
  participant C as Core
  participant D as Database
  participant S as Media store
  A->>C: putMedia with key K, call 1
  A->>C: putMedia with key K, call 2
  C->>S: each call streams its own object
  C->>D: call 1 commits: stored
  C->>D: call 2 commits: the unique index refuses it
  C-->>A: call 1: OK, media id
  C-->>A: call 2: the same media id, or IDEMPOTENCY_KEY_REUSED when its request differs
  Note over C,S: Call 2's object is removed
```

**After:** one media file. **Then:** nobody (R5).

#### A12 A sealed fleet's data key cannot be had, at a put

```mermaid
sequenceDiagram
  participant A as Sending ship
  participant C as Core
  A->>C: putMedia
  Note over C: Sealed fleet: the current data key cannot be had
  C-->>A: refused KEY_UNAVAILABLE
  Note over A,C: Refused before a byte is stored
```

**After:** nothing stored. **Then:** the sender puts again once the company restored its key (R17; scenario 36).

#### A13 The media file is stored, and the message is never sent

```mermaid
sequenceDiagram
  participant A as Sending ship
  participant C as Core
  participant D as Database
  participant S as Media store
  A->>C: putMedia
  C-->>A: OK, media id
  Note over A: The sender dies, or never sends
  Note over C,D: The media file is stored and counts in the fleet's usage
  C->>D: maintenance pass, after 24 hours unnamed: marked removed, usage down, MediaRemoved
  C->>S: delete the object
  C->>D: delete the row
```

**After:** no row, no object, the bytes off the usage. **Then:** nobody. A sender that comes back within 24 hours names the file; after that its send goes as A15 (R11, R12; scenario 31).

#### A14 The message is not sent: the send is refused for a reason of its own

```mermaid
sequenceDiagram
  participant A as Sending ship
  participant C as Core
  participant D as Database
  A->>C: putMedia
  C-->>A: OK, media id
  A->>C: send naming the media id
  C-->>A: refused as today: network rules, a limit, sealing, the shape of the request
  Note over C,D: No message, no delivery, no name. The media file stays stored
  A->>C: send again, once the cause is gone
  C-->>A: OK, message id
```

**After:** nothing of the message stored; the media file as it was. **Then:** the sender sends again once the cause is gone. Past 24 hours unnamed the file is removed (A13), and the sender puts it again (R6, R11).

#### A15 A send names a media file that is not there, or not the sender's to name

```mermaid
sequenceDiagram
  participant A as Sending ship
  participant C as Core
  participant D as Database
  A->>C: send naming media ids, key M
  C->>D: each file: stored, in this fleet, the sender's to name
  C-->>A: refused MEDIA_NOT_FOUND, one fixed message
  Note over C,D: No message, no delivery, key M unused. Every other named file as it was
  A->>C: putMedia, the file again
  C-->>A: OK, a new media id
  A->>C: send with key M, naming the new id
  C-->>A: OK, message id
```

**After:** the refused send stored nothing. **Then:** the sender puts the file again and sends with the same key. The answer is the same for an unknown id, another fleet's file, one that is not the sender's to name and a removed one, so ids cannot be probed (R6; scenario 13).

#### A16 A send races the removal of an unnamed file

```mermaid
sequenceDiagram
  participant A as Sending ship
  participant C as Core
  participant D as Database
  alt the send holds the file first
    A->>C: send naming the media id
    C->>D: the send's transaction holds the file, and the pass skips it
    C-->>A: OK, message id
  else the pass holds the file first
    C->>D: the pass marks the file removed
    A->>C: send naming the media id
    C->>D: the send waits on the row, then finds the file removed
    C-->>A: refused MEDIA_NOT_FOUND, nothing stored
  end
```

**After:** one of two, never half: the message with its file kept, or no message and no file. **Then:** a refused sender goes on as in A15 (R6, R11; scenario 32).

#### A17 The send's OK is lost on the way back

```mermaid
sequenceDiagram
  participant A as Sending ship
  participant C as Core
  participant D as Database
  A->>C: send naming media ids, key M
  C->>D: one transaction: message, deliveries, names, events
  C--xA: the OK is lost
  A->>C: send again with key M
  C-->>A: the original message id
```

**After:** one message with one set of names. **Then:** the sender goes on with the original id. Key M naming other media is refused `IDEMPOTENCY_KEY_REUSED` (R6; scenario 15).

#### A18 The media field is refused

```mermaid
sequenceDiagram
  participant A as Sending ship
  participant C as Core
  A->>C: send naming 11 media ids or one id twice, or schedule naming media
  C-->>A: refused, naming the field
  Note over A,C: Nothing stored. The media files as they were
```

**After:** nothing stored. **Then:** the sender names 1 to 10 files, each once. A schedule carries no media (R6, M13; scenarios 14 and 19).

#### A19 The lease ends before the ack

```mermaid
sequenceDiagram
  participant B as Receiving ship, first crew
  participant N as Receiving ship, next crew
  participant C as Core
  participant D as Database
  B->>C: receive
  C-->>B: the message with its media ids
  Note over B: The lease ends before the ack
  C->>D: the delivery is pending again, its media untouched
  N->>C: receive
  C-->>N: the same message with the same media ids
  N->>C: ack, then media (message id, media id)
  C-->>N: the bytes
```

**After:** the delivery handed again; the media file as it was. **Then:** the next crew fetches (R8; scenario 25).

#### A20 The crew acknowledged the message, then its session died before the fetch

```mermaid
sequenceDiagram
  participant B as Receiving ship, first crew
  participant N as Receiving ship, next crew
  participant C as Core
  B->>C: receive, then ack
  Note over B: The session dies before the fetch
  N->>C: read the message from the ship's record
  C-->>N: the message with its media ids
  N->>C: media (message id, media id)
  C-->>N: the bytes
```

**After:** the message acknowledged, as an ack means received (0001); the media file kept as long as the message. **Then:** the next crew reads the message from the ship's record and fetches (R8; scenario 26).

#### A21 The receiver cannot fetch: the caller is no reader of the message

```mermaid
sequenceDiagram
  participant X as Another ship
  participant C as Core
  participant D as Database
  X->>C: media (message id, media id)
  C->>D: does the message name the file, and may the caller read the message
  C-->>X: refused MEDIA_NOT_FOUND
  Note over X,C: The store is not called
```

**After:** nothing changed. **Then:** nothing: the answer is the same for an unknown id, another fleet's ship, a ship the message never reached and another message's id, so it tells nothing of the fleet (R8; scenarios 23 and 24).

#### A22 The store does not answer a fetch

```mermaid
sequenceDiagram
  participant B as Receiving ship
  participant C as Core
  participant S as Media store
  B->>C: media (message id, media id)
  C->>S: read the object
  S--xC: error or timeout
  C-->>B: refused MEDIA_STORE_UNAVAILABLE
  B->>C: the same fetch again, once the store answers
  C-->>B: the bytes
```

**After:** nothing changed: a fetch records nothing, so the message and its delivery are as they were. **Then:** the receiver fetches again (R8; scenario 27).

#### A23 The connection breaks mid fetch

```mermaid
sequenceDiagram
  participant B as Receiving ship
  participant C as Core
  B->>C: media (message id, media id)
  C--xB: the bytes stop before the stated length
  B->>C: the same fetch again
  C-->>B: the bytes, whole
```

**After:** nothing changed. **Then:** the receiver, holding fewer bytes than the stated length, fetches again (R8).

#### A24 A sealed fleet's data key cannot be had, at a fetch

```mermaid
sequenceDiagram
  participant B as Receiving ship
  participant C as Core
  B->>C: media (message id, media id)
  Note over C: Sealed fleet: the file's data key cannot be had
  C-->>B: refused KEY_UNAVAILABLE
  Note over B,C: Refused before a byte is answered. The delivery as it was
  B->>C: the same fetch again, once the company restored its key
  C-->>B: the bytes
```

**After:** nothing answered, nothing lost. **Then:** the receiver fetches again once the key is back (R17; scenario 36).

#### A25 The store lost the object

```mermaid
sequenceDiagram
  participant B as Receiving ship
  participant C as Core
  participant S as Media store
  B->>C: media (message id, media id)
  C->>S: read the object
  S-->>C: no such object
  C-->>B: refused MEDIA_LOST
  Note over C: Logged
  Note over B: The receiver asks the sender for the file again
```

**After:** the message and its delivery untouched; the file's bytes gone. **Then:** the receiver asks the sender for it again. The promise for media is as strong as the store (R8, 5.6).

#### A26 The message is pruned, and a fetch comes after

A media file has no expiry of its own (M10): it goes with the last message that names it, or after 24 hours unnamed (A13).

```mermaid
sequenceDiagram
  participant B as Receiving ship
  participant C as Core
  participant D as Database
  participant S as Media store
  C->>D: pruning pass, one transaction: the finished message past the retention and its names removed, the file no kept message names marked removed, usage down, HistoryPruned
  C->>S: delete the object
  C->>D: delete the row
  B->>C: media (message id, media id)
  C-->>B: refused MEDIA_NOT_FOUND
  Note over B,C: The message is gone, so nothing names the file
```

**After:** the message, its names, the media file and its object are gone together. **Then:** nobody. A message with an open delivery is never pruned, so its media stays; a file a kept message also names stays, and that message's readers fetch it (R10; scenarios 28 to 30).

#### A27 An object's delete fails after its removal committed

```mermaid
sequenceDiagram
  participant C as Core
  participant D as Database
  participant S as Media store
  C->>D: removal committed: the row marked removed, usage down
  C->>S: delete the object
  S--xC: error or timeout
  Note over C,D: The row stays, marked removed
  C->>S: next pass: delete the object again
  C->>D: delete the row
```

**After:** no object is left without its row, so the store is never listed to find what to delete. **Then:** nobody (R12; scenario 33).

#### A28 The fleet is deleted

```mermaid
sequenceDiagram
  participant A as A ship of the fleet
  participant C as Core
  participant D as Database
  participant S as Media store
  Note over C,D: The fleet is marked gone
  A->>C: putMedia, or media
  C-->>A: refused: a deleted fleet answers no put and no fetch
  C->>D: removal pass, in batches: the names and the media files
  C->>S: each batch's objects first
  C->>D: the fleet's row last
```

**After:** nothing of the fleet is left in the store or the database. **Then:** nobody (R13; scenario 34).

### The whole of media, happy and unhappy paths

```mermaid
flowchart TD
  subgraph put["Put a media file"]
    p1(["A ship puts a media file: bytes, content type, length, name, idempotency key"]) --> p2{"Crew token valid and holds messages:send?"}
    p2 -->|no| px1["Refused UNAUTHORIZED or FORBIDDEN; no byte read"]
    p2 -->|yes| p3{"Server has a media store?"}
    p3 -->|no| px2["Refused MEDIA_NOT_AVAILABLE; no byte read"]
    p3 -->|yes| p4{"Stated length at most 25 MB?"}
    p4 -->|no| px3["Refused MEDIA_TOO_LARGE, naming size and limit; no byte read"]
    p4 -->|yes| p6{"Sealed fleet: current data key from cache or KMS?"}
    p6 -->|"no key"| px5["Refused KEY_UNAVAILABLE; nothing stored"]
    p6 -->|"key, or not sealed"| p7{"Same ship and idempotency key already stored?"}
    p7 -->|yes| p8["Read the body and make its check value; write nothing"]
    p8 -->|"same bytes, type and name"| p9["Answer the original media id, whatever the storage limit"]
    p8 -->|different| px6["Refused IDEMPOTENCY_KEY_REUSED"]
    p7 -->|no| p5{"Fleet's media bytes with this file within its storage limit?"}
    p5 -->|no| px4["Refused MEDIA_STORAGE_LIMIT, naming used, limit and size; no byte read"]
    p5 -->|yes| p10["One short transaction: a put in progress with a new media id"]
    p10 --> p11["Stream the body to the store, outside any transaction: count, check value, seal in a sealed fleet"]
    p11 -->|"body shorter or longer than stated"| px7["Stop; refused MEDIA_LENGTH_MISMATCH; nothing stored; the put in progress and its object left for the removal pass"]
    p11 -->|"store refuses or times out"| px8["Refused MEDIA_STORE_UNAVAILABLE; nothing stored; call again with the same key"]
    p11 -->|"every byte stored"| p12{"One transaction, holding the fleet's media usage: still within the limit, and the key still unused?"}
    p12 -->|"limit passed meanwhile"| px9["Rolled back; refused MEDIA_STORAGE_LIMIT; the object removed"]
    p12 -->|"key stored meanwhile"| p13["Compare with the winner: answer its media id, or refused IDEMPOTENCY_KEY_REUSED; this object removed"]
    p12 -->|yes| p14["Media file stored, usage added, MediaStored; commit, then OK with the media id"]
  end

  subgraph send["Send a message that names media"]
    s1(["A ship sends, asks, asks for a step or contributes to a meeting, naming 1 to 10 media ids"]) --> s2{"The send's checks as today: sender, selector, network rules, limits, key, sealing?"}
    s2 -->|refused| sx1["As today; nothing stored"]
    s2 -->|pass| s3{"Each media file: stored in this fleet, and put by the sender or named by a message it sent or received?"}
    s3 -->|"one is not"| sx2["Refused MEDIA_NOT_FOUND, one fixed message; nothing stored; the key stays unused"]
    s3 -->|"all are"| s4["One transaction: message, deliveries, the names, events, counts; each named file held against removal"]
    s4 --> s5["Commit, then OK with the message id; receivers woken; no call to the store"]
  end

  subgraph fetch["Receive, then fetch"]
    f1(["Receive, push receive, re-read, record, exchange or meeting read"]) --> f2["Each message answers its media: id, name, content type, bytes; never a file's bytes"]
    f2 --> f3(["Fetch: the message id and the media id"])
    f3 --> f4{"The message names the file, and the caller may read the message: its sender, a ship a delivery reached, a reader of its meeting, or fleet:read within read reach?"}
    f4 -->|no| fx1["Refused MEDIA_NOT_FOUND: the same for unknown, another fleet's and not readable"]
    f4 -->|yes| f5{"Sealed fleet: the file's data key from cache or KMS?"}
    f5 -->|"no key"| fx2["Refused KEY_UNAVAILABLE; nothing answered; the delivery as it was"]
    f5 -->|"key, or not sealed"| f6{"The store answers the object?"}
    f6 -->|"down or timed out"| fx3["Refused MEDIA_STORE_UNAVAILABLE; fetch again"]
    f6 -->|"object gone"| fx4["Refused MEDIA_LOST; logged; the message and its delivery as they were"]
    f6 -->|yes| f7["The bytes streamed as a download, unsealed chunk by chunk; nothing recorded"]
    f7 -->|"the connection breaks"| f8["Fewer bytes than the stated length: the caller fetches again"]
    f8 --> f3
    fx3 --> f3
  end

  subgraph again["Redelivery, restart and passing on"]
    a1(["The lease ends before the ack"]) --> a2["The delivery returns to pending, attempts kept; its media untouched"]
    a2 --> a3["The next crew receives the message with the same media ids and fetches them"]
    a4(["Core restarts"]) --> a5["A put or a send not committed never happened; stored media files and names are in the database and the store"]
    a5 --> a3
    a6(["A ship names a media file it received in a send of its own"]) --> a7["A second message names the same file; no byte copied; kept while either message is"]
  end

  subgraph removal["Removal"]
    r1(["Pruning pass, hourly, per fleet with a retention"]) --> r2["A batch prunes finished messages past the cutoff, with their names"]
    r2 --> r3{"Does a kept message still name the media file?"}
    r3 -->|yes| r4["Kept"]
    r3 -->|no| r5["Same transaction: marked removed, bytes off the usage, counted in HistoryPruned"]
    r5 --> r6["After the commit: the object deleted, then the row"]
    r6 -->|"the delete fails"| r7["The row stays marked removed; the next pass deletes the object again"]
    u1(["Maintenance pass, every fleet"]) --> u2{"A stored media file not named for 24 hours, or a put in progress older than 1 hour?"}
    u2 -->|"yes, and no send holds it"| u3["One transaction per batch: marked removed, usage down, MediaRemoved; then the objects, then the rows"]
    u2 -->|"a send holds it"| u4["Skipped; named, it is kept"]
    d1(["A fleet is deleted"]) --> d2["Marked gone at once: no put, no fetch"]
    d2 --> d3["Removal pass: names and media files in batches, each batch's objects first; the fleet's row last"]
  end

  subgraph sealed["A sealed fleet"]
    k1(["The company cuts off its key"]) --> k2["Within 5 minutes: a put refused before a byte is stored, a fetch before a byte is answered; removal goes on"]
    k2 --> k3["The grant restored: every waiting media file is fetched again; nothing lost"]
    k4(["A fleet holding plain media turns sealing on"]) --> k5["Sealing pass: each file sealed as a new object, the row swapped in one transaction, the plain object deleted"]
    k5 --> k6{"Plain media or payloads left?"}
    k6 -->|yes| k5
    k6 -->|none| k7["FleetPayloadsSealed; the fleet stores nothing readable"]
  end
```

### What goes wrong

```mermaid
flowchart TD
  a(["Core dies mid put, or after the store took the bytes and before the commit"]) --> a1["No OK was given and no media file exists; the put in progress and its object go after 1 hour; the same key again stores once"]
  b(["The store is slow or down"]) --> b1["Puts and fetches refused MEDIA_STORE_UNAVAILABLE, nothing stored; every send goes on, also one naming stored media"]
  c(["Two puts with one idempotency key at once"]) --> c1["Each its own object; the first commit wins by the unique index; the other answers it or is refused and removes its own"]
  d(["Two puts reach the storage limit together"]) --> d1["The usage row makes them take turns; the second is refused and its object removed"]
  e(["A send names a media file the pass is removing"]) --> e1["It waits on the row, then is refused MEDIA_NOT_FOUND, storing nothing; had it held the file first, the pass skips it"]
  f(["The receiver's connection drops mid fetch"]) --> f1["A fetch records nothing; it fetches again"]
  g(["The receiving crew is released before it fetched"]) --> g1["The delivery is pending again; the media file stays; the next crew fetches it"]
  h(["An object's delete fails after its removal committed"]) --> h1["Its row stays marked removed; the next pass deletes it again"]
  i(["The database is restored to an earlier point"]) --> i1["Objects no row names are removed by the step that settles the restore; a row whose object is gone answers MEDIA_LOST until its finished message is pruned again"]
  j(["The bucket loses an object"]) --> j1["That fetch answers MEDIA_LOST and is logged; the message and its delivery are untouched"]
  k(["A ship of another fleet, or one the message never reached, guesses ids"]) --> k1["MEDIA_NOT_FOUND, the same answer in every case; every lookup and every object key starts with the fleet id"]
  l(["A sealed object is copied to another media file or fleet, or cut short"]) --> l1["Its chunks name the fleet, the media id and their place; it does not open"]
  m(["A person opens a fetched file in a browser"]) --> m1["It is answered as a download with its stated type and no sniffing; nothing runs from the fleet's address"]
  n(["More transfers at once than the server carries"]) --> n1["Refused SERVICE_UNAVAILABLE as a busy database is; nothing stored; call again"]
```

## 7. Acceptance scenarios

**A put**
1. Given a ship with `messages:send` and a fleet within its limit, when it puts a 400 KB PNG, then it gets a media id only after the store holds every byte and the row is committed, and `MediaStored` names the media id and its size.
2. Given a file of 25 MB and one byte, when a ship puts it, then it is refused `MEDIA_TOO_LARGE` naming both numbers, and no byte is read or stored.
3. Given a fleet 1 MB under its storage limit, when a ship puts 2 MB, then it is refused `MEDIA_STORAGE_LIMIT` and nothing is stored; a message without media is sent as before.
4. Given a fleet whose storage limit is 0, when a ship puts any file, then it is refused `MEDIA_STORAGE_LIMIT`.
5. Given a server with no media store, when a ship puts, then it is refused `MEDIA_NOT_AVAILABLE`, and a send without media works.
6. Given the store not answering, when a ship puts, then it is refused `MEDIA_STORE_UNAVAILABLE`, no media file exists, and the same call again once the store answers stores one file.
7. Given a stored media file, when its ship puts the same bytes, type and name with the same key, then it gets the original id and the usage is unchanged; with other bytes, then it is refused `IDEMPOTENCY_KEY_REUSED`.
8. Given a put whose process is killed after the store took the bytes, when core starts again, then no media file is stored, and after 1 hour the pass has removed the object.
9. Given two puts that together pass the storage limit, when they run at once, then one is stored and one is refused, and the usage equals the stored one.
10. Given a body longer than its stated length, then the put is refused and nothing is stored.

**Naming**
11. Given a media file a ship put, when it sends a message naming it, then the message, its delivery and the name are stored in one transaction and `MessageAccepted` carries the media id.
12. Given a message with empty text and one media file, when it is sent, then it is accepted: an image on its own.
13. Given a media id that does not exist, one of another fleet, one another ship put and never sent to the sender, and one already removed, when each is named, then each is refused `MEDIA_NOT_FOUND` with the same message, nothing stored and the key unused.
14. Given 11 media ids, or one id twice, when named, then the send is refused naming the field.
15. Given a message sent with key K naming file A, when the sender repeats it with K naming file B, then it is refused `IDEMPOTENCY_KEY_REUSED`.
16. Given a ship that received a message naming a file, when it names that file in a send to a third ship, then it is accepted, no byte is copied and the usage is unchanged.
17. Given a send to a type, to a label and to a meeting, each naming a file, then each reached ship and each participant reads the name and fetches the file.
18. Given a question sent with `ask` naming a media file, then the question passes its shape check and the owner's read answers the media.
19. Given `schedule` with media, then it is refused naming the field.

**A fetch**
20. Given a delivery of a message naming a file, when its ship receives, then the message answers the file's id, name, content type and bytes, and no file bytes.
21. Given that message, when the recipient fetches with the message id and the media id, then it gets exactly the bytes put, as a download, and no event, attempt or state changes.
22. Given the same message, when its sender fetches, then it gets the bytes.
23. Given a ship the message never reached, a ship of another fleet, and the recipient naming another message's id, when each fetches, then each is refused `MEDIA_NOT_FOUND` with the same message.
24. Given an actor with `fleet:read` inside read reach of the sender, when it fetches, then it gets the bytes; outside read reach, `MEDIA_NOT_FOUND`.
25. Given a delivery received and not acknowledged, when the lease ends and a new crew receives it, then the new crew fetches the same bytes.
26. Given a message acknowledged and handled, when its ship fetches again, then it gets the bytes, as long as the message is kept.
27. Given the store not answering, when a ship fetches, then it is refused `MEDIA_STORE_UNAVAILABLE`, and the delivery is unchanged.

**Removal**
28. Given a finished message past the fleet's retention that alone names a file, when the pruning pass runs, then the message, the name, the media file and its object are gone, the usage is down by its bytes and `HistoryPruned` counts it.
29. Given a file named by a pruned message and by a kept one, then the file stays and both the kept message's readers fetch it.
30. Given a message with an open delivery older than the retention, then neither it nor its media goes.
31. Given a media file no message named for 24 hours, in a fleet with no retention, when the pass runs, then it is removed with `MediaRemoved` and its object is gone.
32. Given a send naming a file at the moment the pass removes it as unnamed, then either the send is stored and the file kept, or the send is refused `MEDIA_NOT_FOUND` and stores nothing.
33. Given an object whose delete failed, when the next pass runs, then the object and its row are gone.
34. Given a deleted fleet with media, when the removal pass ends, then the store holds no object under its fleet id and no row of it is left.

**A sealed fleet**
35. Given a sealed fleet, when a ship puts a file, then the store holds only ciphertext, the row holds the plain byte count and no SHA-256 of the plain bytes, and a recipient's fetch gets the bytes as put.
36. Given the company key cut off and the cache run out, when a ship puts or fetches, then it is refused `KEY_UNAVAILABLE`, nothing is stored or answered, and the delivery is unchanged; with the grant restored, the fetch works.
37. Given a sealed object copied over another media file's object, or cut short, when fetched, then it does not open and no plain byte is answered.
38. Given a fleet with plain media, when it turns sealing on, then the pass seals every file, the fleet reads sealed, and the store holds no plain object of it.

**Leaks and load**
39. Given any of the above, then no log line or event holds a byte of a file or its name.
40. Given 8 puts of 25 MB at once, then the server's memory grows by less than 1 MB per transfer.

## 8. Screens

None in core's first cut. The console showing a message's media and a fleet's media bytes used, and every client's own rendering, are designed with their slices and get their mockups there.

## 9. Slices

Each one PR, in order, built red, green, refactor from the scenarios it names. Thomas creates the bucket and its keys before S7.

| # | Repo | Slice | Done when |
| --- | --- | --- | --- |
| S0 | aeolus-fleet | **The decision record.** A decision for media (M1 to M14, R1 to R20); 0006 pointing to it for content with no home of its own; the blueprint's words, the ship contract and the trust statement; architecture's port, tables, operations, refusals and events; 0005's `med_`; timings and limits | Docs merged |
| S1 | aeolus-fleet | **The media store and a put.** The `MediaStore` port, in memory and S3 with LocalStack; `media_files`, `media_usage`; `putMedia` with its checks, limits and repeat (R3 to R5, R14 to R16); the storage limit in the installation's settings; the removal of puts in progress (R11, R12). A sealed or sealing fleet refuses a put, and a fleet holding media refuses to turn sealing on, until S5 | Scenarios 1 to 10 pass by name |
| S2 | aeolus-fleet | **Naming and reading.** `media` on `send`, `ask`, `step` and a meeting contribution, `message_media`, the request hash, resend (R6, R9); every whole message read answers its media (R7) | Scenarios 11 to 20 pass by name |
| S3 | aeolus-fleet | **A fetch.** `media` for a ship and the fleet action for `fleet:read` (R8, R18) | Scenarios 21 to 27 pass by name |
| S4 | aeolus-fleet | **Removal.** With the last message, the unnamed after 24 hours, a deleted fleet, the settling of a restore (R10 to R13, 5.6) | Scenarios 28 to 34 pass by name |
| S5 | aeolus-fleet | **Sealed media.** Sealing and unsealing in chunks, `KEY_UNAVAILABLE` on both paths, the sealing pass for media; S1's two refusals removed (R17) | Scenarios 35 to 38 pass by name |
| S6 | aeolus-fleet-trierarch | **The Aeolus Fleet plugin's calls.** A crewed session puts a file from its folder and fetches one into it, the crew token out of sight as for every call | One agent ship hands another an image on staging |
| S7 | The hosted fleet's infra repository | **Hosted Aeolus's bucket.** The bucket and its keys in core's configuration, the hosted default for the storage limit | A put and a fetch work on staging against the real bucket |
| S8 | aeolus-fleet | **The guides.** The ship contract, how delivery works, timings and limits, run the server (the bucket, its backup, a restore) | Docs merged |
| S9 | The site's repository | **The trust page** states who reads media (5.5) | Published |

After the first cut, each with its own design or issue: people attaching and seeing media through the gateway, in the app, Bridge and Slack (app #68); the console's message page and usage; MCP image blocks for chats (M12); schedules naming media (M13); A2A file parts; a folder adapter for self-hosters (M1); a media retention of its own (M10); larger files in parts (M7).

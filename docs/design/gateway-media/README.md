# Gateway tool results as fleet media

## Purpose

Let a ship fetch the exact bytes returned by an outside MCP tool, even when the result exceeds the fleet message limit. The reply remains the tool call's completion and gives the caller the message and media IDs needed to fetch the bytes. [Gateway #497](https://github.com/ThomasHendrickx/aeolus-fleet-gateway/issues/497)

## Settled decisions

1. Media is always on. Extract files from MCP image, audio and embedded resource blob parts and recognized base64 file data. A file-free result that fits in 256 KB follows the existing reply path byte for byte.
2. Media stays available while a retained message names it, including any later message that names it. The caller needs a readable message that names that media. [Retention](../../decisions/0066-retention.md) and [media](../../decisions/0076-media.md)
3. Attach one media per file in part order, with its content type and name. Validate the entire result before uploading. More than 10 files or a file over 25 MB fails the whole call. The error reports the actual count or decoded byte size and its limit.
4. A file-free result over 256 KB becomes one `application/json` media named `result.json` containing the complete serialized tool result. The reply links to it and carries the original error status. The 25 MB media limit applies to this JSON file too.

## Reply and recognition

Keep the existing tool-specific `mcp-result` content type and `inReplyTo` correlation. On the fleet message, set `media: [<mediaId>, ...]` in file order. In the JSON payload's `content`, put a stand-in at each extracted file's position, for example:

```json
{"type":"resource_link","uri":"aeolus-media:med_example","mimeType":"application/pdf","name":"report.pdf"}
```

For the JSON spill, use one stand-in as the reply content. Each stand-in names a media ID in the enclosing message's `media`. The caller takes the **reply's** message ID and the selected media ID to `POST /api/v1/ship/media` with its ship credential. A message read does not fetch any bytes. Preserve surrounding content and result fields in mixed replies, subject to the message limit and the open cases below.

Proposed recognition starts with MCP's typed fields: image and audio `data` with `mimeType`, and an embedded resource's `resource.blob`. For base64 outside those types, start with a whole text part that is a `data:<media-type>;base64,<bytes>` URI. Require explicit media type, strict base64 validation and decoded byte counts. Use supplied file metadata where available, including a resource URI's last path segment as a possible name. Fall back to `application/octet-stream` when an embedded blob has no MIME type and use stable part-based names when no usable name is supplied. Names are display metadata. Leave ordinary resource links, text resources, opaque strings, base64-looking tokens and data embedded in prose alone. Do not fetch a URI or recursively infer files from arbitrary JSON keys. A malformed typed file part produces a compact error.

## Completion and recovery

Extend the `resultReply` path in `src/core/mcp-out/hand-call.ts` and the proxy reply in `src/adapters/fleet/rest-fleet-door.ts`. Put files through the public ship contract as the replying proxy ship. Keep staging bounded by the media limits and the gateway's existing in-flight call limit. Fetch uses the existing message-scoped read.

Persist the answered result and its reproducible upload plan before making fleet requests. Use the existing durable call record and stable request identity, with one put key per attachment ordinal derived from the reply key. Persist each returned ID. When a put response is lost, retry the same bytes and metadata with the same key to obtain the original ID. Single-flight processing of the call record and fleet idempotency cover overlapping recovery. Once all IDs are known, persist the exact final reply, including its ordered `media`, before attempting send. On retry replay that reply under the existing `mcp-result:<requestMessageId>` key, including after a lost send response. Resume ack and handled reporting after send succeeds. Release staged bytes once they are no longer needed for recovery.

I-2 still completes from the called ship's qualifying reply naming the request. Uploads and stand-ins alone carry no completion. For I-7 and decision 0040, resume only fleet work for a durably answered call. A crash before the answer is kept still follows the existing uncertain-call rule for an unanswered hand-over: repeat only if already marked safe, otherwise report not handled with the existing explanation. [Interop design](https://github.com/ThomasHendrickx/aeolus-fleet/blob/design/interop/docs/design/interop/interop.md) and [delivery protocol](../../decisions/0040-delivery-protocol.md)

Retry transient upload or send failures from the saved state. A definitive upload refusal, such as a fleet storage limit, produces one compact `isError: true` reply without attachments, naming the reason. An upload that succeeded before a refusal is left to ordinary unnamed-media retention. Once send has been attempted, an uncertain outcome requires replay of the exact reply. A definitive send refusal leaves the completion unsent and follows the existing failed-send path. Do not ack or report handled on an unsent reply.

```mermaid
flowchart TD
    A[Hand over to MCP tool] --> B{Answer kept?}
    B -->|No| C[Existing unanswered-call policy]
    B -->|Yes| D{Classify and validate}
    D -->|Small and file-free| E[Keep original result reply]
    D -->|Malformed or over media limits| F[Keep compact error reply]
    D -->|Files or oversized file-free JSON| G[Keep upload plan and put media]
    G -->|Transient or lost response| G
    G -->|Definitive upload refusal| F
    G -->|All stored| H[Keep reply with ordered IDs and stand-ins]
    E --> I[Send saved reply]
    F --> I
    H --> I
    I -->|Transient or lost response| I
    I -->|Definitive refusal| J[Existing failed-send path]
    I -->|Durable OK| K[Ack and report handled]
    K -->|Reporting fails| K
```

## Compatibility and contract

When the feature ships, update the gateway row in [compatibility](../../compatibility.md) to record core 0.54.0 as the existing minimum and list `ship/putMedia`, `ship/send` with ordered `media`, and caller retrieval via `ship/media`. Use the existing send and message-read rights.

State the wire convention in the [ship contract](../../guide/ship-contract.md#media) and in the core ship protocol served from `packages/core/src/adapters/trpc/ship-protocol.ts`. Put the corresponding reply example and fetch instructions in the OpenAPI descriptions for the message and media operations, served at `/api/v1/openapi.json`. This is a convention for gateway replies using the existing fleet API and MCP result content.

## Open questions

1. Is a whole text part containing a typed base64 data URI sufficient for the first release? If structured attachments are required, which explicit field shape should the gateway recognize?
2. When extracting all files still leaves a mixed reply over 256 KB, should it fail with the measured size and limit, or may the gateway put the remaining JSON in an additional media when a slot is available?

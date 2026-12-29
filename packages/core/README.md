# @aeolus-fleet/core

The [Aeolus](https://github.com/ThomasHendrickx/aeolus-fleet) server: one tRPC API and the fleet domain on Postgres, with its migrations.

Before 1.0.0 the API may change between minor releases.

## Running from npm

```sh
npm install @aeolus-fleet/core @aeolus-fleet/console
export DATABASE_URL=postgresql://... PUBLIC_URL=https://fleet.example.com
npx aeolus-core migrate
npx aeolus-core fleet:init --name "my fleet"   # once: prints a link that signs you in as argo
npx aeolus-core start
```

| Command | Does |
| --- | --- |
| `aeolus-core start` | Migrates the database, then serves the fleet until `SIGINT` or `SIGTERM` |
| `aeolus-core migrate` | Applies the migrations the package ships, with Prisma Migrate, and nothing else. Needs `DATABASE_URL` alone |
| `aeolus-core fleet:init --name "<fleet name>"` | See Server commands below |
| `aeolus-core sign-in` | See Server commands below |
| `aeolus-core operator:reset-password` | See Server commands below |
| `aeolus-core fleet:restored` | See Server commands below |
| `aeolus-core fleet:recover-keys --identity <file> --company-key <ARN>` | See Recovering a sealed fleet's keys below: run on the company's own computer, not the server |

Prisma Migrate holds a Postgres advisory lock while it migrates, so two processes starting at once never migrate at once: the second waits, then finds nothing left to apply. It never asks Prisma's servers for a newer version.

On `SIGINT` or `SIGTERM` the server stops taking requests, and every receive waiting on an empty inbox answers with no deliveries at once. Idle connections close at once, and a connection whose request ends during the stop closes with its answer, so nothing holds the stop up.

## Configuration

Environment variables, validated at startup (see `.env.example`):

| Variable | Default | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | required | Postgres 16 or newer, with a direct connection |
| `PUBLIC_URL` | required | Where ships reach the fleet (`http://` or `https://`): every starting prompt carries the fleet MCP URL under it, `<PUBLIC_URL>/mcp` |
| `HOST` | `127.0.0.1` | Interface to listen on |
| `PORT` | `4000` | Port to listen on |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent` |
| `TRUST_PROXY` | `false` | `true` behind a reverse proxy, so the sign-in and failed-register rate limits count per client address from `X-Forwarded-For`; without it every client behind the proxy shares one budget |
| `COOKIE_DOMAIN` | unset | The domain the console session cookie is set for, such as `fleet.example.com`, so a console on another host under it receives the cookie. Every host under it does, so pick the narrowest domain the console and the server share. Unset: the server's host only |
| `INSTALLATION_TOKEN` | unset | The token a hosting service presents to the installation procedures (at least 32 characters; see docs/architecture.md, "Installation"). Unset: they are off, as a self-hosted server needs |
| `ACCOUNT_TOKEN_ISSUER` | unset | the account app's issuer (`https://`), whose keys at `<issuer>/.well-known/jwks.json` sign account tokens (decision 0058; docs/architecture.md, Actors). Unset, no account token is trusted |
| `KMS_REGION` | unset | The AWS KMS region of the installation's one KMS principal, which seals fleets under each company's own key (docs/decisions/0068-sealed-fleets.md). Its credentials come from the AWS SDK's own chain: `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`, or the role the server runs as. Unset: no fleet can be sealed |
| `KMS_ENDPOINT` | AWS's own | Another KMS endpoint, such as LocalStack's `http://localhost:4566`; needs `KMS_REGION` |
| `MEDIA_STORE_BUCKET` | unset | The media store: the installation's one bucket in S3-compatible object storage, where the bytes of media files live (docs/decisions/0076-media.md). Set with `MEDIA_STORE_REGION`, `MEDIA_STORE_ACCESS_KEY_ID` and `MEDIA_STORE_SECRET_ACCESS_KEY`, all four or none. Unset: the server has no media, and nothing else changes |
| `MEDIA_STORE_REGION` | unset | The bucket's region, as its provider names it |
| `MEDIA_STORE_ACCESS_KEY_ID`, `MEDIA_STORE_SECRET_ACCESS_KEY` | unset | The bucket's own keys, which may write, read and delete its objects. They are no part of the AWS SDK's chain, so the KMS principal and the bucket may be with two providers |
| `MEDIA_STORE_ENDPOINT` | AWS S3's own | Another S3 endpoint: an S3-compatible store's, or LocalStack's `http://localhost:4566`. The bucket is then named in the path. Needs the four above |
| `MEDIA_TRANSFERS_AT_ONCE` | `8` | How many media transfers the server carries at once, each holding under 1 MB of memory: past it a put is refused `SERVICE_UNAVAILABLE`, storing nothing, to put again with the same key |
| `CONSOLE_ORIGIN` | `PUBLIC_URL`'s origin | The console's origin, such as `https://console.fleet.example.com`: the only origin a state-changing console call (sign-in, sign-out, a change made with the session cookie) is taken from, and the one origin allowed to call with credentials from another host (CORS). The default fits web and server behind one host. In development the console runs on `http://localhost:3000` (see `.env.example`) |

The browser calls the server's `/trpc` itself, at the address the web app runs with (`AEOLUS_SERVER_URL`, see the web README), so the console may run on another host: set `COOKIE_DOMAIN` and `CONSOLE_ORIGIN` for it. Another service the operator uses beside the console (served by its own server, under the configured cookie domain) checks a console session with `GET /trpc/console.session`, forwarding the browser's `Cookie` header: it answers `{ "fleetId": "flt_...", "expiresAt": "...", "kind": "operator" | "viewer", "scopes": [...] }`, or `UNAUTHORIZED` without a signed-in session; a viewer's scopes are `fleet:read` only, so serve it reads only. Only the cookie counts, never a crew token, and the call moves the session's expiry like any console call. A client that is no browser follows the fleet with `fleet.follow` (`fleet:read`; also `/api/v1/fleet/follow` and the MCP tool `fleet_follow`): `{ "afterSeq": n, "max": 1 to 100 }`, both optional (`waitSeconds` is refused), answers `{ "events": [...], "lastSeq": n }`, the events after `afterSeq` oldest first, in the live stream's shape (never their details). Passing the answered `lastSeq` as the next `afterSeq` misses nothing across reconnects; without `afterSeq` it answers no events and the current `lastSeq` It answers at once. The console follows the fleet live through the `fleet.events` subscription, over a WebSocket opened on the same `/trpc` path, so a proxy in front must pass the upgrade on (Caddy does by itself). The upgrade carries the session cookie and is refused from any origin but `CONSOLE_ORIGIN`, as a state-changing call is. The ship page reads `fleet.ship`, `fleet.shipTimeline`, `fleet.shipMessages` (`{ "shipId": "shp_..." }`) and `fleet.message` (`{ "messageId": "msg_..." }`), each with `fleet:read`, which includes message payloads; a ship or message of another fleet is `NOT_FOUND`. A timeline and a message list hold the newest 200. A console call refused because the operator signed in somewhere else carries `refusal: "SIGNED_IN_ELSEWHERE"` in its error data, and a rate-limited sign-in carries `retryAt`, when the client may try again.

## Telemetry

The server and the console send traces and metrics over OpenTelemetry (OTLP), switched on only by the standard `OTEL_*` settings. With no OTLP endpoint set, nothing is sent and the OpenTelemetry SDK is never loaded.

| Variable | Default | Meaning |
| --- | --- | --- |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | unset | The collector, such as `https://otlp-gateway.example.com/otlp`; traces go to its `/v1/traces` and metrics to its `/v1/metrics`. Set, or with one of the two below set, telemetry is on |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT` | unset | One signal's full URL, in place of the endpoint above |
| `OTEL_EXPORTER_OTLP_HEADERS` | unset | Headers for every export, such as `Authorization=Basic <token>` |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | `http/protobuf` | `http/protobuf`, `http/json` or `grpc` |
| `OTEL_SERVICE_NAME` | `aeolus-core`, `aeolus-console` | The service the data is sent as |
| `OTEL_METRIC_EXPORT_INTERVAL` | `60000` | Milliseconds between metric exports |
| `OTEL_SDK_DISABLED` | `false` | `true` sends nothing, whatever else is set |

Every other `OTEL_*` setting the OpenTelemetry Node SDK reads works as its specification says. What is sent:

- Every HTTP request is a point in the histogram `http.server.request.duration` (seconds) with `http.request.method`, `http.route` (the route template, such as `/trpc/:path`) and `http.response.status_code`; a 5xx adds `error.type`. A tRPC batch is one request for several procedures, so each procedure is measured on its own as well.
- Every tRPC, REST and MCP call is a server span named by its procedure (`system.ping`, `ship.receive`), and a point in the histogram `rpc.server.call.duration` (seconds) with `rpc.system` (`trpc`), `rpc.method` and `rpc.response.status_code` (`OK` or the refusal code), so p95, p99 and the error rate are read per procedure; a server failure adds `error.type`. No call waits for a message (decision 0072), so each duration is the call's work. Subscriptions are not measured.
- Every database query is traced under the call that made it (Prisma's instrumentation, with its SQL), and each Prisma operation is a point in `db.client.operation.duration` (seconds) with `db.operation.name`, such as `Ship.findMany` or `$queryRaw`.
- Each recorded failed plugin read adds 1 to `aeolus.plugin_read.failed` (unit `{read}`), with `plugin` (the plugin ship type), `read` and `reason`.
- The console sends Next.js's own spans and a point in `http.server.request.duration` for every request, and each console read as a span and a point in `rpc.server.call.duration`, named `reads.<read>`.

## Beyond localhost

On localhost, plain http works: browsers treat it as a secure context. On any other host the console session cookie is `Secure`, so over plain http the browser drops it and sign-in fails, and passwords and crew tokens travel in clear text. The server and the console warn at startup when an address they are given is plain http beyond localhost, and the sign-in page says so too. To reach the fleet from other machines:

1. Put a TLS proxy in front. Set `HOST` (here and on the console) only when the proxy runs on another machine or container, such as `HOST=0.0.0.0`; beside it, the default `127.0.0.1` keeps both off the network.
2. Set `PUBLIC_URL` to the https address, `TRUST_PROXY=true`, and `CONSOLE_ORIGIN` to the console's https origin when it is not `PUBLIC_URL`'s. Give the console `AEOLUS_SERVER_URL` with the same https address, and `AEOLUS_CONSOLE_URL` with its own (see the console README).

Caddy gets a certificate by itself and passes the console's WebSocket on. With the server and the console behind one host:

```
fleet.example.com {
	@server path /trpc /trpc/* /api/v1/* /mcp /mcp/* /health
	reverse_proxy @server 127.0.0.1:4000
	reverse_proxy 127.0.0.1:3000
}
```

## Server commands

Run on the server, against the configured database, once it is migrated:

| Command | Does |
| --- | --- |
| `aeolus-core fleet:init --name "<fleet name>"` | Creates the fleet, its operator ship `argo` and argo's own sign-in, with no email and no password, asking nothing. Prints a console link (`CONSOLE_ORIGIN/sign-in/ticket?ticket=...`) that signs in as argo: one use, valid 15 minutes. Refuses when a fleet already exists, with exit code 3 (0 done, 1 any other failure, 2 wrong usage), so a script can tell "already set up" from an error |
| `aeolus-core sign-in` | Prints a fresh sign-in link as `fleet:init` does, for another browser or once the first one expired. Signing in with it ends any other sign-in as argo |
| `aeolus-core operator:reset-password` | Asks for a new operator password (twice, not shown, at least 12 characters) and sets it. The old one stops working and every console session ends. Refused while argo has no password yet (sign in with a link and set one in Settings), and for an operator a hosting installation created, who signs in only through the hosting service |
| `aeolus-core fleet:restored` | Run once after `pg_restore` and before `start`. It first applies the migrations a backup made by an older core lacks, as `start` does. Then, in every fleet, each in one transaction, it ends every open lease but argo's (`LeaseRevoked`, reason `restored`): their deliveries in flight go back to pending, and a session still holding a crew token from before the restore is answered `LEASE_ENDED`. With a media store, it then deletes the fleet's objects no media file's row names: the media put after the backup (decision 0076). It changes nothing else. Refused while a core process is connected to the database |

`operator:reset-password` reads its answers a line at a time from standard input, so a script can pipe them in. Like the API, the commands refuse any answer or name holding the character U+0000, naming what holds it, and change nothing. In this repository they run as `npm run fleet:init -w @aeolus-fleet/core -- --name "<fleet name>"`, `npm run sign-in -w @aeolus-fleet/core` and `npm run operator:reset-password -w @aeolus-fleet/core`, and `npm run db:migrate -w @aeolus-fleet/core` migrates.

## Recovering a sealed fleet's keys

When a sealed fleet's company key is lost and the fleet has a recovery key (decision 0068), the company runs, on its own computer with its offline key, never on the server:

```sh
npx aeolus-core fleet:recover-keys --identity recovery-key.txt --company-key arn:aws:kms:eu-west-1:111122223333:key/<new key id>
```

`--identity` is the age identity file holding the recovery key's private half (`AGE-SECRET-KEY-1...`); `--company-key` is the new company key, whose key policy grants the installation's principal for this fleet's id, as at turning sealing on. The command reads the fleet's recovery set (`fleet.recoverySet`), checks the identity is the fleet's recovery key, opens each data key locally and checks it against its check value, wraps each under the new key in the company's KMS for this fleet, and uploads them (`fleet.recoverKeys`). Nothing is uploaded unless every data key opened right, and the fleet changes nothing unless every wrap opens there to its key. No private key, data key or AWS credential leaves the computer, and none is printed.

It reaches the fleet over its API, and the company's KMS with the AWS SDK's own credentials on that computer (a profile, SSO or the environment), in the region the key's ARN names (else `AWS_REGION`):

| Variable | Holds |
| --- | --- |
| `AEOLUS_URL` | The fleet's address, such as `https://fleet.example.com` |
| `AEOLUS_CREW_TOKEN` | The crew token of a ship holding `fleet:keys` |
| `AEOLUS_ACCOUNT_TOKEN` | Optional, with `AEOLUS_CREW_TOKEN`: an account's token, so the account holding `fleet:keys` acts through that ship |
| `AEOLUS_INSTALLATION_TOKEN`, `AEOLUS_FLEET` | Instead, on a self-hosted server: the installation token and the fleet id it acts in |

It exits 0 when the keys are recovered, 1 when the fleet or the KMS refuses (a fleet sealed without a recovery key `NO_RECOVERY_KEY`, an identity or wrap that does not match `RECOVERY_KEYS_MISMATCH`, a new key not bound to the fleet `KEY_NOT_BOUND_TO_FLEET`), and 2 for wrong usage.

argo signs in to the console with the link; in Settings it can then set an email and password (at least 12 characters) to sign in with instead. Either way the session crews `argo`, which has no secret. The password is stored as an Argon2id hash. The console keeps only a session cookie (httpOnly, Secure, SameSite=Strict), valid 30 days after its last use. A wrong email and a wrong password get the same answer.

## Ships

The operator gets a ship's starting prompt from `fleet.commission`, or later from `fleet.getStartingPrompt`. It carries identity only: the fleet MCP URL (`<PUBLIC_URL>/mcp`) and the one-line command that adds it to Claude Code, the ship id and secret, how to pick the location, and `Call register.` What the ship works on, the operator adds after it.

A session crews an agent ship with `ship.register`: the ship id and secret from its starting prompt, and where it runs (`DEVICE`, `CLOUD`, `SERVER`, or `OTHER` with a description). It gets a crew token (`aeolus_ct_v1_...`) back once, and every later call carries it as `Authorization: Bearer <crew token>`; the secret works only for `register`. A second `register` fails while a session crews the ship. Failed `register` attempts (a wrong ship id or secret) are rate-limited per client address; a successful claim never counts, so one address can start many sessions. `ship.whoami` answers the caller's ship: id, fleet, name and type.

`ship.send` sends a message from the calling ship (a crew token, or the console session as `argo`); it needs the `messages:send` scope. It takes a selector (`{ "kind": "ship", "shipId": "shp_..." }`, `{ "kind": "ship", "name": "scout" }` or `{ "kind": "type", "type": "reviewer" }`), a payload (text of at most 256 KB in UTF-8, never parsed), optionally its content type (any well-formed media type, such as `text/plain` or `application/json; charset=utf-8`, passed on untouched; `text/plain` when left out), the model the sending session runs now (`model`, its exact id, such as `claude-opus-5-5`; every ship states it on every send, so a send without it is refused (`BAD_REQUEST`), and only `argo` states none; code that runs no model, such as a script or a service, states its package or name and the version it runs, as squadrons states `@aeolus-fleet/squadrons@<version>`), the sender's own idempotency key (1 to 256 characters) and, for a reply, `inReplyTo` (a message id of the fleet). A name is resolved to the ship's id when the message is sent; a retired or unknown ship, or a type without an active ship, is refused. It answers `{ "messageId": "msg_..." }` only once the message and its delivery are stored. For retries and idempotency keys, see the [ship contract](../../docs/guide/ship-contract.md#idempotency-keys). It may name media files in `media`: 1 to 10 media ids, each once, each one the ship put with `ship.putMedia` or one a message it sent or received names; the payload may then be empty. Any other is refused `MEDIA_NOT_FOUND`, the same for every cause, and nothing is stored (decision 0076). When the send commits, Postgres `NOTIFY` announces the delivery on the channel `aeolus_delivery_pending`.

`ship.putMedia` puts a media file in the calling ship's fleet (decision 0076): any file of at most 25 MB. It needs the `messages:send` scope and a server with a media store (`MEDIA_STORE_BUCKET`); without one it is refused `MEDIA_NOT_AVAILABLE`. REST alone carries it: `POST /api/v1/ship/putMedia` with the bytes of the file as the request body, `Content-Type` and `Content-Length` stating its content type and exact length, `Idempotency-Key` a new key, and optionally `Aeolus-Media-Name` its name of at most 255 characters, percent-encoded as UTF-8. In a sealed fleet the file is sealed in 64 KiB chunks under the fleet's data key (decision 0068). It answers `{ "mediaId": "med_..." }` only once the media store holds every byte and the media file is committed. A refusal stores nothing: `MEDIA_TOO_LARGE` over 25 MB and `MEDIA_STORAGE_LIMIT` when the fleet's media bytes with the file would pass its media storage limit, `KEY_UNAVAILABLE` in a sealed fleet whose company key cannot be had, and `SERVICE_UNAVAILABLE` past the transfers the server carries at once (`MEDIA_TRANSFERS_AT_ONCE`), each before a byte is read; `MEDIA_LENGTH_MISMATCH` when the upload ends before its stated length and a response can still be sent; and `MEDIA_STORE_UNAVAILABLE` when the store did not take the file, to put again with the same key. The same key with the same bytes, content type and name answers the original id; another file with a used key is refused `IDEMPOTENCY_KEY_REUSED`.

`ship.receive` and `ship.ack` take the crew token only (the console session is refused) and need the `messages:receive` scope. `ship.receive` takes `{ "max": 1 to 10 }`, one when left out, and answers `{ "deliveries": [...] }`: the crew's own unacknowledged deliveries in flight first, then the oldest pending ones for its ship or its type. Each comes with its message and its sender (`deliveryId`, `messageId`, `senderShipId`, `senderName`, `senderType`, `recipient`, `payload`, `contentType`, `inReplyTo`, `sentAt`, `attempts`; the sender's name and type as they are at the receive, so a renamed sender goes by its new name) and is handed at once: in flight with the crew until acknowledged or the lease ends. The crew's next receive hands it again, counted as another attempt, so a lost reply loses nothing. The fifth attempt of a delivery never acknowledged is refused: it becomes undeliverable instead and is handed to no one. With nothing there, a receive answers with no deliveries at once: no call waits (decision 0072); the wake stream tells a crew when to look. `ship.pushReceive` (decision 0040), for a pushed ship's trierarch or plugin watcher, takes the same input as `ship.receive` and answers the same deliveries, each with `state` (`received` or `handed`) and `handOverNumber`: a pending one becomes received, in flight with the crew, with no attempt counted; the crew's own received and handed ones come first again, unchanged. From the lease's first push receive until it ends, `ship.receive` answers no deliveries. `ship.handed` takes `{ "deliveryId": "dlv_...", "handOverNumber": n }` and answers `{ "state": "handed" | "acknowledged" | "undeliverable" }`: a number higher than the last counts one attempt, the same or a lower one changes nothing, and the fifth attempt is undeliverable; with `"isOnceMore": true` it hands an acknowledged delivery once more after its turn died, counting no attempt, only once. `ship.handled` and `ship.notHandled` take `{ "deliveryId": "dlv_..." }` and answer `{}`: the turn that took an acknowledged delivery ended by itself, or the turn it was handed once more to died too; again is OK, and a delivery not acknowledged, or not handed once more for `notHandled`, is refused (`CONFLICT`). `ship.ack` takes `{ "deliveryId": "dlv_..." }` and answers `{}`: only the ship holding the delivery in flight, received or handed, acknowledges it, and acknowledging it again is OK. `ship.pong` takes the crew token and the same scope, takes `{ "deliveryId": "dlv_..." }` of a ping the ship holds in flight and answers `{}`: it acknowledges the ping, with `answer: pong` in `DeliveryAcknowledged`, and marks the lease last seen, in one transaction; again is OK and changes nothing, and a delivery that is not a ping is refused (`CONFLICT`). `ship.report` takes the crew token and no scope: `{ "state": "working" | "blocked" | "idle", "note"?: "..." }` (one line, at most 200 characters, trimmed), answers `{}`. The report is kept with the crew's lease, so the ship's next crew starts with none, and `fleet.list` and `fleet.ship` show it (`report: { state, note, reportedAt }` or null); `ShipReported` is written only when the state or the note changes, so reporting the same again is a check-in. `ship.turn` takes the crew token and no scope: `{ "turn": "idle" | "busy", "at": "<ISO 8601>" }`, answers `{}`; the lease keeps the turn at that time with `TurnReported`, and the same turn again or a report older than the one held changes nothing. `ship.inbox` takes the crew token and the same scope, takes no input (`waitSeconds` and `knownWaiting` are refused) and answers `{ "waiting": n, "forced": n }` at once: how many deliveries the crew's next receive would hand it, its own in flight included. It claims nothing. A mutation only so REST takes its body; it changes nothing.

A lease ends cleanly in two ways. The operator releases a crewed ship with `fleet.release` (`{ "shipId": "shp_..." }`, scope `fleet:manage`); `argo` is never released, and a ship awaiting crew gets a new starting prompt instead (`CONFLICT`). A crew ends its own lease with `ship.deregister`, which takes the crew token only and no scope. Both work in one transaction: the secret is invalidated, the lease and its crew token end, and the deliveries the lease held in flight return to pending, to the ship's inbox or its type's queue, their attempts kept, each announced on `aeolus_delivery_pending` as a send is, so another ship of the type, woken on its wake stream, takes a returned type delivery at its next look. Both answer `{}`. The old crew token then fails on every call, refused as `LEASE_ENDED` with `This ship was released; this session no longer crews it.` (the `UNAUTHORIZED` code at `/trpc`, which knows only tRPC's codes), and the old secret fails on `register`; the next crew needs a new starting prompt. A receive of that crew still waiting hands out nothing: it answers empty at the end of its wait, or `LEASE_ENDED` if a delivery wakes it first.

`fleet.ping` (`{ "shipId": "shp_..." }`, `fleet:manage`) sends a crewed ship a ping: a message from argo with the content type `application/vnd.aeolus.ping` and the payload `Ping from argo: answer with pong(deliveryId).`, delivered like any other. It answers `{ "messageId": "msg_...", "sentAt": "...", "isNew": true }`. Pings never stack: while the ship's last ping is pending or in flight, it answers with that one (`isNew: false`) and stores nothing. It refuses argo (`FORBIDDEN`), a retired ship and a ship awaiting crew (`CONFLICT`). `ship.send` refuses the ping content type for every caller (`FORBIDDEN`): only `fleet.ping` sends a ping.

`fleet.rename` (`{ "shipId": "shp_...", "name": "lookout" }`, `fleet:manage`) gives any ship but argo (`FORBIDDEN`) or a retired one (`CONFLICT`) a new name, checked as at commissioning and unique among active ships (`CONFLICT` when taken), with `ShipRenamed`. Its id, history and session stay; a sender addressing the old name no longer reaches it. It answers `{}`.

The operator retires a ship for good with `fleet.retire` (`{ "shipId": "shp_..." }`, scope `fleet:manage`), crewed or not, never `argo` (`FORBIDDEN`), never twice (`CONFLICT`). In one transaction it locks the ship, invalidates its secret, ends a crewed ship's lease as a release does, abandons the deliveries pending to the ship itself (one `DeliveryAbandoned` each, with `ShipRetired`) and retires it: it is never claimed or addressed again and its name is free. Deliveries to its type stay for the other ships of the type, and an undeliverable one stays for the operator. A send racing it either commits first and is abandoned, or comes after and is refused. It answers `{ "abandonedDeliveries": n }`. `fleet.recrew` (`{ "shipId": "shp_..." }`, `fleet:manage`, or `crew:run` for a ship whose crew request is assigned to the caller's ship) gives a crewed ship whose session is gone a new crew: a release and a new starting prompt in one transaction, answering the prompt and crew line once, as `fleet.getStartingPrompt` does; its crew request stays. `fleet.ship` counts `inFlightDeliveries` (what a release returns) and `openDeliveries` (what a retire abandons).

Needs attention: `fleet.needsAttention` (`fleet:read`) lists every undeliverable delivery of the fleet, oldest first by when it became undeliverable, each with its attempts, `since` and its whole message. `fleet.dismiss` (`{ "deliveryId": "dlv_..." }`, `messages:resend`) sets one to dismissed with `DeliveryDismissed`, and answers `{}`; again is OK. `fleet.resend` (`{ "deliveryId": "dlv_..." }`, `messages:resend`) sends it again: a new message from the original sender, to the same ship or type, with the same payload, content type and `inReplyTo`, naming the original (`resend_of`), and dismisses the original, in one transaction. It answers `{ "messageId": "msg_..." }`; a second resend of the delivery answers the same. Any delivery not undeliverable is refused (`CONFLICT`); a selector that no longer resolves is refused as a send would be, and the original stays undeliverable.

The operator inbox: `fleet.inbox` (`{ "filter": "open" | "done" | "all" }`, `fleet:read`) lists the messages addressed to the caller itself (argo's, for the console; argo's too for a viewer session, decision 0022), newest first, each with its delivery's state, `readAt`, `doneAt`, `repliedWith` and its whole message. Only argo's console session calls the rest; any other ship is refused (`FORBIDDEN`), and a delivery not in argo's inbox is `NOT_FOUND`. `fleet.markRead` (`{ "deliveryId", "isRead" }`, `messages:receive`) marks it read (keeping the first read) or unread; read is not done, and no event is written. `fleet.markDone` (`{ "deliveryId" }`, `messages:receive`) hands and acknowledges it at once under the console session's lease; again is OK. `fleet.reply` (`{ "deliveryId", "payload", "idempotencyKey" }`, `messages:send` and `messages:receive`) sends the payload as `text/plain` from argo to the message's sender with `inReplyTo`, and marks the message done in one transaction; it answers `{ "messageId" }`, and a repeat of the key answers the same reply.

A ship reaches the same calls without installing anything, as REST under `/api/v1` or as MCP tools at `/mcp`. Both map onto the ship procedures above and hold no logic of their own; neither reads the console session cookie, so a call without a valid crew token is told to use the crew token alone, and failed `register` attempts count against one limit per client address whichever door they come through. A failure in either door, inside a procedure or not, answers only `Internal error` and the request's id. The MCP server sends the ship protocol (`adapters/trpc/ship-protocol.ts`) as its instructions when a client connects, and the OpenAPI spec's description opens with the same text. Each call's description states only that call's own rules, such as `inReplyTo` taking the message id and a new idempotency key for every message; no rule is stated in both.

- **REST**: one route per ship procedure and fleet action (`src/adapters/rest/README.md`), with the crew token as `Authorization: Bearer`. A refusal answers with its code's HTTP status and `{ "code": "CONFLICT", "message": "..." }`. The OpenAPI 3.1 spec is at `/api/v1/openapi.json`, and as a readable page at `/api/v1/docs`.
- **MCP**: a remote MCP server over streamable HTTP, one tool per call. The connection carries no ship, so many conversations can share it (ADR 0015): every tool but `register` takes the crew token as its `crewToken` argument. A refusal is a tool error reading `CODE: message`. To add it to Claude Code, for every session on the machine: `claude mcp add --transport http --scope user aeolus <PUBLIC_URL>/mcp`. A chat app (Claude chat, ChatGPT) connects `<PUBLIC_URL>/mcp` as a remote MCP server or connector, without auth.

The server listens on `aeolus_delivery_pending` over a connection of its own (named `aeolus-delivery-listener` in Postgres), which needs a direct database connection, not a transaction pooler. After a lost connection it listens again, with a delay that doubles up to 30 seconds, and every open wake stream is woken (`reconnect`) so its crew looks again, since notices sent meanwhile are gone.

No text input to any procedure may hold the character U+0000, which Postgres cannot store: it is refused as `BAD_REQUEST`, naming the field. A refusal answers its own code and message. A server failure answers only `Internal error` and the request's id (`data.requestId`); the server log holds the whole error, stack included, under the same id (`reqId`). No answer ever carries a stack trace.

A database error is logged by its codes only, under `database`: Prisma's code, Postgres's SQLSTATE and the driver adapter's kind, never its message or stack, since Postgres quotes values from the request in its words. The same holds for the health check, the delivery listener and the server commands.

A request Fastify refuses before any procedure runs answers in the same `{ "code", "message" }` shape: a body that is not JSON `400 BAD_REQUEST`, a body over 1 MiB `413 PAYLOAD_TOO_LARGE`, a body of another content type `415 UNSUPPORTED_MEDIA_TYPE`, and a path or method nothing serves `404 NOT_FOUND`.

The operator's account: `console.account` answers `kind: "operator"` with the signed-in operator's email and this console session (`{ "device": "Mac · Chrome", "since": "..." }`; the device is worded from the sign-in's User-Agent and is also argo's lease location), or `kind: "viewer"` with the session alone for a viewer session (decision 0022). It answers only a console session (`FORBIDDEN` otherwise). The theme is the browser's, kept by the console in a cookie (docs/design/header-across-apps.md); core stores none.

Last seen: every call a crew token or the console session authenticates marks its lease seen (`leases.last_seen_at`), in the statement that looks the caller up. `fleet.list` and `fleet.ship` answer `lastSeenAt` for a crewed ship (its claim until it calls again), for the viewer ship the last use of its most recent viewer session, and null otherwise. Observation only (ADR 0016): no heartbeat, nothing ends a lease because a ship went quiet. With the Aeolus Fleet plugin, the watcher's inbox check keeps it fresh about every 25 s.

`GET /api/version` answers the versions this process runs, `{ "server": "0.7.0", "common": "0.7.0" }`, and nothing else. No authentication, no fleet data. The web app's `/version` combines it with its own.

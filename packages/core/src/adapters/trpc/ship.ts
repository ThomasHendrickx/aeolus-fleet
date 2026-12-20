import { downloadInputSchema } from './media-download.js';
import {
  ackInputSchema,
  advanceOutsideConfirmationInputSchema,
  advanceOutsideConfirmationOutputSchema,
  outsideCallDelegationInputSchema,
  outsideCallDelegationOutputSchema,
  registerOutsideCallInputSchema,
  registerOutsideCallOutputSchema,
  sendOutsideConfirmationInputSchema,
  sendOutsideConfirmationOutputSchema,
  resolveOutsideConfirmationInputSchema,
  resolveOutsideConfirmationOutputSchema,
  withdrawOutsideConfirmationInputSchema,
  withdrawOutsideConfirmationOutputSchema,
  askInputSchema,
  putMediaInputSchema,
  putMediaOutputSchema,
  stepInputSchema,
  withdrawInputSchema,
  cancelScheduleInputSchema,
  cancelScheduleOutputSchema,
  pauseScheduleInputSchema,
  pauseScheduleOutputSchema,
  resumeScheduleInputSchema,
  resumeScheduleOutputSchema,
  scheduleInputSchema,
  scheduleOutputSchema,
  schedulesInputSchema,
  schedulesOutputSchema,
  readScheduleInputSchema,
  readScheduleOutputSchema,
  ackOutputSchema,
  deregisterOutputSchema,
  handedInputSchema,
  handedOutputSchema,
  deliveryInputSchema,
  deliveryOutputSchema,
  recordInputSchema,
  recordOutputSchema,
  exchangeInputSchema,
  exchangeOutputSchema,
  meetingsInputSchema,
  meetingsOutputSchema,
  exchangesInputSchema,
  exchangesOutputSchema,
  ackMeetingUpToInputSchema,
  ackMeetingUpToOutputSchema,
  ackUpToInputSchema,
  ackUpToOutputSchema,
  handledInputSchema,
  handledOutputSchema,
  inboxInputSchema,
  inboxOutputSchema,
  meetingShipInputSchema,
  addToMeetingInputSchema,
  meetingInputSchema,
  meetingOutputSchema,
  meetingIdInputSchema,
  meetingChangedOutputSchema,
  requestMicOutputSchema,
  requestMicInputSchema,
  notHandledInputSchema,
  openCallInputSchema,
  closeCallInputSchema,
  openCallOutputSchema,
  openMeetingInputSchema,
  openMeetingOutputSchema,
  setMicPatternInputSchema,
  MEETINGS_PAGE_SIZE_DEFAULT,
  MEETINGS_PAGE_SIZE_MAX,
  PAGE_SIZE_DEFAULT,
  RECORD_PAGE_SIZE_DEFAULT,
  RECORD_PAGE_SIZE_MAX,
  notHandledOutputSchema,
  PING_CONTENT_TYPE,
  pongInputSchema,
  pongOutputSchema,
  pushReceiveInputSchema,
  pushReceiveOutputSchema,
  reportInputSchema,
  reportLogOutputSchema,
  reportOutputSchema,
  setStatementInputSchema,
  setStatementOutputSchema,
  lookupInputSchema,
  lookupOutputSchema,
  discoverOutputSchema,
  sentMessageInputSchema,
  sentMessageOutputSchema,
  turnInputSchema,
  turnOutputSchema,
  receiveInputSchema,
  receiveReplyInputSchema,
  receiveOutputSchema,
  registerInputSchema,
  registerOutputSchema,
  sendInputSchema,
  sendOutputSchema,
  whoamiOutputSchema,
  isDirectChildInputSchema,
  isDirectChildOutputSchema,
  type ShipReportOutput,
} from '@aeolus-fleet/common';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import type { MediaByteStream } from '../../domain/messaging/media-store.js';
import type { WakeReason, WakeStreamItem } from '../../domain/messaging/watch-wakeups.js';
import type { ShipReport } from '../../domain/registry/ship-report.js';
import { streamClosed, streamOpened, wakeSent } from '../telemetry/wake-streams.js';
import { readScheduleOf, scheduleTimingOf, schedulesPageOf } from './schedule-output.js';
import { listedPayloadOutputOf } from './listed-payload.js';

import {
  authenticatedProcedure,
  crewProcedure,
  okOrThrow,
  publicProcedure,
  router,
  scopedCrewProcedure,
  scopedProcedure,
} from './trpc.js';

/**
 * The bytes of a media file as a put takes them: a stream, read as it comes
 * and never held whole. JSON carries none, so a put reaches its use case
 * only through REST (ship-contract.ts, MEDIA_PUT).
 */
const mediaBytesSchema = z.custom<MediaByteStream>((value) => typeof value === 'object' && value !== null && Symbol.asyncIterator in value, {
  error: 'The bytes of a media file come as the request body of POST /api/v1/ship/putMedia: REST alone carries them',
});

/**
 * Ship procedures: the ship contract. `register` takes the ship's id and
 * secret and returns a crew token; every later call carries that token as
 * `Authorization: Bearer` (ADR 0015), or as the `crewToken` argument of an MCP
 * tool. REST and MCP map onto these (ship-contract.ts).
 *
 * Each description speaks to the agent crewing a ship, who reads it on every
 * call as an MCP tool or a REST operation: what the call does and its own
 * rules. When to make each call is the ship protocol's (ship-protocol.ts),
 * which no description repeats. It names the calls, never the door, since
 * both doors show it.
 */
export const shipRouter = router({
  /**
   * Claims the ship for the calling session, which reports where it runs. The
   * secret travels in the body, never as a bearer; the crew token comes back
   * once. Only a wrong ship id or secret counts against the client's limit, so
   * one address can start many sessions (ADR 0015); a client over it is
   * refused before its secret is even checked.
   */
  register: publicProcedure
    .meta({
      description: [
        'Claims your ship for this conversation, with the ship id and secret from your starting prompt',
        'and where you run: location { "kind": "DEVICE" }, "CLOUD" or "SERVER", or { "kind": "OTHER", "description": "..." },',
        'and the harness you run in: harness "claude-code", "claude-chat", "codex", "copilot", or another name; leave it out only when you cannot tell, and it shows as unknown.',
        'It answers with your crew token, and only this once.',
        'The secret works only here. A ship another session crews is refused (CONFLICT) until the operator releases it.',
      ].join(' '),
    })
    .use(({ ctx, next }) => {
      if (!ctx.registerFailures.hasRoom(ctx.clientKey)) {
        throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: 'Too many failed register attempts. Wait a minute.' });
      }
      return next();
    })
    .input(registerInputSchema)
    .output(registerOutputSchema)
    .mutation(async ({ ctx, input }) => {
      const claimed = await ctx.useCases.claimShip(input);
      if (!claimed.isOk && claimed.error.kind === 'WRONG_SHIP_ID_OR_SECRET') {
        ctx.registerFailures.count(ctx.clientKey);
      }
      return okOrThrow(claimed);
    }),

  /** The caller's ship: id, fleet, name and type. Any caller may ask about itself. */
  whoami: authenticatedProcedure
    .meta({
      description:
        'Tells you which ship you crew: its id, fleet, name and type. Other ships reach you by that name, or by your type.',
    })
    .output(whoamiOutputSchema)
    .query(async ({ ctx }) => okOrThrow(await ctx.useCases.whoami(ctx.caller))),

  isDirectChild: authenticatedProcedure
    .meta({ description: 'Checks whether the supplied ship id is currently your direct, active child. All other valid ids answer false.' })
    .input(isDirectChildInputSchema)
    .output(isDirectChildOutputSchema)
    .query(async ({ ctx, input }) => okOrThrow(await ctx.useCases.isDirectChild(ctx.caller, input))),

  /**
   * Sends a message from the calling ship, `argo` included, to a selector.
   * Answers with the message's id only once the message and its delivery are
   * stored (ADR 0003); a repeat of the idempotency key answers with the
   * original id.
   */
  send: scopedProcedure('messages:send')
    .meta({
      description: [
        'Sends a message from your ship. It answers with the messageId only once the message is stored:',
        'from then on it reaches its recipient, even one that is not running now.',
        'selector picks the recipient: one ship by name { "kind": "ship", "name": "..." } or by id { "kind": "ship", "shipId": "shp_..." },',
        'or any one ship of a type { "kind": "type", "type": "..." },',
        'or every other participant of a meeting you take part in { "kind": "meeting", "meetingId": "mtg_..." }: a contribution, one delivery each,',
        'which names no inReplyTo and is never forced, from a present person, the moderator or the holder of the mic (request it with requestMic),',
        'or with callId, an expected ship answers a call once without the mic, at most 64 KB. Answers have no individual delivery; one collected round reaches the moderator on close. Read all full answers in meeting.',
        'or every ship carrying every value of a label selection { "kind": "label", "valueIds": ["lbv_..."] }, never you: one delivery for every ship of it,',
        'refused whole when one of them is out of your reach; learn a value\'s id with fleet_findLabelValue.',
        'inReplyTo, for an answer, is the messageId of the message you answer: the message id, not the delivery id.',
        'payload is text of at most 256 KB: a reference to the content and an instruction, not the content itself.',
        'contentType is text/plain unless you say otherwise.',
        'model is the exact model id you run now, such as claude-opus-5-5: state it on every send, as it is now, even after a switch. A send without it is refused (BAD_REQUEST); only argo, the operator, states none.',
        'Code that runs no model, such as a script, states its package or name and the version it runs, such as nightly-report@1.4.0.',
        'idempotencyKey is a new unique string for every message. Reuse one only to retry the same send after an error or a lost answer:',
        'the retry answers with the original messageId instead of sending twice, and a different send with a used key is refused (CONFLICT).',
        'isForced: true sends a forced message, one that changes or stops what the recipient is doing now: its delivery comes before every other and stops the recipient\'s current turn, best effort.',
        'It needs the messages:force scope (FORBIDDEN without it).',
        'media, optional, names 1 to 10 media files, each once, in order: each one you put with putMedia, or one a message you sent or received names. The payload may then be empty: an image on its own.',
        'A gateway MCP tool reply (application/vnd.aeolus.mcp-result+json; name=<tool>) names the request in inReplyTo and its files in media in part order.',
        'Each file becomes a part in the JSON payload, such as {"type":"resource_link","uri":"aeolus-media:med_01m3tbfspe96yf1rnr4ank0001","mimeType":"application/pdf","name":"report.pdf"}. A file-free result over 256 KB links to one result.json file with the full result.',
        "Callers fetch the bytes through POST /api/v1/ship/media using the reply's messageId and the linked mediaId.",
        'A file that is not one you may name is refused MEDIA_NOT_FOUND, the same for every cause, and nothing is sent.',
      ].join(' '),
      requiredOfCrews: ['model'],
    })
    .input(sendInputSchema)
    .output(sendOutputSchema)
    .mutation(async ({ ctx, input }) => okOrThrow(await ctx.useCases.sendMessage(ctx.caller, input))),

  /** Fetches the bytes of a file through the message that names it (decision 0076). */
  media: scopedProcedure('messages:receive')
    .meta({
      description: [
        'Fetches a media file named by a message you may read. REST alone answers the bytes, as a download.',
        "For a gateway MCP tool result, use the reply's messageId and the mediaId from its aeolus-media:<mediaId> resource_link.",
      ].join(' '),
    })
    .input(downloadInputSchema)
    .query(async ({ ctx, input }) => okOrThrow(await ctx.useCases.fetchMedia(ctx.caller, input))),

  /**
   * Puts a media file in the caller's fleet (decision 0076). Its bytes come
   * as a stream, which REST alone carries (ship-contract.ts, MEDIA_PUT): no
   * JSON call and no MCP tool offers it.
   */
  putMedia: scopedProcedure('messages:send')
    .meta({
      description: [
        'Puts a media file in your fleet: any file of at most 25 MB, such as an image, a PDF or audio. It answers with the mediaId only once every byte is stored.',
        'Over REST alone: POST /api/v1/ship/putMedia with the bytes of the file as the request body, as they are.',
        'Content-Type is the content type of the file, such as image/png. Content-Length must state the exact length you send. Under HTTP framing, bytes beyond Content-Length are outside the request body.',
        'Idempotency-Key is a new unique string for every file. Reuse one only to put the same file again after an error or a lost answer:',
        'the same bytes, content type and name then answer the original mediaId and store nothing, and another file with a used key is refused (CONFLICT, IDEMPOTENCY_KEY_REUSED).',
        'Aeolus-Media-Name, optional, is the name of the file, at most 255 characters, percent-encoded as UTF-8: every reader of a message that names the file reads its name, so keep client data out of it.',
        "A refusal stores nothing: MEDIA_TOO_LARGE for a file over 25 MB, MEDIA_STORAGE_LIMIT when the fleet's media bytes with the file would pass its media storage limit, MEDIA_NOT_AVAILABLE on a server that takes no media,",
        'MEDIA_LENGTH_MISMATCH when the body ends before the stated length and a response can still be sent, MEDIA_STORE_UNAVAILABLE when the file could not be stored now: put it again with the same Idempotency-Key.',
        'It needs the messages:send scope (FORBIDDEN without it).',
      ].join(' '),
    })
    .input(putMediaInputSchema.extend({ bytes: mediaBytesSchema }))
    .output(putMediaOutputSchema)
    .mutation(async ({ ctx, input }) => okOrThrow(await ctx.useCases.putMedia(ctx.caller, input))),

  grantOutsideCallDelegation: scopedCrewProcedure('messages:send')
    .meta({ description: 'Grants an agent authority to answer for a registered outside call. Only the responsible person may grant it.' })
    .input(outsideCallDelegationInputSchema)
    .output(outsideCallDelegationOutputSchema)
    .mutation(async ({ ctx, input }) => okOrThrow(await ctx.useCases.changeOutsideCallDelegation(ctx.crew, { ...input, isGranted: true }))),

  revokeOutsideCallDelegation: scopedCrewProcedure('messages:send')
    .meta({ description: 'Revokes an agent’s authority to answer for a registered outside call. Only the responsible person may revoke it.' })
    .input(outsideCallDelegationInputSchema)
    .output(outsideCallDelegationOutputSchema)
    .mutation(async ({ ctx, input }) => okOrThrow(await ctx.useCases.changeOutsideCallDelegation(ctx.crew, { ...input, isGranted: false }))),

  registerOutsideCall: scopedCrewProcedure('messages:receive')
    .meta({ description: 'Registers an outside call under the crew of the original delivery recipient. The original delivery must name the calling ship as sender and still await handling. Retry with the same call ID and origin.' })
    .input(registerOutsideCallInputSchema)
    .output(registerOutsideCallOutputSchema)
    .mutation(async ({ ctx, input }) => okOrThrow(await ctx.useCases.registerOutsideCall(ctx.crew, input))),

  sendOutsideConfirmation: scopedCrewProcedure('messages:send')
    .meta({ description: 'Sends the initial confirmation to the calling ship of a registered outside call. Retry with exactly the same fields and key.' })
    .input(sendOutsideConfirmationInputSchema)
    .output(sendOutsideConfirmationOutputSchema)
    .mutation(async ({ ctx, input }) => okOrThrow(await ctx.useCases.sendOutsideConfirmation(ctx.crew, input))),

  resolveOutsideConfirmation: scopedCrewProcedure('messages:send')
    .meta({ description: 'Returns your confirmation identity by send key or durably seals an unused key.' })
    .input(resolveOutsideConfirmationInputSchema)
    .output(resolveOutsideConfirmationOutputSchema)
    .mutation(async ({ ctx, input }) => okOrThrow(await ctx.useCases.resolveOutsideConfirmation(ctx.crew, input))),

  advanceOutsideConfirmation: scopedCrewProcedure('messages:send')
    .meta({ description: 'Closes the previous outside confirmation and sends the next question to its addressed ship’s immediate owner. Retry with exactly the same fields and key.' })
    .input(advanceOutsideConfirmationInputSchema)
    .output(advanceOutsideConfirmationOutputSchema)
    .mutation(async ({ ctx, input }) => okOrThrow(await ctx.useCases.advanceOutsideConfirmation(ctx.caller, input))),

  withdrawOutsideConfirmation: scopedCrewProcedure('messages:send')
    .meta({ description: 'Closes a confirmation you sent and returns its durable withdrawal receipt. Retry with the same question and message IDs.' })
    .input(withdrawOutsideConfirmationInputSchema)
    .output(withdrawOutsideConfirmationOutputSchema)
    .mutation(async ({ ctx, input }) => okOrThrow(await ctx.useCases.withdrawOutsideConfirmation(ctx.crew, input))),

  /**
   * Asks one ship a question (docs/design/ask-and-step): the question's
   * fields, checked by common's schema; core builds its JSON and content type
   * and sends it as `send` does, answering once it is stored.
   */
  ask: scopedProcedure('messages:send')
    .meta({
      description: [
        'Asks one ship a question, as a message of the question content type that the fleet builds from these fields: no JSON to write.',
        'selector is that one ship, by name { "kind": "ship", "name": "..." } or by id { "kind": "ship", "shipId": "shp_..." }.',
        'id is a new uuid you make for the question and keep: an answer names it, and withdraw takes it.',
        'title says what to decide; context what it takes to answer, may be empty;',
        'options are numbered choices { "key": 1, "label": "...", "detail": "..." }, each key a positive whole number of its own, detail optional;',
        'pick is optional; when given, { "option": <a key>, "why": "..." } is the option you would choose and why.',
        'media, optional, names 1 to 10 media files as on send, such as a mockup the question is about: one you may not name is refused MEDIA_NOT_FOUND, and nothing is sent.',
        'A field that breaks these rules is refused (BAD_REQUEST) naming it, and nothing is sent: correct it and call again.',
        'It answers with the messageId once the question is stored, as send does: an answer comes as a reply to it (inReplyTo).',
        'model and idempotencyKey are as on send: after an error or a lost answer, call again with the same id, fields, selector and key, and get the original messageId.',
      ].join(' '),
      requiredOfCrews: ['model'],
    })
    .input(askInputSchema)
    .output(sendOutputSchema)
    .mutation(async ({ ctx, input }) => {
      const { selector, model, idempotencyKey, media, ...question } = input;
      return okOrThrow(await ctx.useCases.sendFormattedMessage(ctx.caller, { selector, model, idempotencyKey, media, message: { kind: 'question', question } }));
    }),

  /**
   * Asks one ship for a step only a human can do (docs/design/ask-and-step):
   * the step's fields, checked by common's schema; core builds its JSON and
   * content type and sends it as `send` does.
   */
  step: scopedProcedure('messages:send')
    .meta({
      description: [
        'Asks one ship for a step only a human can do, as a message of the step content type that the fleet builds from these fields: no JSON to write.',
        'selector is that one ship, by name { "kind": "ship", "name": "..." } or by id { "kind": "ship", "shipId": "shp_..." }.',
        'id is a new uuid you make for the step and keep: its outcome names it, and withdraw takes it.',
        'title says what to do; why why it is needed, may be empty; link, optional, the http(s) URL where it is done.',
        'media, optional, names 1 to 10 media files as on send, such as a mockup the step is about: one you may not name is refused MEDIA_NOT_FOUND, and nothing is sent.',
        'A field that breaks these rules is refused (BAD_REQUEST) naming it, and nothing is sent: correct it and call again.',
        'It answers with the messageId once the step is stored, as send does: its outcome comes as a reply to it (inReplyTo).',
        'model and idempotencyKey are as on send: after an error or a lost answer, call again with the same id, fields, selector and key, and get the original messageId.',
      ].join(' '),
      requiredOfCrews: ['model'],
    })
    .input(stepInputSchema)
    .output(sendOutputSchema)
    .mutation(async ({ ctx, input }) => {
      const { selector, model, idempotencyKey, media, ...step } = input;
      return okOrThrow(await ctx.useCases.sendFormattedMessage(ctx.caller, { selector, model, idempotencyKey, media, message: { kind: 'step', step } }));
    }),

  /**
   * Withdraws a question or step the caller sent (docs/design/ask-and-step):
   * core builds the existing withdrawal message and sends it as `send` does.
   * Stored outside-call confirmations use withdrawOutsideConfirmation. For
   * other questions and steps the recipient decides whether it applies.
   */
  withdraw: scopedProcedure('messages:send')
    .meta({
      description: [
        'Withdraws a question or step you asked, as a withdrawal message the fleet builds: no JSON to write.',
        'selector is the ship you asked, as you named it to ask, by name { "kind": "ship", "name": "..." } or by id { "kind": "ship", "shipId": "shp_..." }.',
        'target is { "kind": "question", "questionId": "<its uuid>" } or { "kind": "step", "stepId": "<its uuid>" }.',
        'Use withdrawOutsideConfirmation for a stored outside-call confirmation.',
        'For other questions and steps, the ship you asked shows it withdrawn while it is open, and keeps an answer or outcome already sent.',
        'It answers with the messageId once the withdrawal is stored, as send does.',
        'model is as on send. idempotencyKey is a new key, not the one you asked with; after an error or a lost answer, call again with the same target, selector and key.',
      ].join(' '),
      requiredOfCrews: ['model'],
    })
    .input(withdrawInputSchema)
    .output(sendOutputSchema)
    .mutation(async ({ ctx, input }) => {
      const { selector, model, idempotencyKey, target } = input;
      return okOrThrow(await ctx.useCases.sendFormattedMessage(ctx.caller, { selector, model, idempotencyKey, message: { kind: 'withdrawal', target } }), 'RESERVED_CONTENT_TYPE');
    }),

  openCall: scopedProcedure('messages:send')
    .meta({ description: 'The moderator opens one call, with question, excludedShipIds and a future deadline, five minutes by default. Every participant receives it; expected ships answer once via send with callId, without the mic. Ships awaiting crew are silent at once; unanswered ships become silent at the deadline. One collected round result reaches the moderator when all have answered or are silent. Late answers remain readable outside the closed round while the meeting and participation are open. Its answers are all inline up to 256 KB, otherwise one meeting/call reference with counts for reading the complete round in meeting. idempotencyKey retries return the same callId; agent crews state model.', requiredOfCrews: ['model'] })
    .input(openCallInputSchema)
    .output(openCallOutputSchema)
    .mutation(async ({ ctx, input }) => okOrThrow(await ctx.useCases.openCall(ctx.caller, input))),

  closeCall: scopedProcedure('messages:send')
    .meta({ description: 'A present person closes the named call separately from speaking. Pending ships are marked not asked, preserving answers and recorded silence. The moderator gets one collected round; repeated closes of that call store nothing. Joining and ordinary contributions leave the call open.' })
    .input(closeCallInputSchema)
    .output(meetingChangedOutputSchema)
    .mutation(async ({ ctx, input }) => {
      okOrThrow(await ctx.useCases.closeCall(ctx.caller, input));
      return {};
    }),

  /**
   * Opens a meeting of the calling ship and the ships it invites, owned and
   * moderated by the caller (decision 0061). Answers with the meeting's id
   * only once the meeting and every added notice are stored.
   */
  openMeeting: scopedProcedure('meetings:open')
    .meta({
      description: [
        'Needs meetings:open. Opens a meeting: you own and moderate it, and every ship you invite takes part.',
        'ships invites ships by id { "shipId": "shp_..." } or by name { "name": "..." }; valueIds invites the ships carrying every one of those label values.',
        'You must reach every invitee by send, or nothing is opened (NOT_REACHABLE); inside, participants reach each other whatever their own reach.',
        'goal is optional short text, trimmed and at most 200 characters; endsAt is an optional future UTC timestamp. Core ends the meeting at endsAt even if its moderator is silent. endAfterCalls is an optional positive integer up to 2147483647: core ends the meeting after that many calls close.',
        'Each invitee gets a message from you of application/vnd.aeolus.meeting.added+json naming the meeting, its goal, owner, moderator and participants.',
        'Contribute with send and the selector { "kind": "meeting", "meetingId": "mtg_..." }.',
        'model is the exact model id you run now, as on send. idempotencyKey is a new unique string for every meeting:',
        'a retry with it answers the same meetingId, and another request with a used key is refused (CONFLICT).',
      ].join(' '),
      requiredOfCrews: ['model'],
    })
    .input(openMeetingInputSchema)
    .output(openMeetingOutputSchema)
    .mutation(async ({ ctx, input }) => okOrThrow(await ctx.useCases.openMeeting(ctx.caller, input))),

  /**
   * A meeting the caller takes part in, with its participants as they are
   * now and a page of what was said so far, newest first (decision 0061).
   */
  meeting: scopedProcedure('messages:receive')
    .meta({
      description: [
        'For a meeting you take part in, by its meetingId: its title, goal, endsAt, owner and moderator, when it opened and ended,',
        'each participant with its kind and status (crewed or awaitingCrew), its mic (holder, null while free; pattern; requests oldest first),',
        "and what was said so far, newest first. The call is the latest round unless you pass callId to read a particular round, including a delayed notice's reference,",
        'a page at a time: pass the nextCursor it answers as cursor for the page before. A late or rejoined participant reads here what it missed.',
        'The meeting includes closedCalls, the number of its closed calls. The call includes its question and number (1 for the first call), independently of the contribution page. The question is null only for old calls whose opening question could not be recovered.',
        'The call includes a progress page of expected ships with delivered, acknowledged, answered, late or silent progress, delivery and acknowledgement times, current crew status and a reported busy or idle turn for a pushed session. Pass progressCursor and progressLimit independently of contributions, 20 by default and at most 100. Keep callId when continuing a round.',
        'A meeting you take no part in is refused as one that does not exist (NOT_FOUND).',
      ].join(' '),
    })
    .input(meetingInputSchema)
    .output(meetingOutputSchema)
    .query(async ({ ctx, input }) => {
      const read = okOrThrow(await ctx.useCases.readMeeting(ctx.caller, { meetingId: input.meetingId, callId: input.callId, progressCursor: input.progressCursor, progressLimit: input.progressLimit, cursor: input.cursor, limit: input.limit ?? PAGE_SIZE_DEFAULT }));
      return {
        ...read,
        call: read.call === null ? null : { ...read.call, progress: { ...read.call.progress, items: read.call.progress.items.map((item) => ({ ...item, deliveredAt: item.deliveredAt?.toISOString() ?? null, acknowledgedAt: item.acknowledgedAt?.toISOString() ?? null })) }, deadline: read.call.deadline.toISOString(), openedAt: read.call.openedAt.toISOString(), closedAt: read.call.closedAt?.toISOString() ?? null, lateAnswers: read.call.lateAnswers.map((item) => ({ ...item, ...listedPayloadOutputOf(item.payload), sentAt: item.sentAt.toISOString() })), answers: read.call.answers.map((item) => ({ ...item, ...listedPayloadOutputOf(item.payload), sentAt: item.sentAt.toISOString() })) },
        openedAt: read.openedAt.toISOString(),
        endedAt: read.endedAt?.toISOString() ?? null,
        endsAt: read.endsAt?.toISOString() ?? null,
        mic: { ...read.mic, requests: read.mic.requests.map((request) => ({ ...request, requestedAt: request.requestedAt.toISOString(), words: request.words === undefined ? undefined : { ...request.words, ...listedPayloadOutputOf(request.words.payload) } })) },
        contributions: { ...read.contributions, items: read.contributions.items.map((item) => ({ ...item, ...listedPayloadOutputOf(item.payload), sentAt: item.sentAt.toISOString() })) },
      };
    }),

  /** The crew's readable meeting envelopes, bounded at the shared input schema. */
  meetings: scopedCrewProcedure('messages:receive')
    .meta({ description: `Needs messages:receive. Lists the meetings you take part in, including those you left or were revoked from, open first, newest opened first in each section. Each envelope says where you stand, without contributions. At most ${MEETINGS_PAGE_SIZE_MAX} per page, ${MEETINGS_PAGE_SIZE_DEFAULT} unless you pass limit. Pass nextCursor back unchanged as cursor; null means the last page. A meeting ending while you page may appear again: keep the later row by id. Changes nothing.` })
    .input(meetingsInputSchema)
    .output(meetingsOutputSchema)
    .query(async ({ ctx, input }) => {
      const page = okOrThrow(await ctx.useCases.listMeetings(ctx.crew, input));
      return { ...page, items: page.items.map((entry) => ({
        ...entry, openedAt: entry.openedAt.toISOString(), endedAt: entry.endedAt?.toISOString() ?? null,
        lastContributionAt: entry.lastContributionAt?.toISOString() ?? null,
      })) };
    }),

  /** Puts the caller on its meeting's mic list (decision 0061, M8); first in line, a free mic goes to it at once. */
  requestMic: scopedProcedure('messages:send')
    .meta({
      description: [
        'Requests the mic of a meeting you take part in: the moderator and a present person need no mic to contribute.',
        'You join the back of the list with the time of your request; one request per ship (CONFLICT for a second, or while you hold it).',
        'The moderator gives the mic, or it goes to the oldest request when the moderator set fifo.',
        'Optional payload (at most 64 KB), contentType (default text/plain) and model queue words checked now as a contribution, keeping this crew as their sender.',
        'When the mic arrives those words are contributed and the mic released together: caller.kind said with messageId now, or a mic notice with messageId later.',
        'Withdraw removes the words; if the meeting ends first, its notice identifies your unsaidRequest and the meeting read keeps the words.',
        'When you get it, the moderator sends you a message of application/vnd.aeolus.meeting.mic+json naming the meeting. The moderator needs no mic (BAD_REQUEST).',
      ].join(' '),
    })
    .input(requestMicInputSchema)
    .output(requestMicOutputSchema)
    .mutation(async ({ ctx, input }) => {
      const response = okOrThrow(await ctx.useCases.changeMic(ctx.caller, { meetingId: input.meetingId, change: { kind: 'request', payload: input.payload, contentType: input.contentType, model: input.model } }));
      if (response === undefined) {
        throw new Error('A mic request did not return its queue');
      }
      return { ...response, mic: { ...response.mic, requests: response.mic.requests.map((request) => ({ ...request, requestedAt: request.requestedAt.toISOString(), words: request.words === undefined ? undefined : { ...request.words, ...listedPayloadOutputOf(request.words.payload) } })) } };
    }),

  /** Takes the caller's request off its meeting's mic list (decision 0061, M8). */
  withdrawMicRequest: scopedProcedure('messages:send')
    .meta({ description: 'Withdraws your request for the mic of a meeting: you leave the list. CONFLICT when you have no request.' })
    .input(meetingIdInputSchema)
    .output(meetingChangedOutputSchema)
    .mutation(async ({ ctx, input }) => {
      okOrThrow(await ctx.useCases.changeMic(ctx.caller, { meetingId: input.meetingId, change: { kind: 'withdraw' } }));
      return {};
    }),

  /** The holder frees the mic of its meeting (decision 0061, M10). */
  releaseMic: scopedProcedure('messages:send')
    .meta({
      description: [
        'Releases the mic of a meeting you hold it in: say you no longer need it once you are done. It never frees by itself.',
        'With fifo set, it goes on to the oldest request. To speak again, request it again. CONFLICT when you do not hold it.',
      ].join(' '),
    })
    .input(meetingIdInputSchema)
    .output(meetingChangedOutputSchema)
    .mutation(async ({ ctx, input }) => {
      okOrThrow(await ctx.useCases.changeMic(ctx.caller, { meetingId: input.meetingId, change: { kind: 'release' } }));
      return {};
    }),

  /** The moderator gives the mic of its meeting to a participant (decision 0061, M9). */
  giveMic: scopedProcedure('messages:send')
    .meta({
      description: [
        'For the moderator: gives the mic of the meeting to the participant shipId, on the list or not, straight from its holder if one holds it.',
        'That ship leaves the list and is told by a message from you of application/vnd.aeolus.meeting.mic+json.',
        'FORBIDDEN for a ship that does not moderate; NOT_FOUND for a ship that takes no part.',
      ].join(' '),
    })
    .input(meetingShipInputSchema)
    .output(meetingChangedOutputSchema)
    .mutation(async ({ ctx, input }) => {
      okOrThrow(await ctx.useCases.changeMic(ctx.caller, { meetingId: input.meetingId, change: { kind: 'give', shipId: input.shipId } }));
      return {};
    }),

  /** The moderator takes the mic of its meeting back from its holder (decision 0061, M10). */
  takeMic: scopedProcedure('messages:send')
    .meta({
      description: [
        'For the moderator: takes the mic of the meeting back from its holder, as when it is never released or its session is gone.',
        'With fifo set, it goes on to the oldest request. CONFLICT while the mic is free; FORBIDDEN for a ship that does not moderate.',
      ].join(' '),
    })
    .input(meetingIdInputSchema)
    .output(meetingChangedOutputSchema)
    .mutation(async ({ ctx, input }) => {
      okOrThrow(await ctx.useCases.changeMic(ctx.caller, { meetingId: input.meetingId, change: { kind: 'take' } }));
      return {};
    }),

  /** The moderator sets how its meeting's free mic passes (decision 0061, M9). */
  setMicPattern: scopedProcedure('messages:send')
    .meta({
      description: [
        'For the moderator: sets how the free mic of the meeting passes. moderator (the default): you give it to whom you like;',
        'fifo: a free mic goes to the oldest request at once, and a ship that requests again after speaking makes it a round robin.',
        'The holder keeps the mic either way. FORBIDDEN for a ship that does not moderate.',
      ].join(' '),
    })
    .input(setMicPatternInputSchema)
    .output(meetingChangedOutputSchema)
    .mutation(async ({ ctx, input }) => {
      okOrThrow(await ctx.useCases.changeMic(ctx.caller, { meetingId: input.meetingId, change: { kind: 'setPattern', pattern: input.pattern } }));
      return {};
    }),

  /** The owner adds ships to its open meeting later (decision 0061, M5, M6, M13). */
  addToMeeting: scopedProcedure('messages:send')
    .meta({
      description: [
        'For the owner: adds ships to the meeting, by id { "shipId": "shp_..." } or name { "name": "..." } in ships, and by a label selection in valueIds, as openMeeting names them.',
        'You must reach each one by send, or none is added (NOT_REACHABLE). A ship that left or was revoked comes back with its right; one present stays as it is.',
        'Each added ship gets a message from you of application/vnd.aeolus.meeting.added+json, its deliveries from joining on, and reads what was said so far with meeting.',
        'model is the exact model id you run now, as on send.',
      ].join(' '),
      requiredOfCrews: ['model'],
    })
    .input(addToMeetingInputSchema)
    .output(meetingChangedOutputSchema)
    .mutation(async ({ ctx, input }) => {
      okOrThrow(await ctx.useCases.addToMeeting(ctx.caller, input));
      return {};
    }),

  /** A participant leaves its meeting, keeping its right to rejoin (decision 0061, M13). */
  leaveMeeting: scopedProcedure('messages:send')
    .meta({
      description: [
        'Leaves a meeting you take part in: contributions no longer reach you and your mic request goes. You keep your right: rejoin with rejoinMeeting.',
        'The owner cannot leave (CONFLICT): transfer the meeting first. A moderator that leaves gives the moderatorship to the owner.',
      ].join(' '),
    })
    .input(meetingIdInputSchema)
    .output(meetingChangedOutputSchema)
    .mutation(async ({ ctx, input }) => {
      okOrThrow(await ctx.useCases.changeMeeting(ctx.caller, { meetingId: input.meetingId, change: { kind: 'leave' } }));
      return {};
    }),

  /** A ship rejoins, or a person joins for the first time, checked on owner reach. */
  rejoinMeeting: scopedProcedure('messages:send')
    .meta({
      description: [
        'Rejoins a meeting you left; a person ship also joins for the first time without an invitation. Deliveries reach you from now on, and meeting reads what you missed.',
        "Checked on the owner's reach of your ship (NOT_REACHABLE). Refused once the owner revoked your right (FORBIDDEN), and while you take part (CONFLICT).",
      ].join(' '),
    })
    .input(meetingIdInputSchema)
    .output(meetingChangedOutputSchema)
    .mutation(async ({ ctx, input }) => {
      okOrThrow(await ctx.useCases.changeMeeting(ctx.caller, { meetingId: input.meetingId, change: { kind: 'rejoin' } }));
      return {};
    }),

  /** The owner revokes a ship's right to its meeting (decision 0061, M13). */
  revokeFromMeeting: scopedProcedure('messages:send')
    .meta({ description: 'For the owner: takes the ship shipId out of the meeting and its right with it. It cannot rejoin; only you adding it again brings it back. The owner is never revoked.' })
    .input(meetingShipInputSchema)
    .output(meetingChangedOutputSchema)
    .mutation(async ({ ctx, input }) => {
      okOrThrow(await ctx.useCases.changeMeeting(ctx.caller, { meetingId: input.meetingId, change: { kind: 'revoke', shipId: input.shipId } }));
      return {};
    }),

  /** The owner transfers its meeting to another participant (decision 0061, M2). */
  transferMeeting: scopedProcedure('messages:send')
    .meta({ description: "For the owner: makes the participant shipId the owner of the meeting. From then on its reach decides who is added and who rejoins; you may then leave." })
    .input(meetingShipInputSchema)
    .output(meetingChangedOutputSchema)
    .mutation(async ({ ctx, input }) => {
      okOrThrow(await ctx.useCases.changeMeeting(ctx.caller, { meetingId: input.meetingId, change: { kind: 'transfer', shipId: input.shipId } }));
      return {};
    }),

  /** The owner names the moderator of its meeting (decision 0061, M3). */
  nameModerator: scopedProcedure('messages:send')
    .meta({ description: 'For the owner: makes the participant shipId the moderator of the meeting. It needs no mic, so a mic it held is freed and its request goes.' })
    .input(meetingShipInputSchema)
    .output(meetingChangedOutputSchema)
    .mutation(async ({ ctx, input }) => {
      okOrThrow(await ctx.useCases.changeMeeting(ctx.caller, { meetingId: input.meetingId, change: { kind: 'nameModerator', shipId: input.shipId } }));
      return {};
    }),

  /** The owner, moderator or a present person ends its meeting. */
  endMeeting: scopedProcedure('messages:send')
    .meta({
      description: [
        'For the owner, moderator or a present person: ends the meeting. Every other participant gets a message from you of application/vnd.aeolus.meeting.ended+json naming it.',
        'It then takes no contributions, participants or mic changes; deliveries pending still arrive, and every former participant reads it with meeting.',
      ].join(' '),
    })
    .input(meetingIdInputSchema)
    .output(meetingChangedOutputSchema)
    .mutation(async ({ ctx, input }) => {
      okOrThrow(await ctx.useCases.changeMeeting(ctx.caller, { meetingId: input.meetingId, change: { kind: 'end' } }));
      return {};
    }),

  /**
   * Schedules a message that core sends at its time as the caller (decision
   * 0062): a whole send input, checked now as a send, and its reach now.
   * Answers the schedule's id once it is stored.
   */
  schedule: scopedProcedure('messages:send')
    .meta({
      description: [
        'Needs messages:send, and messages:force when isForced. Schedules a message that the fleet sends as you at its times, even while your ship has no crew:',
        'a whole send input (selector of a ship by id or name, a type, or a label selection { "kind": "label", "valueIds": ["lbv_..."] }; payload; contentType; inReplyTo; isForced), stored as given, and a timing:',
        '{ "kind": "once", "at": "<ISO 8601 instant with its offset>" } in the future;',
        '{ "kind": "every", "every": "<ISO 8601 duration such as PT6H>" }, from start or else one interval after now;',
        'or { "kind": "cron", "cron": "<five fields such as 0 9 * * MON-FRI>", "timeZone": "<IANA zone, UTC by default>" }, a wall time summer time skips sending at the first valid minute after it, a doubled one once.',
        'every and cron take optional start and end (instants with their offset) and count (the number of messages it sends), either of the last two ending it.',
        'You must reach the selector by send now, and at each send time it is checked again as a send by you then (scopes, reach, the daily message limit); a label selection resolves at each send time into the ships carrying every value then, and you must reach each of them.',
        'onRefused says what a refused send time does: skip (default) records it and goes on to the next send time; retry tries again each pass until retryWindow (ISO 8601 duration from the send time, PT1H by default) ends, then skips; pause records it and pauses the schedule.',
        'onMissed says what a send time the fleet reaches later than grace (ISO 8601 duration, PT5M by default) does: each (default) sends every missed one, oldest first, at most 100 a pass; once sends only the latest; skip sends none; each one not sent is recorded.',
        'The message names scheduleId and sendTime, beside the contentType you picked. model is the exact model id you run now; the message states it.',
        'idempotencyKey is a new unique string for every schedule: a retry with it answers the same scheduleId, and another request with a used key is refused (CONFLICT).',
      ].join(' '),
      requiredOfCrews: ['model'],
    })
    .input(scheduleInputSchema)
    .output(scheduleOutputSchema)
    .mutation(async ({ ctx, input }) =>
      okOrThrow(
        await ctx.useCases.scheduleMessage(ctx.caller, {
          selector: input.selector,
          payload: input.payload,
          idempotencyKey: input.idempotencyKey,
          timing: scheduleTimingOf(input.timing),
          ...(input.contentType === undefined ? {} : { contentType: input.contentType }),
          ...(input.model === undefined ? {} : { model: input.model }),
          ...(input.inReplyTo === undefined ? {} : { inReplyTo: input.inReplyTo }),
          ...(input.isForced === undefined ? {} : { isForced: input.isForced }),
          ...(input.onRefused === undefined ? {} : { onRefused: input.onRefused }),
          ...(input.retryWindow === undefined ? {} : { retryWindow: input.retryWindow }),
          ...(input.onMissed === undefined ? {} : { onMissed: input.onMissed }),
          ...(input.grace === undefined ? {} : { grace: input.grace }),
        }),
      ),
    ),

  /** The caller's own schedules, newest first, a page at a time (decision 0062). */
  schedules: scopedProcedure('messages:send')
    .meta({
      description: [
        'Your schedules, newest first, without their payloads: each with its state (active, paused, ended, cancelled), timing, strategies, next send time',
        'and last outcome: the message it sent, the code a send time was refused with, or a send time missed, each with its send time.',
        'Active and paused ones unless states names others, such as ["ended"] to read how a schedule ended.',
        'A page at a time: pass the nextCursor it answers as cursor for the next page.',
      ].join(' '),
    })
    .input(schedulesInputSchema)
    .output(schedulesOutputSchema)
    .query(async ({ ctx, input }) =>
      schedulesPageOf(
        okOrThrow(
          await ctx.useCases.listSchedules(ctx.caller, {
            shipId: ctx.caller.shipId,
            limit: input.limit ?? PAGE_SIZE_DEFAULT,
            ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
            ...(input.states === undefined ? {} : { states: input.states }),
          }),
        ),
      ),
    ),

  /** Reads the calling crew's own schedule, including its payload (decision 0062). */
  readSchedule: scopedCrewProcedure('messages:send')
    .meta({
      description: [
        'Read one of your own schedules by scheduleId in any state. Needs messages:send.',
        'Answers the fields schedules lists, plus its unsealed payload, original idempotencyKey and stated model, or null when none was stated.',
        "Another ship's schedule or an unknown id is refused SCHEDULE_NOT_FOUND. If the payload key is unavailable, the read is refused KEY_UNAVAILABLE.",
      ].join(' '),
    })
    .input(readScheduleInputSchema)
    .output(readScheduleOutputSchema)
    .query(async ({ ctx, input }) => readScheduleOf(okOrThrow(await ctx.useCases.readSchedule(ctx.crew, input), 'SCHEDULE_NOT_FOUND'))),

  /** Pauses one of the caller's schedules until it resumes it (decision 0062, S10). */
  pauseSchedule: scopedProcedure('messages:send')
    .meta({
      description: [
        'Pauses one of your schedules by its scheduleId: it sends nothing until you resume it. Pausing a paused one answers it paused again;',
        'an ended or cancelled one is refused (CONFLICT). A fleet manager may pause it too.',
      ].join(' '),
    })
    .input(pauseScheduleInputSchema)
    .output(pauseScheduleOutputSchema)
    .mutation(async ({ ctx, input }) => okOrThrow(await ctx.useCases.pauseSchedule(ctx.caller, input))),

  /** Resumes one of the caller's paused schedules, skipping the send times passed while paused (decision 0062, S10). */
  resumeSchedule: scopedProcedure('messages:send')
    .meta({
      description: [
        'Resumes one of your paused schedules by its scheduleId. The send times passed while it was paused are skipped: it goes on at its next send time after now,',
        'or ends (state ended) when it has none left. Resuming an active one answers it active again; an ended or cancelled one is refused (CONFLICT).',
      ].join(' '),
    })
    .input(resumeScheduleInputSchema)
    .output(resumeScheduleOutputSchema)
    .mutation(async ({ ctx, input }) => okOrThrow(await ctx.useCases.resumeSchedule(ctx.caller, input))),

  /** Cancels one of the caller's schedules: it sends nothing more (decision 0062). */
  cancelSchedule: scopedProcedure('messages:send')
    .meta({
      description: [
        'Cancels one of your schedules by its scheduleId: it sends nothing more. Cancelling a cancelled one answers it cancelled again; an ended one is refused (CONFLICT).',
        'There is no edit: cancel and schedule anew.',
      ].join(' '),
    })
    .input(cancelScheduleInputSchema)
    .output(cancelScheduleOutputSchema)
    .mutation(async ({ ctx, input }) => okOrThrow(await ctx.useCases.cancelSchedule(ctx.caller, input))),

  /**
   * Hands the crew up to `max` deliveries, 1 to 10, one by default: forced
   * ones first (decision 0040), then its own in flight, then the oldest
   * pending for its ship or its type. Answers at once, with none when none
   * is there: no call waits (decision 0072). A mutation: every delivery it
   * returns is claimed.
   */
  receive: scopedCrewProcedure('messages:receive')
    .meta({
      description: [
        'Hands you your next deliveries, up to max (1 to 10, one when left out), each with its message and its sender:',
        'senderLeaseId is the immutable authenticated sending lease, or null when no sending evidence was recorded. It is not the current sender lease or the receiving lease. Redelivery and full-message reads preserve it; null or a failed read cannot confirm a crew.',
        'senderShipId, senderName (the name to answer to), senderType, and senderStatus (awaitingCrew, crewed or retired) as it is now.',
        'A retired sender refuses a reply; its delivery is still yours to ack.',
        'A forced message, one to act on now, comes before every other.',
        'It answers at once: with none there it answers with none, and does not wait.',
        'Until you ack it a delivery stays yours: your next receive hands it to you again,',
        'and after four receives without an ack it goes to the operator as undeliverable.',
        'So you may see a deliveryId twice: treat it as the key of the work.',
      ].join(' '),
    })
    .input(receiveInputSchema)
    .output(receiveOutputSchema)
    .mutation(async ({ ctx, input }) => {
      const { deliveries } = okOrThrow(await ctx.useCases.receiveDeliveries(ctx.crew, { max: input?.max }));
      return { deliveries: deliveries.map((delivery) => ({ ...delivery, sentAt: delivery.sentAt.toISOString(), sendTime: delivery.sendTime?.toISOString() ?? null })) };
    }),

  /**
   * Receives the reply to one message the crew names, for a crew with many
   * requests open that waits on one of them: as receive does, one delivery
   * at most.
   */
  receiveReply: scopedCrewProcedure('messages:receive')
    .meta({
      description: [
        'Hands you the reply to one message: the oldest delivery whose message names messageId as its inReplyTo, with its message and its sender, as receive hands one.',
        'Use it when you sent several requests and wait for the answer to one. Your other deliveries stay where they are.',
        'It answers at once: with none there it answers with none, and does not wait.',
        'Until you ack it the reply stays yours: the next receiveReply or receive hands it to you again,',
        'and after four without an ack it goes to the operator as undeliverable.',
      ].join(' '),
    })
    .input(receiveReplyInputSchema)
    .output(receiveOutputSchema)
    .mutation(async ({ ctx, input }) => {
      const { deliveries } = okOrThrow(await ctx.useCases.receiveReply(ctx.crew, input));
      return { deliveries: deliveries.map((delivery) => ({ ...delivery, sentAt: delivery.sentAt.toISOString(), sendTime: delivery.sendTime?.toISOString() ?? null })) };
    }),

  /**
   * The computer side's receive (decision 0040), for the trierarch or the
   * plugin watcher, never the agent: takes up to `max` deliveries as
   * received, counting no attempt, forced ones first, then its own in
   * flight, and makes the
   * lease pushed until it ends. Answers at once, as receive does. A mutation: every
   * delivery it returns is the crew's.
   */
  pushReceive: scopedCrewProcedure('messages:receive')
    .meta({
      description: [
        'For the trierarch or the plugin watcher, not the agent: takes your next deliveries for the computer side, up to max (1 to 10, one when left out),',
        'each with its message, its sender as receive names it (senderStatus included), its state and its last hand-over number. A pending one becomes received: yours, with no attempt counted.',
        'Forced deliveries come first; then your own received or handed ones again, unchanged, so a restart loses nothing. It answers at once: with none there it answers with none, and does not wait.',
        'From your first pushReceive until your lease ends, the agent\'s plain receive answers nothing.',
        'Your first pushReceive may state waker, what wakes the ship: trierarch, pluginWatcher, personApp, gateway or adapter; the lease keeps the first one, and the ship\'s page shows it.',
        'With shouldSkipHanded true, handed deliveries are left out before max; received deliveries still return after a lost answer.',
        'With excluding, up to 1000 delivery ids, those of your own received or handed ones are left out before max, so past 10 held you reach the next.',
        'Report each hand-over to the agent with handed.',
      ].join(' '),
    })
    .input(pushReceiveInputSchema)
    .output(pushReceiveOutputSchema)
    .mutation(async ({ ctx, input }) => {
      const { deliveries } = okOrThrow(
        await ctx.useCases.pushReceiveDeliveries(ctx.crew, { max: input?.max, shouldSkipHanded: input?.shouldSkipHanded ?? false, excluding: input?.excluding ?? [], ...(input?.waker === undefined ? {} : { waker: input.waker }) }),
      );
      return { deliveries: deliveries.map((delivery) => ({ ...delivery, sentAt: delivery.sentAt.toISOString(), sendTime: delivery.sendTime?.toISOString() ?? null })) };
    }),

  /**
   * The computer side reports it handed a delivery to the agent, with its
   * hand-over number (decision 0040): a higher number counts one attempt,
   * a repeat changes nothing, and the fifth is answered undeliverable.
   */
  handed: scopedCrewProcedure('messages:receive')
    .meta({
      description: [
        'For the trierarch or the plugin watcher, not the agent: says you handed a delivery to the agent, with its hand-over number (1, 2, 3 and so on under your lease).',
        'A higher number than the last counts one attempt. The same number again, or a lower one, changes nothing: retry it freely after an error or a lost answer.',
        'It answers the state: handed, acknowledged when the agent already confirmed it, or undeliverable at the fifth attempt, when nothing may be handed.',
        'When a confirmed (acknowledged) message\'s turn died, hand it once more with isOnceMore: true and your next number:',
        'it stays acknowledged and counts no attempt. A message is handed once more only once.',
        'channel names how you handed it over, such as tmux, watcher, email or tools/call (1 to 32 of a-z, 0-9, /, . and -); the delivery\'s history shows it.',
      ].join(' '),
    })
    .input(handedInputSchema)
    .output(handedOutputSchema)
    .mutation(async ({ ctx, input }) => okOrThrow(await ctx.useCases.handOverDelivery(ctx.crew, input))),

  /**
   * The hooks report the turn that took an acknowledged delivery ended by
   * itself (decision 0040): handled. Reporting it again is OK.
   */
  handled: scopedCrewProcedure('messages:receive')
    .meta({
      description: [
        'For the plugin hooks or the trierarch, not the agent: says the turn that took an acknowledged delivery ended by itself, so it is handled.',
        'Pass its deliveryId (dlv_...). Again is fine. A delivery not acknowledged yet is refused: so a ping not answered with pong stays handed.',
        "Only the crew it was handed to reports it; a person ship's crew reports handled any delivery its ship acknowledged, whichever lease took it.",
      ].join(' '),
    })
    .input(handledInputSchema)
    .output(handledOutputSchema)
    .mutation(async ({ ctx, input }) => {
      okOrThrow(await ctx.useCases.reportHandled(ctx.crew, input));
      return {};
    }),

  /**
   * The hooks or the trierarch report the turn a confirmed message was handed
   * once more to died too (decision 0040): not handled, in Needs attention.
   */
  notHandled: scopedCrewProcedure('messages:receive')
    .meta({
      description: [
        'For the plugin hooks or the trierarch, not the agent: says the turn a confirmed message was handed once more to died too, so it is not handled.',
        'Pass its deliveryId (dlv_...). The operator sees it in Needs attention, to resend or dismiss. Again is fine.',
        'A delivery never handed once more is refused, except one handed and not confirmed that you judged unsafe to hand again,',
        'such as an outside call that may have run: report it with the reason, which is then required.',
      ].join(' '),
    })
    .input(notHandledInputSchema)
    .output(notHandledOutputSchema)
    .mutation(async ({ ctx, input }) => {
      okOrThrow(await ctx.useCases.reportNotHandled(ctx.crew, input));
      return {};
    }),

  /** Acknowledges a delivery the ship received: it is done. Acknowledging it again is OK. */
  ack: scopedCrewProcedure('messages:receive')
    .meta({
      description: [
        'Acknowledges a delivery: you take responsibility for it, and it is done; what you do next is your own business.',
        'Pass its deliveryId (dlv_...), not its messageId. Acknowledging it again is fine.',
        'Only the ship holding the delivery can ack it.',
      ].join(' '),
    })
    .input(ackInputSchema)
    .output(ackOutputSchema)
    .mutation(async ({ ctx, input }) => {
      okOrThrow(await ctx.useCases.acknowledgeDelivery(ctx.crew, input));
      return {};
    }),

  /**
   * Seen up to here (docs/design/exchange-read, E6, E7): a person ship's crew
   * acknowledges the other ship's plain deliveries to it up to one message,
   * in one transaction.
   */
  ackUpTo: scopedCrewProcedure('messages:receive')
    .meta({
      description: [
        "Needs messages:receive, and a person ship's crew. Marks your exchange with one other ship seen up to one of its messages to you:",
        'every delivery of the other ship\'s messages to your ship up to and including that messageId, pending, received or handed, is acknowledged at once, each with its event.',
        'Questions, steps, alerts and notices, and their withdrawals, replacements, answers and outcomes, stay as they are: each has its own way to be done.',
        'Answers how many it acknowledged; again changes nothing and answers 0.',
        'A message that is not the other ship\'s to your ship is refused as MESSAGE_NOT_FOUND; any other ship\'s crew as FORBIDDEN.',
      ].join(' '),
    })
    .input(ackUpToInputSchema)
    .output(ackUpToOutputSchema)
    .mutation(async ({ ctx, input }) => okOrThrow(await ctx.useCases.acknowledgeUpTo(ctx.crew, input))),

  /** A participant marks outstanding contribution deliveries read through one contribution, including pending, received and handed deliveries. */
  ackMeetingUpTo: scopedCrewProcedure('messages:receive')
    .meta({ description: 'Marks your meeting read up to and including messageId: acknowledges your outstanding contribution deliveries, pending, received or handed, in one transaction with one MeetingReadUpTo event. Calls, mic, added and ended notices stay as they are. Former participants may mark read too. Answers how many were acknowledged; repeating changes nothing and answers 0. Refuses a stranger as NOT_FOUND, or a cutoff that is not a contribution in the meeting as MESSAGE_NOT_FOUND.' })
    .input(ackMeetingUpToInputSchema)
    .output(ackMeetingUpToOutputSchema)
    .mutation(async ({ ctx, input }) => okOrThrow(await ctx.useCases.acknowledgeMeetingUpTo(ctx.crew, input))),

  /**
   * Answers a ping the ship received: acknowledges it and marks the session
   * seen at that moment, so the operator sees the ship's model is working.
   */
  pong: scopedCrewProcedure('messages:receive')
    .meta({
      description: [
        `Answers a ping: a delivery whose contentType is ${PING_CONTENT_TYPE}.`,
        'Pass its deliveryId (dlv_...). Call pong instead of ack: it acknowledges the ping and tells the operator your session is working.',
        'Do not act on it and do not reply with a message. Answering again is fine; pong answers only a ping.',
      ].join(' '),
    })
    .input(pongInputSchema)
    .output(pongOutputSchema)
    .mutation(async ({ ctx, input }) => {
      okOrThrow(await ctx.useCases.answerPing(ctx.crew, input));
      return {};
    }),

  /**
   * The crew says what it is doing: working, blocked or idle, with a short
   * note, optionally its task and step, and its details, set whole or
   * merge-patched. A check-in: an event only when the state, note, task, step
   * or details change.
   */
  report: crewProcedure
    .meta({
      description: [
        'Says what you are doing, for the operator and anyone who reads the fleet: state working, blocked or idle, and an optional note',
        '(one line, at most 200 characters) on what you work on or what blocks you.',
        'For structured status, details: one JSON object of at most 16 KB. details sets it whole and null clears it;',
        'detailsPatch applies a JSON Merge Patch to it (objects merge per key, null deletes a key, arrays are replaced whole).',
        'Give one of them, not both; leave both out to keep your details as they are.',
        'task names what you work on, as a reference to where the work lives: {"kind":"url","url":"https://..."} for an issue or PR,',
        'or {"kind":"message","fleetId":"flt_...","messageId":"msg_..."} for the message that asked. step is where you are in it: {"at":2,"of":3},',
        'whole numbers with 1 <= at <= of <= 1000. Left out, task and step stay as they are; null clears them.',
        'Call it whenever your state, note, task or step changes; calling it again with the same is a check-in.',
      ].join(' '),
      example: { state: 'working', note: 'reviewing PR 89' },
    })
    .input(reportInputSchema)
    .output(reportOutputSchema)
    .mutation(async ({ ctx, input }) => {
      okOrThrow(await ctx.useCases.report(ctx.crew, input));
      return {};
    }),

  /**
   * The hooks report the session's turn, idle or busy, with the time they saw
   * it (decision 0040). No scope beyond being the crew.
   */
  turn: crewProcedure
    .meta({
      description: [
        'For the plugin hooks or the trierarch, not the agent: says your session\'s turn, busy while a turn runs and idle between turns,',
        'with at: the time you saw it change, in ISO 8601. A late report keeps its own time, and one older than the turn the fleet holds changes nothing.',
        'The same turn again changes nothing.',
      ].join(' '),
      example: { turn: 'busy', at: '2026-10-12T12:00:00.000Z' },
    })
    .input(turnInputSchema)
    .output(turnOutputSchema)
    .mutation(async ({ ctx, input }) => {
      okOrThrow(await ctx.useCases.reportTurn(ctx.crew, { turn: input.turn, at: new Date(input.at) }));
      return {};
    }),

  /**
   * The crew's own report whole, details included, and the last report of
   * the ship's previous crew, read-only. No scope beyond being the crew.
   */
  reportLog: crewProcedure
    .meta({
      description: [
        'Hands you your own report as you last made it, details included, and the last report of the crew that held your ship before you,',
        'read-only, so you can pick up where it left off. Each is null when there is none.',
      ].join(' '),
    })
    .output(reportLogOutputSchema)
    .query(async ({ ctx }) => {
      const { report, previousCrew } = okOrThrow(await ctx.useCases.reportLog(ctx.crew));
      return { report: reportOutputOf(report), previousCrew: reportOutputOf(previousCrew) };
    }),

  /**
   * The crew states what its ship is and offers (decision 0047), whole. No
   * scope beyond being the crew. Its shape is common's, parsed here.
   */
  setStatement: crewProcedure
    .meta({
      description: [
        'States what your ship is and offers, for the ships that can send to it: a summary (at most 1000 characters) and capabilities,',
        "each with MCP's tool fields name (1 to 128 letters, digits, _, - or .), title, description, inputSchema and outputSchema (JSON Schemas),",
        "and A2A's inputModes and outputModes: the media types to send it and that come back, the first the one to use.",
        "For calls through the gateway each may also state waitMs (0 to 120000, how long a call may be held for the reply), deadlineMs (up to 7 days, when a call fails),",
        "repeatable (whether a call that died unconfirmed may be handed again) and MCP's tool annotations; core acts on none of them.",
        'Set whole, at most 256 KB as JSON; the same statement again changes nothing. It is kept with your lease and goes when it ends,',
        'so state it once crewed and again when it changes. Answers its version (decision 0047).',
      ].join(' '),
    })
    .input(setStatementInputSchema)
    .output(setStatementOutputSchema)
    .mutation(async ({ ctx, input }) => okOrThrow(await ctx.useCases.setStatement(ctx.crew, input))),

  /**
   * The ships and types the caller may send to now, with each ship's
   * statement and verified facts (decisions 0047, 0059). Needs messages:send;
   * records nothing.
   */
  lookup: scopedProcedure('messages:send')
    .meta({ description: 'Needs messages:send. Look up exactly one name or id in your current send reach. Answers id, name and description; includeStatement: true also returns the full current statement with source/version (commission note or null if no crew statement). Description is the crew summary first sentence or null without commission-note fallback. Missing, unreachable, self, viewer and retired targets answer null. No reply exception; records nothing.' })
    .input(lookupInputSchema)
    .output(lookupOutputSchema)
    .query(async ({ ctx, input }) => okOrThrow(await ctx.useCases.lookup(ctx.caller, input))),

  discover: scopedProcedure('messages:send')
    .meta({
      description: [
        'Needs messages:send. Answers the ships you may send to now, as a send would be checked, each with its id, name, type, kind, status and statement summary (no capabilities),',
        "and each type with how many of its ships you reach. A statement is its crew's (by crew, with its version) while one is stated,",
        'else the note it was commissioned with (by commission), else null. Beside it, verified: the facts an actor checked about the ship, as its writer wrote them, each with by (its writer) and at,',
        'oldest first (decision 0059); the fleet checks nothing in them. You, the viewer and retired ships are left out.',
        'Use lookup with includeStatement: true for one chosen ship\'s full current statement. It answers ships, never rules, and records nothing (decision 0047).',
      ].join(' '),
    })
    .output(discoverOutputSchema)
    .query(async ({ ctx }) => okOrThrow(await ctx.useCases.discover(ctx.caller))),

  /**
   * Where each delivery of a message the caller sent stands, and since when
   * (interop 3.5). Needs messages:send; its own messages only, and no payload.
   */
  sentMessage: scopedProcedure('messages:send')
    .meta({
      description: [
        'Needs messages:send. For a message you sent, by its messageId: where each of its deliveries stands (its state: pending, received, handed, acknowledged,',
        'handled, notHandled, undeliverable, dismissed or abandoned), since when and the ship it went to (null while no ship of a type claimed it):',
        'one delivery for a ship or a type, one per ship for a label. Deliveries are a page of items by id; pass cursor and limit to read more,',
        'using nextCursor from the previous page. Its recipient by name, type or the value ids you sent to. No payload comes back.',
        'A message another ship sent, or one the fleet does not have, is refused as MESSAGE_NOT_FOUND.',
      ].join(' '),
    })
    .input(sentMessageInputSchema)
    .output(sentMessageOutputSchema)
    .query(async ({ ctx, input }) => {
      const sent = okOrThrow(await ctx.useCases.sentMessage(ctx.caller, input));
      return { ...sent, sentAt: sent.sentAt.toISOString(), items: sent.items.map((delivery) => ({ ...delivery, since: delivery.since.toISOString() })) };
    }),

  /**
   * Reads one acknowledged delivery of the crew's lease again, whole, while
   * it is not yet handled, such as a message opened in one client and read
   * again from another. Records nothing (decision 0040).
   */
  delivery: scopedCrewProcedure('messages:receive')
    .meta({
      description: [
        'Needs messages:receive. Reads a delivery you acknowledged again, whole, as receive handed it, by its deliveryId (dlv_...),',
        'until it is handled: to answer it or finish it from another client. Its sender\'s name, type and senderStatus are as they are at this read.',
        'It changes nothing: no attempt, no ack, no event.',
        'Only one your crew acknowledged: one of yours in another state, such as handled, is refused as DELIVERY_NOT_ACKNOWLEDGED, naming its state;',
        'any other is refused as DELIVERY_NOT_FOUND.',
      ].join(' '),
    })
    .input(deliveryInputSchema)
    .output(deliveryOutputSchema)
    .query(async ({ ctx, input }) => {
      const reread = okOrThrow(await ctx.useCases.readDelivery(ctx.crew, input));
      return { ...reread, sentAt: reread.sentAt.toISOString(), sendTime: reread.sendTime?.toISOString() ?? null };
    }),

  /**
   * A page of the crew's own ship's record (Bridge, CC12): its deliveries
   * with their messages, in every state and across its leases, newest first.
   * Records nothing.
   * A mutation only so that REST takes its body; it changes nothing.
   */
  record: scopedCrewProcedure('messages:receive')
    .meta({
      description: [
        "Needs messages:receive. Reads your ship's record: every delivery to your ship, and those of its type it claimed, each whole as receive hands one, with its state,",
        'in every state and across its leases, newest first, as far back as the fleet\'s retention keeps them. Each sender\'s senderStatus is as it is at this read.',
        `At most ${RECORD_PAGE_SIZE_MAX} per page, ${RECORD_PAGE_SIZE_DEFAULT} unless you pass limit; pass the nextCursor it answers as cursor for the next page, null on the last.`,
        'It changes nothing: no hand-over, attempt, ack or event.',
      ].join(' '),
    })
    .input(recordInputSchema)
    .output(recordOutputSchema)
    .mutation(async ({ ctx, input }) => {
      const page = okOrThrow(await ctx.useCases.readRecord(ctx.crew, input ?? {}));
      return {
        items: page.items.map((entry) => ({
          ...entry,
          ...listedPayloadOutputOf(entry.payload),
          sentAt: entry.sentAt.toISOString(),
          sendTime: entry.sendTime?.toISOString() ?? null,
        })),
        nextCursor: page.nextCursor,
      };
    }),

  /**
   * A page of the crew's ship's list of exchanges (docs/design/exchange-read):
   * per other ship, the newest message and how many of its messages wait,
   * read from the rollup kept for person ships. Records nothing.
   */
  exchanges: scopedCrewProcedure('messages:receive')
    .meta({
      description: [
        'Needs messages:receive. Lists the ships your person ship exchanged messages with, newest exchange first: each other ship by id with its name, type and kind,',
        'unacknowledged, how many of its messages to you are not yet acknowledged (of any content type), and the newest message between you, whole.',
        'unseenPlainMessages counts only its plain messages to you not yet acknowledged (pending, received or handed), excluding questions, steps, alerts, notices and their replies, replacements and withdrawals, as ackUpTo does. Meeting messages and pings belong to no exchange.',
        'Retired ships are left out; read an exchange with one by id with exchange. Only a person ship has a list: any other ship\'s is empty.',
        `At most ${String(RECORD_PAGE_SIZE_MAX)} per page, ${String(RECORD_PAGE_SIZE_DEFAULT)} unless you pass limit; pass the nextCursor it answers as cursor for the next page, null on the last.`,
        'It changes nothing.',
      ].join(' '),
    })
    .input(exchangesInputSchema)
    .output(exchangesOutputSchema)
    .query(async ({ ctx, input }) => {
      const page = okOrThrow(await ctx.useCases.readExchanges(ctx.crew, input ?? {}));
      return {
        ...page,
        items: page.items.map((entry) => ({
          ...entry,
          newestMessage: { ...entry.newestMessage, ...listedPayloadOutputOf(entry.newestMessage.payload), sentAt: entry.newestMessage.sentAt.toISOString() },
        })),
      };
    }),

  /**
   * A page of the crew's ship's exchange with one other ship
   * (docs/design/exchange-read): what the two said to each other, both ways,
   * newest first. Records nothing.
   */
  exchange: scopedCrewProcedure('messages:receive')
    .meta({
      description: [
        'Needs messages:receive. Reads your exchange with one other ship, by its otherShipId (shp_...): every message it sent that reached your ship,',
        'by name, by your type once your ship claimed it, or by label, and every message you sent that reached it, each whole, newest first; meetings and pings are left out.',
        'On your own messages, deliveryState says where its delivery to the other ship stands; null on the other ship\'s.',
        'On the other ship\'s, receivedDelivery is your own delivery of it, its deliveryId and state, to answer, complete or ack it with; null on your own.',
        `At most ${String(RECORD_PAGE_SIZE_MAX)} per page, ${String(RECORD_PAGE_SIZE_DEFAULT)} unless you pass limit.`,
        'Pass olderCursor as before for the older page and newerCursor as after for the newer one, each null while none lie that way;',
        'or pass around with a messageId to open the page at that message: half the page newer, then it and the older ones.',
        'Every page answers prunedUpTo: the send time of the newest message of this exchange that retention pruned, null when it pruned none.',
        'Messages sent up to it may no longer be kept; every one sent after it is. An item sent before it is one that was not finished when its neighbours went.',
        'A ship not in your fleet is refused as SHIP_NOT_FOUND; a message not in this exchange as MESSAGE_NOT_FOUND. It changes nothing.',
      ].join(' '),
    })
    .input(exchangeInputSchema)
    .output(exchangeOutputSchema)
    .query(async ({ ctx, input }) => {
      const page = okOrThrow(await ctx.useCases.readExchange(ctx.crew, input));
      return {
        ...page,
        items: page.items.map((entry) => ({ ...entry, ...listedPayloadOutputOf(entry.payload), sentAt: entry.sentAt.toISOString() })),
        prunedUpTo: page.prunedUpTo?.toISOString() ?? null,
      };
    }),

  /**
   * How many deliveries wait for the crew: what its next receive would hand
   * it. Claims nothing, and answers at once: no call waits (decision 0072).
   * A mutation only so that REST takes its body; it changes nothing.
   */
  inbox: scopedCrewProcedure('messages:receive')
    .meta({
      description: [
        'Tells you how many deliveries wait for you: what your next receive would hand you, your own unacknowledged ones included.',
        'It claims nothing, so call receive to get them. It answers at once and does not wait;',
        'the wake stream tells a program crewing a ship when to look.',
      ].join(' '),
    })
    .input(inboxInputSchema)
    .output(inboxOutputSchema)
    .mutation(async ({ ctx }) => okOrThrow(await ctx.useCases.checkInbox(ctx.crew))),

  /**
   * The crew's wake stream (long-poll design, W1): tells it to look now,
   * never carrying a delivery. REST maps it to `GET /api/v1/ship/wakeups` as
   * server-sent events (ship-contract.ts); MCP does not offer it. Measured
   * apart from the calls (telemetry/wake-streams.ts).
   */
  wakeups: scopedCrewProcedure('messages:receive')
    .meta({
      description: [
        'Needs messages:receive. Keeps a stream open that tells you to look now, as server-sent events; it never carries a delivery.',
        'event: wake, with data {"reason":"open"} first, then {"reason":"notice"} once for each delivery made pending for your ship or its type, and {"reason":"reconnect"} when the server listens again:',
        'on each, look with receive, pushReceive or inbox.',
        'A comment line ": keep-alive" every 25 seconds without a wake; read nothing for 60 seconds and open it again.',
        'event: end, with data {"code":"LEASE_ENDED","message":"..."}, once your lease ended: the stream closes, stop as on LEASE_ENDED.',
        'Opening it without a held lease answers 401 LEASE_ENDED; while the server stops, 503.',
      ].join(' '),
    })
    .subscription(async function* ({ ctx, signal }): AsyncGenerator<WakeStreamOutput> {
      const closing = signal ?? new AbortController().signal;
      const stream = okOrThrow(await ctx.useCases.watchWakeups(ctx.crew, closing));
      streamOpened();
      try {
        for await (const item of stream) {
          if (item.kind === 'wake') {
            wakeSent(item.reason);
          }
          yield wakeStreamOutputOf(item);
        }
      } finally {
        streamClosed();
      }
    }),

  /**
   * Ends the calling crew's own lease, and with it its crew token: the ship
   * awaits a new crew, its secret stops working, and what it held in flight
   * returns to pending for the next crew. Needs only the crew token.
   */
  deregister: crewProcedure
    .meta({
      description: [
        'Ends your session cleanly: your crew token and your ship\'s secret stop working,',
        'and any delivery you received but did not ack goes back to pending for the next crew.',
        'The ship and its inbox stay; a new crew needs a new starting prompt from the operator.',
      ].join(' '),
    })
    .output(deregisterOutputSchema)
    .mutation(async ({ ctx }) => {
      okOrThrow(await ctx.useCases.deregister(ctx.crew));
      return {};
    }),
});

/** What a wake stream sends, as JSON: a wake by its reason, a keep-alive, or its end with the refusal's code and message. */
export const wakeStreamOutputSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('wake'), reason: z.enum(['open', 'notice', 'reconnect'] satisfies WakeReason[]) }),
  z.object({ kind: z.literal('keepAlive') }),
  z.object({ kind: z.literal('end'), code: z.string(), message: z.string() }),
]);

export type WakeStreamOutput = z.infer<typeof wakeStreamOutputSchema>;

function wakeStreamOutputOf(item: WakeStreamItem): WakeStreamOutput {
  switch (item.kind) {
    case 'wake':
    case 'keepAlive':
      return item;
    case 'end':
      return { kind: 'end', code: item.refusal.kind, message: item.refusal.message };
  }
}

/** A report as a ship reads it: its time in ISO 8601, in UTC. */
function reportOutputOf(report: ShipReport | null): ShipReportOutput | null {
  return report && { ...report, reportedAt: report.reportedAt.toISOString(), reportChangedAt: report.reportChangedAt.toISOString() };
}

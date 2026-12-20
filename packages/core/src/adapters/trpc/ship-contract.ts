/**
 * The ship contract as the REST and MCP doors see it (ADR 0004): every
 * procedure under `ship` in the router, then the fleet actions a ship with
 * fleet scopes may call, read from the router itself. For each
 * one: its name, what it says about itself, and the JSON Schema of its input
 * and output, generated from the procedure's own Zod parsers. A call goes
 * through the router with the raw input, so its middlewares and its input
 * parsing run exactly as they do for `/trpc`; the doors hold no logic of
 * their own.
 */
import { callTRPCProcedure, getTRPCErrorFromUnknown, type TRPC_ERROR_CODE_KEY, type TRPCError } from '@trpc/server';
import { getHTTPStatusCodeFromError } from '@trpc/server/http';
import { z } from 'zod';

import { failureForLog, type LoggedFailure } from '../prisma/failure-log.js';
import type { Context } from './context.js';
import { appRouter } from './router.js';
import { INTERNAL_ERROR_MESSAGE, ShipRefusalCode, type ProcedureMeta } from './trpc.js';

type JsonValue = z.infer<ReturnType<typeof z.json>>;

/** A JSON Schema for an object: what a ship call takes or answers. */
export interface ObjectSchema {
  type: 'object';
  properties: Record<string, Record<string, JsonValue>>;
  required: string[];
  [keyword: string]: unknown;
}

/** One call of the ship contract, as a door offers it. */
export interface ShipCall {
  /** The name agents call it by, the MCP tool's: `send`, `ack`, or `fleet_list` for a fleet action. */
  name: string;
  /** Where REST serves it, under `/api/v1`: `/ship/send`, `/fleet/list`. */
  route: string;
  /** GET for a query without input, POST with a JSON body for the others. */
  method: 'GET' | 'POST';
  /** The procedure's path in the router, such as `ship.send`. */
  path: string;
  type: 'query' | 'mutation';
  /** What it does and its rules, from the procedure's meta, with its example when it has one. */
  description: string;
  /** Arguments it takes as they stand, as JSON, when its procedure gives an example. */
  example?: string;
  /** How the caller says who it is: the ship secret in the input (`register`), or the crew token. */
  credential: 'secret' | 'crewToken';
  /** What it takes, if anything, and whether it may be left out (`receive`). */
  input?: { schema: ObjectSchema; isRequired: boolean };
  /** What it answers: an object, or a list for `fleet_list`. */
  output: JsonSchema;
}

/** A JSON Schema of any shape: what a call answers. */
export type JsonSchema = Record<string, unknown>;

const objectSchema = z.looseObject({
  type: z.literal('object'),
  properties: z.record(z.string(), z.record(z.string(), z.json())).default({}),
  required: z.array(z.string()).default([]),
});

const metaSchema: z.ZodType<ProcedureMeta> = z.object({
  description: z.string().min(1),
  example: z.record(z.string(), z.string()).optional(),
  requiredOfCrews: z.array(z.string()).optional(),
});

/** A procedure's parser, which must be Zod so its JSON Schema can be generated. */
function zodParser(parser: unknown): z.ZodType {
  if (!(parser instanceof z.ZodType)) {
    throw new TypeError('A ship procedure parses its input and output with Zod, so its JSON Schema can be generated');
  }
  return parser;
}

/** The JSON Schema of a procedure's parser: what it takes (`input`) or what it answers (`output`). */
function jsonSchemaOf(parser: z.ZodType, io: 'input' | 'output'): ObjectSchema {
  // JSON Schema 2020-12, the dialect of OpenAPI 3.1 and MCP alike; naming it is left to the document holding it.
  const schema: Record<string, unknown> = { ...z.toJSONSchema(parser, { io }) };
  delete schema.$schema;
  return objectSchema.parse(schema);
}

/**
 * What a procedure takes: none without an input parser; optional when its
 * parser takes nothing at all. The fields it requires of crews are required
 * too, in the order of its properties.
 */
function inputOf(parser: unknown, requiredOfCrews: readonly string[]): ShipCall['input'] {
  if (parser === undefined) {
    return undefined;
  }
  const input = zodParser(parser);
  const schema = jsonSchemaOf(input, 'input');
  const required = Object.keys(schema.properties).filter((field) => schema.required.includes(field) || requiredOfCrews.includes(field));
  return { schema: { ...schema, required }, isRequired: !input.safeParse(undefined).success };
}

/** What a procedure answers, as a JSON Schema of any shape. */
function outputSchemaOf(parser: z.ZodType): JsonSchema {
  const schema: JsonSchema = { ...z.toJSONSchema(parser, { io: 'output' }) };
  delete schema.$schema;
  return schema;
}

/**
 * The fleet actions the doors offer a ship with fleet scopes (#85): reading
 * the fleet and the actions that manage its ships. The router checks the
 * scope of each; the other fleet procedures stay the console's.
 */
const FLEET_ACTIONS = [
  'callPlugin',
  'list',
  'ship',
  'shipTimeline',
  'commission',
  'getStartingPrompt',
  'release',
  'recrew',
  'retire',
  'schedules',
  'pauseSchedule',
  'cancelSchedule',
  'ping',
  'follow',
  'crewRequest',
  'removeCrewRequest',
  'assignCrew',
  'explainCrewRequest',
  'reportCrewStatus',
  'reportActivity',
  'confirmCrewRelease',
  'giveBackCrewRequest',
  'assignedCrewRequests',
  'clearWorktree',
  'clearRequests',
  'confirmWorktreeCleared',
  'labels',
  'defineLabel',
  'changeLabelValues',
  'assignLabel',
  'unassignLabel',
  'deleteLabel',
  'findLabelValue',
  'networkRules',
  'sendReach',
  'saveNetworkRulesDraft',
  'discardNetworkRulesDraft',
  'networkRulesDraftChanges',
  'applyNetworkRules',
  'exportNetworkRules',
  'checkNetworkRulesFile',
  'importNetworkRules',
  'setBuiltInRule',
  'declareNetworkRules',
  'declaredNetworkRules',
  'scopes',
  'declareScopes',
  'grantScopes',
  'approveCommission',
  'withdrawCommissionApproval',
  'defineScope',
  'describeScope',
  'removeScope',
  'setVerifiedFacts',
  'setExpectations',
  'recordPluginRead',
  'raiseAlert',
  'clearAlert',
  'openAlerts',
  'checkManage',
  'limits',
] as const;

type Procedure = (typeof appRouter.ship)[keyof typeof appRouter.ship] | (typeof appRouter.fleet)[(typeof FLEET_ACTIONS)[number]];

/** One procedure as a door offers it, under its tool name and REST route. */
function callOf(procedure: Procedure, at: { name: string; route: string; path: string; credential: ShipCall['credential'] }): ShipCall {
  const { type, inputs, meta } = procedure._def;
  if (type === 'subscription') {
    throw new TypeError(`${at.path} is a stream, which no door offers as a call`);
  }
  // The output parser is on the procedure at runtime, though tRPC's types leave it out.
  const output = 'output' in procedure._def ? procedure._def.output : undefined;
  const { description, example, requiredOfCrews = [] } = metaSchema.parse(meta);
  const input = inputOf(inputs[0], requiredOfCrews);
  const exampleJson = example === undefined ? undefined : JSON.stringify(example);
  return {
    ...at,
    method: type === 'query' && input === undefined ? 'GET' : 'POST',
    type,
    description: exampleJson === undefined ? description : `${description} Example: ${exampleJson}`,
    ...(exampleJson !== undefined && { example: exampleJson }),
    input,
    output: outputSchemaOf(zodParser(output)),
  };
}

/** The fleet media procedure serves the REST download and the console preview. */
export const FLEET_MEDIA_DOWNLOAD = { name: 'fleet_media', path: 'fleet.media', route: '/fleet/media', type: 'query', description: metaSchema.parse(appRouter.fleet.media._def.meta).description } as const;

/** Fetch routes return raw bytes, so neither belongs to the JSON or MCP calls. */
export const MEDIA_DOWNLOADS = [
  { name: 'media', path: 'ship.media', route: '/ship/media', type: 'query', description: metaSchema.parse(appRouter.ship.media._def.meta).description },
  FLEET_MEDIA_DOWNLOAD,
] as const;

/** The ship procedure that takes a file's bytes, which no JSON carries: REST offers it as MEDIA_PUT, no door as a call. */
const PUT_PROCEDURE = 'putMedia';

/**
 * Every procedure under `ship` a door offers as a call, in the router's
 * order, then the fleet actions. Built once: the router never changes while
 * the server runs.
 */
export const SHIP_CALLS: readonly ShipCall[] = [
  ...Object.entries(appRouter.ship).filter(([name, procedure]) => procedure._def.type !== 'subscription' && name !== PUT_PROCEDURE && name !== 'media').map(([name, procedure]) =>
    callOf(procedure, { name, route: `/ship/${name}`, path: `ship.${name}`, credential: name === 'register' ? 'secret' : 'crewToken' }),
  ),
  ...FLEET_ACTIONS.map((name) =>
    callOf(appRouter.fleet[name], { name: `fleet_${name}`, route: `/fleet/${name}`, path: `fleet.${name}`, credential: 'crewToken' }),
  ),
];

/** A field of a put that travels in a request header of its own. */
export interface ShipPutHeader {
  /** The header's name, as the spec shows it. */
  name: string;
  /** The field of the procedure's input its value goes to. */
  field: string;
  isRequired: boolean;
  /** Whether its value is percent-encoded UTF-8, so it holds any character a header cannot. */
  isPercentEncoded: boolean;
  description: string;
}

/**
 * A put of the ship contract as REST offers it (decision 0076; the media
 * design, R18): a POST for the crew token, the file's bytes as the request
 * body. The body's own headers state its content type and its length; the
 * put's other fields travel in headers of their own. REST alone offers it:
 * no other door carries bytes.
 */
export interface ShipPut {
  /** The name it is called by, as a call's. */
  name: string;
  /** Where REST serves it, under `/api/v1`. */
  route: string;
  /** The procedure's path in the router. */
  path: string;
  type: 'mutation';
  /** What it does and its rules, from the procedure's meta. */
  description: string;
  /** How to call it, said after an input that does not parse. */
  example: string;
  /** The fields of the procedure's input that the body's own headers state. */
  body: { contentType: string; length: string; bytes: string };
  headers: readonly ShipPutHeader[];
  /** What it answers. */
  output: JsonSchema;
}

/** The put of a media file: `ship.putMedia` at `POST /api/v1/ship/putMedia`. */
export const MEDIA_PUT: ShipPut = {
  name: PUT_PROCEDURE,
  route: `/ship/${PUT_PROCEDURE}`,
  path: `ship.${PUT_PROCEDURE}`,
  type: 'mutation',
  description: metaSchema.parse(appRouter.ship.putMedia._def.meta).description,
  example: `POST /api/v1/ship/${PUT_PROCEDURE} with the bytes of the file as the request body and the headers Content-Type: image/png, Idempotency-Key: <a new key> and, to name the file, Aeolus-Media-Name: board.png`,
  body: { contentType: 'contentType', length: 'length', bytes: 'bytes' },
  headers: [
    {
      name: 'Idempotency-Key',
      field: 'idempotencyKey',
      isRequired: true,
      isPercentEncoded: false,
      description: 'A new unique string for every file; the same one only to put the same file again after an error or a lost answer.',
    },
    {
      name: 'Aeolus-Media-Name',
      field: 'name',
      isRequired: false,
      isPercentEncoded: true,
      description: 'The name of the file, at most 255 characters, percent-encoded as UTF-8.',
    },
  ],
  // The output parser is on the procedure at runtime, though tRPC's types leave it out.
  output: outputSchemaOf(zodParser('output' in appRouter.ship.putMedia._def ? appRouter.ship.putMedia._def.output : undefined)),
};

/** A stream of the ship contract as REST offers it: server-sent events at a GET route, for the crew token. */
export interface ShipStream {
  /** Where REST serves it, under `/api/v1`. */
  route: string;
  /** The subscription's path in the router. */
  path: string;
  /** What it sends and its rules, from the subscription's meta. */
  description: string;
  /**
   * Where it refuses: in its middlewares as it opens (`opening`), or in its
   * use case too, up to its first item (`firstItem`), which is then read
   * before the door answers. A stream that may send nothing for a while
   * refuses on opening, so its door answers at once.
   */
  refusesUpTo: 'opening' | 'firstItem';
  /** The header a client opening again sends its position in, and the subscription's input field it goes to. */
  position?: { header: string; field: string };
}

/**
 * The wake stream (long-poll design, W1): `ship.wakeups` at
 * `GET /api/v1/ship/wakeups`. REST alone offers it: an MCP agent is woken by
 * nothing (L3).
 */
export const WAKE_STREAM: ShipStream = {
  route: '/ship/wakeups',
  path: 'ship.wakeups',
  description: metaSchema.parse(appRouter.ship.wakeups._def.meta).description,
  refusesUpTo: 'firstItem',
};

/**
 * The fleet's committed events (long-poll design, W2): `fleet.events`, as the
 * console follows them, at `GET /api/v1/fleet/events`. A client opening again
 * sends the last event id as `Last-Event-ID`, the console's `lastEventId`. A
 * follower already at the last event hears nothing until the next commits,
 * so it refuses on opening.
 */
export const FLEET_EVENTS_STREAM: ShipStream = {
  route: '/fleet/events',
  path: 'fleet.events',
  description: metaSchema.parse(appRouter.fleet.events._def.meta).description,
  refusesUpTo: 'opening',
  position: { header: 'Last-Event-ID', field: 'lastEventId' },
};

/**
 * A stream opened: its items, until the stream ends. A refusal comes before
 * them, as the stream's `refusesUpTo` says, so a door answers it as a call's.
 */
export type ShipStreamResult = { isOk: true; items: AsyncIterator<unknown> } | { isOk: false; refusal: ShipCallRefusal };

/**
 * Opens the subscription as the context's caller, through the router, as
 * callShip calls a procedure, with the position the client sent as its
 * input; for a stream that refuses up to its first item, reads that item.
 * `closing` ends the stream.
 */
export async function openShipStream(
  stream: ShipStream,
  request: { ctx: Context; closing: AbortSignal; log: FailureLog; position?: string },
): Promise<ShipStreamResult> {
  const { ctx, closing, log, position } = request;
  const input = stream.position && { [stream.position.field]: position };
  try {
    const items: unknown = await callTRPCProcedure({
      router: appRouter,
      path: stream.path,
      type: 'subscription',
      ctx,
      getRawInput: () => Promise.resolve(input),
      signal: closing,
      batchIndex: 0,
    });
    if (!isAsyncIterable(items)) {
      throw new TypeError(`${stream.path} answered no stream`);
    }
    const rest = items[Symbol.asyncIterator]();
    switch (stream.refusesUpTo) {
      case 'opening':
        return { isOk: true, items: rest };
      case 'firstItem':
        return { isOk: true, items: startingWith(await rest.next(), rest) };
    }
  } catch (thrown) {
    return { isOk: false, refusal: streamRefusal(thrown, { stream, log, requestId: ctx.requestId }) };
  }
}

/**
 * What a stream's caller learns of an error, on opening or once it no longer
 * holds while the stream runs: as a call's, with no input to parse. A server
 * failure goes to the log whole.
 */
export function streamRefusal(thrown: unknown, at: { stream: ShipStream; log: FailureLog; requestId: string }): ShipCallRefusal {
  const error = getTRPCErrorFromUnknown(thrown);
  if (error.code === 'INTERNAL_SERVER_ERROR') {
    at.log.error({ path: at.stream.path, ...failureForLog(error) }, 'procedure failed');
  }
  return streamRefusalOf(error, at.requestId);
}

/** The rest of a stream, with the item already read first; ending it ends the stream. */
function startingWith(first: IteratorResult<unknown>, rest: AsyncIterator<unknown>): AsyncIterator<unknown> {
  let unread: IteratorResult<unknown> | undefined = first;
  return {
    next: async () => {
      const read = unread;
      unread = undefined;
      return read ?? rest.next();
    },
    return: async (value?: unknown) => (await rest.return?.(value)) ?? { done: true, value },
  };
}

function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
  return typeof value === 'object' && value !== null && Symbol.asyncIterator in value;
}

/** A refusal of a stream: as a call's, with no input to parse. */
function streamRefusalOf(error: TRPCError, requestId: string): ShipCallRefusal {
  const httpStatus = getHTTPStatusCodeFromError(error);
  if (error.code === 'INTERNAL_SERVER_ERROR') {
    return { code: error.code, httpStatus, message: INTERNAL_ERROR_MESSAGE, requestId };
  }
  const code = error.cause instanceof ShipRefusalCode ? error.cause.code : error.code;
  return { code, httpStatus, message: error.message };
}

/**
 * What a caller learns of a call that did not succeed: the code, its HTTP
 * status and a message it may read. The code is tRPC's, or LEASE_ENDED for a
 * crew whose ship was released, or a delivery's own code for a refusal about
 * that delivery (#832).
 */
export interface ShipCallRefusal {
  code: TRPC_ERROR_CODE_KEY | ShipRefusalCode['code'];
  httpStatus: number;
  message: string;
  /** Only for a server failure: the request's id, under which the server log holds the whole failure. */
  requestId?: string;
}

export type ShipCallResult = { isOk: true; output: unknown } | { isOk: false; refusal: ShipCallRefusal };

/** Where safe failure diagnostics are logged: the request's logger, labelled with its id. */
export interface FailureLog {
  error(details: { path?: string } & LoggedFailure, message: string): void;
}

/** A refusal as a JSON body: its code and message, and for a server failure the request's id. */
export function refusalBody(refusal: ShipCallRefusal): { code: string; message: string; requestId?: string } {
  const { code, message, requestId } = refusal;
  return requestId === undefined ? { code, message } : { code, message, requestId };
}

/**
 * A failure in a door itself, outside any procedure: the log holds safe diagnostics,
 * under the request's id, and the caller learns only that it failed, as for
 * a procedure's server failure.
 */
export function unexpectedFailure(thrown: unknown, request: { log: FailureLog; requestId: string }): ShipCallRefusal {
  const error = getTRPCErrorFromUnknown(thrown);
  request.log.error(failureForLog(error), 'request failed');
  return { code: 'INTERNAL_SERVER_ERROR', httpStatus: 500, message: INTERNAL_ERROR_MESSAGE, requestId: request.requestId };
}

/**
 * What a caller reads of an error. A refusal keeps its code and message, an
 * input that does not parse reads as one line per problem and field, then the
 * call's example when it has one, and a server failure says only that it
 * failed, with the request's id, as the router's error formatter does for
 * `/trpc`.
 */
function refusalOf(error: TRPCError, at: { call: CalledProcedure; requestId: string }): ShipCallRefusal {
  const { call, requestId } = at;
  const httpStatus = getHTTPStatusCodeFromError(error);
  if (error.code === 'INTERNAL_SERVER_ERROR') {
    return { code: error.code, httpStatus, message: INTERNAL_ERROR_MESSAGE, requestId };
  }
  const message = error.cause instanceof z.ZodError ? inputRefusalOf(error.cause, call) : error.message;
  const code = error.cause instanceof ShipRefusalCode ? error.cause.code : error.code;
  return { code, httpStatus, message };
}

/** Input that does not parse: one line per problem and field, then how the call takes it when it has an example. */
function inputRefusalOf(error: z.ZodError, call: CalledProcedure): string {
  const problems = z.prettifyError(error);
  return call.example === undefined ? problems : `${problems}\nCall ${call.name} like this: ${call.example}`;
}

/** What calling a procedure through the router takes of a call or a put. */
type CalledProcedure = Pick<ShipCall, 'name' | 'path' | 'type' | 'example'>;

/**
 * Calls the procedure with the raw input, as the context's caller. The
 * credentials in the context are the door's: a bearer crew token for REST, the
 * `crewToken` argument for MCP. A put is called the same way, its input
 * holding the body as a stream. A server failure goes to the log whole, as
 * `/trpc` logs it; the caller learns only that it failed.
 */
export async function callShip(
  call: CalledProcedure,
  request: { ctx: Context; input: unknown; log: FailureLog },
): Promise<ShipCallResult> {
  const { ctx, input, log } = request;
  try {
    const output: unknown = await callTRPCProcedure({
      router: appRouter,
      path: call.path,
      type: call.type,
      ctx,
      getRawInput: () => Promise.resolve(input),
      signal: undefined,
      batchIndex: 0,
    });
    return { isOk: true, output };
  } catch (thrown) {
    const error = getTRPCErrorFromUnknown(thrown);
    if (error.code === 'INTERNAL_SERVER_ERROR') {
      log.error({ path: call.path, ...failureForLog(error) }, 'procedure failed');
    }
    return { isOk: false, refusal: refusalOf(error, { call, requestId: ctx.requestId }) };
  }
}

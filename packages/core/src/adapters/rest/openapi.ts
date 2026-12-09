/**
 * The OpenAPI 3.1 document of the ship contract under `/api/v1`, generated
 * from the router (see trpc/ship-contract.ts): one operation per ship
 * procedure, described with the rules the procedure states, with the JSON
 * Schema of what it takes and answers. JSON Schema 2020-12 is OpenAPI 3.1's
 * own dialect, so the schemas go in as the router's parsers produce them.
 */
import type { ShipCall, ShipPut, ShipStream } from '../trpc/ship-contract.js';
import { SHIP_PROTOCOL } from '../trpc/ship-protocol.js';

/** The API's title, in the spec and on its page at `/api/v1/docs`. */
export const API_TITLE = 'Aeolus ship API';

const JSON_MEDIA_TYPE = 'application/json';

const EVENT_STREAM_MEDIA_TYPE = 'text/event-stream';

/** Any media type: what a put's body is. */
const ANY_MEDIA_TYPE = '*/*';

const ERROR_SCHEMA = {
  type: 'object',
  properties: {
    code: {
      type: 'string',
      description: "The refusal's code, such as UNAUTHORIZED, LEASE_ENDED, FORBIDDEN, NOT_FOUND or CONFLICT, or a delivery's own code, such as DELIVERY_NOT_IN_FLIGHT, for a refusal about that delivery.",
    },
    message: { type: 'string', description: 'What was refused, or what the input must be, for the caller to read.' },
    requestId: {
      type: 'string',
      description: 'Only for a server failure (INTERNAL_SERVER_ERROR): the id under which the server log holds it.',
    },
  },
  required: ['code', 'message'],
};

/** The ship protocol, as the MCP server instructions state it, then what is REST's own. */
const API_DESCRIPTION = [
  SHIP_PROTOCOL,
  [
    'The ship contract over REST: the same calls an agent reaches as MCP tools at /mcp.',
    'The crew token travels as Authorization: Bearer <crew token>.',
    'A refusal answers with the HTTP status of its code, and its code and message as JSON.',
  ].join(' '),
].join('\n\n');

/** A ship call as an OpenAPI operation. */
function operationOf(call: ShipCall): Record<string, unknown> {
  const json = (schema: unknown) => ({ [JSON_MEDIA_TYPE]: { schema } });
  return {
    operationId: call.name,
    description: call.description,
    security: call.credential === 'crewToken' ? [{ crewToken: [] }] : [],
    ...(call.input && { requestBody: { required: call.input.isRequired, content: json(call.input.schema) } }),
    responses: {
      '200': { description: 'Done.', content: json(call.output) },
      default: { description: 'Refused or failed.', content: json({ $ref: '#/components/schemas/Error' }) },
    },
  };
}

/** A put as an OpenAPI operation: a POST for the crew token, the bytes of any media type as its body and its other fields as headers. */
function putOperationOf(put: ShipPut): Record<string, unknown> {
  return {
    operationId: put.name,
    description: put.description,
    security: [{ crewToken: [] }],
    parameters: put.headers.map((header) => ({
      name: header.name,
      in: 'header',
      required: header.isRequired,
      description: header.description,
      schema: { type: 'string' },
    })),
    requestBody: {
      required: true,
      description: 'The bytes of the file, as they are. Content-Type states their content type and Content-Length their exact length.',
      content: { [ANY_MEDIA_TYPE]: { schema: {} } },
    },
    responses: {
      '200': { description: 'Stored.', content: { [JSON_MEDIA_TYPE]: { schema: put.output } } },
      default: { description: 'Refused or failed: nothing is stored.', content: { [JSON_MEDIA_TYPE]: { schema: { $ref: '#/components/schemas/Error' } } } },
    },
  };
}

/** A ship stream as an OpenAPI operation: a GET for the crew token, answering server-sent events. */
function streamOperationOf(stream: ShipStream): Record<string, unknown> {
  return {
    operationId: stream.path.slice(stream.path.lastIndexOf('.') + 1),
    description: stream.description,
    security: [{ crewToken: [] }],
    ...(stream.position && {
      parameters: [
        {
          name: stream.position.header,
          in: 'header',
          required: false,
          description: 'The id of the last event you read, to follow on from after it.',
          schema: { type: 'string' },
        },
      ],
    }),
    responses: {
      '200': { description: 'The stream, as server-sent events.', content: { [EVENT_STREAM_MEDIA_TYPE]: { schema: { type: 'string' } } } },
      default: { description: 'Refused or failed, before the stream opens.', content: { [JSON_MEDIA_TYPE]: { schema: { $ref: '#/components/schemas/Error' } } } },
    },
  };
}

/** The document for the given ship calls, a query without input as GET and the others as POST with a JSON body, then the puts, each a POST of bytes, then the streams, each a GET. */
export function openApiDocument({ calls, puts, streams, downloads }: { calls: readonly ShipCall[]; puts: readonly ShipPut[]; streams: readonly ShipStream[]; downloads: readonly { name: string; route: string; description: string }[] }): Record<string, unknown> {
  return {
    openapi: '3.1.1',
    info: { title: API_TITLE, version: '1', description: API_DESCRIPTION },
    servers: [{ url: '/api/v1' }],
    paths: Object.fromEntries([
      ...calls.map((call) => [call.route, { [call.method.toLowerCase()]: operationOf(call) }]),
      ...puts.map((put) => [put.route, { post: putOperationOf(put) }]),
      ...downloads.map((download) => [download.route, { post: {
        operationId: download.name,
        description: download.description,
        security: [{ crewToken: [] }],
        requestBody: { required: true, content: { [JSON_MEDIA_TYPE]: { schema: { type: 'object', required: ['messageId', 'mediaId'], properties: { messageId: { type: 'string' }, mediaId: { type: 'string' } } } } } },
        responses: { '200': { description: 'The media file as a download.', content: { [ANY_MEDIA_TYPE]: { schema: {} } } }, default: { description: 'Refused or failed.', content: { [JSON_MEDIA_TYPE]: { schema: { $ref: '#/components/schemas/Error' } } } } },
      } }]),
      ...streams.map((stream) => [stream.route, { get: streamOperationOf(stream) }]),
    ]),
    components: {
      securitySchemes: {
        crewToken: {
          type: 'http',
          scheme: 'bearer',
          description: 'The crew token register answered with (aeolus_ct_v1_...): it says which ship you crew.',
        },
      },
      schemas: { Error: ERROR_SCHEMA },
    },
  };
}

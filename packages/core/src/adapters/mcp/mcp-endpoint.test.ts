import type { FleetId } from '@aeolus-fleet/common';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  argoIdOf,
  addAgentShip,
  crewShip,
  FLEET_URL,
  historyUseCases,
  identityUseCases,
  initialiseFleet,
  messagingUseCases,
  registryUseCases,
} from '../../../test/support/core-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import type { UseCases } from '../trpc/context.js';
import type { RateLimit } from '../http/rate-limiter.js';
import { buildHttpServer } from '../http/server.js';
import { SHIP_PROTOCOL } from '../trpc/ship-protocol.js';
import { registerMcpEndpoint } from './mcp-endpoint.js';

// The ship contract as MCP tools at /mcp, through the HTTP host on the
// in-memory core: what the tools say about themselves, and how a refusal or a
// failure reads. The whole flow on Postgres is in test/mcp.integration.test.ts.

const FLEET_ORIGIN = 'https://fleet.example.com';
const SHIP_TOOLS = [
  'register',
  'whoami',
  'isDirectChild',
  'send',
  'ask',
  'step',
  'withdraw',
  'openCall',
  'closeCall',
  'openMeeting',
  'meeting',
  'meetings',
  'requestMic',
  'withdrawMicRequest',
  'releaseMic',
  'giveMic',
  'takeMic',
  'setMicPattern',
  'addToMeeting',
  'leaveMeeting',
  'rejoinMeeting',
  'revokeFromMeeting',
  'transferMeeting',
  'nameModerator',
  'endMeeting',
  'schedule',
  'schedules',
  'readSchedule',
  'pauseSchedule',
  'resumeSchedule',
  'cancelSchedule',
  'receive',
  'receiveReply',
  'pushReceive',
  'handed',
  'handled',
  'notHandled',
  'ack',
  'ackUpTo',
  'ackMeetingUpTo',
  'pong',
  'report',
  'turn',
  'reportLog',
  'setStatement',
  'lookup',
  'discover',
  'sentMessage',
  'delivery',
  'record',
  'exchanges',
  'exchange',
  'inbox',
  'deregister',
  'fleet_callPlugin',
  'fleet_list',
  'fleet_ship',
  'fleet_shipTimeline',
  'fleet_commission',
  'fleet_getStartingPrompt',
  'fleet_release',
  'fleet_recrew',
  'fleet_retire',
  'fleet_schedules',
  'fleet_pauseSchedule',
  'fleet_cancelSchedule',
  'fleet_ping',
  'fleet_follow',
  'fleet_crewRequest',
  'fleet_removeCrewRequest',
  'fleet_assignCrew',
  'fleet_explainCrewRequest',
  'fleet_reportCrewStatus',
  'fleet_reportActivity',
  'fleet_confirmCrewRelease',
  'fleet_giveBackCrewRequest',
  'fleet_assignedCrewRequests',
  'fleet_clearWorktree',
  'fleet_clearRequests',
  'fleet_confirmWorktreeCleared',
  'fleet_labels',
  'fleet_defineLabel',
  'fleet_changeLabelValues',
  'fleet_assignLabel',
  'fleet_unassignLabel',
  'fleet_deleteLabel',
  'fleet_findLabelValue',
  'fleet_networkRules',
  'fleet_saveNetworkRulesDraft',
  'fleet_discardNetworkRulesDraft',
  'fleet_networkRulesDraftChanges',
  'fleet_applyNetworkRules',
  'fleet_exportNetworkRules',
  'fleet_checkNetworkRulesFile',
  'fleet_importNetworkRules',
  'fleet_setBuiltInRule',
  'fleet_declareNetworkRules',
  'fleet_declaredNetworkRules',
  'fleet_scopes',
  'fleet_declareScopes',
  'fleet_grantScopes',
  'fleet_approveCommission',
  'fleet_withdrawCommissionApproval',
  'fleet_defineScope',
  'fleet_describeScope',
  'fleet_removeScope',
  'fleet_setVerifiedFacts',
  'fleet_setExpectations',
  'fleet_recordPluginRead',
  'fleet_raiseAlert',
  'fleet_clearAlert',
  'fleet_openAlerts',
  'fleet_checkManage',
  'fleet_limits',
];

let core: InMemoryCore;
let fleetId: FleetId;
let server: FastifyInstance;
let address: string;
let clients: Client[];

beforeEach(async () => {
  core = createInMemoryCore('2026-09-30T12:00:00.000Z');
  ({ fleetId } = await initialiseFleet(core));
  clients = [];
});

afterEach(async () => {
  await Promise.all(clients.map((client) => client.close()));
  await server.close();
});

function useCasesOf(overrides: Partial<UseCases> = {}): UseCases {
  return {
    ...identityUseCases(core),
    ...registryUseCases(core),
    ...messagingUseCases(core),
      ...historyUseCases(core),
    ping: () => Promise.resolve({ serverTime: core.clock.now(), fleetCount: 1 }),
    ...overrides,
  };
}

async function start(
  options: { useCases?: UseCases; registerRateLimit?: RateLimit; logLines?: string[] } = {},
): Promise<void> {
  const { logLines } = options;
  server = buildHttpServer({
    fleetUrl: FLEET_URL,
    useCases: options.useCases ?? useCasesOf(),
    checkDatabase: () => Promise.resolve(),
    latestMigration: () => Promise.resolve(null),
    clock: core.clock,
    logger: logLines
      ? {
          level: 'error',
          stream: {
            write: (line: string) => {
              logLines.push(line);
            },
          },
        }
      : false,
    registerRateLimit: options.registerRateLimit,
    consoleOrigin: FLEET_ORIGIN,
  });
  address = await server.listen({ host: '127.0.0.1', port: 0 });
}

/** The protocol revisions the SDK client speaks: the 2025-era handshake by default, 2026-07-28 when it negotiates. */
const ERAS = ['2025 handshake', '2026-07-28 negotiation'] as const;
type Era = (typeof ERAS)[number];

/** A conversation's MCP client on its own connection. Headers, if any, travel with every request of it. */
async function connect(options: { headers?: Record<string, string>; era?: Era } = {}): Promise<Client> {
  const { headers = {}, era = '2025 handshake' } = options;
  const client = new Client(
    { name: 'ship-session', version: '1.0.0' },
    era === '2026-07-28 negotiation' ? { versionNegotiation: { mode: 'auto' } } : {},
  );
  await client.connect(new StreamableHTTPClientTransport(new URL(`${address}/mcp`), { requestInit: { headers } }));
  clients.push(client);
  return client;
}

const toolResultSchema = z.object({
  content: z.array(z.object({ type: z.literal('text'), text: z.string() })),
  structuredContent: z.unknown().optional(),
  isError: z.boolean().optional(),
});

type ToolResult = z.infer<typeof toolResultSchema>;

interface ToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

async function callTool(client: Client, call: ToolCall): Promise<ToolResult> {
  return toolResultSchema.parse(await client.callTool(call));
}

/** The text of a tool error. Fails when the call succeeds. */
async function refusalText(client: Client, call: ToolCall): Promise<string> {
  const result = await callTool(client, call);
  expect(result.isError, `${call.name} succeeded`).toBe(true);
  return result.content.map((block) => block.text).join('\n');
}

/** A new agent ship a session crews, straight into the state: its crew token. */
function crewedShip(name?: string): string {
  const { shipId } = addAgentShip(core, { fleetId, name });
  return crewShip(core, { fleetId, shipId });
}

const toolSchema = z.object({
  name: z.string(),
  description: z.string(),
  inputSchema: z.object({
    type: z.literal('object'),
    properties: z.record(z.string(), z.record(z.string(), z.unknown())),
    required: z.array(z.string()).optional(),
  }),
  outputSchema: z.looseObject({ type: z.literal('object') }).optional(),
});

async function listedTools(): Promise<z.infer<typeof toolSchema>[]> {
  const client = await connect();
  return z.array(toolSchema).parse((await client.listTools()).tools);
}

async function tool(name: string): Promise<z.infer<typeof toolSchema>> {
  const found = (await listedTools()).find((listed) => listed.name === name);
  if (!found) {
    throw new Error(`No tool named ${name}`);
  }
  return found;
}

describe('the ship tools at /mcp', () => {
  it('list one tool per ship procedure, then the fleet actions a ship with fleet scopes may call', async () => {
    await start();

    await expect(listedTools().then((tools) => tools.map((listed) => listed.name))).resolves.toEqual(SHIP_TOOLS);
  });

  it('ask every tool but register for the crew token', async () => {
    await start();

    const tools = await listedTools();

    for (const listed of tools.filter(({ name }) => name !== 'register')) {
      expect(listed.inputSchema.required, listed.name).toContain('crewToken');
      expect(listed.inputSchema.properties.crewToken, listed.name).toMatchObject({ type: 'string' });
    }
  });

  it('ask register for the ship id and secret from the starting prompt and the location, the harness only when the session can tell it (aeolus-fleet#1408), and never a crew token', async () => {
    await start();

    const { inputSchema } = await tool('register');

    expect(inputSchema.required).toEqual(['shipId', 'secret', 'location']);
    expect(inputSchema.properties.shipId).toMatchObject({ type: 'string', pattern: '^shp_[0-7][0-9a-hjkmnp-tv-z]{25}$' });
    expect(inputSchema.properties).not.toHaveProperty('crewToken');
  });

  it("describe send's input with the schema the router parses it with: model required, inReplyTo a message id", async () => {
    await start();

    const { inputSchema } = await tool('send');

    expect(inputSchema.required).toEqual(['crewToken', 'selector', 'payload', 'model', 'idempotencyKey']);
    expect(Object.keys(inputSchema.properties)).toEqual([
      'crewToken',
      'callId',
      'selector',
      'payload',
      'contentType',
      'model',
      'idempotencyKey',
      'inReplyTo',
      'isForced',
    ]);
    expect(inputSchema.properties.inReplyTo).toMatchObject({ pattern: '^msg_[0-7][0-9a-hjkmnp-tv-z]{25}$' });
  });

  it("describe ack's input: a delivery id", async () => {
    await start();

    const { inputSchema } = await tool('ack');

    expect(inputSchema.properties.deliveryId).toMatchObject({ pattern: '^dlv_[0-7][0-9a-hjkmnp-tv-z]{25}$' });
  });

  it.each([
    ['fleet_list', [/fleet:read/, /a page of the active ships/i, /retired/, /nextCursor/]],
    ['fleet_commission', [/fleet:commission/, /scopes adds/, /starting prompt/i]],
    ['fleet_release', [/fleet:manage/, /never argo/i]],
    ['fleet_ping', [/fleet:manage/, /pong/]],
    ['fleet_list', [/labels/, /exact/i]],
    ['fleet_labels', [/fleet:read/, /owner/]],
    ['fleet_defineLabel', [/labels:define/, /decision 0031/]],
    ['fleet_changeLabelValues', [/labels:define/, /owner/, /carr/]],
    ['fleet_assignLabel', [/labels:assign/, /owner/, /own ship/]],
    ['fleet_unassignLabel', [/labels:assign/, /owner/]],
    ['fleet_deleteLabel', [/labels:define/, /owner/, /carr/]],
    ['fleet_findLabelValue', [/fleet:read/, /lowercas/i]],
    ['fleet_networkRules', [/fleet:network/, /decision 0034/, /applied/, /draft/, /null/]],
    ['fleet_saveNetworkRulesDraft', [/fleet:network/, /decision 0034/, /send, read or manage/, /owner/, /built-in/, /draft/, /fleet_applyNetworkRules/, /"\*"/, /"#"/, /one side only/, /null/]],
    ['fleet_discardNetworkRulesDraft', [/fleet:network/, /decision 0034/, /draft/]],
    ['fleet_networkRulesDraftChanges', [/fleet:network/, /decision 0034/, /gained/, /lost/]],
    ['fleet_applyNetworkRules', [/fleet:network/, /decision 0034/, /version/, /CONFLICT/, /draft/]],
    ['fleet_exportNetworkRules', [/fleet:network/, /applied/, /never the draft/, /by name/, /leftOut/, /fleet_importNetworkRules/]],
    ['fleet_checkNetworkRulesFile', [/fleet:network/, /labels:define/, /differences/, /ways/, /INVALID_NETWORK_RULES_FILE/, /changes nothing/]],
    ['fleet_importNetworkRules', [/fleet:network/, /labels:define/, /draft/, /fleet_applyNetworkRules/, /argo/, /manage reach/, /LABEL_DIFFERENCES/, /resolution/]],
    ['fleet_setBuiltInRule', [/fleet:network/, /decision 0034/, /never off/, /viewerRead/]],
    ['fleet_declareNetworkRules', [/labels:define/, /decision 0037/, /owns/, /at most 20/, /withdraw/, /in force/]],
    ['fleet_declaredNetworkRules', [/fleet:network/, /decision 0037/, /each ship/]],
    ['fleet_scopes', [/fleet:read/, /core namespaces/, /plugin namespace/, /fleet's own/, /kind/]],
    ['fleet_declareScopes', [/scopes:declare/, /at most 20/, /whole list/, /CONFLICT/, /retires/]],
    ['fleet_grantScopes', [/scopes:grant/, /next call/, /declarer/, /fleet's own/, /never revoked/]],
    ['fleet_defineScope', [/scopes:define/, /<namespace>:<action>/, /reserved/, /no cap/, /CONFLICT/, /scopes:grant/]],
    ['fleet_describeScope', [/scopes:define/, /never renamed/]],
    ['fleet_removeScope', [/scopes:define/, /holds it/, /CONFLICT/, /frees/]],
    ['fleet_checkManage', [/no scope/, /manage reach/, /NOT_REACHABLE/, /recorded/]],
    ['fleet_limits', [/fleet:read/, /retention/i, /null when no retention applies/, /keptFrom/]],
    ['fleet_setVerifiedFacts', [/fleet:verify/, /decision 0059/, /manage/, /whole/, /withdraw/, /oauthSubject/, /issuer/, /at most 10/]],
    ['fleet_setExpectations', [/fleet:manage/, /decision 0071/, /manage reach/, /owner/, /reportChangesWithin/, /5 to 10080/, /taskDoneBy/, /null clears/, /fleet_ship/, /retire removes/]],
    ['fleet_raiseAlert', [/fleet:alert/, /decision 0071/, /read reach/, /occurrenceKey/, /raised once/, /application\/vnd\.aeolus\.alert\+json/, /idempotency key/]],
    ['fleet_openAlerts', [/fleet:read/, /decision 0071/, /newest first/, /nextCursor/, /cleared alert leaves/]],
    ['fleet_clearAlert', [/fleet:alert/, /decision 0071/, /read reach/, /Nothing is sent on clear/, /retire clears/]],
    ['send', [/"kind": "label"/, /"valueIds": \["lbv_\.\.\."\]/, /every value/, /never you/, /fleet_findLabelValue/, /every ship of it/]],
  ])('state the scope and rules of %s in its description', async (name, rules) => {
    await start();

    const { description } = await tool(name);

    for (const rule of rules) {
      expect(description).toMatch(rule);
    }
  });

  it('lists the meeting question, call number and closed count in its contract', async () => {
    await start();
    const meeting = await tool('meeting');
    expect(meeting.description).toContain('closedCalls');
    expect(meeting.description).toContain('question is null');
    expect(meeting.description).toContain('question and number (1 for the first call)');
    expect(JSON.stringify(meeting.outputSchema)).toContain('closedCalls');
    expect(JSON.stringify(meeting.outputSchema)).toContain('"question":{"type":["string","null"]}');
    expect(JSON.stringify(meeting.outputSchema)).toContain('number');
  });

  it('describes currentLease null and omission in the public ship contract', async () => {
    await start();

    const { description } = await tool('fleet_ship');

    expect(description).toContain('Null means no open lease at that read, including retired and remnant ships; omission means unavailable, including the crew:run-only path.');
  });

  it('give fleet_list and fleet_ship an object output schema, since fleet_list answers a page', async () => {
    await start();

    await expect(tool('fleet_list')).resolves.toMatchObject({ outputSchema: { type: 'object' } });
    await expect(tool('fleet_ship')).resolves.toMatchObject({ outputSchema: { type: 'object' } });
  });

  it("describe pong's input: the ping's delivery id", async () => {
    await start();

    const { inputSchema } = await tool('pong');

    expect(inputSchema.properties.deliveryId).toMatchObject({ pattern: '^dlv_[0-7][0-9a-hjkmnp-tv-z]{25}$' });
  });

  it.each([
    ['register', [/crew token/i, /only (this )?once/i, /secret works only here/i, /CONFLICT/]],
    ['receive', [/answers at once/i, /senderName/, /stays yours/i, /undeliverable/i, /key of the work/i]],
    ['send', [/inReplyTo/, /message id, not the delivery id/i, /idempotencyKey/, /new unique/i, /retry/i]],
    ['receiveReply', [/messageId/, /inReplyTo/, /answers at once/i, /stays yours/i, /undeliverable/i, /ack/]],
    ['sentMessage', [/messages:send/, /you sent/i, /each of its deliveries/i, /state/, /since/, /one per ship for a label/i, /no payload/i, /MESSAGE_NOT_FOUND/]],
    ['delivery', [/messages:receive/, /deliveryId/, /again/i, /whole/i, /acknowledged/i, /handled/i, /changes nothing/i, /DELIVERY_NOT_ACKNOWLEDGED/, /DELIVERY_NOT_FOUND/]],
    ['record', [/messages:receive/, /every state/i, /across its leases/i, /newest first/i, /nextCursor/, /retention/i, /changes nothing/i]],
    ['setStatement', [/waitMs/, /deadlineMs/, /repeatable/, /annotations/]],
    ['pushReceive', [/trierarch or the plugin watcher/i, /not the agent/i, /received/, /no attempt/i, /handed/, /answers at once/i]],
    ['handed', [/hand-over number/i, /same number again/i, /fifth/i, /undeliverable/i, /not the agent/i]],
    ['handed', [/isOnceMore/, /once more/i, /turn died/i]],
    ['handled', [/hooks/i, /not the agent/i, /acknowledged/i, /ended by itself/i, /again is fine/i, /pong/i]],
    ['notHandled', [/hooks/i, /not the agent/i, /once more/i, /died too/i, /Needs attention/, /again is fine/i]],
    ['notHandled', [/handed and not confirmed/i, /unsafe to hand again/i, /reason/]],
    ['turn', [/hooks/i, /not the agent/i, /idle/, /busy/, /at/, /late/i]],
    ['ack', [/deliveryId/, /not its messageId/i, /again is fine/i]],
    ['pong', [/ping/i, /deliveryId/, /application\/vnd\.aeolus\.ping/, /do not act on it/i, /instead of ack/i]],
  ])('state the rules of %s in its description', async (name, rules) => {
    await start();

    const { description } = await tool(name);

    for (const rule of rules) {
      expect(description).toMatch(rule);
    }
  });

  it.each(ERAS)('come with the ship protocol as the server instructions, read when a client connects (%s)', async (era) => {
    await start();

    const client = await connect({ era });

    expect(client.getInstructions()).toBe(SHIP_PROTOCOL);
  });

  it.each([
    ['register once, at the start', /\bonce at the start\b|\bcall it first\b/i],
    ['keep the crew token', /\bkeep (it|the crew token)\b/i],
    ['ack each delivery, wait for its answer, and act only if it succeeded', /\bact only if the ack succeeded\b/i],
    ['answer by senderName with inReplyTo', /\bsend to (its )?senderName\b/i],
    ['end the turn when receive answers none while waiting for an answer', /\breceive answers none\b/i],
    ['deregister only when the session ends for good', /\bfor good\b/i],
    ['end the turn when the work is done', /\bend your turn\b/i],
    ['stop after a release, told by LEASE_ENDED', /\bLEASE_ENDED\b.*\bstop calling\b/i],
  ])('state the protocol rule "%s" once: in the instructions, and in no tool description', async (_rule, wording) => {
    await start();
    const client = await connect();

    const tools = await listedTools();

    expect(client.getInstructions()).toMatch(wording);
    for (const listed of tools) {
      expect(listed.description, listed.name).not.toMatch(wording);
    }
  });

  it('describe every tool', async () => {
    await start();

    for (const listed of await listedTools()) {
      expect(listed.description.length, listed.name).toBeGreaterThan(40);
    }
  });
});

describe('a ship tool call', () => {
  it('answers the current direct-child fact through its authenticated tool', async () => {
    await start();
    const owner = addAgentShip(core, { fleetId });
    const child = addAgentShip(core, { fleetId });
    const other = addAgentShip(core, { fleetId });
    await core.ships.setOwner({ fleetId, shipId: child.shipId, ownerShipId: owner.shipId });
    const crewToken = crewShip(core, { fleetId, shipId: owner.shipId });
    const client = await connect();

    const positive = await callTool(client, { name: 'isDirectChild', arguments: { crewToken, shipId: child.shipId } });
    const negative = await callTool(client, { name: 'isDirectChild', arguments: { crewToken, shipId: other.shipId } });
    expect(positive.structuredContent).toEqual({ isDirectChild: true });
    expect(negative.structuredContent).toEqual({ isDirectChild: false });
    await expect(refusalText(client, { name: 'isDirectChild', arguments: { shipId: child.shipId } })).resolves.toMatch(/^UNAUTHORIZED:/);
    await expect(refusalText(client, { name: 'isDirectChild', arguments: { crewToken, shipId: 'invalid' } })).resolves.toMatch(/^BAD_REQUEST:/);
  });

  it('answers with the output as structured content and as JSON text', async () => {
    await start();
    const agent = addAgentShip(core, { fleetId, name: 'scout' });
    const client = await connect();

    const registered = await callTool(client, {
      name: 'register',
      arguments: { shipId: agent.shipId, secret: agent.secret, location: { kind: 'CLOUD' }, harness: 'claude-code' },
    });
    const { crewToken } = z.object({ crewToken: z.string() }).parse(registered.structuredContent);
    const whoami = await callTool(client, { name: 'whoami', arguments: { crewToken } });

    const expected = { shipId: agent.shipId, fleetId, name: 'scout', type: 'reviewer', ownerShipId: argoIdOf(core, fleetId), ownerName: 'argo', ownerRoot: 'argo', ownerKind: 'argo' };
    expect(whoami.structuredContent).toEqual(expected);
    expect(whoami.content.map((block): unknown => JSON.parse(block.text))).toEqual([expected]);
  });

  it('takes the crew token from its argument only: a bearer header on the connection is no crew token', async () => {
    await start();
    const crewToken = crewedShip();
    const client = await connect({ headers: { authorization: `Bearer ${crewToken}` } });

    await expect(refusalText(client, { name: 'whoami', arguments: {} })).resolves.toBe(
      'UNAUTHORIZED: Call with the crew token register gave you',
    );
  });

  it.each([
    ['whoami', {}],
    ['send', { selector: { kind: 'ship', name: 'scout' }, payload: 'Anyone aboard?', idempotencyKey: 'key-1' }],
    ['receive', {}],
  ])('refuses %s without a crew token or with a wrong one, naming only the crew token: a ship has no console to sign in to', async (name, args) => {
    await start();
    const client = await connect();

    await expect(refusalText(client, { name, arguments: args })).resolves.toBe(
      'UNAUTHORIZED: Call with the crew token register gave you',
    );
    await expect(refusalText(client, { name, arguments: { ...args, crewToken: 'aeolus_ct_v1_wrong' } })).resolves.toBe(
      'UNAUTHORIZED: Call with the crew token register gave you',
    );
  });

  it.each([
    ['whoami', {}],
    ['send', { selector: { kind: 'ship', name: 'scout' }, payload: 'Anyone aboard?', idempotencyKey: 'key-1' }],
    ['receive', {}],
    ['deregister', {}],
  ])('refuses %s with a crew token whose lease has ended as LEASE_ENDED: the ship was released', async (name, args) => {
    await start();
    const crewToken = crewedShip('scout');
    const client = await connect();
    await callTool(client, { name: 'deregister', arguments: { crewToken } });

    await expect(refusalText(client, { name, arguments: { ...args, crewToken } })).resolves.toBe(
      'LEASE_ENDED: This ship was released; this session no longer crews it.',
    );
  });

  it('refuses input that does not parse as a bad request, naming the field and what it must be', async () => {
    await start();
    const crewToken = crewedShip();
    const client = await connect();

    const text = await refusalText(client, { name: 'ack', arguments: { crewToken, deliveryId: core.ids('message') } });

    expect(text).toMatch(/^BAD_REQUEST: /);
    expect(text).toContain('must be a delivery id (dlv_...)');
    expect(text).toContain('deliveryId');
  });

  it('refuses a text input holding U+0000 as a bad request naming the field, and sends nothing', async () => {
    await start();
    const crewToken = crewedShip('scout');
    const client = await connect();

    const text = await refusalText(client, {
      name: 'send',
      arguments: {
        crewToken,
        selector: { kind: 'ship', name: 'scout' },
        payload: 'before\u0000after',
        idempotencyKey: 'key-1',
      },
    });

    expect(text).toBe('BAD_REQUEST: The input field payload cannot hold the character U+0000 (NUL)');
    expect(core.state.messages).toEqual([]);
  });

  it('refuses a tool that does not exist, naming the ship tools', async () => {
    await start();
    const client = await connect();

    await expect(refusalText(client, { name: 'retire', arguments: {} })).resolves.toBe(
      `NOT_FOUND: There is no tool named retire. The tools are ${SHIP_TOOLS.join(', ')}.`,
    );
  });

  it('counts a failed register against the client address, in one budget with /trpc', async () => {
    await start({ registerRateLimit: { limit: 2, windowMs: 60_000 } });
    const agent = addAgentShip(core, { fleetId });
    const client = await connect();
    const aWrongClaim = { shipId: core.ids('ship'), secret: 'aeolus_sk_v1_wrong', location: { kind: 'DEVICE' }, harness: 'claude-code' };

    const overTrpc = await fetch(`${address}/trpc/ship.register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(aWrongClaim),
    });
    const overMcp = await refusalText(client, { name: 'register', arguments: aWrongClaim });
    const limited = await refusalText(client, {
      name: 'register',
      arguments: { shipId: agent.shipId, secret: agent.secret, location: { kind: 'DEVICE' }, harness: 'claude-code' },
    });

    expect(overTrpc.status).toBe(401);
    expect(overMcp).toBe('UNAUTHORIZED: Wrong ship id or secret');
    expect(limited).toBe('TOO_MANY_REQUESTS: Too many failed register attempts. Wait a minute.');
    expect(core.state.leases.filter((lease) => lease.shipId === agent.shipId)).toEqual([]);
  });

  it("answers a server failure with a generic message and the request's id, and logs safe diagnostics under that id", async () => {
    const logLines: string[] = [];
    await start({
      useCases: useCasesOf({ whoami: () => Promise.reject(new Error('harmless-mcp-procedure-marker')) }),
      logLines,
    });
    const crewToken = crewedShip();
    const client = await connect();

    const text = await refusalText(client, { name: 'whoami', arguments: { crewToken } });

    const requestId = /^INTERNAL_SERVER_ERROR: Internal error \(request id (\S+)\)$/.exec(text)?.[1];
    expect(requestId).toBeDefined();
    const [logged, ...more] = logLines.map((line) => z.record(z.string(), z.unknown()).parse(JSON.parse(line)));
    expect(more).toEqual([]);
    expect(logged).toMatchObject({
      msg: 'procedure failed',
      reqId: requestId,
      path: 'ship.whoami',
      reason: 'Unexpected failure',
      errorType: 'Error',
    });
    expect(logged).not.toHaveProperty('stack');
    expect(logLines.join('')).not.toContain('harmless-');
  });
});

describe('a failure inside the MCP adapter, outside any procedure', () => {
  /** /mcp alone on a bare server, logging to the lines, whose calls fail before they reach the router: building their context throws. */
  function startFailingEndpoint(logLines: string[]): void {
    server = Fastify({ logger: { level: 'error', stream: { write: (line: string) => void logLines.push(line) } } });
    registerMcpEndpoint(server, {
      contextFor: () => {
        throw new Error('harmless-mcp-context-marker');
      },
    });
  }

  function loggedOf(logLines: string[]): Record<string, unknown>[] {
    return logLines.map((line) => z.record(z.string(), z.unknown()).parse(JSON.parse(line)));
  }

  it("answers a tool call with the generic message and the request's id, and logs safe diagnostics under that id", async () => {
    const logLines: string[] = [];
    startFailingEndpoint(logLines);
    address = await server.listen({ host: '127.0.0.1', port: 0 });
    const client = await connect();

    const text = await refusalText(client, { name: 'whoami', arguments: { crewToken: 'aeolus_ct_v1_crew' } });

    const requestId = /^INTERNAL_SERVER_ERROR: Internal error \(request id (\S+)\)$/.exec(text)?.[1];
    expect(requestId).toBeDefined();
    const [logged, ...more] = loggedOf(logLines);
    expect(more).toEqual([]);
    expect(logged).toMatchObject({ msg: 'request failed', reqId: requestId, reason: 'Unexpected failure', errorType: 'Error' });
    expect(logged).not.toHaveProperty('stack');
    expect(logLines.join('')).not.toContain('harmless-');
  });

  it("answers a request it cannot turn into one for the MCP server (a Host no URL can hold) with 500, the generic message and the request's id", async () => {
    const logLines: string[] = [];
    startFailingEndpoint(logLines);

    const response = await server.inject({
      method: 'POST',
      url: '/mcp',
      headers: { host: 'harmless-host-marker not a host', 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });

    const answered = z
      .strictObject({ code: z.literal('INTERNAL_SERVER_ERROR'), message: z.literal('Internal error'), requestId: z.string() })
      .parse(response.json());
    expect(response.statusCode).toBe(500);
    const [logged, ...more] = loggedOf(logLines);
    expect(more).toEqual([]);
    expect(logged).toMatchObject({ msg: 'request failed', reqId: answered.requestId, reason: 'Unexpected failure', errorType: 'Error' });
    expect(logged).not.toHaveProperty('stack');
    expect(logLines.join('')).not.toContain('harmless-host-marker');
  });
});

describe('the ask, step and withdraw tools (docs/design/ask-and-step)', () => {
  const MODEL = 'claude-opus-5-5';
  const QUESTION_ID = '11111111-1111-4111-8111-111111111111';
  const STEP_ID = '22222222-2222-4222-8222-222222222222';

  function storedOf(messageId: unknown) {
    const message = core.state.messages.find((stored) => stored.id === messageId);
    return { payload: message?.payload, contentType: message?.contentType, recipients: core.state.deliveries.filter((delivery) => delivery.messageId === messageId).map((delivery) => delivery.recipient) };
  }

  it('ask: stores the question as JSON of the question content type, with one delivery to the ship named, and answers its message id', async () => {
    await start();
    const crewToken = crewedShip('scout');
    const client = await connect();

    const result = await callTool(client, {
      name: 'ask',
      arguments: {
        crewToken,
        selector: { kind: 'ship', name: 'argo' },
        id: QUESTION_ID,
        title: 'Merge "ship"?',
        context: 'Line one\nLine two ⛵',
        options: [{ key: 1, label: 'Merge', detail: 'Now' }, { key: 2, label: 'Wait', detail: '' }],
        pick: { option: 1, why: 'CI is green' },
        model: MODEL,
        idempotencyKey: 'ask-1',
      },
    });

    const { messageId } = z.object({ messageId: z.string() }).parse(result.structuredContent);
    expect(storedOf(messageId)).toEqual({
      payload: `{"id":"${QUESTION_ID}","title":"Merge \\"ship\\"?","context":"Line one\\nLine two ⛵","options":[{"key":1,"label":"Merge","detail":"Now"},{"key":2,"label":"Wait","detail":""}],"pick":{"option":1,"why":"CI is green"}}`,
      contentType: 'application/vnd.aeolus.question+json',
      recipients: [{ kind: 'ship', shipId: argoIdOf(core, fleetId) }],
    });
  });

  it('withdraw: stores the existing step withdrawal for the ship named', async () => {
    await start();
    const crewToken = crewedShip('scout');
    const client = await connect();

    const result = await callTool(client, {
      name: 'withdraw',
      arguments: { crewToken, selector: { kind: 'ship', name: 'argo' }, target: { kind: 'step', stepId: STEP_ID }, model: MODEL, idempotencyKey: 'withdraw-1' },
    });

    const { messageId } = z.object({ messageId: z.string() }).parse(result.structuredContent);
    expect(storedOf(messageId)).toMatchObject({ payload: `{"stepId":"${STEP_ID}"}`, contentType: 'application/vnd.aeolus.step-withdrawal+json' });
  });

  it('step: refuses a step without a title as a bad request naming the field, and sends nothing', async () => {
    await start();
    const crewToken = crewedShip('scout');
    const client = await connect();

    const text = await refusalText(client, {
      name: 'step',
      arguments: { crewToken, selector: { kind: 'ship', name: 'argo' }, id: STEP_ID, title: '', why: '', model: MODEL, idempotencyKey: 'step-1' },
    });

    expect(text).toMatch(/^BAD_REQUEST: /);
    expect(text).toContain('at title');
    expect(core.state.messages).toEqual([]);
  });
});

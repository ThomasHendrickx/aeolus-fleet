import { idSchema, SHIP_LABELS_MAX, type ListedShip } from '@aeolus-fleet/common';

import { offersOf } from '../crew-settings-form';
import { labelContextOf } from '../labels';
import { machineLabelsInputOf } from '../machine-labels';
import type { Spot } from '../machines';
import type { JoinedMachine, Machine } from '../trierarch-plugin-schemas';
import { ARCH, carried, countedIn, LABELS, labelledFleet, OS } from './labels.fixtures';
import { minutesAgo, NOW } from './ship-page.fixtures';

/** Example machines for the Trierarchs stories: trierarch-mac alive, trierarch-macbook silent, trierarch-new joined. */

export { NOW };

const shipId = (suffix: string) => idSchema('ship').parse(`shp_01j9k2t4qzr3a9w6m2v5n7${suffix}`);

/** The ship whose worktree the alive machine kept. */
export const KEPT_SHIP_ID = shipId('pn01');

const DETAILS: NonNullable<Machine['details']> = {
  harnesses: [
    {
      harness: 'claude-code',
      options: {
        type: 'object',
        properties: { model: { enum: ['claude-opus-5-5', 'claude-sonnet-5'], default: 'claude-opus-5-5' }, effort: { enum: ['low', 'medium', 'high'], default: 'medium' } },
        additionalProperties: false,
      },
      flags: ['--remote-control', '--dangerously-skip-permissions'],
      riskyFlags: ['--dangerously-skip-permissions'],
      version: '2.1.293',
      modelsConfirmedAt: new Date(NOW.getTime() - 3 * 60 * 60 * 1000).toISOString(),
      mcpServers: ['company-graph', 'jira'],
    },
    { harness: 'codex', options: { type: 'object', properties: { model: { enum: ['gpt-6-sol', 'gpt-6'], default: 'gpt-6-sol' } }, additionalProperties: false }, flags: ['--search'], version: '0.160.1', modelsConfirmedAt: null },
  ],
  workspaces: { repositories: ['aeolus-fleet', 'hemma'], folders: ['website', 'notes'] },
  caps: { ships: 6, running: 4 },
  kept: [{ shipId: KEPT_SHIP_ID, repository: 'aeolus-fleet' }],
  orphans: [{ repository: 'hemma', name: 'spike-auth' }],
  version: '0.19.0',
};

export const ALIVE_MACHINE: Machine = {
  shipId: shipId('trmc'),
  name: 'trierarch-mac',
  status: 'crewed',
  lastSeenAt: new Date(NOW.getTime() - 8_000).toISOString(),
  isSilent: false,
  report: { state: 'working', note: null, reportedAt: new Date(NOW.getTime() - 12_000).toISOString() },
  details: DETAILS,
};

/** Codex is not offered: its Aeolus Fleet plugin is missing (#1215). */
export const NOT_OFFERED = { harness: 'codex', reason: 'its aeolus plugin is not installed (run aeolus-trierarch upgrade)' } as const;

export const NOT_OFFERED_MACHINE: Machine = { ...ALIVE_MACHINE, details: { ...DETAILS, harnesses: DETAILS.harnesses.slice(0, 1), notOffered: [NOT_OFFERED] } };

export const SILENT_MACHINE: Machine = {
  shipId: shipId('trmb'),
  name: 'trierarch-macbook',
  status: 'crewed',
  lastSeenAt: minutesAgo(172),
  isSilent: true,
  report: { state: 'working', note: null, reportedAt: minutesAgo(172) },
  details: { ...DETAILS, harnesses: DETAILS.harnesses.slice(0, 1), kept: [], orphans: [], caps: { ships: 3, running: 2 } },
};

export const NEW_MACHINE: Machine = { shipId: shipId('trnw'), name: 'trierarch-new', status: 'awaitingCrew', lastSeenAt: null, isSilent: false, report: null, details: null };

export const MACHINES: Machine[] = [ALIVE_MACHINE, SILENT_MACHINE, NEW_MACHINE];

export const SPOTS: Spot[] = [
  { shipId: shipId('sp01'), name: 'aeolus-fleet', status: 'running', attempt: 0, startedAt: minutesAgo(172), workspace: { kind: 'repositories', main: 'aeolus-fleet', subRepositories: [] } },
  { shipId: shipId('sp02'), name: 'website-editor', status: 'running', attempt: 1, startedAt: minutesAgo(41), workspace: { name: 'website', kind: 'folder' } },
  { shipId: shipId('sp03'), name: 'docs-writer', status: 'crashed', attempt: 5, startedAt: null, workspace: { kind: 'repositories', main: 'notes', subRepositories: [] } },
  { shipId: shipId('sp04'), name: 'scout-1', status: 'crewing', attempt: 0, startedAt: null },
];

/** Ships whose crew requests name a main repository and its sub-repositories, or a folder (docs/design/ship-repositories, trierarch board 1). */
export const REPOSITORY_SPOTS: Spot[] = [
  { shipId: shipId('sr01'), name: 'aeolus-fleet', status: 'running', attempt: 0, startedAt: minutesAgo(172), workspace: { kind: 'repositories', main: 'aeolus-fleet', subRepositories: ['aeolus-fleet-trierarch', 'skills', 'hemma'] } },
  { shipId: shipId('sr02'), name: 'website-editor', status: 'running', attempt: 1, startedAt: minutesAgo(41), workspace: { kind: 'folder', name: 'website' } },
  { shipId: shipId('sr03'), name: 'triage-bot', status: 'crashed', attempt: 5, startedAt: null, workspace: { kind: 'repositories', main: 'aeolus-fleet', subRepositories: ['skills'] } },
  { shipId: shipId('sr04'), name: 'docs-writer', status: 'running', attempt: 0, startedAt: minutesAgo(35), workspace: { kind: 'repositories', main: 'hemma', subRepositories: [] } },
];

/** A ship whose main repository comes with more sub-repositories than one line holds at desktop width. */
export const MANY_REPOSITORIES_SPOT: Spot = {
  shipId: shipId('sr05'),
  name: 'aeolus-fleet',
  status: 'running',
  attempt: 0,
  startedAt: minutesAgo(172),
  workspace: {
    kind: 'repositories',
    main: 'aeolus-fleet',
    subRepositories: ['aeolus-fleet-trierarch', 'aeolus-fleet-squadrons', 'aeolus-fleet-gateway', 'aeolus-fleet-plugin', 'skills', 'hemma', 'website', 'design-system', 'infrastructure', 'release-notes'],
  },
};

/** The fleet as the list reads it: the trierarchs' ships, with where they run, and ships assigned to trierarch-mac. */
export const FLEET: ListedShip[] = [
  ...MACHINES.map(
    (machine): ListedShip => ({
      id: machine.shipId, name: machine.name, type: 'trierarch', kind: 'agent', status: machine.status, startingPrompt: null,
      location: machine === NEW_MACHINE ? null : { kind: 'DEVICE', description: machine === ALIVE_MACHINE ? 'Mac host 1' : 'MacBook' },
      lastSeenAt: machine.lastSeenAt, ping: null, scopes: ['messages:send', 'messages:receive', 'crew:run'], labels: [], report: null, harness: null, model: null,
      activity: null, openAlertCount: 0, pluginReads: null, awaitingCrewSince: null, crewRequest: null, retiredAt: null, ownerShipId: null,
    }),
  ),
  ...SPOTS.map(
    (spot): ListedShip => ({
      id: spot.shipId, name: spot.name, type: 'implementer', kind: 'agent', status: 'crewed', startingPrompt: null, location: null, lastSeenAt: null, ping: null,
      scopes: ['messages:send', 'messages:receive'], labels: [], report: null, harness: null, model: null, activity: null, openAlertCount: 0, pluginReads: null, awaitingCrewSince: null, retiredAt: null, ownerShipId: null,
      crewRequest: { settingsVersion: 1, requestedAt: minutesAgo(90), requestedBy: null, assignedTo: { id: ALIVE_MACHINE.shipId, name: ALIVE_MACHINE.name }, status: spot.status, reason: null, crewedBy: null, attempt: spot.attempt, startedAt: spot.startedAt, guard: null, approvals: null, givenBack: [] },
    }),
  ),
];

/** The harness each spot's crewing session stated: three on Claude Code, one on Codex (aeolus-fleet-trierarch's api keys design, K12). */
export const SPOT_HARNESSES: readonly { id: string; harness: string | null }[] = SPOTS.map((spot, index) => ({ id: spot.shipId, harness: index === 3 ? 'codex' : 'claude-code' }));

const tokens = { input: 1200, output: 45000, cacheRead: 980000, cacheWrite: 41000 };
const [onKeyShip, secondShip, thirdShip, codexShip] = [shipId('sp01'), shipId('sp02'), shipId('sp03'), shipId('sp04')];

/** The machine's harnesses, each with its login. */
const withLogins = (logins: Readonly<Record<string, NonNullable<NonNullable<Machine['details']>['harnesses'][number]['login']>>>) => DETAILS.harnesses.map((harness) => ({ ...harness, login: logins[harness.harness] }));

/** Claude Code on its API key with two ships on the subscription, Codex on its subscription with one ship on the key (mockup, Key ready). */
export const KEY_MACHINE: Machine = {
  ...ALIVE_MACHINE,
  details: {
    ...DETAILS,
    harnesses: withLogins({ 'claude-code': { default: 'apiKey', key: 'ready' }, codex: { default: 'subscription', key: 'ready' } }),
    logins: [
      { shipId: onKeyShip, login: 'apiKey' },
      { shipId: secondShip, login: 'subscription' },
      { shipId: thirdShip, login: 'subscription' },
      { shipId: codexShip, login: 'apiKey' },
    ],
    usage: {
      subscriptions: [],
      ships: [
        { shipId: onKeyShip, models: [{ model: 'claude-opus-5-5', login: 'apiKey', tokens, estimatedCostUsd: 41.2 }] },
        { shipId: secondShip, models: [{ model: 'claude-opus-5-5', login: 'subscription', tokens, estimatedCostUsd: 18.4 }] },
        { shipId: codexShip, models: [{ model: 'gpt-6-sol', login: 'apiKey', tokens, estimatedCostUsd: 3.1 }] },
      ],
    },
  },
};

/** When Claude Code's API key went out of credit: 14:02 today. */
export const OUT_OF_CREDIT_AT = new Date(new Date(NOW).setHours(14, 2, 0, 0)).toISOString();

/** Claude Code's key out of credit, three of its ships waiting on it: one on the key, two moved to it from their next start (mockup, Anthropic key out of credit). */
export const OUT_OF_CREDIT_MACHINE: Machine = {
  ...KEY_MACHINE,
  details: {
    ...(KEY_MACHINE.details ?? DETAILS),
    harnesses: withLogins({ 'claude-code': { default: 'apiKey', key: 'outOfCredit', keyStateAt: OUT_OF_CREDIT_AT }, codex: { default: 'subscription', key: 'ready' } }),
    logins: [
      { shipId: onKeyShip, login: 'apiKey' },
      { shipId: secondShip, login: 'subscription', next: 'apiKey' },
      { shipId: thirdShip, login: 'subscription', next: 'apiKey' },
      { shipId: codexShip, login: 'apiKey' },
    ],
  },
};

/** Claude Code's key refused by its vendor, its ships waiting on a new one (K10). */
export const REFUSED_MACHINE: Machine = {
  ...OUT_OF_CREDIT_MACHINE,
  details: {
    ...(OUT_OF_CREDIT_MACHINE.details ?? DETAILS),
    harnesses: withLogins({ 'claude-code': { default: 'apiKey', key: 'refused', keyStateAt: OUT_OF_CREDIT_AT }, codex: { default: 'subscription', key: 'ready' } }),
  },
};

/** Claude Code with no API key on the computer, its ships waiting on one. */
export const NO_KEY_MACHINE: Machine = {
  ...OUT_OF_CREDIT_MACHINE,
  details: {
    ...(OUT_OF_CREDIT_MACHINE.details ?? DETAILS),
    harnesses: withLogins({ 'claude-code': { default: 'apiKey', key: 'none' }, codex: { default: 'subscription', key: 'ready' } }),
  },
};

export const JOINED: JoinedMachine = {
  shipId: NEW_MACHINE.shipId,
  name: NEW_MACHINE.name,
  prompt: 'You crew the Aeolus ship trierarch-new. Register with the fleet at https://fleet.example.com ...',
  crewLines: [{ harness: 'claude-code', line: '/aeolus-fleet:crew https://fleet.example.com shp_01j9k2t4qzr3a9w6m2v5n7trnw aeolus_sk_v1_example' }],
  setupLine: "bash <(curl -fsSL https://raw.githubusercontent.com/ThomasHendrickx/aeolus-fleet-trierarch/main/install.sh) --fleet-url https://fleet.example.com --ship-id shp_01j9k2t4qzr3a9w6m2v5n7trnw --secret-stdin <<< 'aeolus_sk_v1_example'",
};

/** What the answering machines offer, for the Request crew stories. */
export const OFFERS = offersOf(MACHINES, []);

/** Crew settings as the plugin's form makes them. */
export const SETTINGS = { harness: 'claude-code', workspace: { kind: 'repositories' as const, main: { repository: 'aeolus-fleet' }, subRepositories: [] }, options: { model: 'claude-opus-5-5', effort: 'high' }, firstPrompt: 'Triage new GitHub issues on aeolus-fleet and send argo a summary each morning.', mcpServers: ['company-graph'] };

/** A plain agent ship awaiting crew, for the Needs crew stories. */
const AWAITING: ListedShip = {
  id: shipId('nc00'), name: 'awaiting', type: 'implementer', kind: 'agent', status: 'awaitingCrew', startingPrompt: null, location: null, lastSeenAt: null, ping: null,
  scopes: ['messages:send', 'messages:receive'], report: null, harness: null, model: null, activity: null, openAlertCount: 0, pluginReads: null, awaitingCrewSince: null, crewRequest: null, labels: [], retiredAt: null, ownerShipId: null,
};

const TRIAGE: ListedShip = {
  ...AWAITING,
  id: shipId('nc01'), name: 'triage-bot', type: 'triage',
  crewRequest: { settingsVersion: 1, requestedAt: minutesAgo(190), requestedBy: null, assignedTo: null, status: null, reason: null, crewedBy: null, attempt: 0, startedAt: null, guard: null, approvals: null, givenBack: [] },
};

/** Ships on Needs crew: without the plugin, to crew by hand; with it, requests that are not running. */
export const NEEDS_CREW_BY_HAND: ListedShip[] = [
  TRIAGE,
  {
    ...AWAITING,
    id: shipId('nc02'), name: 'reviewer-3', type: 'reviewer',
    startingPrompt: { issuedAt: minutesAgo(12), isClaimed: false },
    crewRequest: { settingsVersion: 1, requestedAt: minutesAgo(87), requestedBy: null, assignedTo: null, status: null, reason: null, crewedBy: null, attempt: 0, startedAt: null, guard: null, approvals: null, givenBack: [] },
  },
  {
    ...AWAITING,
    id: shipId('nc03'), name: 'planner-2', type: 'planner',
    startingPrompt: { issuedAt: minutesAgo(3000), isClaimed: true }, awaitingCrewSince: minutesAgo(375),
    crewRequest: { settingsVersion: 1, requestedAt: minutesAgo(3000), requestedBy: null, assignedTo: null, status: null, reason: null, crewedBy: null, attempt: 0, startedAt: null, guard: null, approvals: null, givenBack: [] },
  },
];

export const NEEDS_CREW_WITH_PLUGIN: ListedShip[] = [
  { ...TRIAGE, crewRequest: { settingsVersion: 1, requestedAt: minutesAgo(1), requestedBy: null, assignedTo: null, status: null, reason: 'no trierarch with room: all 2 that fit are full', crewedBy: null, attempt: 0, startedAt: null, guard: null, approvals: null, givenBack: [] } },
  ...SPOTS.filter((spot) => spot.status !== 'running').map((spot) => FLEET.find((ship) => ship.id === spot.shipId)).filter((ship) => ship !== undefined),
];

/** The labels the trierarch plugin put on each machine: trierarch-mac and trierarch-macbook run macOS on arm64; trierarch-new has not reported. */
export const MACHINE_CARRIED: Readonly<Record<string, ListedShip['labels']>> = {
  [ALIVE_MACHINE.shipId]: [carried(OS, 'macos'), carried(ARCH, 'arm64')],
  [SILENT_MACHINE.shipId]: [carried(OS, 'macos'), carried(ARCH, 'arm64')],
};

/** The fleet's labels, its machines carrying os and arch. */
const MACHINE_FLEET = [...labelledFleet().slice(0, 3), ...FLEET.map((ship) => ({ ...ship, labels: MACHINE_CARRIED[ship.id] ?? ship.labels }))];
export const MACHINE_CONTEXT = labelContextOf([...LABELS, ...countedIn([ARCH], MACHINE_FLEET)], { ships: MACHINE_FLEET, isOperator: true });

/** The fleet's labels and machines as the Request crew form reads them. */
export const MACHINE_LABELS = machineLabelsInputOf(MACHINE_CONTEXT, { machines: MACHINES, shipLabelsMax: SHIP_LABELS_MAX });

/** The value ids of os=macos and arch=arm64, which two machines carry, and os=linux, which none does. */
export const MACHINE_VALUES = { macos: carried(OS, 'macos').valueId, arm64: carried(ARCH, 'arm64').valueId, linux: carried(OS, 'linux').valueId };

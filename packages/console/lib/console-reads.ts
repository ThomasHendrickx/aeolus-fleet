import { accountIdSchema, idSchema, inboxFilterSchema } from '@aeolus-fleet/common';
import { z } from 'zod';

import { readAccountName, readAccountNames } from './account-name-read';
import { readAppsList } from './apps-list-read';
import { readPaletteAcrossApps } from './palette-across-apps-read';
import { consoleRead, consoleReadWithoutSideEffects } from './console-read';
import { parseCrewSettings } from './crew-settings-read';
import { readGatewayConnection } from './gateway-reads';
import { readInbox, readInboxEntry, readThread } from './inbox-reads';
import { readShipMessageCard } from './ship-message-card-read';
import { listRepositories, listSquadrons, readBlueprintCrew, readCatalogue, readKeptMessages, readSquadronsConnection } from './squadrons-reads';
import { checkCrewSettings, listEnabledModels, listMachines, readTrierarchPluginConnection, readTrierarchPluginVersion, readUsageTokens, readUsageValues, readUsageWindows } from './trierarch-plugin-reads';
import { usageTokensRequestSchema, usageValuesRequestSchema, usageWindowsRequestSchema } from './trierarch-plugin-schemas';
import { readWatchPluginConnection } from './watch-plugin-reads';

/**
 * Every console read by name, as /api/reads/<name> answers it
 * (lib/console-read.ts) and the browser asks it (lib/fetch-console-read.ts).
 * What changes something stays a server function. Only the apps list and
 * the palette across apps write caches every request shares, so only they
 * wait for a live session before they start.
 */

/** The most accounts one read names: a ship's timeline shows at most 200 events, each naming at most one. */
const ACCOUNT_NAMES_MAX = 200;

const blueprintSchema = z.object({ repository: z.string(), name: z.string(), version: z.number() });

export const CONSOLE_READS = {
  'squadrons-connection': consoleReadWithoutSideEffects(z.undefined(), readSquadronsConnection),
  squadrons: consoleReadWithoutSideEffects(z.undefined(), listSquadrons),
  'kept-messages': consoleReadWithoutSideEffects(z.object({ squadronId: z.string() }), ({ squadronId }) => readKeptMessages(squadronId)),
  catalogue: consoleReadWithoutSideEffects(z.undefined(), readCatalogue),
  'blueprint-crew': consoleReadWithoutSideEffects(blueprintSchema, readBlueprintCrew),
  repositories: consoleReadWithoutSideEffects(z.undefined(), listRepositories),
  'gateway-connection': consoleReadWithoutSideEffects(z.undefined(), readGatewayConnection),
  'watch-plugin-connection': consoleReadWithoutSideEffects(z.undefined(), readWatchPluginConnection),
  'trierarch-plugin-connection': consoleReadWithoutSideEffects(z.undefined(), readTrierarchPluginConnection),
  'trierarch-plugin-version': consoleReadWithoutSideEffects(z.undefined(), async () => ({ kind: 'answered', data: (await readTrierarchPluginVersion()) ?? null })),
  machines: consoleReadWithoutSideEffects(z.undefined(), listMachines),
  'enabled-models': consoleReadWithoutSideEffects(z.undefined(), listEnabledModels),
  'usage-tokens': consoleReadWithoutSideEffects(usageTokensRequestSchema, readUsageTokens),
  'usage-values': consoleReadWithoutSideEffects(usageValuesRequestSchema, readUsageValues),
  'usage-windows': consoleReadWithoutSideEffects(usageWindowsRequestSchema, readUsageWindows),
  inbox: consoleReadWithoutSideEffects(z.object({ filter: inboxFilterSchema, size: z.int().positive() }), readInbox),
  'inbox-entry': consoleReadWithoutSideEffects(z.object({ deliveryId: idSchema('delivery') }), ({ deliveryId }) => readInboxEntry(deliveryId)),
  'inbox-thread': consoleReadWithoutSideEffects(z.object({ messageId: idSchema('message') }), ({ messageId }) => readThread(messageId)),
  'ship-message-card': consoleReadWithoutSideEffects(z.object({ messageId: idSchema('message') }), ({ messageId }) => readShipMessageCard(messageId)),
  'crew-settings-check': consoleReadWithoutSideEffects(z.object({ settings: z.unknown() }), ({ settings }) => checkCrewSettings(settings)),
  'account-name': consoleReadWithoutSideEffects(z.undefined(), readAccountName),
  'apps-list': consoleRead(z.undefined(), readAppsList),
  'palette-across-apps': consoleRead(z.object({ fleetId: idSchema('fleet') }), readPaletteAcrossApps),
  'account-names': consoleReadWithoutSideEffects(z.object({ accountIds: z.array(accountIdSchema).max(ACCOUNT_NAMES_MAX) }), ({ accountIds }) => readAccountNames(accountIds)),
  'crew-settings': consoleReadWithoutSideEffects(z.object({ settings: z.array(z.unknown()) }), async ({ settings }) => ({ kind: 'answered', data: await parseCrewSettings(settings) })),
};

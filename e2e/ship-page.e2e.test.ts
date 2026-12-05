import type { ShipId } from '@aeolus-fleet/common';
import type { FastifyInstance } from 'fastify';
import type { Browser, BrowserContext, BrowserContextOptions, Locator, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createPrismaClient, type PrismaClient } from '../packages/core/src/adapters/prisma/client.js';
import { createApp } from '../packages/core/src/app.js';
import type { ShipCaller } from '../packages/core/src/domain/shared/caller.js';
import { createUseCases, type UseCases } from '../packages/core/src/wiring.js';
import { FLEET_URL, OPERATOR, operatorCaller, secretOf } from '../packages/core/test/support/core-fixtures.js';
import { createMigratedDatabase } from '../packages/core/src/testing/database.js';
import { createTestClock } from '../packages/core/test/support/postgres-core.js';
import { unwrap } from '../packages/core/src/testing/result.js';
import { signIn } from './support/console.js';
import { launchChromium, reserveWebUrl, startWeb, type RunningWeb } from './support/web.js';
import { newKey } from '../packages/core/src/testing/keys.js';
import { withOperatorLogin } from '../packages/core/test/support/operator-login.js';

// The ship page, end to end: two ships exchange messages over the REST API
// as their sessions would, and the page of one shows the thread and each
// delivery state as it changes, without a reload, and the message's delivery
// history in the MessageSheet.

const clock = createTestClock('2026-10-01T09:00:00.000Z');
/** A live change shows within this. */
const LIVE_TIMEOUT_MS = 20_000;

let database: PrismaClient;
let useCases: UseCases;
let argo: ShipCaller;
let server: FastifyInstance;
let serverUrl: string;
let web: RunningWeb;
let browser: Browser;
const contexts: BrowserContext[] = [];

beforeAll(async () => {
  const databaseUrl = await createMigratedDatabase();
  database = createPrismaClient(databaseUrl);
  useCases = createUseCases({ prisma: database, clock });
  argo = operatorCaller(unwrap(await withOperatorLogin(database, useCases.initialiseFleet({ name: 'home fleet' }))));

  const webUrl = await reserveWebUrl();
  server = createApp({
    databaseUrl,
    publicUrl: FLEET_URL,
    consoleOrigin: webUrl,
    clock,
    logger: false,
  });
  serverUrl = await server.listen({ host: '127.0.0.1', port: 0 });
  web = await startWeb({ url: webUrl, serverUrl });
  browser = await launchChromium();
});

afterAll(async () => {
  await Promise.all(contexts.map((context) => context.close()));
  await browser.close();
  await web.stop();
  await server.close();
  await database.$disconnect();
});

/** A ship's session on the REST API, as its starting prompt tells it to connect. */
interface Session {
  shipId: ShipId;
  call(operation: 'send' | 'receive' | 'ack' | 'report', body: Record<string, unknown>): Promise<unknown>;
}

async function crewedOverRest(ship: { name: string; type: string }): Promise<Session> {
  const { shipId, secret } = unwrap(await useCases.commissionShip(argo, { ...ship, idempotencyKey: newKey() }));
  const registered = await fetch(`${serverUrl}/api/v1/ship/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ shipId, secret: secretOf(secret), location: { kind: 'DEVICE' }, harness: 'claude-code' }),
  });
  const { crewToken } = z.object({ crewToken: z.string() }).parse(await registered.json());
  return {
    shipId,
    call: async (operation, body) => {
      const response = await fetch(`${serverUrl}/api/v1/ship/${operation}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${crewToken}` },
        body: JSON.stringify(operation === 'send' ? { model: 'claude-opus-5-5', ...body } : body),
      });
      expect(response.status).toBe(200);
      return response.json();
    },
  };
}

const sentSchema = z.object({ messageId: z.string() });
const receivedSchema = z.object({ deliveries: z.array(z.object({ deliveryId: z.string(), messageId: z.string() })) });

async function signedInPage(options?: BrowserContextOptions): Promise<Page> {
  const context = await browser.newContext({ ...options, baseURL: web.url });
  contexts.push(context);
  const page = await context.newPage();
  await signIn(page, OPERATOR);
  await page.getByRole('heading', { name: 'Fleet overview' }).waitFor();
  await page.goto('/?view=list');
  return page;
}

/** Closes the health snapshot before pruning, as the fleet's pass does. */
async function pruneWithFiveDaysOfRetention(at: string): Promise<void> {
  await database.$executeRaw`UPDATE fleets SET retention_set = true, retention_days = 5 WHERE id = ${argo.fleetId}`;
  clock.set(at);
  await useCases.closeHealthSnapshots();
  await useCases.pruneHistory((_, error) => { throw error; });
}

/** A message's row, found by what it says: the question and its reply are rows of one thread. */
function messageRow(page: Page | Locator, saying: string | RegExp) {
  return page.getByTestId('message-row').filter({ hasText: saying });
}

/** The asked message's line: its JSON fields as `key value`. */
const ASKED = 'task review';

describe('the ship page', () => {
  it('opens a message task from its report and shows the matching recipient progress', async () => {
    // Given a recipient reporting progress on a sent message.
    const sender = await crewedOverRest({ name: 'w2-sender', type: 'planner' });
    const recipient = await crewedOverRest({ name: 'w2-recipient', type: 'writer' });
    const { messageId } = sentSchema.parse(await sender.call('send', { selector: { kind: 'ship', shipId: recipient.shipId }, payload: 'Write the monitoring guide', idempotencyKey: newKey() }));
    await recipient.call('report', { state: 'working', note: 'Drafting the guide', task: { kind: 'message', fleetId: argo.fleetId, messageId }, step: { at: 1, of: 4 } });
    const page = await signedInPage();
    await page.goto(`/ships/${recipient.shipId}`);

    // When the viewer follows the server-authorized task link.
    await page.getByTestId('ship-report-task').click();
    const progress = page.getByTestId('message-recipient-progress');
    await progress.waitFor();

    // Then the message sheet opens, with progress separate from its delivery state.
    expect(page.url()).toContain(`/messages/${messageId}`);
    await expect(progress.textContent()).resolves.toContain('Working');
    await expect(progress.textContent()).resolves.toContain('step 1 of 4');
    await expect(progress.textContent()).resolves.toContain('Drafting the guide');
    await recipient.call('report', { state: 'working', task: null });
    await page.reload();
    await page.getByTestId('message-sheet').getByTestId('message-payload').waitFor();
    await expect(page.getByTestId('message-recipient-progress').count()).resolves.toBe(0);
  });

  it('shows two ships exchanging messages over the API: the thread and each delivery state, live, the delivery history, and the models they state', async () => {
    const planner = await crewedOverRest({ name: 'planner', type: 'planner' });
    const scout = await crewedOverRest({ name: 'scout', type: 'reviewer' });
    const page = await signedInPage();
    await page.getByRole('link', { name: 'scout', exact: true }).click();
    await page.waitForURL(`${web.url}/ships/${scout.shipId}`);
    await page.getByTestId('ship-header').getByText('Crewed', { exact: true }).first().waitFor();
    await page.getByRole('tab', { name: 'Messages' }).click();
    await page.waitForURL(`${web.url}/ships/${scout.shipId}?tab=messages`);

    const asked = sentSchema.parse(
      await planner.call('send', {
        selector: { kind: 'ship', name: 'scout' },
        payload: '{"task":"review","pr":48}',
        contentType: 'application/json',
        idempotencyKey: 'ask-scout',
      }),
    ).messageId;
    await messageRow(page, ASKED).getByText('Pending').waitFor({ timeout: LIVE_TIMEOUT_MS });

    const [delivery] = receivedSchema.parse(await scout.call('receive', { max: 1 })).deliveries;
    await messageRow(page, ASKED).getByText('Handed (pulled)').waitFor({ timeout: LIVE_TIMEOUT_MS });
    await scout.call('ack', { deliveryId: delivery?.deliveryId });
    await messageRow(page, ASKED).getByText('Acknowledged').waitFor({ timeout: LIVE_TIMEOUT_MS });

    sentSchema.parse(
      await scout.call('send', {
        selector: { kind: 'ship', name: 'planner' },
        payload: 'Reviewed: two comments on PR 48',
        idempotencyKey: 'answer-planner',
        inReplyTo: asked,
      }),
    );
    const thread = page.getByTestId('message-thread').filter({ has: messageRow(page, ASKED) });
    await messageRow(thread, 'Reviewed: two comments on PR 48').getByText('Pending').waitFor({ timeout: LIVE_TIMEOUT_MS });
    await expect(page.getByTestId('message-thread').count()).resolves.toBe(1);

    await page.getByRole('tab', { name: 'Timeline' }).click();
    const timeline = page.getByTestId('ship-timeline');
    await timeline.getByTestId('ship-timeline-entry').filter({ hasText: 'Sent a message to' }).waitFor();
    await timeline.getByTestId('ship-timeline-entry').filter({ hasText: 'acknowledged' }).waitFor();

    await page.getByRole('tab', { name: 'Messages' }).click();
    await messageRow(page, ASKED).click();
    const sheet = page.getByTestId('message-sheet');
    await sheet.waitFor();
    expect(page.url()).toContain(`message=${asked}`);
    const history = sheet.getByTestId('delivery-history-entry');
    await history.nth(2).waitFor();
    const types = await Promise.all((await history.all()).map((entry) => entry.getAttribute('data-type')));
    expect(types).toEqual([
      'DeliveryAcknowledged',
      'DeliveryHanded',
      'MessageAccepted',
    ]);
    await sheet.getByText('"task": "review"').waitFor();
    // The model the planner's session stated with the message, and the scout's harness and current model in the header.
    await expect(sheet.getByTestId('message-model').textContent()).resolves.toBe('claude-opus-5-5');
    await expect(page.getByTestId('ship-model').textContent()).resolves.toMatch(/^Claude Code·claude-opus-5-5$/);

    // The accepted event, not the later delivery event, describes the same message from both ships' viewpoints.
    for (const perspective of [
      { shipId: scout.shipId, sentence: 'Received a message from planner' },
      { shipId: planner.shipId, sentence: 'Sent a message to scout' },
    ]) {
      await page.goto(`/ships/${perspective.shipId}`);
      // The timeline is newest first, so the accepted event precedes any delivery event with the same sentence.
      const accepted = page.getByTestId('ship-timeline').getByTestId('ship-timeline-entry')
        .filter({ hasText: perspective.sentence }).last();
      await accepted.waitFor();
      await expect(accepted.getAttribute('data-type')).resolves.toBe('MessageAccepted');
      await accepted.getByRole('button').click();
      await page.getByTestId('message-sheet').getByText('"task": "review"').waitFor();
      await page.waitForURL(`${web.url}/ships/${perspective.shipId}?message=${asked}`);
    }

    // On the overview, the scout's row says what it runs on and its model.
    await page.goto('/?view=list');
    const row = page.getByTestId('fleet-row-scout');
    await expect(row.getByTestId('fleet-runs-on').getByTestId('fleet-model-hint').textContent()).resolves.toMatch(/^claude-opus-5-5, Model, stated /);
    await row.getByText('Claude Code').first().waitFor();
  });

  it("replies as argo from a message's sheet: the reply reaches its sender, naming the message", async () => {
    const helmsman = await crewedOverRest({ name: 'helmsman', type: 'planner' });
    const deckhand = await crewedOverRest({ name: 'deckhand', type: 'reviewer' });
    const asked = sentSchema.parse(
      await helmsman.call('send', {
        selector: { kind: 'ship', shipId: deckhand.shipId },
        payload: 'Which branch?',
        idempotencyKey: 'which-branch',
      }),
    ).messageId;
    const page = await signedInPage();
    await page.goto(`/ships/${deckhand.shipId}?tab=messages&message=${asked}`);
    const sheet = page.getByTestId('message-sheet');

    await sheet.getByTestId('message-reply').click();
    const dialog = page.getByTestId('compose-dialog');
    await dialog.getByTestId('compose-payload').fill('main');
    await dialog.getByTestId('compose-send').click();

    await dialog.waitFor({ state: 'hidden' });
    const replied = z
      .object({ deliveries: z.array(z.object({ payload: z.string(), inReplyTo: z.string().nullable() })) })
      .parse(await helmsman.call('receive', {}));
    expect(replied.deliveries).toEqual([expect.objectContaining({ payload: 'main', inReplyTo: asked })]);
  });

  it('scenario 19: a timeline link to a removed ship opens its dates and retained history without ship actions', async () => {
    // Given a timeline entry that names a ship removed by retention.
    clock.set('2026-08-12T12:00:00.000Z');
    const tester = await crewedOverRest({ name: 'tester', type: 'core' });
    const trierarch = unwrap(await useCases.commissionShip(argo, { name: 'retained-trierarch', type: 'computer', kind: 'trierarch', idempotencyKey: newKey() }));
    const plugin = unwrap(await useCases.commissionShip(argo, { name: 'retained-plugin', type: 'service', kind: 'plugin', idempotencyKey: newKey() }));
    const owner = unwrap(await useCases.commissionShip(argo, { name: 'tester-member', type: 'core', idempotencyKey: newKey() }));
    const peer = unwrap(await useCases.commissionShip(argo, { name: 'retained-history-peer', type: 'planner', idempotencyKey: newKey() }));
    unwrap(await useCases.setOwner(argo, { shipId: owner.shipId, ownerShipId: tester.shipId }));
    unwrap(await useCases.setOwner(argo, { shipId: peer.shipId, ownerShipId: owner.shipId }));
    unwrap(await useCases.retireShip(argo, { shipId: owner.shipId }));
    clock.set('2026-09-03T14:02:00.000Z');
    const payload = 'Still waiting for the peer';
    await tester.call('send', {
      selector: { kind: 'ship', shipId: peer.shipId },
      payload,
      idempotencyKey: newKey(),
    });
    unwrap(await useCases.retireShip(argo, { shipId: trierarch.shipId }));
    unwrap(await useCases.retireShip(argo, { shipId: plugin.shipId }));
    unwrap(await useCases.retireShip(argo, { shipId: tester.shipId }));
    await pruneWithFiveDaysOfRetention('2026-10-04T15:00:00.000Z');
    const page = await signedInPage({ timezoneId: 'UTC', reducedMotion: 'reduce' });
    await page.goto(`/ships/${peer.shipId}`);

    // When argo follows the link in the retained entry.
    const timeline = page.getByTestId('ship-timeline');
    const ownerLink = timeline.getByTestId('ship-timeline-entry').filter({ hasText: 'Owner retired:' })
      .getByRole('link', { name: new RegExp(`^(tester|${tester.shipId})`) });
    await ownerLink.click({ timeout: 10_000 });

    // Then the remnant shows its dates and retained history, with no ship actions.
    const header = page.getByTestId('ship-header');
    await header.getByText('Retired on 3 Sep 2026, 14:02, removed on 4 Oct 2026, 15:00. Kept: its name, type and the history that names it.').waitFor({ timeout: 6_000 });
    for (const date of ['12 Aug 2026', '3 Sep 2026', '4 Oct 2026']) {
      await header.getByText(date, { exact: true }).waitFor();
    }
    await expect(header.getByRole('button').count()).resolves.toBe(0);
    await expect(header.getByText('Permissions', { exact: true }).count()).resolves.toBe(0);
    await timeline.getByText('Commissioned', { exact: false }).first().waitFor();
    await expect.soft(page.getByRole('tab', { name: 'Schedules' }).count()).resolves.toBe(0);

    await page.goto(`/ships/${tester.shipId}?tab=schedules`);
    await header.getByText('Removed', { exact: true }).waitFor();
    await expect.soft(page.getByRole('tab', { name: 'Timeline' }).getAttribute('aria-selected')).resolves.toBe('true');

    await page.getByRole('tab', { name: 'Messages' }).click();
    await messageRow(page, payload).click();
    const sheet = page.getByTestId('message-sheet');
    await sheet.getByTestId('message-payload').filter({ hasText: payload }).waitFor();
    await expect.soft(page.getByRole('button', { name: /^Reply\b/ }).count()).resolves.toBe(0);

    for (const [ship, badge] of [[trierarch, 'Kind: Trierarch'], [plugin, 'plugin']] as const) {
      await page.goto(`/ships/${ship.shipId}`);
      await header.getByText('Removed', { exact: true }).waitFor();
      await expect.soft(header.getByText(badge, { exact: true }).count()).resolves.toBe(1);
      await expect(header.getByRole('heading').textContent()).resolves.toContain(ship.shipId.slice(-4));
    }
  });

  it('scenario 21: a removed ship whose messages were pruned shows No messages kept and the retention date', async () => {
    // Given a removed ship whose only message was pruned after retirement.
    clock.set('2026-10-07T10:00:00.000Z');
    const sender = await crewedOverRest({ name: 'old-message-sender', type: 'planner' });
    const tester = await crewedOverRest({ name: 'tester', type: 'core' });
    await sender.call('send', {
      selector: { kind: 'ship', shipId: tester.shipId },
      payload: 'This delivery is abandoned on retirement',
      idempotencyKey: newKey(),
    });
    clock.set('2026-10-08T14:02:00.000Z');
    unwrap(await useCases.retireShip(argo, { shipId: tester.shipId }));
    await pruneWithFiveDaysOfRetention('2026-11-04T15:00:00.000Z');
    const page = await signedInPage({ timezoneId: 'UTC', reducedMotion: 'reduce' });
    await page.goto(`/ships/${tester.shipId}`);

    // When argo opens the remnant's Messages tab.
    await page.getByRole('tab', { name: 'Messages' }).click();

    // Then the empty state names the retained history and its cutoff.
    const messages = page.getByRole('tabpanel', { name: 'Messages', exact: true });
    await messages.getByRole('heading', { name: 'No messages kept' }).waitFor({ timeout: 6_000 });
    await messages.getByText('This fleet keeps its finished history from 30 Oct 2026, 15:00. Older open deliveries stay.').waitFor();
  });
});

import type { FleetId, ShipId } from '@aeolus-fleet/common';
import { SCOPES } from '@aeolus-fleet/common';
import { createTRPCClient, httpBatchLink } from '@trpc/client';
import type { FastifyInstance } from 'fastify';
import type { Browser, BrowserContext, Locator, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaClient, type PrismaClient } from '../packages/core/src/adapters/prisma/client.js';
import { createApp } from '../packages/core/src/app.js';
import type { AppRouter } from '../packages/core/src/index.js';
import { createUseCases } from '../packages/core/src/wiring.js';
import { FLEET_URL } from '../packages/core/test/support/core-fixtures.js';
import { createMigratedDatabase } from '../packages/core/src/testing/database.js';
import { newKey } from '../packages/core/src/testing/keys.js';
import { unwrap } from '../packages/core/src/testing/result.js';
import { visible } from './support/browser.js';
import { launchChromium, reserveWebUrl, startWeb, type RunningWeb } from './support/web.js';

// The guide (decision 0024) on a phone (#721): a step about a ship timeline's
// newest entry and the entries just below it leaves both in sight beside its
// popover, rather than covering what follows the anchor.

const INSTALLATION_TOKEN = 'aeolus_installation_test_0123456789abcdef';
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
/**
 * Renames that fill the timeline past the fold, so its newest entry can sit mid window and the
 * visitor can scroll it out of the window. With the events of its commission they are one page of the Timeline.
 */
const RENAMES = 18;
const ANCHOR = 'ship-timeline-entry';
/**
 * The step's page: the ship's Timeline with its Show filter on Setup changes, so every rename
 * is a row of its own. Without a filter the Timeline folds them into one line (docs/design/ship-page).
 */
const stepPath = () => `/ships/${shipId}?show=setup`;
/** How far the visitor scrolls down: past the anchor, so it leaves the top of the window. */
const VISITOR_SCROLL = 600;
/**
 * The parts of a ship page that answer at once; the parts above the timeline wait.
 * The number the live updates follow from answers at once too: it is no part of the page,
 * and the resync it gates reloads every read, which must happen while the parts above still wait (#1169).
 */
const EARLY = /shipTimeline|console\.guide|fleet\.follow/;

let database: PrismaClient;
let server: FastifyInstance;
let serverUrl: string;
let web: RunningWeb;
let browser: Browser;
const contexts: BrowserContext[] = [];
let fleetId: FleetId;
let shipId: ShipId;

function installation() {
  return createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: `${serverUrl}/trpc`, headers: { 'x-aeolus-installation-token': INSTALLATION_TOKEN } })] }).installation;
}

beforeAll(async () => {
  const databaseUrl = await createMigratedDatabase();
  database = createPrismaClient(databaseUrl);
  const webUrl = await reserveWebUrl();
  server = createApp({ databaseUrl, publicUrl: FLEET_URL, consoleOrigin: webUrl, logger: false, installationToken: INSTALLATION_TOKEN });
  serverUrl = await server.listen({ host: '127.0.0.1', port: 0 });
  web = await startWeb({ url: webUrl, serverUrl });
  browser = await launchChromium();
  const created = await installation().fleets.create.mutate({ requestId: newKey(), name: 'harbour', operatorEmail: 'harbour@example.com', viewer: true });
  fleetId = created.fleetId;
  const argo = { fleetId, shipId: created.operatorShipId, kind: 'operator' as const, scopes: [...SCOPES] };
  const core = createUseCases({ prisma: database });
  ({ shipId } = unwrap(await core.commissionShip(argo, { idempotencyKey: newKey(), name: 'scout-0', type: 'scout' })));
  for (let index = 1; index <= RENAMES; index += 1) {
    unwrap(await core.renameShip(argo, { shipId, name: `scout-${String(index)}` }));
  }
  await installation().guide.set.mutate({
    guide: {
      audience: 'viewers',
      steps: [{ path: stepPath(), anchor: ANCHOR, title: 'What happened last', text: 'The newest change sits on top; older ones follow below it.' }],
    },
  });
});

afterAll(async () => {
  await Promise.all(contexts.map((context) => context.close()));
  await browser.close();
  await web.stop();
  await server.close();
  await database.$disconnect();
});

/**
 * Holds every read but the EARLY ones until `answered` settles. The ship header's read
 * goes through the console's /api/reports, not /trpc: holding /trpc alone let the header
 * land as the visitor scrolled, and the visitor then scrolled from the top of the page (#2016).
 */
async function holdBackPartsAboveTimeline(page: Page, answered: () => Promise<unknown>): Promise<void> {
  const isRead = (url: URL) => url.pathname.startsWith('/trpc/') || url.pathname.startsWith('/api/reports/');
  await page.route(isRead, async (route) => {
    if (!EARLY.test(route.request().url())) {
      await answered();
    }
    await route.continue();
  });
}

async function signedInViewer(): Promise<Page> {
  const { ticket } = await installation().operators.issueSignInTicket.mutate({ fleetId, as: 'viewer' });
  const context = await browser.newContext({ baseURL: web.url, ...PHONE });
  contexts.push(context);
  const page = await context.newPage();
  await page.goto(`/sign-in/ticket?ticket=${encodeURIComponent(ticket)}`);
  await page.getByRole('heading', { name: 'Fleet overview' }).waitFor();
  return page;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function overlaps(one: Box, other: Box): boolean {
  return one.x < other.x + other.width && other.x < one.x + one.width && one.y < other.y + other.height && other.y < one.y + one.height;
}

/** Where each part sits now; null while a part is not on the page. */
async function boxesOf(locators: Locator[]): Promise<(Box | null)[]> {
  return Promise.all(locators.map((locator) => locator.boundingBox({ timeout: 1_000 }).catch(() => null)));
}

/** Opens the step's page and checks its anchor and the entry below it are in sight beside its popover. */
async function expectAnchorAndNextEntryInSight(page: Page, whenInSight: () => Promise<void> = () => Promise.resolve()): Promise<void> {
  await page.goto(stepPath());
  const step = page.getByTestId('tour-step');
  await step.getByText('What happened last').waitFor();
  await expect.poll(() => step.getAttribute('data-placement')).toBe('anchored');
  const entries = visible(page, ANCHOR);
  await expect.poll(() => entries.count()).toBeGreaterThan(RENAMES);
  await whenInSight();

  // The page and the popover move into place by themselves: the final position is what is asserted, until it holds.
  await expect.poll(() => entriesOutOfSight(step, entries)).toEqual([]);
}

/** Which of the newest two entries is not wholly in the window, or sits under the popover; empty once both are in sight. */
async function entriesOutOfSight(step: Locator, entries: Locator): Promise<string[]> {
  const [popover, ...shown] = await boxesOf([step, entries.nth(0), entries.nth(1)]);
  if (!popover) {
    return ['popover'];
  }
  return shown.flatMap((entry, index) => (entry && entry.y >= 0 && entry.y + entry.height <= PHONE.viewport.height && !overlaps(popover, entry) ? [] : [`entry ${String(index)}`]));
}

describe('a guide step on a phone', () => {
  it('leaves its anchor and the entry below it in sight beside its popover', async () => {
    await expectAnchorAndNextEntryInSight(await signedInViewer());
  });

  it('keeps them in sight when what sits above the anchor loads after it', async () => {
    const page = await signedInViewer();
    const late = Promise.withResolvers<undefined>();
    await holdBackPartsAboveTimeline(page, () => late.promise);
    await expectAnchorAndNextEntryInSight(page, async () => {
      // The timeline and the guide are on the page; now the parts above it answer.
      late.resolve(undefined);
      await page.getByRole('heading', { name: `scout-${String(RENAMES)}` }).waitFor();
    });
  });

  it('leaves the page where the visitor scrolled it when what sits above the anchor loads later', async () => {
    const page = await signedInViewer();
    const late = Promise.withResolvers<undefined>();
    await holdBackPartsAboveTimeline(page, () => late.promise);
    await page.goto(stepPath());
    const step = page.getByTestId('tour-step');
    await step.getByText('What happened last').waitFor();
    await expect.poll(() => step.getAttribute('data-placement')).toBe('anchored');
    const entries = visible(page, ANCHOR);
    await page.mouse.move(PHONE.viewport.width / 2, PHONE.viewport.height / 2);
    await page.mouse.wheel(0, VISITOR_SCROLL);
    await expect.poll(async () => (await entries.nth(0).boundingBox())?.y).toBeLessThan(0);
    late.resolve(undefined);
    await page.getByRole('heading', { name: `scout-${String(RENAMES)}` }).waitFor();

    await expect.poll(async () => (await boxesOf([entries.nth(0)]))[0]?.y).toBeLessThan(0);
  });
});


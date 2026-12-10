import { createIdGenerator, EVENT_TYPES, type EventType, type HarbourOutput, type ListedShip, type LiveFleetEvent, type ShipId } from '@aeolus-fleet/common';
import type { AppRouter } from '@aeolus-fleet/core';
import { InfiniteQueryObserver, notifyManager, QueryClient, QueryObserver } from '@tanstack/react-query';
import { createTRPCClient, httpLink } from '@trpc/client';
import { createTRPCOptionsProxy } from '@trpc/tanstack-react-query';
import { describe, expect, it } from 'vitest';

import { INBOX_KEY } from './inbox';
import { SHIP_MESSAGE_CARD_KEY } from './ship-message-card';
import { uniqueById } from './paged-list';
import { SQUADRONS_CONNECTION_KEY } from './squadrons';
import { TRIERARCH_PLUGIN_CONNECTION_KEY } from './trierarch-plugin';
import { createLiveFleetHandler, createLiveReloads, isAttentionChange, isBuiltInRulesChange, isDeclaredRulesChange, isFeatureFlagChange, isLabelChange, isNetworkRulesChange, isSealingChange, isShipChange, liveStateOf } from './live-fleet';

describe('liveStateOf', () => {
  it.each([
    ['pending', 'live'],
    ['connecting', 'reconnecting'],
    ['idle', 'offline'],
    ['error', 'offline'],
  ] as const)('words a %s subscription as %s', (status, live) => {
    expect(liveStateOf(status)).toBe(live);
  });
});

describe('isShipChange', () => {
  it.each([
    'ShipCommissioned',
    'ShipClaimed',
    'LeaseRevoked',
    'CredentialRevoked',
    'StartingPromptIssued',
    'ShipRetired',
    'DeliveryAcknowledged',
    'DeliveryUndeliverable',
    'ShipReported',
    'LabelAssigned',
    'LabelUnassigned',
    'LabelRetired',
    'AlertRaised',
    'AlertCleared',
  ] as const)(
    "changes a ship's row for %s",
    (type) => {
      expect(isShipChange(type)).toBe(true);
    },
  );

  it.each(['MessageAccepted', 'DeliveryHanded', 'DeliveryReturned'] as const)(
    "leaves the ships' rows alone for %s",
    (type) => {
      expect(isShipChange(type)).toBe(false);
    },
  );
});

describe('isLabelChange', () => {
  it.each(['LabelDefined', 'LabelValuesChanged', 'LabelRetired', 'LabelAssigned', 'LabelUnassigned', 'LabelDeleted'] as const)('reloads the labels for %s', (type) => {
    expect(isLabelChange(type)).toBe(true);
  });

  it.each(['ShipCommissioned', 'ShipRetired', 'MessageAccepted'] as const)('leaves the labels alone for %s', (type) => {
    expect(isLabelChange(type)).toBe(false);
  });
});

describe('isFeatureFlagChange', () => {
  it.each(['FeatureFlagTurnedOn', 'FeatureFlagTurnedOff'] as const)('reloads the session, which answers the flags, for %s (decision 0069)', (type) => {
    expect(isFeatureFlagChange(type)).toBe(true);
  });

  it.each(['FleetSealingTurnedOn', 'MessageAccepted'] as const)('leaves the session alone for %s', (type) => {
    expect(isFeatureFlagChange(type)).toBe(false);
  });
});

describe('isSealingChange', () => {
  it.each(['FleetSealingTurnedOn', 'FleetPayloadsSealed', 'FleetDataKeyCreated', 'FleetCompanyKeyChanged', 'FleetRecoveryKeyChanged', 'FleetKeysRecovered', 'FleetKeyUnavailable', 'FleetKeyAvailable'] as const)('reloads the sealing page for %s', (type) => {
    expect(isSealingChange(type)).toBe(true);
  });

  it.each(['ShipCommissioned', 'MessageAccepted'] as const)('leaves the sealing alone for %s', (type) => {
    expect(isSealingChange(type)).toBe(false);
  });
});

describe('isAttentionChange', () => {
  it.each(['DeliveryUndeliverable', 'DeliveryNotHandled', 'DeliveryDismissed'] as const)('reloads Needs attention for %s', (type) => {
    expect(isAttentionChange(type)).toBe(true);
  });

  it.each([
    'MessageAccepted',
    'LeasePushed',
    'DeliveryReceived',
    'DeliveryHanded',
    'DeliveryAcknowledged',
    'DeliveryHandled',
    'DeliveryOverdue',
    'DeliveryReturned',
    'TurnReported',
    'DeliveryAbandoned',
    'ShipRetired',
  ] as const)(
    'leaves Needs attention alone for %s',
    (type) => {
      expect(isAttentionChange(type)).toBe(false);
    },
  );
});

describe('isDeclaredRulesChange', () => {
  it('reloads the declared rules for NetworkRulesDeclared', () => {
    expect(isDeclaredRulesChange('NetworkRulesDeclared')).toBe(true);
  });

  it.each(['NetworkRulesSet', 'LabelRetired', 'ShipRetired', 'MessageAccepted'] as const)('leaves the declared rules alone for %s', (type) => {
    expect(isDeclaredRulesChange(type)).toBe(false);
  });
});

describe('isBuiltInRulesChange', () => {
  it.each(['BuiltInRuleChanged', 'NetworkRulesSet'] as const)('reloads the built-in rules for %s, which turns one on or off', (type) => {
    expect(isBuiltInRulesChange(type)).toBe(true);
  });

  it.each(['NetworkRulesDraftSaved', 'NetworkRulesDeclared', 'MessageAccepted'] as const)('leaves the built-in rules alone for %s', (type) => {
    expect(isBuiltInRulesChange(type)).toBe(false);
  });
});

describe('isNetworkRulesChange', () => {
  it.each(['NetworkRulesSet', 'NetworkRulesDraftSaved', 'NetworkRulesDraftDiscarded', 'NetworkRulesDeclared', 'BuiltInRuleChanged'] as const)(
    'reloads the network rules, what the draft changes and the reach for %s',
    (type) => {
      expect(isNetworkRulesChange(type)).toBe(true);
    },
  );

  it.each(['LabelAssigned', 'MessageAccepted'] as const)('leaves them alone for %s', (type) => {
    expect(isNetworkRulesChange(type)).toBe(false);
  });
});

describe('live reloads', () => {
  it('reads again after an event that comes while the first read is in flight, which may have read before the change', async () => {
    const queryClient = new QueryClient();
    const reads: ((value: string) => void)[] = [];
    const observer = new QueryObserver(queryClient, {
      queryKey: ['fleet', 'inbox'],
      queryFn: () =>
        new Promise<string>((resolve) => {
          reads.push(resolve);
        }),
    });
    const unsubscribe = observer.subscribe(() => undefined);
    await expect.poll(() => reads).toHaveLength(1);

    // An event for a change committed after the first read began.
    createLiveReloads(queryClient)(['fleet']);
    reads[0]?.('before the change');
    await expect.poll(() => reads).toHaveLength(2);
    reads[1]?.('after the change');

    await expect.poll(() => queryClient.getQueryData(['fleet', 'inbox'])).toBe('after the change');
    unsubscribe();
  });

  it('reads again a query that already has data, as an invalidation does', async () => {
    const queryClient = new QueryClient();
    let reads = 0;
    const observer = new QueryObserver(queryClient, {
      queryKey: ['fleet', 'list'],
      queryFn: () => {
        reads += 1;
        return Promise.resolve(`read ${String(reads)}`);
      },
    });
    const unsubscribe = observer.subscribe(() => undefined);
    await expect.poll(() => queryClient.getQueryData(['fleet', 'list'])).toBe('read 1');

    createLiveReloads(queryClient)(['fleet']);

    await expect.poll(() => queryClient.getQueryData(['fleet', 'list'])).toBe('read 2');
    unsubscribe();
  });

  it('keeps one read of a query in flight for a burst of events, and reads once more after it for the events that came meanwhile (#1027)', async () => {
    const queryClient = new QueryClient();
    const reads: ((value: string) => void)[] = [];
    let inFlight = 0;
    let mostInFlight = 0;
    const observer = new QueryObserver(queryClient, {
      queryKey: ['fleet', 'list'],
      queryFn: () =>
        new Promise<string>((resolve) => {
          inFlight += 1;
          mostInFlight = Math.max(mostInFlight, inFlight);
          reads.push((value) => {
            inFlight -= 1;
            resolve(value);
          });
        }),
    });
    const unsubscribe = observer.subscribe(() => undefined);
    await expect.poll(() => reads).toHaveLength(1);
    reads[0]?.('first');
    await expect.poll(() => queryClient.getQueryData(['fleet', 'list'])).toBe('first');
    const reload = createLiveReloads(queryClient);

    reload(['fleet']);
    await expect.poll(() => reads).toHaveLength(2);
    for (let event = 0; event < 25; event += 1) {
      reload(['fleet']);
    }
    reads[1]?.('during the burst');
    await expect.poll(() => reads).toHaveLength(3);
    reads[2]?.('after the burst');

    await expect.poll(() => queryClient.getQueryData(['fleet', 'list'])).toBe('after the burst');
    expect(reads).toHaveLength(3);
    expect(mostInFlight).toBe(1);
    unsubscribe();
  });
});

const newId = createIdGenerator();
const SERVER = 'http://fleet.test/trpc';
/** Long enough for a reload an event asks for to reach the server. */
const SETTLE_MS = 50;

function aShip(ship: Partial<ListedShip>): ListedShip {
  return {
    id: newId('ship'),
    name: 'builder',
    type: 'builder',
    kind: 'agent',
    status: 'crewed',
    startingPrompt: null,
    location: null,
    lastSeenAt: null,
    ping: null,
    scopes: ['messages:send', 'messages:receive'],
    report: null, harness: null, model: null, activity: null, openAlertCount: 0, pluginReads: null, awaitingCrewSince: null, crewRequest: null, labels: [], retiredAt: null, ownerShipId: null,
    ...ship,
  };
}

function anEvent(type: EventType, about: { shipId: ShipId | null; hasMessage: boolean }): LiveFleetEvent {
  return {
    seq: 1,
    id: newId('event'),
    type,
    occurredAt: '2026-10-23T05:00:00.000Z',
    actorKind: 'ship',
    actorShipId: null,
    actorAccountId: null,
    actorSignedInAccountId: null,
    shipId: about.shipId,
    messageId: about.hasMessage ? newId('message') : null,
    deliveryId: about.hasMessage ? newId('delivery') : null,
  };
}

/**
 * The live handler over a fake server: each procedure answers what `answers`
 * gives it for its input, and `asked` counts the calls that reached it.
 */
function aLiveFleet(answers: Readonly<Record<string, (input: unknown) => unknown>>) {
  const asked = new Map<string, number>();
  const fetchFromFleet = (input: RequestInfo | URL): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const procedure = url.pathname.split('/').at(-1) ?? '';
    asked.set(procedure, (asked.get(procedure) ?? 0) + 1);
    const rawInput = url.searchParams.get('input');
    const answer = answers[procedure];
    if (answer === undefined) {
      return Promise.resolve(Response.json({ error: { message: `no ${procedure} here`, code: -32004, data: { code: 'NOT_FOUND', httpStatus: 404 } } }, { status: 404 }));
    }
    return Promise.resolve(answer(rawInput === null ? undefined : JSON.parse(rawInput))).then((data) => Response.json({ result: { data } }));
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const trpc = createTRPCOptionsProxy<AppRouter>({ client: createTRPCClient<AppRouter>({ links: [httpLink({ url: SERVER, fetch: fetchFromFleet })] }), queryClient });
  const highlighted: ShipId[] = [];
  const onItem = createLiveFleetHandler({
    trpc,
    queryClient,
    reload: createLiveReloads(queryClient),
    onPlacedFirst: (shipId) => {
      highlighted.push(shipId);
    },
  });
  const shown: (() => void)[] = [];
  return {
    trpc,
    queryClient,
    onItem,
    /** The ships the overview highlights, in the order they were placed first. */
    highlighted,
    askedOf: (procedure: string) => asked.get(procedure) ?? 0,
    /** Shows a read on the page, as a part that asks it does. */
    show: (observer: { subscribe: (listener: () => void) => () => void }) => {
      shown.push(observer.subscribe(() => undefined));
    },
    close: () => {
      shown.forEach((unsubscribe) => {
        unsubscribe();
      });
    },
  };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

describe('the live fleet (performance design, decision 3)', () => {
  it("reads each of the page's reads once on its first load when nothing committed before the socket subscribed (#1169, #1127)", async () => {
    const live = aLiveFleet({
      'fleet.follow': () => ({ events: [], lastSeq: 7 }),
      'fleet.list': () => new Promise((resolve) => setTimeout(() => { resolve([]); }, SETTLE_MS)),
      'fleet.health': () => ({}),
      'fleet.labels': () => [],
    });
    // The inbox and the plugins' connections are console reads (lib/console-reads.ts), each counted as the web app's server is asked it.
    const consoleReads = new Map<string, number>();
    const aConsoleRead = (queryKey: readonly unknown[], read: string) =>
      new QueryObserver(live.queryClient, { queryKey, queryFn: () => { consoleReads.set(read, (consoleReads.get(read) ?? 0) + 1); return null; } });
    live.show(new QueryObserver(live.queryClient, live.trpc.fleet.list.queryOptions()));
    live.show(new QueryObserver(live.queryClient, live.trpc.fleet.health.queryOptions()));
    live.show(new QueryObserver(live.queryClient, live.trpc.fleet.labels.queryOptions()));
    live.show(aConsoleRead([...INBOX_KEY, 'open'], 'inbox'));
    live.show(aConsoleRead(SQUADRONS_CONNECTION_KEY, 'squadrons-connection'));
    live.show(aConsoleRead(TRIERARCH_PLUGIN_CONNECTION_KEY, 'trierarch-plugin-connection'));
    await expect.poll(() => live.askedOf('fleet.list')).toBe(1);

    live.onItem({ kind: 'resync' }, 7);
    await settled();
    await settled();

    expect({ list: live.askedOf('fleet.list'), health: live.askedOf('fleet.health'), labels: live.askedOf('fleet.labels'), ...Object.fromEntries(consoleReads) }).toEqual({
      list: 1,
      health: 1,
      labels: 1,
      inbox: 1,
      'squadrons-connection': 1,
      'trierarch-plugin-connection': 1,
    });
    live.close();
  });

  it("shows a change committed between the page's first read and the socket subscribing (#1169)", async () => {
    let labels = [{ name: 'team' }];
    let inbox = ['first'];
    const live = aLiveFleet({ 'fleet.follow': () => ({ events: [], lastSeq: 7 }), 'fleet.labels': () => labels });
    const shownLabels = new QueryObserver(live.queryClient, live.trpc.fleet.labels.queryOptions());
    const shownInbox = new QueryObserver(live.queryClient, { queryKey: [...INBOX_KEY, 'open'], queryFn: () => inbox });
    live.show(shownLabels);
    live.show(shownInbox);
    await expect.poll(() => [shownLabels.getCurrentResult().data, shownInbox.getCurrentResult().data]).toEqual([[{ name: 'team' }], ['first']]);

    labels = [{ name: 'team' }, { name: 'region' }];
    inbox = ['second', 'first'];
    live.onItem({ kind: 'resync' }, 8);

    await expect.poll(() => [shownLabels.getCurrentResult().data, shownInbox.getCurrentResult().data]).toEqual([[{ name: 'team' }, { name: 'region' }], ['second', 'first']]);
    live.close();
  });

  it('reloads a read the page kept from before it opened, on the resync sent as the socket opens', async () => {
    const live = aLiveFleet({ 'fleet.follow': () => ({ events: [], lastSeq: 7 }), 'fleet.stuckCount': () => ({ count: 2, oldestSince: null }) });
    live.queryClient.setQueryData(live.trpc.fleet.stuckCount.queryKey(), { count: 0, oldestSince: null }, { updatedAt: Date.now() - 60_000 });
    const shown = new QueryObserver(live.queryClient, { ...live.trpc.fleet.stuckCount.queryOptions(), staleTime: Infinity });
    live.show(shown);

    live.onItem({ kind: 'resync' }, 7);

    await expect.poll(() => shown.getCurrentResult().data).toEqual({ count: 2, oldestSince: null });
    live.close();
  });

  it('reloads every fleet query on a resync after the first: the browser fell behind or reconnected', async () => {
    const live = aLiveFleet({ 'fleet.follow': () => ({ events: [], lastSeq: 7 }), 'fleet.list': () => [], 'fleet.health': () => ({}) });
    live.show(new QueryObserver(live.queryClient, live.trpc.fleet.list.queryOptions()));
    live.show(new QueryObserver(live.queryClient, live.trpc.fleet.health.queryOptions()));
    await expect.poll(() => live.askedOf('fleet.list') + live.askedOf('fleet.health')).toBe(2);
    live.onItem({ kind: 'resync' }, 7);
    await settled();

    live.onItem({ kind: 'resync' }, 2007);
    await settled();

    expect({ list: live.askedOf('fleet.list'), health: live.askedOf('fleet.health') }).toEqual({ list: 2, health: 2 });
    live.close();
  });

  it("reads a ship's open questions again when a message of the ship is accepted: a question it asked, its answer or its withdrawal", async () => {
    const asker = aShip({});
    const live = aLiveFleet({ 'fleet.shipOpenQuestions': () => ({ items: [], nextCursor: null }) });
    live.show(new QueryObserver(live.queryClient, live.trpc.fleet.shipOpenQuestions.queryOptions({ shipId: asker.id, limit: 20 })));
    await expect.poll(() => live.askedOf('fleet.shipOpenQuestions')).toBe(1);

    live.onItem({ kind: 'event', event: anEvent('MessageAccepted', { shipId: asker.id, hasMessage: true }) });

    await expect.poll(() => live.askedOf('fleet.shipOpenQuestions')).toBe(2);
    live.close();
  });

  it('refreshes the exact question summary and only the card batch containing a changed message', async () => {
    const asker = aShip({});
    const messageId = newId('message');
    const other = newId('message');
    const live = aLiveFleet({ 'fleet.shipQuestionSummary': () => ({ questions: { count: 0, oldest: null, isOneShip: false }, approvals: { count: 0, oldest: null, isOneShip: false } }) });
    const changedKey = [SHIP_MESSAGE_CARD_KEY, newId('message'), messageId];
    const unchangedKey = [SHIP_MESSAGE_CARD_KEY, other];
    let changed = 0;
    let unchanged = 0;
    live.show(new QueryObserver(live.queryClient, { queryKey: changedKey, queryFn: () => Promise.resolve(++changed) }));
    live.show(new QueryObserver(live.queryClient, { queryKey: unchangedKey, queryFn: () => Promise.resolve(++unchanged) }));
    live.show(new QueryObserver(live.queryClient, live.trpc.fleet.shipQuestionSummary.queryOptions({ shipId: asker.id })));
    await expect.poll(() => [changed, unchanged, live.askedOf('fleet.shipQuestionSummary')]).toEqual([1, 1, 1]);

    live.onItem({ kind: 'event', event: { ...anEvent('MessageAccepted', { shipId: asker.id, hasMessage: true }), messageId } });

    await expect.poll(() => [changed, unchanged, live.askedOf('fleet.shipQuestionSummary')]).toEqual([2, 1, 2]);
    live.close();
  });

  it('reloads a concerned ship’s filtered Timeline without refetching another ship’s Timeline', async () => {
    const concerned = aShip({});
    const other = aShip({});
    const live = aLiveFleet({ 'fleet.shipTimeline': () => ({ items: [], nextCursor: null, counts: { messages: 0, turns: 0, tools: 0, deliveries: 0, crew: 0, setup: 0, alerts: 0 }, ships: [], crewStatusChangedAt: null }) });
    const options = (shipId: ShipId) => live.trpc.fleet.shipTimeline.infiniteQueryOptions({ shipId, categories: ['messages'], withShipId: other.id, limit: 20 }, { getNextPageParam: (page) => page.nextCursor ?? undefined });
    live.show(new InfiniteQueryObserver(live.queryClient, options(concerned.id)));
    live.show(new InfiniteQueryObserver(live.queryClient, options(other.id)));
    await expect.poll(() => live.askedOf('fleet.shipTimeline')).toBe(2);

    live.onItem({ kind: 'event', event: anEvent('MessageAccepted', { shipId: concerned.id, hasMessage: true }) });

    await expect.poll(() => live.askedOf('fleet.shipTimeline')).toBe(3);
    live.close();
  });

  it("leaves a ship's open questions as read for an event that accepts no message, and for a message of another ship", async () => {
    const asker = aShip({});
    const live = aLiveFleet({ 'fleet.shipOpenQuestions': () => ({ items: [], nextCursor: null }) });
    live.show(new QueryObserver(live.queryClient, live.trpc.fleet.shipOpenQuestions.queryOptions({ shipId: asker.id, limit: 20 })));
    await expect.poll(() => live.askedOf('fleet.shipOpenQuestions')).toBe(1);

    live.onItem({ kind: 'event', event: anEvent('TurnReported', { shipId: asker.id, hasMessage: false }) });
    live.onItem({ kind: 'event', event: anEvent('DeliveryAcknowledged', { shipId: asker.id, hasMessage: true }) });
    live.onItem({ kind: 'event', event: anEvent('MessageAccepted', { shipId: newId('ship'), hasMessage: true }) });
    await settled();

    expect(live.askedOf('fleet.shipOpenQuestions')).toBe(1);
    live.close();
  });

  it('reloads neither fleet.list nor the full health for any event', async () => {
    const builder = aShip({});
    const live = aLiveFleet({ 'fleet.list': () => [builder], 'fleet.health': () => ({}), 'fleet.listedShip': () => builder, 'fleet.stuckCount': () => ({ count: 0, oldestSince: null }) });
    live.show(new QueryObserver(live.queryClient, live.trpc.fleet.list.queryOptions()));
    live.show(new QueryObserver(live.queryClient, live.trpc.fleet.health.queryOptions()));
    await expect.poll(() => live.askedOf('fleet.list') + live.askedOf('fleet.health')).toBe(2);

    for (const type of EVENT_TYPES) {
      live.onItem({ kind: 'event', event: anEvent(type, { shipId: builder.id, hasMessage: true }) });
    }
    await settled();

    expect({ list: live.askedOf('fleet.list'), health: live.askedOf('fleet.health') }).toEqual({ list: 1, health: 1 });
    live.close();
  });

  it("replaces a ship's row in place on the overview's loaded pages", async () => {
    const argo = aShip({ name: 'argo', type: 'operator', kind: 'operator' });
    const builder = aShip({ status: 'awaitingCrew' });
    const scout = aShip({ name: 'scout' });
    const live = aLiveFleet({ 'fleet.list': () => ({ items: [argo, builder, scout], nextCursor: 'more' }), 'fleet.listedShip': () => ({ ...builder, status: 'crewed' }) });
    const pages = new InfiniteQueryObserver(live.queryClient, live.trpc.fleet.list.infiniteQueryOptions({ limit: 20 }, { getNextPageParam: () => undefined }));
    live.show(pages);
    await expect.poll(() => pages.getCurrentResult().data).toBeDefined();

    live.onItem({ kind: 'event', event: anEvent('ShipClaimed', { shipId: builder.id, hasMessage: false }) });

    await expect.poll(() => pages.getCurrentResult().data?.pages.flatMap((page) => page.items)).toEqual([argo, { ...builder, status: 'crewed' }, scout]);
    live.close();
  });

  it.each([
    { what: 'a commissioned ship', type: 'ShipCommissioned' },
    { what: 'a changed ship beyond the loaded pages', type: 'ShipClaimed' },
  ] as const)("puts $what first on the overview's loaded pages (#1173)", async ({ type }) => {
    const argo = aShip({ name: 'argo', type: 'operator', kind: 'operator' });
    const builder = aShip({});
    const scout = aShip({ name: 'scout', status: 'awaitingCrew' });
    const live = aLiveFleet({ 'fleet.list': () => ({ items: [argo, builder], nextCursor: 'more' }), 'fleet.listedShip': () => scout });
    const pages = new InfiniteQueryObserver(live.queryClient, live.trpc.fleet.list.infiniteQueryOptions({ limit: 20 }, { getNextPageParam: () => undefined }));
    live.show(pages);
    await expect.poll(() => pages.getCurrentResult().data).toBeDefined();

    live.onItem({ kind: 'event', event: anEvent(type, { shipId: scout.id, hasMessage: false }) });

    await expect.poll(() => pages.getCurrentResult().data?.pages.flatMap((page) => page.items)).toEqual([scout, argo, builder]);
    live.close();
  });

  it("shows a ship it put first once when Load more brings the page that holds it (#1173)", async () => {
    const argo = aShip({ name: 'argo', type: 'operator', kind: 'operator' });
    const builder = aShip({});
    const scout = aShip({ name: 'scout', status: 'awaitingCrew' });
    const live = aLiveFleet({
      'fleet.list': (asked) => (typeof asked === 'object' && asked !== null && 'cursor' in asked && asked.cursor === 'page-2' ? { items: [scout], nextCursor: null } : { items: [argo, builder], nextCursor: 'page-2' }),
      'fleet.listedShip': () => scout,
    });
    const pages = new InfiniteQueryObserver(live.queryClient, live.trpc.fleet.list.infiniteQueryOptions({ limit: 20 }, { getNextPageParam: (page) => page.nextCursor ?? undefined }));
    live.show(pages);
    await expect.poll(() => pages.getCurrentResult().data).toBeDefined();
    live.onItem({ kind: 'event', event: anEvent('ShipClaimed', { shipId: scout.id, hasMessage: false }) });
    await expect.poll(() => pages.getCurrentResult().data?.pages[0]?.items[0]).toEqual(scout);

    await pages.fetchNextPage();

    expect(uniqueById(pages.getCurrentResult().data?.pages.flatMap((page) => page.items) ?? [])).toEqual([scout, argo, builder]);
    live.close();
  });

  it("highlights a ship it puts first on the overview's loaded pages (#1173)", async () => {
    const argo = aShip({ name: 'argo', type: 'operator', kind: 'operator' });
    const scout = aShip({ name: 'scout', status: 'awaitingCrew' });
    const live = aLiveFleet({ 'fleet.list': () => ({ items: [argo], nextCursor: 'more' }), 'fleet.listedShip': () => scout });
    const pages = new InfiniteQueryObserver(live.queryClient, live.trpc.fleet.list.infiniteQueryOptions({ limit: 20 }, { getNextPageParam: () => undefined }));
    live.show(pages);
    await expect.poll(() => pages.getCurrentResult().data).toBeDefined();

    live.onItem({ kind: 'event', event: anEvent('ShipClaimed', { shipId: scout.id, hasMessage: false }) });

    await expect.poll(() => live.highlighted).toEqual([scout.id]);
    live.close();
  });

  it("highlights no ship the overview's loaded pages already show", async () => {
    const argo = aShip({ name: 'argo', type: 'operator', kind: 'operator' });
    const builder = aShip({ status: 'awaitingCrew' });
    const live = aLiveFleet({ 'fleet.list': () => ({ items: [argo, builder], nextCursor: null }), 'fleet.listedShip': () => ({ ...builder, status: 'crewed' }) });
    const pages = new InfiniteQueryObserver(live.queryClient, live.trpc.fleet.list.infiniteQueryOptions({ limit: 20 }, { getNextPageParam: () => undefined }));
    live.show(pages);
    await expect.poll(() => pages.getCurrentResult().data).toBeDefined();

    live.onItem({ kind: 'event', event: anEvent('ShipClaimed', { shipId: builder.id, hasMessage: false }) });
    await expect.poll(() => live.askedOf('fleet.listedShip')).toBe(1);
    await settled();

    expect(live.highlighted).toEqual([]);
    live.close();
  });

  it.each(['ShipCommissioned', 'ShipClaimed', 'LeaseRevoked', 'ShipRetired', 'CrewRequested'] as const)('reloads the ship counts for %s', async (type) => {
    const builder = aShip({});
    const live = aLiveFleet({ 'fleet.shipCounts': () => [], 'fleet.listedShip': () => builder });
    live.show(new QueryObserver(live.queryClient, live.trpc.fleet.shipCounts.queryOptions()));
    await expect.poll(() => live.askedOf('fleet.shipCounts')).toBe(1);

    live.onItem({ kind: 'event', event: anEvent(type, { shipId: builder.id, hasMessage: false }) });

    await expect.poll(() => live.askedOf('fleet.shipCounts')).toBe(2);
    live.close();
  });

  it.each([
    { what: 'a delivery that moves', type: 'DeliveryReceived', hasMessage: true },
    { what: 'a crew, which changes why a delivery waits', type: 'ShipClaimed', hasMessage: false },
  ] as const)('reloads the stuck count for $what', async ({ type, hasMessage }) => {
    const builder = aShip({});
    const live = aLiveFleet({ 'fleet.stuckCount': () => ({ count: 0, oldestSince: null }), 'fleet.listedShip': () => builder });
    live.show(new QueryObserver(live.queryClient, live.trpc.fleet.stuckCount.queryOptions()));
    await expect.poll(() => live.askedOf('fleet.stuckCount')).toBe(1);

    live.onItem({ kind: 'event', event: anEvent(type, { shipId: builder.id, hasMessage }) });

    await expect.poll(() => live.askedOf('fleet.stuckCount')).toBe(2);
    live.close();
  });

  it.each([
    { what: 'a delivery that moves', type: 'DeliveryReceived', hasMessage: true },
    { what: 'a crew, which changes why a delivery waits', type: 'ShipClaimed', hasMessage: false },
  ] as const)("reloads the stuck summary and each cause's page of stuck places for $what", async ({ type, hasMessage }) => {
    const builder = aShip({});
    const live = aLiveFleet({
      'fleet.stuckSummary': () => ({ count: 0, places: 0, oldestSince: null, byCause: [], byMachine: [] }),
      'fleet.stuck': () => ({ items: [], nextCursor: null }),
      'fleet.listedShip': () => builder,
    });
    live.show(new QueryObserver(live.queryClient, live.trpc.fleet.stuckSummary.queryOptions()));
    live.show(new InfiniteQueryObserver(live.queryClient, live.trpc.fleet.stuck.infiniteQueryOptions({ cause: 'waitingForCrew' }, { getNextPageParam: () => undefined })));
    live.show(new InfiniteQueryObserver(live.queryClient, live.trpc.fleet.stuck.infiniteQueryOptions({ cause: 'undeliverable' }, { getNextPageParam: () => undefined })));
    await expect.poll(() => [live.askedOf('fleet.stuckSummary'), live.askedOf('fleet.stuck')]).toEqual([1, 2]);

    live.onItem({ kind: 'event', event: anEvent(type, { shipId: builder.id, hasMessage }) });

    await expect.poll(() => [live.askedOf('fleet.stuckSummary'), live.askedOf('fleet.stuck')]).toEqual([2, 4]);
    live.close();
  });
});

describe("Harbour live (docs/design/fleet-overview, \"The read Harbour needs\")", () => {
  type HarbourTile = HarbourOutput['items'][number];
  const counts = (working: number, blocked: number) => ({ ships: 2, alert: 0, awaitingCrew: 0, blocked, working, idle: 2 - working - blocked });

  /** Harbour's pages over a fake fleet.harbour: the whole fleet from `tiles`, a ship asked alone from `alone`, the numbers from `numbers`. */
  function aHarbour(input: { tiles: HarbourTile[]; alone: (shipId: unknown) => HarbourTile[]; numbers: () => ReturnType<typeof counts> }) {
    const live = aLiveFleet({
      'fleet.harbour': (asked) => {
        const shipIds = typeof asked === 'object' && asked !== null && 'shipIds' in asked && Array.isArray(asked.shipIds) ? asked.shipIds : undefined;
        return shipIds === undefined ? { items: input.tiles, nextCursor: null, counts: input.numbers() } : { items: shipIds.flatMap(input.alone), nextCursor: null, counts: null };
      },
      'fleet.listedShip': () => aShip({}),
    });
    const pages = new InfiniteQueryObserver(live.queryClient, live.trpc.fleet.harbour.infiniteQueryOptions({ limit: 500 }, { getNextPageParam: () => undefined }));
    live.show(pages);
    const shown = () => {
      const data = pages.getCurrentResult().data;
      return data && { tiles: data.pages.flatMap((page) => page.items), counts: data.pages[0]?.counts };
    };
    return { live, shown };
  }

  it("replaces a ship's tile in place with the ship read alone, and reads Harbour's numbers again", async () => {
    const argo: HarbourTile = { id: newId('ship'), name: 'argo', kind: 'operator', state: 'idle', note: null, lastActivityAt: null };
    const builder: HarbourTile = { id: newId('ship'), name: 'builder', kind: 'agent', state: 'working', note: 'Building', lastActivityAt: null };
    const blocked: HarbourTile = { ...builder, state: 'blocked', note: 'Waiting for a review', lastActivityAt: null };
    let numbers = counts(1, 0);
    const { live, shown } = aHarbour({ tiles: [argo, builder], alone: () => [blocked], numbers: () => numbers });
    await expect.poll(shown).toBeDefined();

    numbers = counts(0, 1);
    live.onItem({ kind: 'event', event: anEvent('ShipReported', { shipId: builder.id, hasMessage: false }) });

    await expect.poll(shown).toEqual({ tiles: [argo, blocked], counts: counts(0, 1) });
    live.close();
  });

  it('adds a ship Harbour did not show, and takes off one it no longer shows, without reading the fleet again', async () => {
    const argo: HarbourTile = { id: newId('ship'), name: 'argo', kind: 'operator', state: 'idle', note: null, lastActivityAt: null };
    const old: HarbourTile = { id: newId('ship'), name: 'old', kind: 'agent', state: 'idle', note: null, lastActivityAt: null };
    const scout: HarbourTile = { id: newId('ship'), name: 'scout', kind: 'agent', state: 'awaitingCrew', note: null, lastActivityAt: null };
    const { live, shown } = aHarbour({ tiles: [argo, old], alone: (shipId) => (shipId === scout.id ? [scout] : []), numbers: () => counts(0, 1) });
    await expect.poll(shown).toBeDefined();
    const wholeReads = live.askedOf('fleet.harbour');

    live.onItem({ kind: 'event', event: anEvent('ShipCommissioned', { shipId: scout.id, hasMessage: false }) });
    live.onItem({ kind: 'event', event: anEvent('ShipRetired', { shipId: old.id, hasMessage: false }) });

    await expect.poll(() => shown()?.tiles).toEqual([scout, argo]);
    // Each ship read alone, and the numbers once or twice: never the whole fleet page after page.
    expect(live.askedOf('fleet.harbour') - wholeReads).toBeLessThanOrEqual(4);
    live.close();
  });

  it("reloads a ship's tile under each loaded read's own filter: a tile the filter no longer selects leaves that read (#1605)", async () => {
    const builder: HarbourTile = { id: newId('ship'), name: 'builder', kind: 'agent', state: 'working', note: 'Building', lastActivityAt: null };
    const blocked: HarbourTile = { ...builder, state: 'blocked', note: 'Waiting for a review' };
    const live = aLiveFleet({
      'fleet.harbour': (asked) => {
        const isAlone = typeof asked === 'object' && asked !== null && 'shipIds' in asked;
        const isWorkingAsked = typeof asked === 'object' && asked !== null && 'filter' in asked && JSON.stringify(asked.filter).includes('working');
        if (!isAlone) {
          return { items: [builder], nextCursor: null, counts: counts(1, 0) };
        }
        return { items: isWorkingAsked ? [] : [blocked], nextCursor: null, counts: null };
      },
      'fleet.listedShip': () => aShip({}),
    });
    const working = new InfiniteQueryObserver(live.queryClient, live.trpc.fleet.harbour.infiniteQueryOptions({ limit: 500, filter: { state: ['working'] } }, { getNextPageParam: () => undefined }));
    const every = new InfiniteQueryObserver(live.queryClient, live.trpc.fleet.harbour.infiniteQueryOptions({ limit: 500 }, { getNextPageParam: () => undefined }));
    live.show(working);
    live.show(every);
    const tilesOf = (pages: typeof every) => pages.getCurrentResult().data?.pages.flatMap((page) => page.items);
    await expect.poll(() => [tilesOf(working), tilesOf(every)]).toEqual([[builder], [builder]]);

    live.onItem({ kind: 'event', event: anEvent('ShipReported', { shipId: builder.id, hasMessage: false }) });

    await expect.poll(() => [tilesOf(working), tilesOf(every)]).toEqual([[], [blocked]]);
    live.close();
  });

  it("changes a ship's tile and Harbour's numbers in the same step, never the tile before the numbers (#1679)", async () => {
    const builder: HarbourTile = { id: newId('ship'), name: 'builder', kind: 'agent', state: 'working', note: 'Building', lastActivityAt: null };
    const blocked: HarbourTile = { ...builder, state: 'blocked', note: 'Waiting for a review' };
    let numbers = counts(1, 0);
    const live = aLiveFleet({
      'fleet.harbour': (asked) => {
        const isAlone = typeof asked === 'object' && asked !== null && 'shipIds' in asked;
        // The numbers come later than the ship read alone.
        return isAlone ? { items: [blocked], nextCursor: null, counts: null } : settled().then(() => ({ items: [builder], nextCursor: null, counts: numbers }));
      },
      'fleet.listedShip': () => aShip({}),
    });
    const pages = new InfiniteQueryObserver(live.queryClient, live.trpc.fleet.harbour.infiniteQueryOptions({ limit: 500 }, { getNextPageParam: () => undefined }));
    const numbersRead = new QueryObserver(live.queryClient, live.trpc.fleet.harbour.queryOptions({ limit: 1 }));
    live.show(pages);
    live.show(numbersRead);
    const stateOnPage = () => [pages.getCurrentResult().data?.pages[0]?.items[0]?.state, numbersRead.getCurrentResult().data?.counts?.blocked];
    await expect.poll(stateOnPage).toEqual(['working', 0]);
    // What the page is told to draw: a React part draws from both reads whenever either tells it, as React Query hands the news over (batched).
    const rendered: unknown[][] = [];
    const draw = notifyManager.batchCalls(() => rendered.push(stateOnPage()));
    const stopPages = pages.subscribe(draw);
    const stopNumbers = numbersRead.subscribe(draw);

    numbers = counts(0, 1);
    live.onItem({ kind: 'event', event: anEvent('ShipReported', { shipId: builder.id, hasMessage: false }) });

    await expect.poll(stateOnPage).toEqual(['blocked', 1]);
    await settled();
    stopPages();
    stopNumbers();
    expect(rendered.length).toBeGreaterThan(0);
    expect(rendered.filter((each) => (each[0] === 'blocked') !== (each[1] === 1))).toEqual([]);
    live.close();
  });

  it("reads Harbour's numbers again over the list, where no tile is loaded (#1605)", async () => {
    let numbers = counts(0, 0);
    const live = aLiveFleet({ 'fleet.harbour': () => ({ items: [], nextCursor: null, counts: numbers }), 'fleet.listedShip': () => aShip({}) });
    const shown = new QueryObserver(live.queryClient, live.trpc.fleet.harbour.queryOptions({ limit: 1 }));
    live.show(shown);
    await expect.poll(() => shown.getCurrentResult().data?.counts).toEqual(counts(0, 0));

    numbers = counts(0, 1);
    live.onItem({ kind: 'event', event: anEvent('ShipCommissioned', { shipId: newId('ship'), hasMessage: false }) });

    await expect.poll(() => shown.getCurrentResult().data?.counts).toEqual(counts(0, 1));
    live.close();
  });
});

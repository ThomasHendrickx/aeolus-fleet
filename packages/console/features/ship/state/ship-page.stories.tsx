import { idSchema, type ShipDetail, type ShipWay } from '@aeolus-fleet/common';
import type { AppRouter } from '@aeolus-fleet/core';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createTRPCClient, httpLink, splitLink } from '@trpc/client';
import { observable } from '@trpc/server/observable';
import { useState } from 'react';
import { expect, screen, userEvent, waitFor, within } from 'storybook/test';

import { ShipPageFor } from '../../../app/(console)/ships/[shipId]/ship-page';
import { ConsoleFrameContext } from '../../../lib/console-frame';
import { AVATAR_MENU, SWITCHER } from '../../../lib/fixtures/header.fixtures';
import { AWAITING_SHIP, CREWED_SHIP, MAC_MINI, NOW, SESSION_LEASE_ID, TRIERARCH_WAY } from '../../../lib/fixtures/ship-page.fixtures';
import { WayOutContext } from '../../../lib/session';
import { SQUADRONS_CONNECTION_KEY } from '../../../lib/squadrons';
import { TRIERARCH_PLUGIN_CONNECTION_KEY } from '../../../lib/trierarch-plugin';
import { TRPCProvider } from '../../../lib/trpc';
import { createWayOut } from '../../../lib/way-out';
import { SHIP_TABS } from '../services/ship-tab';

const HOST_A = { ...MAC_MINI, name: 'host-a' };
const HOST_B = { id: idSchema('ship').parse('shp_01j8zd2vqzr3a9w6m2v5n7yb4d'), name: 'host-b' };
const LEASE_B = idSchema('lease').parse('lse_01j8zd2vqzr3a9w6m2v5n7yb4d');
const SHIP_A: ShipDetail = {
  ...CREWED_SHIP,
  location: { kind: 'DEVICE', description: 'machine-a' },
  model: { id: 'claude-sonnet-5', statedAt: NOW.toISOString() },
  currentLease: { id: SESSION_LEASE_ID, startedAt: NOW.toISOString() },
  crewRequest: {
    settings: {}, settingsVersion: 1, requestedAt: NOW.toISOString(), requestedBy: null,
    assignedTo: HOST_A, status: 'running', reason: null, crewedBy: HOST_A,
    attempt: 0, startedAt: NOW.toISOString(), guard: null, approvals: null, givenBack: [],
  },
};
const SHIP_B: ShipDetail = {
  ...SHIP_A, location: { kind: 'DEVICE', description: 'machine-b' },
  currentLease: { id: LEASE_B, startedAt: NOW.toISOString() },
};
const WAY_A: ShipWay = { ...TRIERARCH_WAY, lease: { id: SESSION_LEASE_ID, by: { kind: 'trierarch', trierarch: HOST_A }, turn: { turn: 'idle', at: NOW.toISOString() } } };
const WAY_B: ShipWay = { ...TRIERARCH_WAY, lease: { id: LEASE_B, by: { kind: 'trierarch', trierarch: HOST_B }, turn: null } };

/** Independent fleet read responses, as the page's two queries receive them. */
class Fleet {
  readonly queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  constructor(private readonly ship: ShipDetail, private readonly way: ShipWay) {
    this.queryClient.setQueryData(SQUADRONS_CONNECTION_KEY, { state: 'none' });
    this.queryClient.setQueryData(TRIERARCH_PLUGIN_CONNECTION_KEY, { state: 'none' });
  }
  readonly fetch: typeof fetch = (input) => Promise.resolve(this.answer(input));
  private answer(input: Parameters<typeof fetch>[0]): Response {
    const procedure = new URL(input instanceof Request ? input.url : input).pathname.split('/').at(-1) ?? '';
    switch (procedure) {
      case 'fleet.ship': return Response.json({ result: { data: this.ship } });
      case 'fleet.shipWay': return Response.json({ result: { data: this.way } });
      case 'console.session': return Response.json({ result: { data: { kind: 'account', scopes: ['fleet:read', 'fleet:manage'], featureFlags: [] } } });
      case 'fleet.shipMessages':
      case 'fleet.shipTimeline':
      case 'fleet.needsAttention': return Response.json({ result: { data: { items: [], nextCursor: null } } });
      default: return Response.json({ error: { message: 'Read unavailable', code: -32603, data: { code: 'INTERNAL_SERVER_ERROR', httpStatus: 500 } } }, { status: 500 });
    }
  }
  showShip(ship: ShipDetail) { this.queryClient.setQueriesData({ queryKey: [['fleet', 'ship']] }, ship); }
  showWay(way: ShipWay) { this.queryClient.setQueriesData({ queryKey: [['fleet', 'shipWay']] }, way); }
  get shipId() { return this.ship.id; }
}

function Example({ fleet }: { fleet: Fleet }) {
  const [trpcClient] = useState(() => createTRPCClient<AppRouter>({ links: [splitLink({
    condition: (operation) => operation.type === 'subscription',
    true: () => () => observable(() => () => undefined),
    false: httpLink({ url: 'https://fleet.example/trpc', fetch: fleet.fetch }),
  })] }));
  const [wayOut] = useState(() => createWayOut({ setOnline: () => undefined, forget: () => { fleet.queryClient.clear(); } }));
  return <QueryClientProvider client={fleet.queryClient}>
    <TRPCProvider trpcClient={trpcClient} queryClient={fleet.queryClient}>
      <WayOutContext value={wayOut}><ConsoleFrameContext value={{ switcher: SWITCHER, switcherState: {}, account: AVATAR_MENU, onSearch: () => undefined, banner: null }}>
        <ShipPageFor shipId={fleet.shipId} tab={SHIP_TABS.timeline} />
      </ConsoleFrameContext></WayOutContext>
    </TRPCProvider>
  </QueryClientProvider>;
}

const meta = { title: 'Scenarios/Ship/Session computer', component: Example, parameters: { nextjs: { appDirectory: true } } } satisfies Meta<typeof Example>;
export default meta;
type Story = StoryObj<typeof meta>;

export const DetailRefreshesFirst: Story = {
  args: { fleet: new Fleet(SHIP_A, WAY_A) },
  play: async ({ args }) => {
    // Given the page shows the same lease on host-a.
    const header = await screen.findByTestId('ship-header');
    await expect(await screen.findByTestId('ship-delivery')).toHaveTextContent('host-a');
    await expect(within(header).getByText('host-a', { selector: '[data-slot="location-tag"] span' })).toBeVisible();
    await expect(within(header).getByText('Device', { selector: '[data-slot="location-tag"] span' })).toBeVisible();
    await expect(within(header).getByTestId('crew-request-trierarch')).toHaveAttribute('href', `/ships/${HOST_A.id}`);
    await expect(within(header).queryByText('machine-a')).toBeNull();
    await expect(within(header).getByTestId('ship-model')).toHaveTextContent('claude-sonnet-5');
    await expect(within(header).getByTestId('ship-last-seen')).toBeVisible();
    await expect(within(header).getByTestId('ship-delivery')).toHaveTextContent('Idle since');
    await expect(within(header).getByTestId('ship-way-oldest')).toHaveTextContent('Received');
    // When the detail arrives for computer B before its way.
    args.fleet.showShip(SHIP_B);
    await expect(await within(header).findByText('machine-b')).toBeVisible();
    await expect(within(header).queryByTestId('ship-delivery')).toBeNull();
    // Then its matching way restores the name and delivery without changing assignment.
    args.fleet.showWay(WAY_B);
    await expect(await within(header).findByTestId('ship-delivery')).toHaveTextContent('host-b');
    await expect(within(header).queryByText('machine-b')).toBeNull();
    await expect(within(header).getByTestId('crew-request-trierarch')).toHaveAttribute('href', `/ships/${HOST_A.id}`);
  },
};

export const WayRefreshesFirst: Story = {
  args: { fleet: new Fleet(SHIP_A, WAY_A) },
  play: async ({ args }) => {
    await screen.findByTestId('ship-delivery');
    args.fleet.showWay(WAY_B);
    await expect(await screen.findByText('machine-a')).toBeVisible();
    await expect(screen.queryByTestId('ship-delivery')).toBeNull();
    args.fleet.showShip(SHIP_B);
    await expect(await screen.findByTestId('ship-delivery')).toHaveTextContent('host-b');
    await expect(screen.queryByText('machine-b')).toBeNull();
  },
};

export const ReleaseAndRecrew: Story = {
  args: { fleet: new Fleet(SHIP_A, WAY_A) },
  play: async () => {
    await screen.findByTestId('ship-delivery');
    for (const action of ['release', 'recrew']) {
      await userEvent.click(await screen.findByTestId(`fleet-ship-${action}`));
      const dialog = await screen.findByTestId(`${action}-dialog`);
      await expect(dialog).toHaveTextContent('The session on host-a');
      await expect(dialog).not.toHaveTextContent('machine-a');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      await waitFor(async () => { await expect(screen.queryByTestId(`${action}-dialog`)).toBeNull(); });
    }
    await userEvent.click(await screen.findByTestId('crew-request-release'));
    const cardDialog = await screen.findByTestId('crew-release-dialog');
    await expect(cardDialog).toHaveTextContent('host-a');
    await expect(cardDialog).not.toHaveTextContent('machine-a');
  },
};

export const ReleaseOnPhone: Story = { ...ReleaseAndRecrew, args: { fleet: new Fleet(SHIP_A, WAY_A) }, globals: { viewport: { value: 'mobile1' } } };

export const HandCrewRelease: Story = {
  args: { fleet: new Fleet({ ...SHIP_A, crewRequest: SHIP_A.crewRequest && { ...SHIP_A.crewRequest, assignedTo: null } }, WAY_A) },
  play: async () => {
    await screen.findByTestId('ship-delivery');
    await userEvent.click(await screen.findByTestId('crew-request-release'));
    const dialog = await screen.findByTestId('crew-release-dialog');
    await expect(dialog).toHaveTextContent('the session on host-a');
    await expect(dialog).not.toHaveTextContent('machine-a');
  },
};

export const UnknownTrierarch: Story = {
  args: { fleet: new Fleet(SHIP_A, { lease: { id: SESSION_LEASE_ID, by: null, turn: null }, waiting: 0, oldest: null }) },
  play: async () => {
    await expect(await screen.findByTestId('ship-delivery')).toHaveTextContent('Pull: nobody wakes it');
    await expect(await screen.findByText('machine-a')).toBeVisible();
  },
};

export const LeaseIdentityUnavailable: Story = {
  args: { fleet: new Fleet({ ...SHIP_A, currentLease: undefined }, WAY_A) },
  play: async ({ args }) => {
    await waitFor(async () => { await expect(args.fleet.queryClient.getQueriesData({ queryKey: [['fleet', 'shipWay']] }).map(([, data]) => data)).toEqual([WAY_A]); });
    await expect(await screen.findByText('machine-a')).toBeVisible();
    await expect(screen.queryByTestId('ship-delivery')).toBeNull();
  },
};

export const TrierarchOwnPage: Story = {
  args: { fleet: new Fleet({ ...SHIP_A, id: HOST_A.id, name: HOST_A.name, kind: 'trierarch', crewRequest: null }, { lease: null, waiting: 0, oldest: null }) },
  play: async () => {
    const header = await screen.findByTestId('ship-header');
    await expect(within(header).getByText('host-a', { selector: '[data-slot="location-tag"] span' })).toBeVisible();
    await expect(within(header).queryByText('machine-a')).toBeNull();
  },
};

export const NoSession: Story = {
  args: { fleet: new Fleet(AWAITING_SHIP, WAY_A) },
  play: async ({ args }) => {
    await waitFor(async () => { await expect(args.fleet.queryClient.getQueriesData({ queryKey: [['fleet', 'shipWay']] }).map(([, data]) => data)).toEqual([WAY_A]); });
    await expect(await screen.findByText('No session')).toBeVisible();
    await expect(screen.queryByTestId('ship-delivery')).toBeNull();
  },
};

import { accountIdSchema } from '@aeolus-fleet/common';
import type { AppRouter } from '@aeolus-fleet/core';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createTRPCClient, httpLink } from '@trpc/client';
import type { inferRouterOutputs } from '@trpc/server';
import { createTRPCOptionsProxy } from '@trpc/tanstack-react-query';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import { SignedInLayout } from '../../../app/(console)/signed-in-layout';
import { APPS_LIST_KEY } from '../../../lib/app-switcher';
import { useConsoleFrame } from '../../../lib/console-frame';
import { VIEWER_FLEET_ID } from '../../../lib/fixtures/report.fixtures';
import { WayOutContext } from '../../../lib/session';
import { TRPCProvider } from '../../../lib/trpc';
import { createWayOut } from '../../../lib/way-out';
import { SettingsItems } from './settings-items';

/** The fleet's HTTP boundary: the first step is already open on Settings. */
class Fleet {
  private steps: NonNullable<inferRouterOutputs<AppRouter>['console']['guide']>['steps'];
  readonly queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  readonly trpcClient = createTRPCClient<AppRouter>({ links: [httpLink({
    url: 'https://fleet.example/trpc',
    fetch: (input) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.pathname.endsWith('console.guide')) {
        return Promise.resolve(Response.json({ result: { data: { steps: this.steps, progress: { step: 0, state: 'open' } } } }));
      }
      if (url.pathname.endsWith('console.recordGuideProgress')) {
        return Promise.resolve(Response.json({ result: { data: null } }));
      }
      return Promise.reject(new Error(`Unexpected procedure: ${url.pathname}`));
    },
  })] });
  private readonly trpc = createTRPCOptionsProxy<AppRouter>({ client: this.trpcClient, queryClient: this.queryClient });
  readonly wayOut = createWayOut({ setOnline: () => undefined, forget: () => { this.queryClient.clear(); } });

  constructor(readonly total: number) {
    this.steps = [
      { path: '/settings', title: 'Your settings', text: 'Make the console yours.' },
      ...(total === 1 ? [] : [{ path: '/', title: 'Your fleet', text: 'Every ship in the fleet.' }]),
    ];
    const client = this.queryClient;
    const trpc = this.trpc;
    client.setQueryData(trpc.console.guide.queryKey(), (): inferRouterOutputs<AppRouter>['console']['guide'] => ({ steps: this.steps, progress: { step: 0, state: 'open' } }));
    client.setQueryData(trpc.console.session.queryKey(), { fleetId: VIEWER_FLEET_ID, fleetName: 'Demo fleet', expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(), kind: 'account', scopes: ['fleet:read'], featureFlags: [] });
    client.setQueryData(trpc.console.account.queryKey(), (): inferRouterOutputs<AppRouter>['console']['account'] => ({ kind: 'account', accountId: accountIdSchema.parse('acc-demo') }));
    client.setQueryData(['account-name', 'acc-demo'], 'Demo account');
    client.setQueryData(APPS_LIST_KEY, { kind: 'none' });
    for (const plugin of ['squadrons', 'trierarch-plugin', 'gateway', 'watch-plugin']) {
      client.setQueryData([plugin, 'connection'], { state: 'none' });
    }
    client.setQueryData(trpc.console.notices.queryKey(), []);
    client.setQueryData(trpc.fleet.shipCounts.queryKey(), []);
    client.setQueryData(trpc.fleet.shipTypes.queryKey(), []);
  }

  async refreshGuide() {
    this.steps = this.steps.map((step) => ({ ...step, text: 'Refreshed guide text.' }));
    await this.queryClient.invalidateQueries({ queryKey: this.trpc.console.guide.queryKey() });
  }
}

function SettingsContent() {
  const frame = useConsoleFrame();
  return <>{frame.banner}<SettingsItems /></>;
}

/** The real Settings items and signed-in layout's banner consume the guide independently. */
function Example({ fleet }: { fleet: Fleet }) {
  return (
    <QueryClientProvider client={fleet.queryClient}>
      <TRPCProvider queryClient={fleet.queryClient} trpcClient={fleet.trpcClient}>
        <WayOutContext value={fleet.wayOut}>
          <SignedInLayout><SettingsContent /></SignedInLayout>
        </WayOutContext>
      </TRPCProvider>
    </QueryClientProvider>
  );
}

const meta = {
  title: 'Scenarios/Settings/Take the tour',
  component: Example,
  parameters: { nextjs: { appDirectory: true, navigation: { pathname: '/settings' } } },
} satisfies Meta<typeof Example>;
export default meta;
type Story = StoryObj<typeof meta>;

export const RepeatRestoresNextFocus: Story = {
  args: { fleet: new Fleet(2) },
  play: async ({ canvasElement, args }) => {
    // Given step one is already open on Settings, with initial focus on Next.
    const canvas = within(canvasElement);
    const primary = canvas.getByRole('button', { name: 'Next' });
    const takeTour = canvas.getByRole('button', { name: 'Take the tour' });
    await expect(primary).toHaveFocus();

    // When the actual Settings action is activated again, twice.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      takeTour.focus();
      await expect(takeTour).toHaveFocus();
      await userEvent.keyboard('{Enter}');

      // Then the first step stays open and focus returns to Next.
      await waitFor(() => expect(primary).toHaveFocus());
      await expect(canvas.getByTestId('tour-step-count')).toHaveTextContent('1 of 2');
      await waitFor(() => expect(args.fleet.queryClient.isMutating()).toBe(0));
    }

    // An ordinary guide read is not a restart and leaves the visitor's focus alone.
    takeTour.focus();
    await args.fleet.refreshGuide();
    await expect(await canvas.findByText('Refreshed guide text.')).toBeVisible();
    await expect(takeTour).toHaveFocus();
  },
};

export const RepeatRestoresFinishFocus: Story = {
  args: { fleet: new Fleet(1) },
  play: async ({ canvasElement }) => {
    // Given a one-step tour already opens on Settings.
    const canvas = within(canvasElement);
    const finish = canvas.getByRole('button', { name: 'Finish' });
    await expect(finish).toHaveFocus();

    // When Take the tour is activated.
    const takeTour = canvas.getByRole('button', { name: 'Take the tour' });
    takeTour.focus();
    await userEvent.keyboard('{Enter}');

    // Then the primary action is still Finish and it regains focus.
    await waitFor(() => expect(finish).toHaveFocus());
    await expect(canvas.getByTestId('tour-step-count')).toHaveTextContent('1 of 1');
  },
};

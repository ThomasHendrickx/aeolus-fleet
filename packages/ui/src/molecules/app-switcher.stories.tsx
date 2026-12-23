import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState, type MouseEvent } from 'react';
import { expect, fireEvent, screen, userEvent, waitFor, within } from 'storybook/test';

import { accountIdSchema, createIdGenerator, type AppsList } from '@aeolus-fleet/common';
import { appSwitcherOf } from '@aeolus-fleet/common/rules';
import { AppSwitcher } from './app-switcher.js';

const newId = createIdGenerator();
const AEOLUS = newId('fleet');
const HARBOUR = newId('fleet');

/** The addresses are fragments, so a story that opens one stays on its page. */
const LIST: AppsList = {
  account: { id: accountIdSchema.parse('acc-charlotte'), email: 'charlotte@acme.example' },
  apps: [{ app: 'account', url: 'https://account.example/#account' }],
  fleets: [
    { id: AEOLUS, name: 'Aeolus', argo: true, apps: [{ app: 'console', url: 'https://fleet.example/#console' }, { app: 'gateway', url: 'https://gateway.example/#gateway' }] },
    { id: HARBOUR, name: 'Harbour', argo: false, apps: [{ app: 'console', url: 'https://fleet.example/#harbour' }] },
  ],
};

/** Console in Aeolus, as the person's list gives it. */
const IN_AEOLUS = appSwitcherOf({ list: LIST, fleet: { id: AEOLUS, name: 'Aeolus' }, app: 'console' });

const meta = {
  title: 'Header/AppSwitcher',
  component: AppSwitcher,
  args: { switcher: IN_AEOLUS, layout: 'menu' },
  decorators: [
    (Story) => (
      <div className="min-h-120 p-2">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof AppSwitcher>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The start of the bar: the launcher, the app open and the fleet in view, read as "Fleet: Aeolus". */
export const WhereYouAre: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Apps and fleets' })).toBeInTheDocument();
    await expect(canvas.getByTestId('app-switcher-app-name')).toHaveTextContent('Console');
    await expect(canvas.getByTestId('app-switcher-fleet-pill')).toHaveTextContent('Fleet: Aeolus');
  },
};

/** Desktop: the launcher opens one menu panel, the apps as tiles and the fleets as rows. */
export const Menu: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByTestId('app-switcher-launcher'));
    const panel = await screen.findByTestId('app-switcher-panel');
    await expect(within(panel).getAllByTestId('app-switcher-app').map((tile) => tile.dataset.name)).toEqual(['Console', 'Gateway', 'Account']);
    await expect(within(panel).getAllByTestId('app-switcher-fleet').map((row) => row.dataset.name)).toEqual(['Aeolus', 'Harbour']);
  },
};

export const AppsInHeaderOrder: Story = {
  args: {
    switcher: {
      ...IN_AEOLUS,
      apps: [
        { app: 'admin', label: 'Admin', url: 'https://admin.example/#admin', isCurrent: false },
        ...IN_AEOLUS.apps,
        { app: 'aeolus', label: 'App', url: 'https://app.example/#aeolus', isCurrent: false },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Apps and fleets' }));

    const panel = await screen.findByTestId('app-switcher-panel');
    await expect(within(panel).getAllByTestId('app-switcher-app').map((tile) => tile.dataset.name)).toEqual([
      'App', 'Console', 'Gateway', 'Account', 'Admin',
    ]);
  },
};

/** The Aeolus app open: its tile, App with the Aeolus mark, is the one marked Current, Gateway one more app. */
export const InTheAeolusApp: Story = {
  args: {
    switcher: appSwitcherOf({
      list: { ...LIST, fleets: LIST.fleets.map((fleet) => (fleet.id === AEOLUS ? { ...fleet, apps: [...fleet.apps, { app: 'aeolus' as const, url: 'https://app.example/#aeolus' }] } : fleet)) },
      fleet: { id: AEOLUS, name: 'Aeolus' },
      app: 'aeolus',
    }),
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByTestId('app-switcher-launcher'));
    const panel = await screen.findByTestId('app-switcher-panel');
    await expect(within(panel).getAllByTestId('app-switcher-app').map((tile) => tile.dataset.name)).toEqual(['App', 'Console', 'Gateway', 'Account']);
    const current = within(panel).getByRole('link', { name: 'App, current app' });
    await expect(current).toHaveAttribute('aria-current', 'page');
    await expect(within(current).getByTestId('aeolus-mark')).toBeInTheDocument();
  },
};

/** Phone: the same panel as a bottom sheet, titled, with Cancel last. */
export const Sheet: Story = {
  args: { layout: 'sheet' },
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByTestId('app-switcher-launcher'));
    const panel = await screen.findByTestId('app-switcher-panel');
    await expect(within(panel).getByRole('heading', { name: 'Apps and fleets' })).toBeInTheDocument();
    const buttons = within(panel).getAllByRole('button');
    await expect(buttons.at(-1)).toHaveTextContent('Cancel');
  },
};

/** The stories' links lead off the page: a press is kept from leaving, so the panel can be read after it. */
function stayOnPage(event: MouseEvent) {
  if (event.target instanceof Element && event.target.closest('a[href^="https://"]')) {
    event.preventDefault();
  }
}

const staysOnPage: Story['decorators'] = [
  (Story) => (
    <div onClickCapture={stayOnPage}>
      <Story />
    </div>
  ),
];

function choiceIn(panel: HTMLElement, choice: { testId: 'app-switcher-app' | 'app-switcher-fleet'; name: string }): HTMLElement {
  const { testId, name } = choice;
  const found = within(panel).getAllByTestId(testId).find((item) => item.dataset.name === name);
  if (found === undefined) {
    throw new Error(`the panel offers no ${name}`);
  }
  return found;
}

async function reopen(canvasElement: HTMLElement): Promise<HTMLElement> {
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByTestId('app-switcher-panel')).toBeNull());
  await userEvent.click(within(canvasElement).getByTestId('app-switcher-launcher'));
  return screen.findByTestId('app-switcher-panel');
}

/** Ctrl or Cmd on an app opens it in a new tab and this page stays: no tile says Opening, nothing waits. */
export const ModifierOpensAppElsewhere: Story = {
  decorators: staysOnPage,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByTestId('app-switcher-launcher'));
    const panel = await screen.findByTestId('app-switcher-panel');
    await fireEvent.click(choiceIn(panel, { testId: 'app-switcher-app', name: 'Gateway' }), { ctrlKey: true });
    await expect(choiceIn(panel, { testId: 'app-switcher-app', name: 'Gateway' })).toHaveAccessibleName('Gateway');
    await expect(choiceIn(panel, { testId: 'app-switcher-app', name: 'Account' })).not.toHaveAttribute('aria-disabled');
    await expect(choiceIn(panel, { testId: 'app-switcher-fleet', name: 'Harbour' })).not.toHaveAttribute('aria-disabled');
    await expect(within(panel).queryByTestId('app-switcher-busy')).toBeNull();
  },
};

/** An app that opened in this tab but whose page stayed: closing the panel ends Opening, so it reopens with every choice free. */
export const OpeningAppEndsWhenClosed: Story = {
  decorators: staysOnPage,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByTestId('app-switcher-launcher'));
    const panel = await screen.findByTestId('app-switcher-panel');
    await userEvent.click(choiceIn(panel, { testId: 'app-switcher-app', name: 'Gateway' }));
    await expect(choiceIn(panel, { testId: 'app-switcher-app', name: 'Gateway' })).toHaveAccessibleName('Opening Gateway');
    const reopened = await reopen(canvasElement);
    await expect(choiceIn(reopened, { testId: 'app-switcher-app', name: 'Gateway' })).toHaveAccessibleName('Gateway');
    await expect(choiceIn(reopened, { testId: 'app-switcher-app', name: 'Account' })).not.toHaveAttribute('aria-disabled');
    await expect(within(reopened).queryByText('Opening Gateway…')).toBeNull();
  },
};

/** Back to this page from the browser's history: Opening ends, every choice is free again. */
export const OpeningAppEndsOnReturn: Story = {
  decorators: staysOnPage,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByTestId('app-switcher-launcher'));
    const panel = await screen.findByTestId('app-switcher-panel');
    await userEvent.click(choiceIn(panel, { testId: 'app-switcher-app', name: 'Gateway' }));
    await expect(choiceIn(panel, { testId: 'app-switcher-app', name: 'Gateway' })).toHaveAccessibleName('Opening Gateway');
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    await waitFor(() => expect(choiceIn(panel, { testId: 'app-switcher-app', name: 'Gateway' })).toHaveAccessibleName('Gateway'));
    await expect(choiceIn(panel, { testId: 'app-switcher-fleet', name: 'Harbour' })).not.toHaveAttribute('aria-disabled');
  },
};

/** A fleet row the app does not handle is a plain link: Ctrl or Cmd opens it elsewhere, and nothing says Opening. */
export const ModifierOpensFleetElsewhere: Story = {
  decorators: staysOnPage,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByTestId('app-switcher-launcher'));
    const panel = await screen.findByTestId('app-switcher-panel');
    await fireEvent.click(choiceIn(panel, { testId: 'app-switcher-fleet', name: 'Harbour' }), { ctrlKey: true });
    await expect(choiceIn(panel, { testId: 'app-switcher-fleet', name: 'Harbour' })).toHaveTextContent(/^Harbour$/);
    await expect(choiceIn(panel, { testId: 'app-switcher-app', name: 'Gateway' })).not.toHaveAttribute('aria-disabled');
    await expect(within(canvasElement).getByTestId('app-switcher-fleet-pill')).not.toHaveAttribute('aria-busy');
  },
};

/** A plain fleet link whose page stayed: closing the panel ends Opening. */
export const OpeningFleetEndsWhenClosed: Story = {
  decorators: staysOnPage,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByTestId('app-switcher-launcher'));
    const panel = await screen.findByTestId('app-switcher-panel');
    await userEvent.click(choiceIn(panel, { testId: 'app-switcher-fleet', name: 'Harbour' }));
    await expect(choiceIn(panel, { testId: 'app-switcher-fleet', name: 'Harbour' })).toHaveTextContent('Opening Harbour');
    const reopened = await reopen(canvasElement);
    await expect(choiceIn(reopened, { testId: 'app-switcher-fleet', name: 'Harbour' })).toHaveTextContent(/^Harbour$/);
    await expect(choiceIn(reopened, { testId: 'app-switcher-app', name: 'Gateway' })).not.toHaveAttribute('aria-disabled');
    await expect(within(canvasElement).getByTestId('app-switcher-fleet-pill')).not.toHaveAttribute('aria-busy');
  },
};

/** A failed fleet the app cannot open again from here: no Try again that does nothing. */
export const SwitchFailedWithoutOpen: Story = {
  args: { state: { fleetSwitch: { fleetId: HARBOUR, state: 'failed' } } },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByTestId('app-switcher-launcher'));
    const panel = await screen.findByTestId('app-switcher-panel');
    await expect(within(panel).getByRole('alert')).toHaveTextContent('Couldn’t open Harbour');
    await expect(within(panel).queryByTestId('app-switcher-fleet-retry')).toBeNull();
  },
};

/** The fleet pill on the muted token, as the mockups draw it. */
export const FleetPillMuted: Story = {
  play: async ({ canvasElement }) => {
    const pill = within(canvasElement).getByTestId('app-switcher-fleet-pill');
    await expect(pill).toHaveClass('bg-muted');
    await expect(pill).not.toHaveClass('bg-secondary');
  },
};

/** An app open that the list does not hold: the tiles keep one tab stop, the first tile. */
export const CurrentAppNotListed: Story = {
  args: { switcher: { ...IN_AEOLUS, apps: IN_AEOLUS.apps.filter((app) => !app.isCurrent) } },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByTestId('app-switcher-launcher'));
    const panel = await screen.findByTestId('app-switcher-panel');
    const stops = within(panel).getAllByTestId('app-switcher-app').filter((tile) => tile.tabIndex === 0);
    await expect(stops.map((tile) => tile.dataset.name)).toEqual(['Gateway']);
  },
};

/** A fleet where something waits on the person shows how much on its row, the same total that fleet's Home shows; the current fleet shows none. */
export const FleetWithCount: Story = {
  args: { state: { fleetCounts: { [AEOLUS]: 4, [HARBOUR]: 2 } } },
  play: async ({ canvasElement }) => {
    // Given 2 wait on the person in Harbour and 4 in Aeolus, the fleet in view
    // When they open Apps and fleets
    await userEvent.click(within(canvasElement).getByTestId('app-switcher-launcher'));
    const panel = await screen.findByTestId('app-switcher-panel');
    // Then Harbour's row says 2, read as "2 waiting on you", and Aeolus's row shows no count
    const [aeolus, harbour] = within(panel).getAllByTestId('app-switcher-fleet');
    if (aeolus === undefined || harbour === undefined) throw new Error('Both fleets should show');
    await expect(within(harbour).getByTestId('app-switcher-fleet-count')).toHaveTextContent('2');
    await expect(harbour).toHaveAccessibleName('Harbour, 2 waiting on you');
    await expect(within(aeolus).queryByTestId('app-switcher-fleet-count')).toBeNull();
  },
};

/** Over 99 the row says 99+, as the app's own indicator does. */
export const FleetWithCountOverNinetyNine: Story = {
  args: { state: { fleetCounts: { [HARBOUR]: 150 } } },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByTestId('app-switcher-launcher'));
    const panel = await screen.findByTestId('app-switcher-panel');
    await expect(within(panel).getByTestId('app-switcher-fleet-count')).toHaveTextContent('99+');
  },
};

/** The launcher marks that something waits on the person in another fleet, so they see it without opening the panel. */
export const LauncherMarksAnotherFleet: Story = {
  args: { state: { fleetCounts: { [HARBOUR]: 1 } } },
  play: async ({ canvasElement }) => {
    // Given 1 waits on the person in Harbour while they are in Aeolus
    // When the bar shows
    const launcher = within(canvasElement).getByTestId('app-switcher-launcher');
    // Then the launcher carries a mark and says why
    await expect(within(launcher).getByTestId('app-switcher-launcher-new')).toBeInTheDocument();
    await expect(launcher).toHaveAccessibleName('Apps and fleets, something waits on you in another fleet');
  },
};

/** Only the fleet in view has something waiting: Home already says so, so the launcher stays plain and another fleet at zero shows no count. */
export const LauncherPlainForTheFleetInView: Story = {
  args: { state: { fleetCounts: { [AEOLUS]: 3, [HARBOUR]: 0 } } },
  play: async ({ canvasElement }) => {
    // Given 3 wait on the person in Aeolus, the fleet in view, and none in Harbour
    // When the bar shows and they open Apps and fleets
    const launcher = within(canvasElement).getByTestId('app-switcher-launcher');
    await expect(within(launcher).queryByTestId('app-switcher-launcher-new')).toBeNull();
    await expect(launcher).toHaveAccessibleName('Apps and fleets');
    await userEvent.click(launcher);
    const panel = await screen.findByTestId('app-switcher-panel');
    // Then no row shows a count and Harbour reads as its name alone
    await expect(within(panel).queryByTestId('app-switcher-fleet-count')).toBeNull();
    const harbour = within(panel).getAllByTestId('app-switcher-fleet').find((row) => row.dataset.name === 'Harbour');
    if (harbour === undefined) throw new Error('Harbour should show');
    await expect(harbour).toHaveAccessibleName('Harbour');
  },
};

/** Phone: the sheet's fleet row shows the count as the menu does. */
export const SheetFleetWithCount: Story = {
  args: { layout: 'sheet', state: { fleetCounts: { [HARBOUR]: 2 } } },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByTestId('app-switcher-launcher'));
    const panel = await screen.findByTestId('app-switcher-panel');
    const harbour = within(panel).getAllByTestId('app-switcher-fleet').find((row) => row.dataset.name === 'Harbour');
    if (harbour === undefined) throw new Error('Harbour should show');
    await expect(harbour).toHaveAccessibleName('Harbour, 2 waiting on you');
  },
};

/** A count that changes after the bar shows is said politely, and focus stays where the person left it. */
export const FleetCountChangeAnnounced: Story = {
  render: function Render(args) {
    const [waiting, setWaiting] = useState(1);
    return (
      <>
        <AppSwitcher {...args} state={{ fleetCounts: { [HARBOUR]: waiting } }} />
        <button type="button" onClick={() => { setWaiting((count) => count + 1); }}>
          Another waits in Harbour
        </button>
        <button type="button" onClick={() => { setWaiting(0); }}>
          Nothing waits in Harbour
        </button>
      </>
    );
  },
  play: async ({ canvasElement }) => {
    // Given 1 waits on the person in Harbour, and the polite status says nothing yet
    const canvas = within(canvasElement);
    const status = canvas.getByTestId('app-switcher-fleet-counts-status');
    await expect(status).toHaveAttribute('aria-live', 'polite');
    await expect(status).toHaveTextContent('');
    const more = canvas.getByRole('button', { name: 'Another waits in Harbour' });
    more.focus();
    // When another question comes to wait on them in Harbour
    await userEvent.click(more);
    // Then the status says Harbour's new total, and focus stays on what they pressed
    await expect(status).toHaveTextContent('Harbour, 2 waiting on you');
    await expect(more).toHaveFocus();
    await expect(canvas.getByTestId('app-switcher-launcher')).toHaveAccessibleName('Apps and fleets, something waits on you in another fleet');
    // And when nothing waits there any more, the status says so
    await userEvent.click(canvas.getByRole('button', { name: 'Nothing waits in Harbour' }));
    await expect(status).toHaveTextContent('Harbour, nothing waiting on you');
  },
};

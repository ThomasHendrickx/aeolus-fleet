import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Archive, Copy, Inbox, KeyRound, Pen, Radio, Shapes, SquarePen, UserPlus, UserX } from 'lucide-react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';

import { ShipActionList, type ShipAction } from './ship-action-list';

const SHIP_NAME = 'design-dashboard';

type ActionChange = Partial<Record<string, Partial<ShipAction>>>;

/** Each action with what a story changes about it. */
function changed(actions: ShipAction[], change: ActionChange): ShipAction[] {
  return actions.map((action) => ({ ...action, ...change[action.key] }));
}

const message = (): ShipAction => ({ key: 'message', label: 'Message', menuLabel: 'Message this ship…', icon: SquarePen, testId: 'fleet-ship-message', onSelect: fn(), isMenuOnly: true });
const copy = (): ShipAction => ({ key: 'copy', label: 'Copy ship id', menuLabel: 'Copy ship id', icon: Copy, testId: 'fleet-ship-copy-id', onSelect: fn(), isMenuOnly: true });
const rename = (): ShipAction => ({ key: 'rename', label: 'Rename…', menuLabel: 'Rename…', icon: Pen, testId: 'fleet-ship-rename', onSelect: fn() });
const retire = (): ShipAction => ({ key: 'retire', label: 'Retire…', menuLabel: 'Retire ship…', icon: Archive, testId: 'fleet-ship-retire', onSelect: fn(), isDestructive: true, isSetApart: true });

/** A crewed ship's actions, in the order its container lists them (state/ship-actions.tsx): each story takes its own, so its handlers start uncalled. */
function crewedActions(change: ActionChange = {}): ShipAction[] {
  return changed(
    [
      message(),
      copy(),
      { key: 'ping', label: 'Ping', menuLabel: 'Ping', icon: Radio, testId: 'fleet-ship-ping', onSelect: fn() },
      { key: 'recrew', label: 'Re-crew…', menuLabel: 'Re-crew…', icon: UserPlus, testId: 'fleet-ship-recrew', onSelect: fn() },
      { key: 'release', label: 'Release…', menuLabel: 'Release ship…', icon: UserX, testId: 'fleet-ship-release', onSelect: fn(), isSetApart: true },
      rename(),
      retire(),
    ],
    change,
  );
}

/** A ship awaiting crew: no session can answer a ping, be re-crewed or be released; it gets a starting prompt. */
function awaitingCrewActions(change: ActionChange = {}): ShipAction[] {
  return changed([message(), copy(), { key: 'prompt', label: 'Get starting prompt', menuLabel: 'Get starting prompt…', icon: KeyRound, testId: 'fleet-ship-prompt', onSelect: fn(), isPrimary: true }, rename(), retire()], change);
}

/** A squadron member: its next step is a new crew line once it is silent. */
function memberActions(change: ActionChange = {}): ShipAction[] {
  return changed([message(), copy(), { key: 'crew-line', label: 'Get new crew line', menuLabel: 'Get new crew line…', icon: KeyRound, testId: 'fleet-ship-new-crew-line', onSelect: fn(), isPrimary: true }], change);
}

const handlerOf = (actions: readonly ShipAction[], key: string) => actions.find((action) => action.key === key)?.onSelect;
const rectOf = (element: Element) => element.getBoundingClientRect();

const meta = {
  title: 'Organisms/ShipActionList',
  component: ShipActionList,
  args: { layout: 'buttons', shipName: SHIP_NAME, actions: crewedActions() },
} satisfies Meta<typeof ShipActionList>;

export default meta;
type Story = StoryObj<typeof meta>;

/** View 1, on the ship page: every action stays a button, in order, with Release and Retire set apart at the end in the destructive text colour. What only a menu offers (Message, Copy ship id) is no button. */
export const Buttons: Story = {
  play: async ({ canvasElement }) => {
    const list = within(within(canvasElement).getByTestId('ship-actions'));
    const buttons = list.getAllByRole('button');
    await expect(buttons.map((button) => button.textContent)).toEqual(['Ping', 'Re-crew…', 'Rename…', 'Release…', 'Retire…']);
    for (const button of buttons) {
      await expect(button).toHaveAttribute('data-state', 'idle');
      await expect(button).toBeEnabled();
      await expect(button).not.toHaveClass('bg-primary');
    }
    const [ping, recrew, renameButton, release, retireButton] = buttons;
    const plain = getComputedStyle(ping ?? canvasElement).color;
    await expect(getComputedStyle(recrew ?? canvasElement).color).toBe(plain);
    await expect(getComputedStyle(renameButton ?? canvasElement).color).toBe(plain);
    for (const apart of [release, retireButton]) {
      await expect(apart).toHaveClass('text-destructive-text');
      await expect(getComputedStyle(apart ?? canvasElement).color).not.toBe(plain);
      // The outline stays the secondary button's: the filled destructive button is the final confirm's.
      await expect(getComputedStyle(apart ?? canvasElement).backgroundColor).toBe(getComputedStyle(ping ?? canvasElement).backgroundColor);
    }
    // Set apart: a wider gap before Release than between the buttons before it.
    const between = rectOf(recrew ?? canvasElement).left - rectOf(ping ?? canvasElement).right;
    await expect(rectOf(release ?? canvasElement).left - rectOf(renameButton ?? canvasElement).right).toBeGreaterThan(between);
    await expect(list.queryByTestId('fleet-ship-message')).toBeNull();
    await expect(list.queryByTestId('fleet-ship-copy-id')).toBeNull();
    await expect(within(canvasElement).queryByRole('alert')).toBeNull();
  },
};
export const ButtonsDark: Story = { ...Buttons, globals: { theme: 'dark' } };

/** On a phone the buttons start at the left, wrap, and stay within the page. */
export const ButtonsPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const list = within(canvasElement).getByTestId('ship-actions');
    const buttons = within(list).getAllByRole('button');
    await expect(buttons.map((button) => button.textContent)).toEqual(['Ping', 'Re-crew…', 'Rename…', 'Release…', 'Retire…']);
    for (const button of buttons) {
      await expect(button).toBeVisible();
      await expect(rectOf(button).right).toBeLessThanOrEqual(rectOf(list).right + 1);
    }
    await expect(Math.round(rectOf(buttons[0] ?? list).left)).toBe(Math.round(rectOf(list).left));
    await expect(new Set(buttons.map((button) => Math.round(rectOf(button).top))).size).toBeGreaterThan(1);
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

/** A press on a button starts its action, once: its container opens the dialog or sends the ping. */
export const PressStartsItsAction: Story = {
  args: { actions: crewedActions() },
  play: async ({ canvasElement, args }) => {
    const list = within(canvasElement);
    for (const [testId, key] of [
      ['fleet-ship-ping', 'ping'],
      ['fleet-ship-recrew', 'recrew'],
      ['fleet-ship-rename', 'rename'],
      ['fleet-ship-release', 'release'],
      ['fleet-ship-retire', 'retire'],
    ] as const) {
      await userEvent.click(list.getByTestId(testId));
      await expect(handlerOf(args.actions, key)).toHaveBeenCalledOnce();
    }
    await expect(handlerOf(args.actions, 'message')).not.toHaveBeenCalled();
  },
};

/** By keyboard: the buttons take focus in the order shown, and Enter starts the action. */
export const Keyboard: Story = {
  args: { actions: crewedActions() },
  play: async ({ canvasElement, args }) => {
    const list = within(canvasElement);
    await userEvent.tab();
    await expect(list.getByRole('button', { name: 'Ping' })).toHaveFocus();
    await userEvent.tab();
    await expect(list.getByRole('button', { name: 'Re-crew…' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(handlerOf(args.actions, 'recrew')).toHaveBeenCalledOnce();
  },
};

/** View 3, a problem leads the page: Re-crew is the one primary action, filled; the rest stay as they were. */
export const ProblemLeads: Story = {
  args: { actions: crewedActions({ recrew: { isPrimary: true } }) },
  play: async ({ canvasElement }) => {
    const list = within(canvasElement);
    const recrew = list.getByRole('button', { name: 'Re-crew…' });
    await expect(recrew).toHaveClass('bg-primary');
    await expect(getComputedStyle(recrew).backgroundColor).not.toBe(getComputedStyle(list.getByRole('button', { name: 'Ping' })).backgroundColor);
    await expect(list.getAllByRole('button').filter((button) => button.classList.contains('bg-primary'))).toHaveLength(1);
    await expect(list.getByRole('button', { name: 'Release…' })).toHaveClass('text-destructive-text');
    await expect(list.getAllByRole('button').map((button) => button.textContent)).toEqual(['Ping', 'Re-crew…', 'Rename…', 'Release…', 'Retire…']);
  },
};
export const ProblemLeadsDark: Story = { ...ProblemLeads, globals: { theme: 'dark' } };
export const ProblemLeadsPhone: Story = { ...ProblemLeads, globals: { viewport: { value: 'mobile1' } } };

/** From the press until its dialog opens, an action shows it is working: pending, busy and not pressable again. The others stay idle. */
export const ActionLoading: Story = {
  args: { actions: crewedActions({ release: { isLoading: true } }) },
  play: async ({ canvasElement, args }) => {
    const list = within(canvasElement);
    const release = list.getByTestId('fleet-ship-release');
    await expect(release).toHaveAttribute('data-state', 'pending');
    await expect(release).toHaveAttribute('aria-busy', 'true');
    await expect(release).toHaveAttribute('aria-disabled', 'true');
    await expect(release).toHaveTextContent('Release…');
    await expect(release.querySelector('svg')).not.toBeNull();
    await userEvent.click(release, { pointerEventsCheck: 0 });
    await expect(handlerOf(args.actions, 'release')).not.toHaveBeenCalled();
    for (const testId of ['fleet-ship-ping', 'fleet-ship-recrew', 'fleet-ship-rename', 'fleet-ship-retire']) {
      await expect(list.getByTestId(testId)).toHaveAttribute('data-state', 'idle');
      await expect(list.getByTestId(testId)).toBeEnabled();
    }
  },
};
export const ActionLoadingDark: Story = { ...ActionLoading, globals: { theme: 'dark' } };

/** A ping on its way: the Ping button is the one pending. */
export const PingLoading: Story = {
  args: { actions: crewedActions({ ping: { isLoading: true } }) },
  play: async ({ canvasElement }) => {
    const list = within(canvasElement);
    await expect(list.getByTestId('fleet-ship-ping')).toHaveAttribute('data-state', 'pending');
    await expect(list.getByTestId('fleet-ship-release')).toHaveAttribute('data-state', 'idle');
  },
};

/** An action that did not start says what failed and that nothing changed, under the buttons, with Try again. */
export const Failure: Story = {
  args: { actions: crewedActions(), failure: { title: 'Couldn’t read design-dashboard’s deliveries', description: 'The fleet did not answer. Nothing changed.', onRetry: fn() } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const alert = canvas.getByRole('alert');
    await expect(alert).toHaveTextContent('Couldn’t read design-dashboard’s deliveries');
    await expect(alert).toHaveTextContent('The fleet did not answer. Nothing changed.');
    await expect(rectOf(alert).top).toBeGreaterThanOrEqual(rectOf(canvas.getByTestId('fleet-ship-release')).bottom);
    // Every action stays there to be pressed again.
    await expect(canvas.getByTestId('fleet-ship-release')).toBeEnabled();
    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    await expect(args.failure?.onRetry).toHaveBeenCalledOnce();
    await expect(handlerOf(args.actions, 'release')).not.toHaveBeenCalled();
  },
};
export const FailureDark: Story = { ...Failure, globals: { theme: 'dark' } };
export const FailurePhone: Story = {
  ...Failure,
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toBeVisible();
    await expect(within(canvasElement).getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

/** A ship awaiting crew offers no Ping, no Re-crew and no Release: only a session can answer those. Its starting prompt is the primary action. */
export const AwaitingCrew: Story = {
  args: { actions: awaitingCrewActions() },
  play: async ({ canvasElement, args }) => {
    const list = within(canvasElement);
    await expect(list.getAllByRole('button').map((button) => button.textContent)).toEqual(['Get starting prompt', 'Rename…', 'Retire…']);
    await expect(list.queryByTestId('fleet-ship-ping')).toBeNull();
    await expect(list.queryByRole('button', { name: 'Ping' })).toBeNull();
    await expect(list.getByTestId('fleet-ship-prompt')).toHaveClass('bg-primary');
    await expect(list.getByTestId('fleet-ship-retire')).toHaveClass('text-destructive-text');
    await userEvent.click(list.getByTestId('fleet-ship-prompt'));
    await expect(handlerOf(args.actions, 'prompt')).toHaveBeenCalledOnce();
  },
};
export const AwaitingCrewPhone: Story = { ...AwaitingCrew, globals: { viewport: { value: 'mobile1' } }, play: undefined };

/** An action that cannot start yet is disabled, and a press does nothing. */
export const ActionDisabled: Story = {
  args: { actions: memberActions({ 'crew-line': { isDisabled: true } }) },
  play: async ({ canvasElement, args }) => {
    const button = within(canvasElement).getByTestId('fleet-ship-new-crew-line');
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute('data-state', 'idle');
    await userEvent.click(button, { pointerEventsCheck: 0 });
    await expect(handlerOf(args.actions, 'crew-line')).not.toHaveBeenCalled();
  },
};

/** An action that leads somewhere is a link, drawn as a button. */
export const LinkAction: Story = {
  args: { actions: [{ key: 'squadron', label: 'Open squadron', menuLabel: 'Open squadron', icon: Shapes, testId: 'fleet-ship-open-squadron', href: '/squadrons/sqd_01' }] },
  play: async ({ canvasElement }) => {
    const link = within(canvasElement).getByTestId('fleet-ship-open-squadron');
    await expect(link.tagName).toBe('A');
    await expect(link).toHaveTextContent('Open squadron');
    await expect(link).toHaveAttribute('href', '/squadrons/sqd_01');
  },
};

/** The operator's ship has menu actions alone: no buttons, and no empty row of them. */
export const NoButtons: Story = {
  args: { actions: [{ key: 'inbox', label: 'Open inbox', menuLabel: 'Open inbox', icon: Inbox, testId: 'fleet-ship-open-inbox', href: '/inbox', isMenuOnly: true }, copy()] },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByTestId('ship-actions')).toBeNull();
    await expect(within(canvasElement).queryByRole('button')).toBeNull();
  },
};

/** The row menu of the fleet's table: one trigger named for the ship, every action by its menu label, a separator after what only reads or writes a message and one before the destructive action. */
export const Menu: Story = {
  args: { layout: 'menu', actions: crewedActions() },
  play: async ({ canvasElement, args }) => {
    const page = within(document.body);
    const trigger = within(canvasElement).getByRole('button', { name: 'Actions for design-dashboard' });
    await expect(within(canvasElement).queryByTestId('ship-actions')).toBeNull();
    await userEvent.click(trigger);
    const items = await page.findAllByRole('menuitem');
    await expect(items.map((item) => item.textContent)).toEqual(['Message this ship…', 'Copy ship id', 'Ping', 'Re-crew…', 'Release ship…', 'Rename…', 'Retire ship…']);
    for (const item of items) {
      await expect(item.querySelector('svg')).not.toBeNull();
    }
    const menu = page.getByRole('menu');
    await expect(within(menu).getAllByRole('separator')).toHaveLength(2);
    const retireItem = page.getByTestId('fleet-ship-retire');
    await expect(getComputedStyle(retireItem).color).not.toBe(getComputedStyle(page.getByTestId('fleet-ship-rename')).color);
    await userEvent.click(retireItem);
    await expect(handlerOf(args.actions, 'retire')).toHaveBeenCalledOnce();
    await waitFor(() => expect(page.queryByRole('menu')).toBeNull());
  },
};
export const MenuDark: Story = { ...Menu, args: { layout: 'menu', actions: crewedActions() }, globals: { theme: 'dark' } };

/** By keyboard: Enter opens the menu, the arrows move through it, Enter starts the action. */
export const MenuKeyboard: Story = {
  args: { layout: 'menu', actions: crewedActions() },
  play: async ({ canvasElement, args }) => {
    const page = within(document.body);
    within(canvasElement).getByTestId('fleet-actions').focus();
    await userEvent.keyboard('{Enter}');
    await page.findByRole('menu');
    await waitFor(() => expect(page.getByTestId('fleet-ship-message')).toHaveFocus());
    await userEvent.keyboard('{ArrowDown}');
    await waitFor(() => expect(page.getByTestId('fleet-ship-copy-id')).toHaveFocus());
    await userEvent.keyboard('{Enter}');
    await expect(handlerOf(args.actions, 'copy')).toHaveBeenCalledOnce();
    await waitFor(() => expect(page.queryByRole('menu')).toBeNull());
  },
};

/** A disabled action stays in the menu and cannot be picked. */
export const MenuActionDisabled: Story = {
  args: { layout: 'menu', actions: memberActions({ 'crew-line': { isDisabled: true } }) },
  play: async ({ canvasElement, args }) => {
    const page = within(document.body);
    await userEvent.click(within(canvasElement).getByTestId('fleet-actions'));
    const item = await page.findByTestId('fleet-ship-new-crew-line');
    await expect(item).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(item, { pointerEventsCheck: 0 });
    await expect(handlerOf(args.actions, 'crew-line')).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
  },
};

/** On a phone the row's actions open in a bottom sheet named for the ship: touch-high rows, the destructive one in its colour, and Cancel. */
export const SheetOnPhone: Story = {
  args: { layout: 'sheet', actions: crewedActions() },
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement, args }) => {
    const page = within(document.body);
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Actions for design-dashboard' }));
    const sheet = await page.findByTestId('fleet-row-sheet');
    // The sheet slides in: measure only once the slide has finished, as a row mid-slide sits at a fractional offset.
    await waitFor(() => expect(within(sheet).getByRole('heading', { name: SHIP_NAME })).toBeVisible());
    await Promise.all(sheet.getAnimations().map((animation) => animation.finished));
    const rows = within(within(sheet).getByRole('list')).getAllByRole('button');
    await expect(rows.map((row) => row.textContent)).toEqual(['Message this ship', 'Copy ship id', 'Ping', 'Re-crew', 'Release ship', 'Rename', 'Retire ship']);
    for (const row of rows) {
      await expect(rectOf(row).height).toBeGreaterThanOrEqual(44);
      await expect(row.querySelector('svg')).not.toBeNull();
    }
    await expect(within(sheet).getByTestId('fleet-ship-retire')).toHaveClass('text-destructive-text');
    await expect(within(sheet).getByTestId('fleet-ship-release')).toHaveClass('text-foreground');
    await expect(within(sheet).getByRole('button', { name: 'Cancel' })).toBeVisible();
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    await userEvent.click(within(sheet).getByTestId('fleet-ship-ping'));
    await expect(handlerOf(args.actions, 'ping')).toHaveBeenCalledOnce();
    await waitFor(() => expect(page.queryByTestId('fleet-row-sheet')).toBeNull());
  },
};
export const SheetOnPhoneDark: Story = { ...SheetOnPhone, args: { layout: 'sheet', actions: crewedActions() }, globals: { viewport: { value: 'mobile1' }, theme: 'dark' } };

/** Cancel closes the sheet and starts nothing. */
export const SheetCancelled: Story = {
  args: { layout: 'sheet', actions: crewedActions() },
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement, args }) => {
    const page = within(document.body);
    await userEvent.click(within(canvasElement).getByTestId('fleet-actions'));
    const sheet = await page.findByTestId('fleet-row-sheet');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(page.queryByTestId('fleet-row-sheet')).toBeNull());
    for (const action of args.actions) {
      await expect(action.onSelect).not.toHaveBeenCalled();
    }
  },
};

/** The one next step in a row's Report cell: a ship awaiting crew gets its starting prompt, as plain muted words. */
export const NextStartingPrompt: Story = {
  args: { layout: 'next', actions: awaitingCrewActions() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('button')).toHaveLength(1);
    const next = canvas.getByRole('button', { name: 'Get the starting prompt' });
    await expect(next).toHaveAttribute('data-testid', 'fleet-ship-prompt');
    await expect(next).not.toHaveClass('bg-primary');
    await userEvent.click(next);
    await expect(handlerOf(args.actions, 'prompt')).toHaveBeenCalledOnce();
  },
};
export const NextStartingPromptDark: Story = { ...NextStartingPrompt, args: { layout: 'next', actions: awaitingCrewActions() }, globals: { theme: 'dark' } };
/** On a phone it is a touch-high target. */
export const NextStartingPromptPhone: Story = {
  args: { layout: 'next', actions: awaitingCrewActions() },
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    await expect(rectOf(within(canvasElement).getByTestId('fleet-ship-prompt')).height).toBeGreaterThanOrEqual(44);
  },
};

/** While the prompt is read, the next step shows it is working. */
export const NextStartingPromptLoading: Story = {
  args: { layout: 'next', actions: awaitingCrewActions({ prompt: { isLoading: true } }) },
  play: async ({ canvasElement, args }) => {
    const next = within(canvasElement).getByTestId('fleet-ship-prompt');
    await expect(next).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(next, { pointerEventsCheck: 0 });
    await expect(handlerOf(args.actions, 'prompt')).not.toHaveBeenCalled();
  },
};

/** A silent squadron member's next step is a new crew line, as a secondary button: the row keeps one filled button at most. */
export const NextNewCrewLine: Story = {
  args: { layout: 'next', actions: memberActions() },
  play: async ({ canvasElement, args }) => {
    const next = within(canvasElement).getByRole('button', { name: 'Get new crew line' });
    await expect(next).not.toHaveClass('bg-primary');
    await userEvent.click(next);
    await expect(handlerOf(args.actions, 'crew-line')).toHaveBeenCalledOnce();
  },
};

/** A ship that needs nothing next shows nothing there. */
export const NextNothing: Story = {
  args: { layout: 'next', actions: crewedActions() },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('button')).toBeNull();
  },
};

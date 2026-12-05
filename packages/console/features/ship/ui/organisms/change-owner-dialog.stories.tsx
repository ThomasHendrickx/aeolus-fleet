import { idSchema, type ShipId } from '@aeolus-fleet/common';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState, type ComponentProps } from 'react';
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test';

import { ChangeOwnerDialog } from './change-owner-dialog';

const shipId = (suffix: string) => idSchema('ship').parse(`shp_01j8xk4tqzr3a9w6m2v5n7${suffix}`);
const BURAK = { id: shipId('b0rk'), name: 'burak' };
const CHARLOTTE = { id: shipId('c4rm'), name: 'charlotte' };
const DANA = { id: shipId('d4na'), name: 'dana' };
const AGENT = { id: shipId('a6nt'), name: 'orchestrator' };
const APP = { id: shipId('a991'), name: 'scheduler' };
const SUBJECT = { id: shipId('7e02'), name: 'reviewer-02' };
const ARGO = { id: shipId('a7g0'), name: 'argo', isYou: true };

const meta = {
  title: 'Organisms/ChangeOwnerDialog',
  component: ChangeOwnerDialog,
  parameters: { layout: 'fullscreen' },
  args: {
    shipName: SUBJECT.name,
    shipId: SUBJECT.id,
    currentOwner: CHARLOTTE,
    ownerShips: [BURAK, CHARLOTTE, DANA, AGENT, SUBJECT, APP],
    argo: ARGO,
    isOpen: true,
    onOpenChange: fn(),
    isPending: false,
    onSubmit: fn(),
  },
  decorators: [
    (Story) => (
      <div className="min-h-180">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ChangeOwnerDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

async function openTheList() {
  const dialog = await screen.findByTestId('change-owner-dialog');
  await waitFor(async () => {
    await expect(dialog).toBeVisible();
  });
  await userEvent.click(within(dialog).getByRole('button', { name: 'Show the choices' }));
  return screen.findByRole('listbox');
}

/** Picks the option and presses Change owner once the list has closed. */
async function pickAndChange(list: HTMLElement, name: RegExp) {
  await userEvent.click(within(list).getByRole('option', { name }));
  const button = screen.getByRole('button', { name: 'Change owner' });
  await waitFor(async () => {
    await expect(screen.queryByRole('listbox')).toBeNull();
    await expect(button).toBeEnabled();
  });
  await userEvent.click(button);
}

/**
 * Changing it (state 3): the person, agent and app ships, the current one marked, then argo
 * apart with "No person answers". Change owner stays off until another owner
 * is picked; picking burak and pressing it asks for burak.
 */
export const Changing: Story = {
  play: async ({ args }) => {
    const list = await openTheList();
    const rows = within(list).getAllByRole('option').map((option) => option.textContent);
    await expect(rows).toEqual(['burak', 'charlotteCurrent', 'dana', 'orchestrator', 'scheduler', 'argo (you)No person answers']);
    await expect(list.querySelector('[data-slot="combobox-separator"]')?.nextElementSibling).toHaveTextContent('argo (you)');
    await expect(screen.getByTestId('change-owner-submit')).toBeDisabled();
    await expect(screen.getByText('An owner is an active person ship, agent, app or argo.')).toBeVisible();

    await pickAndChange(list, /burak/);

    await expect(args.onSubmit).toHaveBeenCalledWith(BURAK.id);
  },
};

/** An agent can be found by name and picked as the owner. */
export const PickingAgent: Story = {
  play: async ({ args }) => {
    const field = await screen.findByTestId('change-owner-field');
    await userEvent.clear(field);
    await userEvent.type(field, 'orches');
    await pickAndChange(await screen.findByRole('listbox'), /orchestrator/);
    await expect(args.onSubmit).toHaveBeenCalledWith(AGENT.id);
  },
};

/** An app can be found by name and picked as the owner. */
export const PickingApp: Story = {
  play: async ({ args }) => {
    const field = await screen.findByTestId('change-owner-field');
    await userEvent.clear(field);
    await userEvent.type(field, 'sched');
    await pickAndChange(await screen.findByRole('listbox'), /scheduler/);
    await expect(args.onSubmit).toHaveBeenCalledWith(APP.id);
  },
};

/** argo can be picked: the fallback, offered apart. */
export const PickingArgo: Story = {
  play: async ({ args }) => {
    const list = await openTheList();
    await pickAndChange(list, /argo \(you\)/);
    await expect(args.onSubmit).toHaveBeenCalledWith(ARGO.id);
  },
};

/** Saving (state 4): the button says so and takes no second press. */
export const Saving: Story = {
  args: { isPending: true },
  play: async ({ args }) => {
    const button = await screen.findByRole('button', { name: 'Changing owner' });
    await waitFor(async () => {
      await expect(button).toBeVisible();
    });
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(button, { pointerEventsCheck: 0 });
    await expect(args.onSubmit).not.toHaveBeenCalled();
  },
};

/** The press shows Changing owner at once, before the fleet answers. */
export const PressShowsSaving: Story = {
  render: function PressShowsSaving(args: ComponentProps<typeof ChangeOwnerDialog>) {
    const [isPending, setIsPending] = useState(false);
    return (
      <ChangeOwnerDialog
        {...args}
        isPending={isPending}
        onSubmit={(ownerShipId: ShipId) => {
          setIsPending(true);
          args.onSubmit(ownerShipId);
        }}
      />
    );
  },
  play: async () => {
    const list = await openTheList();
    await pickAndChange(list, /dana/);
    await expect(await screen.findByRole('button', { name: 'Changing owner' })).toHaveAttribute('aria-busy', 'true');
  },
};

/** Refused (state 6): the fleet's reason inline, and that nothing changed; the pick is kept. */
export const Refused: Story = {
  render: function Refused(args: ComponentProps<typeof ChangeOwnerDialog>) {
    const [error, setError] = useState<string>();
    return (
      <ChangeOwnerDialog
        {...args}
        {...(error === undefined ? {} : { error })}
        onSubmit={(ownerShipId) => {
          args.onSubmit(ownerShipId);
          setError('The proposed owner chain contains an ownership cycle');
        }}
      />
    );
  },
  play: async ({ args }) => {
    const list = await openTheList();
    await pickAndChange(list, /orchestrator/);
    await expect(args.onSubmit).toHaveBeenCalledWith(AGENT.id);
    await waitFor(async () => {
      await expect(await screen.findByText('The proposed owner chain contains an ownership cycle. Nothing changed.')).toBeVisible();
    });
    const dialog = screen.getByTestId('change-owner-dialog');
    await expect(dialog).toBeVisible();
    await expect(within(dialog).getByRole('alert')).toHaveTextContent('Couldn’t change the owner');
    await expect(within(dialog).getByTestId('change-owner-field')).toHaveValue(AGENT.name);
    await expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeEnabled();
    await expect(within(dialog).getByRole('button', { name: 'Change owner' })).toBeEnabled();
    const choices = await openTheList();
    await waitFor(async () => {
      await expect(within(choices).getByRole('option', { name: /charlotte.*Current/ })).toBeVisible();
    });
  },
};

/** A refusal already ending in a full stop still has just one sentence boundary. */
export const RefusedWithFullStop: Story = {
  args: { error: 'The proposed owner chain contains an ownership cycle.' },
  play: async () => {
    await waitFor(async () => {
      await expect(screen.getByText('The proposed owner chain contains an ownership cycle. Nothing changed.')).toBeVisible();
    });
  },
};

/** The owner ships could not be read: why, with Try again. */
export const OwnerShipsNotRead: Story = {
  args: { ownerShips: undefined, readFailure: { message: 'The fleet did not answer', onRetry: fn() } },
};

/** On phone the dialog is a full-screen page. */
export const Phone: Story = { globals: { viewport: { value: 'mobile1' } } };

/** argo remains identified as the fallback when it is the current owner. */
export const CurrentArgo: Story = {
  args: { currentOwner: ARGO },
  play: async () => {
    const list = await openTheList();
    await waitFor(async () => {
      await expect(within(list).getByRole('option', { name: /argo \(you\).*No person answers/ })).toBeVisible();
    });
  },
};

/**
 * A search is cleared when a chosen owner list is reopened. The list is
 * reopened once the pick has closed it: a press while it still closes only
 * closes it again.
 */
export const ReopeningAfterSearch: Story = {
  args: { onQueryChange: fn() },
  play: async ({ args }) => {
    const field = await screen.findByTestId('change-owner-field');
    await userEvent.clear(field);
    await userEvent.type(field, 'bur');
    await userEvent.click(await screen.findByRole('option', { name: /burak/ }));
    await waitFor(async () => {
      await expect(screen.queryByRole('listbox')).toBeNull();
    });
    await userEvent.click(screen.getByRole('button', { name: 'Show the choices' }));
    const list = await screen.findByRole('listbox');
    await waitFor(async () => {
      await expect(list).toBeVisible();
    });
    await expect(args.onQueryChange).toHaveBeenLastCalledWith('');
  },
};

/** Further active ships can be requested from the picker. */
export const MoreOwnerShips: Story = {
  args: { hasMoreOwnerShips: true, onLoadMoreOwnerShips: fn() },
  play: async ({ args }) => {
    await openTheList();
    await userEvent.click(screen.getByRole('button', { name: 'Load more ships' }));
    await expect(args.onLoadMoreOwnerShips).toHaveBeenCalled();
  },
};

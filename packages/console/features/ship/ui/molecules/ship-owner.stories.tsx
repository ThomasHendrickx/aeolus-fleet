import { idSchema } from '@aeolus-fleet/common';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';

import { SetupRow } from './setup-row';
import { ShipOwner } from './ship-owner';

const CHARLOTTE_ID = idSchema('ship').parse('shp_01j8xk4tqzr3a9w6m2v5n7c4rm');
const ARGO_ID = idSchema('ship').parse('shp_01j8xk4tqzr3a9w6m2v5n7a7g0');

const meta = {
  title: 'Molecules/ShipOwner',
  component: ShipOwner,
  args: { owner: { kind: 'ship', id: CHARLOTTE_ID, name: 'charlotte', isYou: false }, onChange: fn() },
  // The Owner row of the Setup tab, where the part shows (docs/design/ship-page, view 4).
  decorators: [
    (Story) => (
      <div className="max-w-140">
        <SetupRow label="Owner" testId="ship-owner">
          <Story />
        </SetupRow>
      </div>
    ),
  ],
} satisfies Meta<typeof ShipOwner>;

export default meta;
type Story = StoryObj<typeof meta>;

const rectOf = (element: Element) => element.getBoundingClientRect();

/** The owner's ship, linked to its page, and Change owner… on its row, at its end, which opens the dialog. */
export const ChangeOwnerOffered: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const row = canvas.getByRole('group', { name: 'Owner' });
    const owner = canvas.getByRole('link', { name: 'charlotte' });
    await expect(owner).toHaveAttribute('href', `/ships/${CHARLOTTE_ID}`);
    const change = canvas.getByRole('button', { name: 'Change owner…' });
    // On the owner's own line, at the row's end.
    await expect(rectOf(change).top).toBeLessThan(rectOf(owner).bottom);
    await expect(rectOf(owner).top).toBeLessThan(rectOf(change).bottom);
    await expect(rectOf(owner).right).toBeLessThanOrEqual(rectOf(change).left);
    await expect(Math.abs(rectOf(row).right - rectOf(change).right)).toBeLessThan(1);
    await userEvent.click(change);
    await expect(args.onChange).toHaveBeenCalledOnce();
  },
};
export const ChangeOwnerOfferedDark: Story = { ...ChangeOwnerOffered, globals: { theme: 'dark' } };

/** On a phone Change owner… stays on the owner's line, within the row. */
export const ChangeOwnerOfferedPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const row = canvas.getByRole('group', { name: 'Owner' });
    const change = canvas.getByRole('button', { name: 'Change owner…' });
    await expect(change).toBeVisible();
    await expect(rectOf(change).right).toBeLessThanOrEqual(rectOf(row).right + 1);
    await expect(rectOf(change).top).toBeLessThan(rectOf(canvas.getByTestId('ship-owner-name')).bottom);
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

/** By keyboard: the owner's link, then Change owner…, which Enter opens. */
export const Keyboard: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.tab();
    await expect(canvas.getByRole('link', { name: 'charlotte' })).toHaveFocus();
    await userEvent.tab();
    await expect(canvas.getByTestId('ship-owner-change')).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(args.onChange).toHaveBeenCalled();
  },
};

/** argo owns the ship and the session is argo's: "argo (you)". */
export const ArgoYou: Story = {
  args: { owner: { kind: 'ship', id: ARGO_ID, name: 'argo', isYou: true } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('link', { name: 'argo (you)' })).toHaveAttribute('href', `/ships/${ARGO_ID}`);
  },
};

/** Without fleet:owner, or on a retired ship: the owner, no Change owner…. */
export const ReadOnly: Story = {
  args: { onChange: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('link', { name: 'charlotte' })).toBeVisible();
    await expect(canvas.queryByRole('button')).toBeNull();
    await expect(canvas.queryByTestId('ship-owner-change')).toBeNull();
  },
};

/** A person ship owns itself, and nobody changes that. */
export const OwnsItself: Story = {
  args: { owner: { kind: 'itself' }, onChange: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-owner-name')).toHaveTextContent(/^Owns itself$/);
    await expect(canvas.queryByRole('link')).toBeNull();
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** The owner's name still being read: its shape, not a blank, and Change owner… already there. */
export const NameLoading: Story = {
  args: { owner: { kind: 'ship', id: CHARLOTTE_ID, name: undefined, isYou: false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByTestId('ship-owner-name')).toBeNull();
    await expect(canvas.queryByRole('link')).toBeNull();
    await expect(canvas.getByRole('button', { name: 'Change owner…' })).toBeEnabled();
  },
};

/** A long owner name breaks inside its column and never pushes Change owner… off the row. */
export const LongNamePhone: Story = {
  args: { owner: { kind: 'ship', id: CHARLOTTE_ID, name: 'design-dashboard-overview-before-and-after-mockups-lead', isYou: false } },
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const row = canvas.getByRole('group', { name: 'Owner' });
    await expect(rectOf(canvas.getByTestId('ship-owner-change')).right).toBeLessThanOrEqual(rectOf(row).right + 1);
    await expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

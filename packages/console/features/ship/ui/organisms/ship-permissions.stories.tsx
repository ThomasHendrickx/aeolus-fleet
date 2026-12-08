import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useEffect, useState } from 'react';
import { expect, fn, screen, userEvent, waitFor } from 'storybook/test';

import { ShipPermissions } from './ship-permissions';

const meta = {
  title: 'Organisms/ShipPermissions',
  component: ShipPermissions,
  args: {
    shipName: 'reviewer-03', scopes: ['messages:send', 'messages:receive', 'fleet:read', 'crm:read-leads'],
    choices: [
      { scope: 'messages:send', description: 'Send messages', isLocked: true },
      { scope: 'messages:receive', description: 'Receive messages', isLocked: true },
      { scope: 'fleet:read', description: 'Read ships, timelines and messages.' },
      { scope: 'meetings:open', description: 'Invite ships to a meeting.' },
      { scope: 'crm:read-leads', description: 'Read leads', isLocked: true },
    ],
    canChange: true, isPending: false, onSave: fn(),
  },
} satisfies Meta<typeof ShipPermissions>;
export default meta;
type Story = StoryObj<typeof meta>;

const rectOf = (element: Element) => element.getBoundingClientRect();

/** The Permissions row of the Setup tab (docs/design/ship-page, view 4): each permission held, and Change… on the row itself, at its end. */
export const Closed: Story = {
  play: async () => {
    const row = screen.getByRole('group', { name: 'Permissions' });
    await expect(screen.getAllByTestId('ship-fleet-scope').map((scope) => scope.textContent)).toEqual(['messages:send', 'messages:receive', 'fleet:read', 'crm:read-leads']);
    const change = screen.getByRole('button', { name: 'Change permissions' });
    await expect(change).toHaveTextContent('Change…');
    // On the row, level with its label and its first permission, at the row's end: never on a line of its own under the row.
    await expect(row).toContainElement(change);
    await expect(Math.abs(rectOf(change).top - rectOf(row).top)).toBeLessThan(4);
    await expect(Math.abs(rectOf(row).right - rectOf(change).right)).toBeLessThan(1);
    await expect(rectOf(change).bottom).toBeLessThanOrEqual(rectOf(row).bottom);
    await expect(screen.queryByRole('heading', { name: 'Change permissions' })).toBeNull();
  },
};
export const ClosedDark: Story = { ...Closed, globals: { theme: 'dark' } };
/** On a phone the label sits above the permissions, Change… stays on their line at the row's end, and nothing scrolls sideways. */
export const ClosedPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  play: async () => {
    const row = screen.getByRole('group', { name: 'Permissions' });
    const change = screen.getByTestId('ship-permissions-change');
    const [first] = screen.getAllByTestId('ship-fleet-scope');
    await expect(row).toContainElement(change);
    await expect(Math.abs(rectOf(change).top - rectOf(first ?? row).top)).toBeLessThan(4);
    await expect(Math.abs(rectOf(row).right - rectOf(change).right)).toBeLessThan(1);
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};
/** Open, the editor sits under the row at its full width, and Change… leaves the row until it closes. */
export const EditorUnderItsRow: Story = {
  play: async () => {
    await userEvent.click(screen.getByTestId('ship-permissions-change'));
    const row = screen.getByRole('group', { name: 'Permissions' });
    const editor = screen.getByRole('heading', { name: 'Change permissions' }).closest('form');
    await expect(editor).not.toBeNull();
    await expect(rectOf(editor ?? row).top).toBeGreaterThanOrEqual(rectOf(row).bottom);
    await expect(Math.round(rectOf(editor ?? row).left)).toBe(Math.round(rectOf(row).left));
    await expect(Math.round(rectOf(editor ?? row).right)).toBe(Math.round(rectOf(row).right));
    await expect(screen.queryByTestId('ship-permissions-change')).toBeNull();
    await expect(screen.getAllByTestId('ship-fleet-scope')).toHaveLength(4);
    await userEvent.click(screen.getByTestId('ship-permissions-cancel'));
    await expect(screen.getByTestId('ship-permissions-change')).toBeVisible();
  },
};
export const EditorUnderItsRowPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  play: async () => {
    await userEvent.click(screen.getByTestId('ship-permissions-change'));
    await expect(screen.getByTestId('ship-permissions-save')).toBeVisible();
    await expect(screen.getByTestId('ship-permissions-cancel')).toBeVisible();
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};
/** A ship that holds no permission says None. */
export const NoPermissions: Story = {
  args: { scopes: [] },
  play: async () => {
    await expect(screen.getByRole('group', { name: 'Permissions' })).toHaveTextContent(/^PermissionsNoneChange…$/);
    await expect(screen.queryByTestId('ship-fleet-scope')).toBeNull();
  },
};
export const Editing: Story = {
  play: async () => {
    // Given a live ship with a permission the actor cannot change.
    await userEvent.click(screen.getByTestId('ship-permissions-change'));
    // When the actor removes one permission and adds another.
    await userEvent.click(screen.getByRole('checkbox', { name: /Read the fleet/ }));
    await userEvent.click(screen.getByRole('checkbox', { name: /Open a meeting/ }));
    // Then the changes and the locked permission are explicit.
    await expect(screen.getByText('1 permission added · 1 removed')).toBeVisible();
    await expect(screen.getByRole('checkbox', { name: /Read leads/ })).toHaveAttribute('data-disabled');
    await expect(screen.getByRole('checkbox', { name: /Send messages/ })).toHaveAttribute('data-disabled');
  },
};
/** Each permission's checkbox is named by its permission name once; its scope and description or hint describe it (#2143). */
export const PermissionNamedOnce: Story = {
  play: async () => {
    // Given the editor open.
    await userEvent.click(screen.getByTestId('ship-permissions-change'));
    // Then a choice is found by its exact name (a string name matches whole), its scope and description describing it.
    await expect(screen.getByRole('checkbox', { name: 'Open a meeting' })).toHaveAccessibleDescription('meetings:open · Invite ships to a meeting.');
    // And a locked choice is described by its hint, and stays disabled.
    const locked = screen.getByRole('checkbox', { name: 'Read leads' });
    await expect(locked).toHaveAccessibleDescription('crm:read-leads · You cannot change this permission.');
    await expect(locked).toHaveAttribute('data-disabled');
  },
};
/** Scopes that extend one another (crm:read, crm:read-name, crm:read-detail) each name, describe and toggle their own checkbox (#2143). */
export const OverlappingScopes: Story = {
  args: {
    scopes: ['messages:send'],
    choices: [
      { scope: 'crm:read-name', description: 'Read contact names.' },
      { scope: 'crm:read-detail', description: 'Read contact details.' },
      { scope: 'crm:read', description: 'Read the CRM.' },
    ],
  },
  play: async () => {
    // Given the editor open on scopes whose codes extend one another.
    await userEvent.click(screen.getByTestId('ship-permissions-change'));
    // Then each checkbox is named and described by its own permission.
    const read = screen.getByRole('checkbox', { name: 'Read the CRM' });
    const readName = screen.getByRole('checkbox', { name: 'Read contact names' });
    const readDetail = screen.getByRole('checkbox', { name: 'Read contact details' });
    await expect(read).toHaveAccessibleDescription('crm:read · Read the CRM.');
    await expect(readName).toHaveAccessibleDescription('crm:read-name · Read contact names.');
    await expect(readDetail).toHaveAccessibleDescription('crm:read-detail · Read contact details.');
    // When the description text of each row is clicked, its own checkbox is checked, and only it.
    await userEvent.click(screen.getByText('· Read contact names.', { exact: false }));
    await expect(readName).toBeChecked();
    await expect(read).not.toBeChecked();
    await userEvent.click(screen.getByText('· Read the CRM.', { exact: false }));
    await expect(read).toBeChecked();
    await expect(readDetail).not.toBeChecked();
  },
};
export const Save: Story = {
  play: async ({ args }) => {
    // Given an editable ship.
    await userEvent.click(screen.getByTestId('ship-permissions-change'));
    // When a permission is added and saved.
    await userEvent.click(screen.getByRole('checkbox', { name: /Open a meeting/ }));
    await userEvent.click(screen.getByTestId('ship-permissions-save'));
    // Then only the difference is submitted.
    await expect(args.onSave).toHaveBeenCalledWith({ grant: ['meetings:open'], revoke: [] });
  },
};
export const Cancel: Story = {
  play: async ({ step }) => {
    await step('Given an editor with an unsaved permission removal', async () => {
      await userEvent.click(screen.getByTestId('ship-permissions-change'));
      await userEvent.click(screen.getByRole('checkbox', { name: /Read the fleet/ }));
    });
    await step('When the person cancels and opens the editor again', async () => {
      await userEvent.click(screen.getByTestId('ship-permissions-cancel'));
      await userEvent.click(screen.getByTestId('ship-permissions-change'));
    });
    await step('Then the held permission is still checked', async () => {
      await expect(screen.getByRole('checkbox', { name: /Read the fleet/ })).toBeChecked();
    });
  },
};
/** Without the permission to change them, or on a retired ship: the permissions held, no Change…. */
export const ReadOnly: Story = {
  args: { canChange: false },
  play: async () => {
    await expect(screen.getAllByTestId('ship-fleet-scope')).toHaveLength(4);
    await expect(screen.queryByTestId('ship-permissions-change')).toBeNull();
    await expect(screen.queryByRole('button')).toBeNull();
  },
};
/** The read of what can be granted failed: the editor says so, with Try again, and Save stays off. */
export const ReadFailed: Story = {
  args: { choices: undefined, readError: 'The fleet did not answer. Nothing changed.', onRetry: fn() },
  play: async ({ args }) => {
    await userEvent.click(screen.getByTestId('ship-permissions-change'));
    const alert = screen.getByRole('alert');
    await expect(alert).toHaveTextContent('Couldn’t read permissions');
    await expect(alert).toHaveTextContent('The fleet did not answer. Nothing changed.');
    await expect(screen.getByTestId('ship-permissions-save')).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};
export const Reading: Story = { args: { choices: undefined }, play: async () => { await userEvent.click(screen.getByTestId('ship-permissions-change')); } };
export const Failed: Story = { args: { error: 'Permission change refused. Nothing changed. Try again.' }, play: Editing.play };
export const Pending: Story = { args: { isPending: true }, play: async () => { await expect(screen.getByTestId('ship-permissions-save')).toHaveTextContent('Saving permissions'); } };

function DelayedSave(args: React.ComponentProps<typeof ShipPermissions>) {
  const [isPending, setIsPending] = useState(false);
  return <ShipPermissions {...args} isPending={isPending} onSave={() => { setIsPending(true); }} />;
}
export const PressShowsPending: Story = {
  render: (args) => <DelayedSave {...args} />,
  play: async () => {
    await userEvent.click(screen.getByTestId('ship-permissions-change'));
    await userEvent.click(screen.getByRole('checkbox', { name: /Open a meeting/ }));
    await userEvent.click(screen.getByTestId('ship-permissions-save'));
    await waitFor(async () => { await expect(screen.getByTestId('ship-permissions-save')).toHaveAttribute('data-disabled'); });
    await expect(screen.getByTestId('ship-permissions-save')).toHaveTextContent('Saving permissions');
  },
};

/** All five rows in the approved editor fit without concealing the locked permission. */
export const HeldPermissionVisible: Story = {
  play: async () => {
    await userEvent.click(screen.getByTestId('ship-permissions-change'));
    const locked = screen.getByRole('checkbox', { name: /Read leads/ });
    const list = screen.getByTestId('permissions-choices');
    await expect(locked.getBoundingClientRect().bottom <= list.getBoundingClientRect().bottom).toBe(true);
  },
};

function LivePermissions(args: React.ComponentProps<typeof ShipPermissions>) {
  const [scopes, setScopes] = useState(args.scopes);
  useEffect(() => {
    const grant = () => { setScopes([...args.scopes, 'fleet:manage']); };
    window.addEventListener('permissions-granted', grant);
    return () => { window.removeEventListener('permissions-granted', grant); };
  }, [args.scopes]);
  return <ShipPermissions {...args} scopes={scopes} choices={[...(args.choices ?? []), { scope: 'fleet:manage', description: 'Manage ships' }]} />;
}
export const LivePermissionsKeepUntouchedScopes: Story = {
  render: (args) => <LivePermissions {...args} />,
  play: async ({ args }) => {
    // Given one permission being added in the editor.
    await userEvent.click(screen.getByTestId('ship-permissions-change'));
    await userEvent.click(screen.getByRole('checkbox', { name: /Open a meeting/ }));
    // When the fleet grants another permission while the editor stays open.
    window.dispatchEvent(new Event('permissions-granted'));
    // Then the untouched permission stays held and only the intended change is saved.
    await waitFor(async () => { await expect(screen.getByRole('checkbox', { name: /Manage ships/ })).toBeChecked(); });
    await userEvent.click(screen.getByTestId('ship-permissions-save'));
    await expect(args.onSave).toHaveBeenCalledWith({ grant: ['meetings:open'], revoke: [] });
  },
};

import { Button } from '@aeolus-fleet/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';

import { SetupRow } from './setup-row';

const LONG_ID = 'shp_01m9ajh8x5zywtv0kcfv6t1wvv-shp_01m9ajh8x5zywtv0kcfv6t1wvv-shp_01m9ajh8x5zywtv0kcfv6t1wvv';

const meta = {
  title: 'Molecules/SetupRow',
  component: SetupRow,
  args: { label: 'Crewed since', testId: 'setup-row', children: '2 December 2026, 58 min' },
  decorators: [
    (Story) => (
      <div className="max-w-140 rounded-lg border border-border bg-card p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SetupRow>;

export default meta;
type Story = StoryObj<typeof meta>;

const rectOf = (element: Element) => element.getBoundingClientRect();

/** A row of a Setup card: a group named by its label, the label first, its value beside it on the same line. */
export const Default: Story = {
  play: async ({ canvasElement }) => {
    const row = within(canvasElement).getByRole('group', { name: 'Crewed since' });
    const label = within(row).getByText('Crewed since');
    const value = within(row).getByText('2 December 2026, 58 min');
    await expect(rectOf(label).right).toBeLessThanOrEqual(rectOf(value).left);
    await expect(rectOf(value).top).toBeLessThan(rectOf(label).bottom);
    await expect(rectOf(label).top).toBeLessThan(rectOf(value).bottom);
  },
};
export const DefaultDark: Story = { ...Default, globals: { theme: 'dark' } };

/** On a phone the label sits above its value, and both start at the row's edge. */
export const Phone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const row = within(canvasElement).getByTestId('setup-row');
    const label = within(row).getByText('Crewed since');
    const value = within(row).getByText('2 December 2026, 58 min');
    await expect(rectOf(label).bottom).toBeLessThanOrEqual(rectOf(value).top);
    await expect(Math.round(rectOf(label).left)).toBe(Math.round(rectOf(value).left));
  },
};

/** The row's edit action sits at its end, on the label's line. */
export const WithAction: Story = {
  args: {
    label: 'Owner',
    children: (
      <>
        <span>lead-1</span>
        <span className="ml-auto">
          <Button variant="ghost" size="sm">
            Change…
          </Button>
        </span>
      </>
    ),
  },
  play: async ({ canvasElement }) => {
    const row = within(canvasElement).getByRole('group', { name: 'Owner' });
    const action = within(row).getByRole('button', { name: 'Change…' });
    const label = within(row).getByText('Owner');
    await expect(rectOf(action).right).toBeLessThanOrEqual(rectOf(row).right + 1);
    await expect(rectOf(row).right - rectOf(action).right).toBeLessThan(4);
    await expect(rectOf(action).top).toBeLessThan(rectOf(label).bottom);
  },
};
export const WithActionPhone: Story = {
  ...WithAction,
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const row = within(canvasElement).getByRole('group', { name: 'Owner' });
    await expect(within(row).getByRole('button', { name: 'Change…' })).toBeVisible();
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

/** Several values wrap onto the next line inside the value column, never under the label. */
export const ValuesWrap: Story = {
  args: {
    label: 'Permissions',
    children: ['messages:send', 'messages:receive', 'fleet:read', 'ships:commission', 'ships:release', 'ships:retire', 'labels:write'].map((scope) => (
      <span key={scope} className="rounded-sm border border-border px-1.5 font-mono text-id">
        {scope}
      </span>
    )),
  },
  play: async ({ canvasElement }) => {
    const row = within(canvasElement).getByRole('group', { name: 'Permissions' });
    const label = within(row).getByText('Permissions');
    const values = within(row).getAllByText(/:/);
    await expect(new Set(values.map((value) => Math.round(rectOf(value).top))).size).toBeGreaterThan(1);
    for (const value of values) {
      await expect(rectOf(value).left).toBeGreaterThanOrEqual(rectOf(label).right);
      await expect(rectOf(value).right).toBeLessThanOrEqual(rectOf(row).right + 1);
    }
  },
};

/** A value without a place to break still breaks: the row never grows wider than its card. */
export const LongValuePhone: Story = {
  args: { label: 'Id', children: <span className="font-mono text-id">{LONG_ID}</span> },
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const row = within(canvasElement).getByRole('group', { name: 'Id' });
    await expect(within(row).getByText(LONG_ID)).toBeVisible();
    await expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

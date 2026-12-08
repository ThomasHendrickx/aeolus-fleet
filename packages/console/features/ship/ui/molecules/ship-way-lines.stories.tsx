import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';

import { MAC_HOST_1, minutesAgo, NOTHING_WAITING_WAY, NOW, PULL_WAY, TRIERARCH_WAY, WATCHER_BUSY_WAY } from '../../../../lib/fixtures/ship-page.fixtures';
import { deliveryWayLines } from '../../services/ship-way';
import { ShipWayLines } from './ship-way-lines';

const SILENT = { shipId: MAC_HOST_1.id, isSilent: true, lastSeenAt: minutesAgo(9) };

const meta = {
  title: 'Molecules/ShipWayLines',
  component: ShipWayLines,
  args: { lines: deliveryWayLines(TRIERARCH_WAY, { now: NOW }) },
} satisfies Meta<typeof ShipWayLines>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Each line carries an icon and its words, so its status never rests on colour alone. */
async function expectLines(canvasElement: HTMLElement, expected: RegExp[]) {
  const lines = within(within(canvasElement).getByRole('list', { name: 'How deliveries reach it' })).getAllByTestId('ship-way-line');
  await expect(lines).toHaveLength(expected.length);
  for (const [index, words] of expected.entries()) {
    await expect(lines[index]).toHaveTextContent(words);
    await expect(lines[index]?.querySelector('svg')).not.toBeNull();
  }
  return lines;
}

/** A session its trierarch serves: one line naming the trierarch on its computer. */
export const ServedByTrierarch: Story = {
  play: async ({ canvasElement }) => {
    await expectLines(canvasElement, [/^Trierarch on mac-host-1$/]);
  },
};
export const ServedByTrierarchDark: Story = { ...ServedByTrierarch, globals: { theme: 'dark' } };

/** Its trierarch silent, as the trierarch plugin says: a second line in the attention tone, with since when. */
export const TrierarchSilent: Story = {
  args: { lines: deliveryWayLines(TRIERARCH_WAY, { now: NOW, machines: [SILENT] }) },
  play: async ({ canvasElement }) => {
    const [served, silent] = await expectLines(canvasElement, [/^Trierarch on mac-host-1$/, /^Trierarch on mac-host-1 silent since /]);
    await expect(silent).toHaveClass('text-tone-attention-fg');
    await expect(served).toHaveClass('text-muted-foreground');
    await expect(getComputedStyle(silent ?? canvasElement).color).not.toBe(getComputedStyle(served ?? canvasElement).color);
  },
};
export const TrierarchSilentDark: Story = { ...TrierarchSilent, globals: { theme: 'dark' } };
export const TrierarchSilentPhone: Story = {
  ...TrierarchSilent,
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    await expectLines(canvasElement, [/^Trierarch on mac-host-1$/, /^Trierarch on mac-host-1 silent since /]);
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

/** A session crewed by hand: the plugin watcher wakes it. */
export const PluginWatcher: Story = {
  args: { lines: deliveryWayLines(WATCHER_BUSY_WAY, { now: NOW }) },
  play: async ({ canvasElement }) => {
    await expectLines(canvasElement, [/^Plugin watcher$/]);
  },
};

/** A pull lease: nobody wakes it. */
export const Pull: Story = {
  args: { lines: deliveryWayLines(PULL_WAY, { now: NOW }) },
  play: async ({ canvasElement }) => {
    await expectLines(canvasElement, [/^Pull: nobody wakes it$/]);
  },
};

/** What its lease stated wakes it: a gateway here. */
export const Gateway: Story = {
  args: { lines: deliveryWayLines({ ...NOTHING_WAITING_WAY, lease: { by: { kind: 'gateway' }, turn: null } }, { now: NOW }) },
  play: async ({ canvasElement }) => {
    await expectLines(canvasElement, [/^Gateway$/]);
  },
};

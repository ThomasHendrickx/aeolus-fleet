import type { Meta, StoryObj } from '@storybook/react-vite';

import { AeolusWordmark } from './aeolus-wordmark.js';

const meta = {
  title: 'Atoms/AeolusWordmark',
  component: AeolusWordmark,
  args: { className: 'h-7' },
} satisfies Meta<typeof AeolusWordmark>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Slate on light, 28 px high: the bar of the app named Aeolus. */
export const Light: Story = {};

/** Light slate on dark. */
export const Dark: Story = { globals: { theme: 'dark' } };

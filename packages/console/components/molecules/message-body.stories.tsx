import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';

import { DISCARDED, PR_READY } from '../../lib/fixtures/inbox.fixtures';
import { MessageBody } from './message-body';

const meta = {
  title: 'Molecules/MessageBody',
  component: MessageBody,
  args: { blocks: PR_READY.text.body, lineCount: PR_READY.text.lineCount },
  decorators: [
    (Story) => (
      <div className="max-w-140">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof MessageBody>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Markdown as the inbox reads it: a paragraph, a list and a link, laid out for reading and shown whole. */
export const Markdown: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = canvas.getByTestId('inbox-message-body');
    await expect(body).toHaveTextContent('Slice 7 is done and waits for your merge.');
    await expect(within(body).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['CI green: unit, integration, e2e', 'reviewer-2: nothing blocking, 2 notes', 'implementer-c released']);
    const link = within(body).getByRole('link', { name: 'https://github.com/example/tidewater/pull/412' });
    await expect(link).toHaveAttribute('href', 'https://github.com/example/tidewater/pull/412');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(body).not.toHaveAttribute('data-folded');
    await expect(canvas.queryByTestId('inbox-show-all')).toBeNull();
    await expect(getComputedStyle(body).rowGap).toBe('12px');
  },
};
export const MarkdownDark: Story = { ...Markdown, globals: { theme: 'dark' } };
/** On a phone the body reads at the touch size and stays within the page. */
export const MarkdownPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement).getByTestId('inbox-message-body');
    await expect(within(body).getAllByRole('listitem')).toHaveLength(3);
    await expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

/** Over 12 lines: folded behind Show all, which says how many lines there are and opens the whole body. */
export const Long: Story = {
  args: { blocks: DISCARDED.text.body, lineCount: DISCARDED.text.lineCount },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const body = canvas.getByTestId('inbox-message-body');
    await expect(body).toHaveAttribute('data-folded', 'true');
    await expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    const showAll = canvas.getByRole('button', { name: `Show all ${String(args.lineCount)} lines` });
    await userEvent.click(showAll);
    await expect(body).not.toHaveAttribute('data-folded');
    await expect(body.scrollHeight).toBeLessThanOrEqual(body.clientHeight);
    await expect(canvas.queryByTestId('inbox-show-all')).toBeNull();
  },
};

/** On a ship's Timeline card: the same body with its blocks set closer, under the ship's own test ids. */
export const OnATimelineCard: Story = {
  args: { isCompact: true, area: 'ship' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = canvas.getByTestId('ship-message-body');
    await expect(within(body).getAllByRole('listitem')).toHaveLength(3);
    await expect(getComputedStyle(body).rowGap).toBe('6px');
    await expect(canvas.queryByTestId('inbox-message-body')).toBeNull();
  },
};
export const OnATimelineCardDark: Story = { ...OnATimelineCard, globals: { theme: 'dark' } };

/** A long body on a Timeline card folds too, behind the ship's own Show all. */
export const LongOnATimelineCard: Story = {
  args: { blocks: DISCARDED.text.body, lineCount: DISCARDED.text.lineCount, isCompact: true, area: 'ship' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-message-body')).toHaveAttribute('data-folded', 'true');
    await userEvent.click(canvas.getByTestId('ship-show-all'));
    await expect(canvas.getByTestId('ship-message-body')).not.toHaveAttribute('data-folded');
  },
};

/** A word without a place to break still breaks: the body never grows wider than its column. */
export const LongWordPhone: Story = {
  args: { blocks: [{ kind: 'paragraph', children: [{ kind: 'text', text: `See ${'acme-app/docs/mockups/dashboard-overview-before-and-after/'.repeat(3)}` }] }], lineCount: 1 },
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement).getByTestId('inbox-message-body');
    await expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

/** A message without a body draws nothing. */
export const NoBody: Story = {
  args: { blocks: [], lineCount: 0 },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByTestId('inbox-message-body')).toBeNull();
  },
};

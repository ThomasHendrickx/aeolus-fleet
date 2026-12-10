import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';

import { ALEX, PROBLEM_NOW, PROBLEM_WAY, PR_LINK_MESSAGE, QUESTION_10 } from '../../../../lib/fixtures/ship-timeline.fixtures';
import { questionSummaryOf } from '../../../../lib/fixtures/ship-page.fixtures';
import { shipNeedsOf } from '../../services/ship-needs';
import { NeedChips } from './need-chips';

/** The approved mockup's example at 01:36: lead-1's message waits since 01:22, and Q10 waits for alex-person since 01:05. */
const WAITING_QUESTION = { messageId: QUESTION_10, to: ALEX, askedAt: '2026-12-03T01:05:00Z', isApproval: false };
const NEEDS = shipNeedsOf({ way: PROBLEM_WAY, summary: questionSummaryOf([WAITING_QUESTION]), openApprovals: 2, now: PROBLEM_NOW });

const meta = {
  title: 'Molecules/NeedChips',
  component: NeedChips,
  args: { needs: NEEDS, onJump: fn() },
} satisfies Meta<typeof NeedChips>;

export default meta;
type Story = StoryObj<typeof meta>;

/** One chip per count above zero, each with its icon and its words: what waits, for whom and for how long. */
export const Default: Story = {
  play: async ({ canvasElement }) => {
    const chips = within(within(canvasElement).getByRole('list', { name: 'Waiting' })).getAllByRole('button');
    await expect(chips.map((chip) => chip.textContent)).toEqual(['1 delivery pending · 14 min', '1 question waiting for alex-person · 31 min', '2 approvals open']);
    for (const chip of chips) {
      await expect(chip.querySelector('svg')).not.toBeNull();
    }
  },
};
export const DefaultDark: Story = { ...Default, globals: { theme: 'dark' } };

/** A press on a chip jumps to its item: the message that waits, the question, and the Setup tab for approvals whose request is not loaded. */
export const PressJumps: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId('ship-need-pendingDeliveries'));
    await expect(args.onJump).toHaveBeenLastCalledWith({ kind: 'message', messageId: PR_LINK_MESSAGE });
    await userEvent.click(canvas.getByTestId('ship-need-openQuestions'));
    await expect(args.onJump).toHaveBeenLastCalledWith({ kind: 'message', messageId: QUESTION_10 });
    await userEvent.click(canvas.getByTestId('ship-need-openApprovals'));
    await expect(args.onJump).toHaveBeenLastCalledWith({ kind: 'setup' });
    await expect(args.onJump).toHaveBeenCalledTimes(3);
  },
};

/** By keyboard: each chip takes focus in order and Enter jumps. */
export const Keyboard: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.tab();
    await expect(canvas.getByTestId('ship-need-pendingDeliveries')).toHaveFocus();
    await userEvent.tab();
    await expect(canvas.getByTestId('ship-need-openQuestions')).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(args.onJump).toHaveBeenLastCalledWith({ kind: 'message', messageId: QUESTION_10 });
  },
};

/** One count above zero: one chip. */
export const OneNeed: Story = {
  args: { needs: shipNeedsOf({ way: PROBLEM_WAY, summary: questionSummaryOf([]), openApprovals: 0, now: PROBLEM_NOW }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('button')).toHaveLength(1);
    await expect(canvas.getByTestId('ship-need-pendingDeliveries')).toHaveTextContent('1 delivery pending · 14 min');
  },
};

/** An approval request that is loaded is where its chip jumps to. */
export const ApprovalRequestLoaded: Story = {
  args: { needs: shipNeedsOf({ way: undefined, summary: questionSummaryOf([{ ...WAITING_QUESTION, isApproval: true }]), openApprovals: 1, now: PROBLEM_NOW }) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('button')).toHaveLength(1);
    await expect(canvas.getByTestId('ship-need-openApprovals')).toHaveTextContent('1 approval open');
    await userEvent.click(canvas.getByTestId('ship-need-openApprovals'));
    await expect(args.onJump).toHaveBeenLastCalledWith({ kind: 'message', messageId: QUESTION_10 });
  },
};

/** Nothing waits: no chips, and no empty list. */
export const NothingWaiting: Story = {
  args: { needs: [] },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByTestId('ship-needs')).toBeNull();
    await expect(within(canvasElement).queryByRole('button')).toBeNull();
  },
};

/** On a phone the chips wrap under each other, each whole, and nothing scrolls sideways. */
export const Phone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const list = within(canvasElement).getByTestId('ship-needs');
    for (const chip of within(list).getAllByRole('button')) {
      await expect(chip).toBeVisible();
      await expect(chip.getBoundingClientRect().right).toBeLessThanOrEqual(list.getBoundingClientRect().right);
    }
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

import type { MessageId } from '@aeolus-fleet/common';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';

import {
  CHECK_MESSAGE,
  DESIGN_DASHBOARD,
  LEAD,
  PHONE_MESSAGE,
  PHONE_QUESTION,
  PROBLEM_CARDS,
  PROBLEM_NOW,
  PROBLEM_TIMELINE,
  PR_LINK_MESSAGE,
  QUESTION_10,
  QUESTION_5,
  TAKEN_MESSAGE,
  THREAD_CARDS,
  THREAD_NOW,
  THREAD_TIMELINE,
  WORKING_CARDS,
  WORKING_NOW,
  WORKING_TIMELINE,
} from '../../../../lib/fixtures/ship-timeline.fixtures';
import type { MessageCardContent, ShipMessageCard } from '../../../../lib/ship-message-card';
import { timelineStream, type StreamMessage, type TimelineStream } from '../../services/timeline-stream';
import { MessageCard, type CardState } from './message-card';

/** The approved mockup's example as its Timeline builds it: design-dashboard working, and an hour later with a message and a question waiting. */
const WORKING = timelineStream(WORKING_TIMELINE, { shipId: DESIGN_DASHBOARD.id, cards: WORKING_CARDS, isWorking: false });
const PROBLEM = timelineStream(PROBLEM_TIMELINE, { shipId: DESIGN_DASHBOARD.id, cards: PROBLEM_CARDS, isWorking: false });
/** The same ship in one thread with lead-1 and alex-person, after it took a message to its type. */
const THREAD = timelineStream(THREAD_TIMELINE, { shipId: DESIGN_DASHBOARD.id, cards: THREAD_CARDS, isWorking: false });

function messageOf(stream: TimelineStream, messageId: MessageId): StreamMessage {
  const message = stream.messages.get(messageId);
  if (message === undefined) {
    throw new globalThis.Error(`The example holds no message ${messageId}`);
  }
  return message;
}

/** The text message of the example whose headline starts so. */
function textMessage(headlineStart: string): StreamMessage {
  const message = [...WORKING.messages.values()].find(({ card }) => card?.content.kind === 'text' && card.content.text.headline.startsWith(headlineStart));
  if (message === undefined) {
    throw new globalThis.Error(`The example holds no message “${headlineStart}”`);
  }
  return message;
}

/** A message with its card changed: what the card says, or how its delivery stands. */
function withCard(message: StreamMessage, change: Partial<ShipMessageCard>): StreamMessage {
  return { ...message, card: message.card === undefined ? undefined : { ...message.card, ...change }, answer: null, stale: null, replies: [] };
}

const withContent = (message: StreamMessage, content: MessageCardContent) => withCard(message, { content });

const ANSWERED_ALL = textMessage('design-dashboard: Alex answered all nine');
const CHECK = messageOf(WORKING, CHECK_MESSAGE);
const Q5 = messageOf(WORKING, QUESTION_5);
const Q10 = messageOf(PROBLEM, QUESTION_10);
const PR_LINK = messageOf(PROBLEM, PR_LINK_MESSAGE);
const PHONE = messageOf(THREAD, PHONE_MESSAGE);
const PHONE_ASKED = messageOf(THREAD, PHONE_QUESTION);
const TAKEN = messageOf(THREAD, TAKEN_MESSAGE);
const Q5_UUID = Q5.card?.content.kind === 'question' ? Q5.card.content.question.id : '';
const Q5_TITLES = new Map([[Q5_UUID, 'Dashboard Q5: how runners show on Runs']]);

/** Every card read, as once the Timeline's page of cards answered. */
const EVERY_CARD_READY: (messageId: MessageId) => CardState = () => 'ready';
/** No question opened, as the Timeline first shows. */
const NO_QUESTION_OPEN: (messageId: MessageId) => boolean = () => false;

const meta = {
  title: 'Molecules/MessageCard',
  component: MessageCard,
  args: {
    message: ANSWERED_ALL,
    shipId: DESIGN_DASHBOARD.id,
    now: WORKING_NOW,
    stateOf: EVERY_CARD_READY,
    onRetry: fn(),
    onOpenMessage: fn(),
    isOpenOf: NO_QUESTION_OPEN,
    onToggle: fn(),
    questionTitles: new Map(),
  },
  decorators: [
    (Story) => (
      <div className="max-w-235">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof MessageCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A text the page's ship sent: who it is to, the model its sender stated, when, its headline over its body laid out for reading, and the way to its sheet. Its delivery is acknowledged, so no delivery chip shows. */
export const TextWithBody: Story = {
  play: async ({ canvasElement, args }) => {
    const card = within(within(canvasElement).getByTestId('ship-message'));
    await expect(within(canvasElement).getByTestId('ship-message')).toHaveAttribute('data-state', 'success');
    await expect(within(canvasElement).getByRole('article', { name: 'Message to lead-1' })).toBeVisible();
    await expect(card.getByRole('link', { name: 'lead-1' })).toHaveAttribute('href', `/ships/${LEAD.id}`);
    await expect(card.getByText('claude-opus-5-5')).toBeVisible();
    await expect(canvasElement.querySelector('time')).toBeVisible();
    const headline = card.getByTestId('ship-message-headline');
    await expect(headline).toHaveTextContent('design-dashboard: Alex answered all nine #42 questions; drawing mockups now');
    await expect(getComputedStyle(headline).fontWeight).toBe('500');
    await expect(within(card.getByTestId('ship-message-body')).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Q1 to Q4 and Q6 to Q9: option 1',
      'Q5: none of these, taken as both (a column and a filter)',
      'Mockups next, in acme-app docs/mockups',
    ]);
    // The body reads at the reading size, as the mockup draws it.
    await expect(getComputedStyle(card.getByTestId('ship-message-body')).fontSize).toBe('14px');
    await expect(card.queryByTestId('ship-message-delivery')).toBeNull();
    // Its payload is stored plain: no lock.
    await expect(card.queryByTestId('ship-message-sealed')).toBeNull();
    await userEvent.click(card.getByTestId('ship-message-open'));
    await expect(args.onOpenMessage).toHaveBeenLastCalledWith(ANSWERED_ALL.messageId);
  },
};
export const TextWithBodyDark: Story = { ...TextWithBody, globals: { theme: 'dark' } };
/** On a phone the model leaves the card's head, and nothing is cut off or scrolls sideways. */
export const TextWithBodyPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByTestId('ship-message');
    await expect(within(card).getByTestId('ship-message-headline')).toBeVisible();
    await expect(within(card).getByText('claude-opus-5-5')).not.toBeVisible();
    await expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth);
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

/** A message of one line, from another ship that stated no model: plain text, not a headline. */
export const OneLine: Story = {
  args: { message: CHECK },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement);
    await expect(card.getByRole('article', { name: 'Message from lead-1' })).toBeVisible();
    const line = card.getByTestId('ship-message-headline');
    await expect(line).toHaveTextContent('How far are the #42 mockups? Send the PR link once they are up.');
    await expect(getComputedStyle(line).fontWeight).toBe('400');
    await expect(card.queryByTestId('ship-message-body')).toBeNull();
    await expect(card.queryByText('claude-opus-5-5')).toBeNull();
  },
};

/** A message to no one ship says whom it goes to in words. */
export const ToAType: Story = {
  args: { message: { ...ANSWERED_ALL, entry: { ...ANSWERED_ALL.entry, message: { ...ANSWERED_ALL.entry.message, recipient: { kind: 'type', type: 'reviewer' } } } } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('ship-message')).toHaveTextContent('To any ship of type reviewer');
  },
};

/** A question shows its title and its answer: the chosen option's text, the note, who answered and when. Its reply sits inside it, as plain text. */
export const QuestionAnswered: Story = {
  args: { message: Q5 },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement);
    await expect(card.getByTestId('ship-message')).toHaveAttribute('data-kind', 'question');
    await expect(card.getByText('question', { exact: true })).toBeVisible();
    await expect(card.getByTestId('ship-message-question-title')).toHaveTextContent('Dashboard Q5: how runners show on Runs');
    const answer = card.getByTestId('ship-message-answer');
    await expect(answer).toHaveTextContent('4. None of these');
    await expect(answer).toHaveTextContent('alex-person');
    await expect(answer).toHaveTextContent('Note: A column and a filter');
    await expect(answer.querySelector('time')).toBeVisible();
    await expect(card.queryByTestId('ship-message-waiting')).toBeNull();
    const reply = card.getByTestId('ship-message-reply');
    await expect(reply).toHaveTextContent('design-dashboard');
    await expect(reply.querySelector('time')).toBeVisible();
    const replyLine = within(reply).getByTestId('ship-message-headline');
    await expect(replyLine).toHaveTextContent('Dashboard Q5: taken as both, and the app switcher is in the design.');
    await expect(getComputedStyle(replyLine).fontWeight).toBe('400');
    await expect(within(reply).getByTestId('ship-message-body')).toHaveTextContent('Runners on the page: an All runners overview with one row per runner, and a runner filter on Runs.');
    await expect(card.queryByTestId('ship-message-question-detail')).toBeNull();
  },
};
export const QuestionAnsweredDark: Story = { ...QuestionAnswered, globals: { theme: 'dark' } };
export const QuestionAnsweredPhone: Story = { ...QuestionAnswered, globals: { viewport: { value: 'mobile1' } } };

/** Opened: its context, every option with the chosen one marked, the ship's pick and why. The toggle asks its page to close it. */
export const QuestionOpened: Story = {
  args: { message: Q5, isOpenOf: () => true },
  play: async ({ canvasElement, args }) => {
    const card = within(canvasElement);
    const toggle = card.getByTestId('ship-message-question-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toHaveTextContent('Hide question and options');
    const detail = card.getByTestId('ship-message-question-detail');
    await expect(detail).toHaveTextContent('The Runs page lists runs from every runner.');
    const options = within(within(detail).getByRole('list', { name: 'Options' })).getAllByRole('listitem');
    await expect(options.map((option) => option.textContent)).toEqual(['1.A Runner columnship’s pick', '2.A runner filter', '3.Neither', 'None of these · Answer with a note']);
    await expect(options.map((option) => option.hasAttribute('data-chosen'))).toEqual([false, false, false, true]);
    await expect(within(options[3] ?? detail).getByLabelText('Chosen')).toBeVisible();
    await expect(detail).toHaveTextContent('Why the ship picked 1: Matches how the single-runner page works today.');
    await userEvent.click(toggle);
    await expect(args.onToggle).toHaveBeenCalledOnce();
    await expect(args.onToggle).toHaveBeenLastCalledWith(Q5.messageId);
  },
};
export const QuestionOpenedPhone: Story = { ...QuestionOpened, globals: { viewport: { value: 'mobile1' } } };

/** Closed, the toggle asks its page to open it. */
export const QuestionClosed: Story = {
  args: { message: Q5 },
  play: async ({ canvasElement, args }) => {
    const toggle = within(canvasElement).getByTestId('ship-message-question-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveTextContent('Show question and options');
    await userEvent.click(toggle);
    await expect(args.onToggle).toHaveBeenCalledOnce();
    await expect(args.onToggle).toHaveBeenLastCalledWith(Q5.messageId);
  },
};

/** What was said on a question's answer sits under the answer, a step in from the replies to the question. */
export const AnswerWithItsReply: Story = {
  args: { message: PHONE_ASKED, now: THREAD_NOW },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement);
    await expect(card.getByTestId('ship-message-answer')).toHaveTextContent('2. Cards, one per runner');
    await expect(card.getByTestId('ship-message-answer')).toHaveTextContent('Note: Nothing scrolls sideways on a phone.');
    const onAnswer = within(card.getByTestId('ship-message-answer-replies')).getByTestId('ship-message-reply');
    await expect(onAnswer).toHaveTextContent('design-dashboard');
    await expect(onAnswer).toHaveTextContent('Cards on a phone, the table from a tablet up: drawing both.');
    await expect(card.getAllByTestId('ship-message-reply')).toHaveLength(1);
  },
};
export const AnswerWithItsReplyDark: Story = { ...AnswerWithItsReply, globals: { theme: 'dark' } };
export const AnswerWithItsReplyPhone: Story = { ...AnswerWithItsReply, globals: { viewport: { value: 'mobile1' } } };

/** A question among a message's replies reads as any question, inside the reply: its title, its answer and what was said on it. Its toggle asks the page to open that question, not its sheet. */
export const QuestionInsideAReply: Story = {
  args: { message: PHONE, now: THREAD_NOW },
  play: async ({ canvasElement, args }) => {
    const card = within(canvasElement);
    await expect(card.getByTestId('ship-message')).toHaveAttribute('data-kind', 'text');
    const [toLead, asked] = card.getAllByTestId('ship-message-reply');
    await expect(toLead).toHaveTextContent('Asking Alex now; you have the answer within the hour.');
    const question = within(asked ?? canvasElement);
    await expect(question.getByTestId('ship-message-question-title')).toHaveTextContent('Dashboard Q11: the overview on a phone');
    await expect(question.getByTestId('ship-message-answer')).toHaveTextContent('2. Cards, one per runner');
    await expect(question.getByTestId('ship-message-answer-replies')).toHaveTextContent('Cards on a phone, the table from a tablet up: drawing both.');
    await expect(question.queryByTestId('ship-message-question-detail')).toBeNull();
    const toggle = question.getByTestId('ship-message-question-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);
    await expect(args.onToggle).toHaveBeenCalledOnce();
    await expect(args.onToggle).toHaveBeenLastCalledWith(PHONE_QUESTION);
    await expect(args.onOpenMessage).not.toHaveBeenCalled();
  },
};
/** Opened, it shows its context, every option and the ship's pick with why, in place. */
export const QuestionInsideAReplyOpened: Story = {
  args: { message: PHONE, now: THREAD_NOW, isOpenOf: (messageId: MessageId) => messageId === PHONE_QUESTION },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement);
    const detail = card.getByTestId('ship-message-question-detail');
    await expect(detail).toHaveTextContent('The overview is a table on a desktop. A phone has no room for its columns.');
    const options = within(within(detail).getByRole('list', { name: 'Options' })).getAllByRole('listitem');
    await expect(options.map((option) => option.textContent)).toEqual(['1.The same table, scrolling sidewaysship’s pick', 'Cards, one per runner', '3.None of these · Answer with a note']);
    await expect(options.map((option) => option.hasAttribute('data-chosen'))).toEqual([false, true, false]);
    await expect(detail).toHaveTextContent('Why the ship picked 1: One layout to build and to test.');
    await expect(card.getByTestId('ship-message-question-toggle')).toHaveAttribute('aria-expanded', 'true');
  },
};
export const QuestionInsideAReplyOpenedPhone: Story = {
  ...QuestionInsideAReplyOpened,
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByTestId('ship-message');
    await expect(within(card).getByTestId('ship-message-question-detail')).toBeVisible();
    await expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth);
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

/** A question without an answer waits for one, and says since when. */
export const QuestionWaiting: Story = {
  args: { message: Q10, now: PROBLEM_NOW },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement);
    const waiting = card.getByTestId('ship-message-waiting');
    await expect(waiting).toHaveTextContent('Waiting for answer');
    await expect(waiting).toHaveTextContent(/since /);
    await expect(waiting.querySelector('svg')).not.toBeNull();
    await expect(card.queryByTestId('ship-message-answer')).toBeNull();
  },
};
export const QuestionWaitingDark: Story = { ...QuestionWaiting, globals: { theme: 'dark' } };

/** A question its asker withdrew before it was answered no longer waits. */
export const QuestionWithdrawn: Story = {
  args: { message: { ...Q10, stale: { kind: 'withdrawn', at: '2026-12-03T01:20:00Z' } }, now: PROBLEM_NOW },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement);
    await expect(card.getByTestId('ship-message-stale')).toHaveTextContent(/^Withdrawn at /);
    await expect(card.queryByTestId('ship-message-waiting')).toBeNull();
  },
};
/** One its asker replaced says so. */
export const QuestionReplaced: Story = {
  args: { message: { ...Q10, stale: { kind: 'replaced', at: '2026-12-03T01:20:00Z' } }, now: PROBLEM_NOW },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('ship-message-stale')).toHaveTextContent(/^Replaced by a new question at /);
  },
};

/** An approval request is a question too, and says which it is. */
export const ApprovalRequest: Story = {
  args: {
    now: PROBLEM_NOW,
    message: withContent(
      Q10,
      Q10.card?.content.kind === 'question' ? { kind: 'question', question: { ...Q10.card.content.question, title: 'Approve Bash: git push origin design/42-dashboard', isApproval: true } } : { kind: 'unreadable' },
    ),
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('approval request', { exact: true })).toBeVisible();
  },
};

/** An answer whose question the Timeline has loaded names it, with the option and the note. */
export const AnswerOnItsOwn: Story = {
  args: { message: withContent(CHECK, { kind: 'answer', answer: { questionId: Q5_UUID, option: 2, note: 'Keep the column for later.' } }), questionTitles: Q5_TITLES },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByTestId('ship-message');
    await expect(card).toHaveTextContent('Answered “Dashboard Q5: how runners show on Runs” with option 2.');
    await expect(card).toHaveTextContent('Note: Keep the column for later.');
  },
};
/** An answer of a note alone, to a question that is not loaded. */
export const AnswerToAQuestionNotLoaded: Story = {
  args: { message: withContent(CHECK, { kind: 'answer', answer: { questionId: Q5_UUID, option: null, note: 'Both, please.' } }) },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('ship-message')).toHaveTextContent('Answered a question with a note.Note: Both, please.');
  },
};
/** A withdrawal names the question it withdraws when that one is loaded. */
export const WithdrawalOnItsOwn: Story = {
  args: { message: withContent(ANSWERED_ALL, { kind: 'withdrawal', questionId: Q5_UUID }), questionTitles: Q5_TITLES },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('ship-message')).toHaveTextContent('Withdrew the question “Dashboard Q5: how runners show on Runs”.');
  },
};
export const WithdrawalOfAQuestionNotLoaded: Story = {
  args: { message: withContent(ANSWERED_ALL, { kind: 'withdrawal', questionId: Q5_UUID }) },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('ship-message')).toHaveTextContent('Withdrew the question it asked.');
  },
};

/** A delivery that is not acknowledged shows its chip: pending, and for how long. */
export const DeliveryPending: Story = {
  args: { message: PR_LINK, now: PROBLEM_NOW },
  play: async ({ canvasElement }) => {
    const chip = within(canvasElement).getByTestId('ship-message-delivery');
    await expect(chip).toHaveAttribute('data-state', 'pending');
    await expect(chip).toHaveTextContent('Pending · 14 min');
    await expect(chip.querySelector('svg')).not.toBeNull();
  },
};
export const DeliveryPendingDark: Story = { ...DeliveryPending, globals: { theme: 'dark' } };
export const DeliveryPendingPhone: Story = { ...DeliveryPending, globals: { viewport: { value: 'mobile1' } } };

/** An undeliverable one shows its state as StatusBadge draws it. */
export const DeliveryUndeliverable: Story = {
  args: { message: withCard(PR_LINK, { delivery: { state: 'undeliverable', since: '2026-12-03T01:30:00Z' } }), now: PROBLEM_NOW },
  play: async ({ canvasElement }) => {
    const chip = within(canvasElement).getByTestId('ship-message-delivery');
    await expect(chip).toHaveAttribute('data-state', 'undeliverable');
    await expect(chip).toHaveTextContent(/undeliverable/i);
  },
};

/** A send with several deliveries has no one delivery to show: its sheet lists them. */
export const SeveralDeliveries: Story = {
  args: { message: withCard(PR_LINK, { delivery: null }), now: PROBLEM_NOW },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByTestId('ship-message-delivery')).toBeNull();
  },
};

/** While its card is read: the shape that is coming, with its head and the way to its sheet already there. */
export const Loading: Story = {
  args: { message: { ...ANSWERED_ALL, card: undefined }, stateOf: () => 'loading' },
  play: async ({ canvasElement, args }) => {
    const card = within(canvasElement);
    await expect(card.getByTestId('ship-message')).toHaveAttribute('data-state', 'pending');
    await expect(card.getByTestId('ship-message-loading')).toHaveAttribute('aria-busy', 'true');
    await expect(card.getByTestId('ship-message-loading')).toHaveTextContent('Loading the message');
    await expect(card.getByTestId('ship-message')).toHaveTextContent('To lead-1');
    await userEvent.click(card.getByTestId('ship-message-open'));
    await expect(args.onOpenMessage).toHaveBeenLastCalledWith(ANSWERED_ALL.messageId);
  },
};

/** Its read failed: it says so, what still works, and offers to read it again. */
export const Failed: Story = {
  args: { message: { ...ANSWERED_ALL, card: undefined }, stateOf: () => 'failed' },
  play: async ({ canvasElement, args }) => {
    const card = within(canvasElement);
    await expect(card.getByTestId('ship-message')).toHaveAttribute('data-state', 'failure');
    await expect(card.getByRole('alert')).toHaveTextContent('Couldn’t load this message. Its row and its sheet still work.');
    await userEvent.click(card.getByRole('button', { name: 'Try again' }));
    await expect(args.onRetry).toHaveBeenCalledWith(ANSWERED_ALL.messageId);
  },
};

/** A reply whose own card is still read shows its shape inside the question it answers. */
export const ReplyLoading: Story = {
  args: { message: Q5, stateOf: (messageId: MessageId): CardState => (messageId === Q5.messageId ? 'ready' : 'loading') },
  play: async ({ canvasElement }) => {
    const reply = within(within(canvasElement).getByTestId('ship-message-reply'));
    await expect(reply.getByTestId('ship-message-loading')).toBeVisible();
    await expect(within(canvasElement).getByTestId('ship-message-answer')).toBeVisible();
  },
};

/** A payload the fleet stores sealed shows as any other, marked with a lock that says Sealed (decision 0068, N1). */
export const Sealed: Story = {
  args: { message: TAKEN, now: THREAD_NOW },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByTestId('ship-message');
    const mark = within(card).getByTestId('ship-message-sealed');
    await expect(mark).toHaveAccessibleName('Sealed');
    await expect(mark).toHaveAttribute('title', 'Sealed');
    await expect(within(card).getByRole('img', { name: 'Sealed' })).toBeVisible();
    await expect(within(card).getByTestId('ship-message-headline')).toHaveTextContent('Any designer: the #42 overview needs a second look before morning.');
    await expect(card).toHaveTextContent('From lead-1');
  },
};
export const SealedDark: Story = { ...Sealed, globals: { theme: 'dark' } };
export const SealedPhone: Story = { ...Sealed, globals: { viewport: { value: 'mobile1' } } };

/** Inside a card, a sealed reply and a sealed answer each carry their own lock; the question, stored plain, has none in its head. */
export const SealedReplyAndAnswer: Story = {
  args: {
    message: {
      ...Q5,
      answer: Q5.answer === null ? null : { ...Q5.answer, isSealed: true },
      replies: Q5.replies.map((reply) => ({ ...reply, card: reply.card === undefined ? undefined : { ...reply.card, sealing: 'sealed' } })),
    },
  },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement);
    await expect(within(card.getByTestId('ship-message-answer')).getByRole('img', { name: 'Sealed' })).toBeVisible();
    await expect(within(card.getByTestId('ship-message-reply')).getByRole('img', { name: 'Sealed' })).toBeVisible();
    await expect(card.getAllByTestId('ship-message-sealed')).toHaveLength(2);
  },
};

/** A sealed payload whose key is not reachable (decision 0068): it says so, and the envelope still shows. */
export const Unreadable: Story = {
  args: { message: withContent(ANSWERED_ALL, { kind: 'unreadable' }) },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('ship-message-not-reachable')).toHaveTextContent('Sealed, key not reachable');
    await expect(within(canvasElement).getByTestId('ship-message')).toHaveTextContent('To lead-1');
  },
};

/** A text longer than a card carries is cut at a line, and its sheet shows the rest. */
export const CutText: Story = {
  args: { message: withContent(ANSWERED_ALL, ANSWERED_ALL.card?.content.kind === 'text' ? { ...ANSWERED_ALL.card.content, isCut: true } : { kind: 'unreadable' }) },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Open the message for the rest' }));
    await expect(args.onOpenMessage).toHaveBeenLastCalledWith(ANSWERED_ALL.messageId);
  },
};

/** Just jumped to: it carries the highlight, takes the keyboard, and has the id a jump scrolls to. */
export const Highlighted: Story = {
  args: { message: Q10, now: PROBLEM_NOW, isHighlighted: true, onHighlightEnd: fn() },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByTestId('ship-message');
    await expect(card).toHaveAttribute('data-highlighted');
    await expect(card).toHaveAttribute('id', `message-${QUESTION_10}`);
    await expect(card).toHaveAttribute('tabindex', '-1');
  },
};
export const HighlightedDark: Story = { ...Highlighted, globals: { theme: 'dark' } };
/** Not jumped to: no highlight. */
export const NotHighlighted: Story = {
  args: { message: Q10, now: PROBLEM_NOW },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('ship-message')).not.toHaveAttribute('data-highlighted');
  },
};

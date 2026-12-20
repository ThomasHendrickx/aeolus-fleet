import { idSchema, type AccountId, type MessageId, type ShipId, type TimelineEntry } from '@aeolus-fleet/common';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { expect, fireEvent, fn, userEvent, waitFor, within } from 'storybook/test';

import { ARGO, NOW, PING_TIMELINE, PLANNER, REVIEWER, SIGNED_IN_ACCOUNT_ID, SIGNED_IN_PING_TIMELINE, TIMELINE } from '../../../../lib/fixtures/ship-page.fixtures';
import {
  ALEX,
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
import type { ShipMessageCard } from '../../../../lib/ship-message-card';
import { NO_FILTER, timelineStream, type StreamFilter } from '../../services/timeline-stream';
import type { CardState } from '../molecules/message-card';
import { ShipTimeline } from './ship-timeline';

interface TimelineExampleProps {
  shipId: ShipId;
  /** The events loaded so far, newest first. */
  entries: readonly TimelineEntry[];
  /** The cards read so far. */
  cards: ReadonlyMap<MessageId, ShipMessageCard>;
  /** Whether the ship's turn runs now. */
  isWorking: boolean;
  now: Date;
  state: 'ready' | 'loading' | 'error';
  filter: StreamFilter;
  /** The folds and questions open as it shows. */
  open: readonly string[];
  /** How a card that is not read stands. */
  unreadCardState: CardState;
  onOpenMessage: (messageId: MessageId) => void;
  onJump: (messageId: MessageId) => void;
  onRetryCard: (messageId: MessageId) => void;
  onRetry: () => void;
  accountNames?: Readonly<Partial<Record<AccountId, string>>>;
  ownerNames?: ReadonlyMap<ShipId, string>;
}

/** The Timeline with the state its page keeps for it: the filter, and which folds and questions are open. */
function TimelineExample({ shipId, entries, cards, isWorking, now, state, filter: firstFilter, open, unreadCardState, onOpenMessage, onJump, onRetryCard, onRetry, accountNames, ownerNames }: TimelineExampleProps) {
  const [filter, setFilter] = useState(firstFilter);
  const [openKeys, setOpenKeys] = useState<ReadonlySet<string>>(new Set(open));
  const stream = timelineStream(entries, { shipId, cards, isWorking, filter, ownerNames });
  return (
    <ShipTimeline
      shipId={shipId}
      stream={stream}
      state={state}
      onRetry={onRetry}
      now={now}
      onOpenMessage={onOpenMessage}
      onJump={onJump}
      filter={filter}
      onFilterChange={setFilter}
      cardStateOf={(messageId) => (cards.has(messageId) ? 'ready' : unreadCardState)}
      onRetryCard={onRetryCard}
      openKeys={openKeys}
      onToggle={(key) => {
        setOpenKeys((keys) => new Set(keys.has(key) ? [...keys].filter((each) => each !== key) : [...keys, key]));
      }}
      accountNames={accountNames}
      ownerNames={ownerNames}
    />
  );
}

const meta = {
  title: 'Organisms/ShipTimeline',
  component: TimelineExample,
  args: {
    shipId: DESIGN_DASHBOARD.id,
    entries: WORKING_TIMELINE,
    cards: WORKING_CARDS,
    isWorking: true,
    now: WORKING_NOW,
    state: 'ready',
    filter: NO_FILTER,
    open: [],
    unreadCardState: 'loading',
    onOpenMessage: fn(),
    onJump: fn(),
    onRetryCard: fn(),
    onRetry: fn(),
  },
} satisfies Meta<typeof TimelineExample>;

export default meta;
type Story = StoryObj<typeof meta>;

const cardOf = (canvasElement: HTMLElement, messageId: MessageId) => {
  const card = canvasElement.querySelector(`#message-${messageId}`);
  if (!(card instanceof HTMLElement)) {
    throw new globalThis.Error(`No card shows message ${messageId}`);
  }
  return within(card);
};

/** View 1: one stream, newest first. The working ship's current turn is the live line, messages are cards, and two or more events between them fold into one line. */
export const Default: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    // The live line leads, then lead-1's message, a folded turn, a message, the folded answers, a message and the nine questions.
    const kinds = [...canvasElement.querySelectorAll('ol[aria-label="Timeline"] > li')].map((item) => item.getAttribute('data-kind'));
    await expect(kinds).toEqual(['fold', 'message', 'fold', 'message', 'fold', 'message', ...Array.from({ length: 9 }, () => 'message')]);
    await expect(canvas.getByTestId('ship-timeline-live')).toHaveTextContent('Working now');
    const [live, turn, answers] = canvas.getAllByTestId('ship-timeline-fold');
    await expect(live).toHaveTextContent('3 tool calls allowed(Bash 2 · Read 1)');
    await expect(turn).toHaveTextContent('Turn·5 min·16 tool calls allowed(Bash 11 · Read 4 · Write 1)');
    await expect(answers).toHaveTextContent('9 answers from alex-person·1 reply·2 turns·9 min·10 tool calls allowed(Bash 5 · Read 4 · Write 1)');
    // A message whose delivery is acknowledged shows no delivery chip.
    await expect(canvas.queryByTestId('ship-message-delivery')).toBeNull();
    // Each card opens the message's sheet.
    await userEvent.click(cardOf(canvasElement, CHECK_MESSAGE).getByTestId('ship-message-open'));
    await expect(args.onOpenMessage).toHaveBeenLastCalledWith(CHECK_MESSAGE);
  },
};
export const DefaultDark: Story = { ...Default, globals: { theme: 'dark' } };
export const Phone: Story = { globals: { viewport: { value: 'mobile1' } } };
export const PhoneDark: Story = { globals: { viewport: { value: 'mobile1' }, theme: 'dark' } };

/** A fold opens to every row with its time; a reply's row names the message it sits in and shows it. */
export const FoldOpened: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const answers = canvas.getAllByTestId('ship-timeline-fold')[2];
    if (answers === undefined) {
      throw new globalThis.Error('Expected the fold of the answers');
    }
    const toggle = within(answers).getByTestId('ship-timeline-fold-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const rows = within(within(answers).getByTestId('ship-timeline-fold-rows')).getAllByTestId('ship-timeline-entry');
    // 9 answers and each handled, 1 reply, 2 turn rows and 10 tool calls.
    await expect(rows).toHaveLength(31);
    for (const row of rows) {
      await expect(row.querySelector('time')).toBeVisible();
    }
    const reply = rows.find((row) => row.textContent.includes('replied on'));
    await expect(reply).toHaveTextContent('design-dashboard');
    await expect(reply).toHaveTextContent('replied on “Dashboard Q5: how runners show on Runs”');
    await userEvent.click(within(reply ?? answers).getByTestId('ship-timeline-jump'));
    await expect(args.onJump).toHaveBeenLastCalledWith(QUESTION_5);
    await userEvent.click(toggle);
    await expect(within(answers).queryByTestId('ship-timeline-fold-rows')).toBeNull();
  },
};

/** A question shows its title and its answer: the chosen option's text, the note, who answered and when. Opened, its context, every option and the ship's pick with why. Its reply sits inside it. */
export const QuestionAnswered: Story = {
  play: async ({ canvasElement }) => {
    const question = cardOf(canvasElement, QUESTION_5);
    await expect(question.getByText('Dashboard Q5: how runners show on Runs')).toBeVisible();
    const answer = question.getByTestId('ship-message-answer');
    await expect(answer).toHaveTextContent('4. None of these');
    await expect(answer).toHaveTextContent('alex-person');
    await expect(answer).toHaveTextContent('Note: A column and a filter');
    await expect(answer.querySelector('time')).toBeVisible();
    await expect(question.getByTestId('ship-message-reply')).toHaveTextContent('Dashboard Q5: taken as both, and the app switcher is in the design.');
    await expect(question.queryByTestId('ship-message-question-detail')).toBeNull();
    await userEvent.click(question.getByTestId('ship-message-question-toggle'));
    const detail = question.getByTestId('ship-message-question-detail');
    await expect(detail).toHaveTextContent('The Runs page lists runs from every runner.');
    await expect(within(detail).getAllByRole('listitem').map((option) => option.textContent)).toEqual(['1.A Runner columnship’s pick', '2.A runner filter', '3.Neither', 'None of these · Answer with a note']);
    await expect(detail).toHaveTextContent('Why the ship picked 1: Matches how the single-runner page works today.');
  },
};

/** View 3: a refused tool call, a crash and an alert never fold and show in the attention tone; a question without an answer waits; a pending delivery shows its chip. */
export const Problem: Story = {
  args: { entries: PROBLEM_TIMELINE, cards: PROBLEM_CARDS, now: PROBLEM_NOW, isWorking: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const attention = [...canvasElement.querySelectorAll('ol[aria-label="Timeline"] > li > [data-attention]')];
    await expect(attention.map((row) => row.getAttribute('data-type'))).toEqual(['CrewStatusChanged', 'CrewStatusChanged', 'ToolCallObserved']);
    await expect(attention[0]).toHaveTextContent('Crew request crashed on trierarch-1');
    await expect(attention[2]).toHaveTextContent('Write refused. Path outside the allowed directory');
    // The restart between the two crashes is one event: it shows as its own row, not folded.
    const restart = canvas.getAllByTestId('ship-timeline-entry').find((row) => row.textContent.includes('restarting'));
    await expect(restart).toBeDefined();
    await expect(canvas.getAllByTestId('ship-timeline-fold').some((fold) => restart !== undefined && fold.contains(restart))).toBe(false);
    await expect(cardOf(canvasElement, QUESTION_10).getByTestId('ship-message-waiting')).toHaveTextContent('Waiting for answer');
    const chip = cardOf(canvasElement, PR_LINK_MESSAGE).getByTestId('ship-message-delivery');
    await expect(chip).toHaveTextContent('Pending · 14 min');
    await expect(canvas.getAllByTestId('ship-message-delivery')).toHaveLength(1);
    await expect(canvas.queryByTestId('ship-timeline-live')).toBeNull();
  },
};
export const ProblemDark: Story = { ...Problem, globals: { theme: 'dark' } };
export const ProblemPhone: Story = { ...Problem, globals: { viewport: { value: 'mobile1' } } };

/** View 2: Show picks several kinds, each with how many rows the loaded events hold. With it on, every row shows on its own, with Clear filter. */
export const ShowFilter: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(document.body);
    await userEvent.click(canvas.getByTestId('ship-timeline-show'));
    const options = await page.findAllByRole('option');
    await expect(options.map((option) => option.textContent)).toEqual(['Everything55', 'Messages12', 'Turns4', 'Tool calls29', 'Deliveries10', 'Crew0', 'Setup changes0', 'Alerts0']);
    await userEvent.click(page.getByRole('option', { name: /Tool calls/ }));
    await userEvent.click(page.getByRole('option', { name: /Turns/ }));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(canvas.queryByTestId('ship-timeline-fold')).toBeNull());
    await expect(canvas.queryByTestId('ship-message')).toBeNull();
    await expect(canvas.getAllByTestId('ship-timeline-entry')).toHaveLength(33);
    await expect(canvas.getByTestId('ship-timeline-filter-on')).toHaveTextContent('Filter on: every row shows on its own.');
    await userEvent.click(canvas.getByTestId('ship-timeline-clear'));
    await waitFor(() => expect(canvas.getAllByTestId('ship-timeline-fold')).toHaveLength(3));
    await expect(canvas.queryByTestId('ship-timeline-filter-on')).toBeNull();
  },
};

/** With picks one ship: only the rows with it show. */
export const WithOneShip: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(document.body);
    await userEvent.click(canvas.getByTestId('ship-timeline-with'));
    await expect((await page.findAllByRole('option')).map((option) => option.textContent)).toEqual(['Any ship', ALEX.name, LEAD.name]);
    await userEvent.click(page.getByRole('option', { name: LEAD.name }));
    await waitFor(() => expect(canvas.getAllByTestId('ship-message')).toHaveLength(3));
    await expect(canvas.getAllByTestId('ship-timeline-entry')).toHaveLength(1);
    await expect(canvas.getByTestId('ship-timeline-with')).toHaveTextContent('Withlead-1');
  },
};

const THREAD_ARGS = { entries: THREAD_TIMELINE, cards: THREAD_CARDS, now: THREAD_NOW, isWorking: false } as const;

/** A message to its type that the ship took shows as a card with what it says, at the hand, the only event of its timeline that names it; the hand stays a row over it. Stored sealed, it carries the lock. */
export const TakenForItsType: Story = {
  args: { ...THREAD_ARGS, filter: { categories: new Set(['messages', 'deliveries']), withShipId: null } },
  play: async ({ canvasElement }) => {
    const taken = cardOf(canvasElement, TAKEN_MESSAGE);
    await expect(taken.getByTestId('ship-message-headline')).toHaveTextContent('Any designer: the #42 overview needs a second look before morning.');
    await expect(taken.getByTestId('ship-message-body')).toHaveTextContent('Alex reads it at nine');
    await expect(taken.getByRole('img', { name: 'Sealed' })).toBeVisible();
    const rows = within(canvasElement).getAllByTestId('ship-timeline-entry');
    const hand = rows.find((row) => row.getAttribute('data-type') === 'DeliveryHanded');
    await expect(hand).toHaveTextContent('Took a message from lead-1');
    // Newest first: the card is the last item, its hand right over it.
    const items = [...canvasElement.querySelectorAll('ol[aria-label="Timeline"] > li')];
    await expect(items.at(-1)?.getAttribute('data-kind')).toBe('message');
    await expect(items.at(-2)?.contains(hand ?? null)).toBe(true);
  },
};

/** A question among a message's replies opens in place: its context and options show inside the reply, and no sheet opens. */
export const QuestionInsideAReplyOpens: Story = {
  args: THREAD_ARGS,
  play: async ({ canvasElement, args }) => {
    const thread = cardOf(canvasElement, PHONE_MESSAGE);
    await expect(within(canvasElement).queryByTestId('ship-message-question-detail')).toBeNull();
    await userEvent.click(thread.getByTestId('ship-message-question-toggle'));
    const detail = thread.getByTestId('ship-message-question-detail');
    await expect(detail).toHaveTextContent('The overview is a table on a desktop. A phone has no room for its columns.');
    await expect(within(detail).getAllByRole('listitem')).toHaveLength(3);
    await expect(args.onOpenMessage).not.toHaveBeenCalled();
    await userEvent.click(thread.getByTestId('ship-message-question-toggle'));
    await expect(thread.queryByTestId('ship-message-question-detail')).toBeNull();
  },
};

/** With keeps each message with the chosen ship, a reply as much as the message it answers: with lead-1, the thread keeps its reply to lead-1 and leaves out what it took up with alex-person. */
export const WithOneShipInAThread: Story = {
  args: { ...THREAD_ARGS, filter: { categories: new Set(['messages']), withShipId: LEAD.id } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByTestId('ship-message')).toHaveLength(2);
    const thread = cardOf(canvasElement, PHONE_MESSAGE);
    const replies = thread.getAllByTestId('ship-message-reply');
    await expect(replies).toHaveLength(1);
    await expect(replies[0]).toHaveTextContent('Asking Alex now; you have the answer within the hour.');
    await expect(thread.queryByTestId('ship-message-question-title')).toBeNull();
    // Its one row is the reply to lead-1.
    await expect(canvas.getAllByTestId('ship-timeline-entry')).toHaveLength(1);
    await expect(canvas.getByTestId('ship-timeline-entry')).toHaveTextContent(/^design-dashboard/);
    await expect(canvas.getByTestId('ship-timeline-jump')).toHaveTextContent('replied on “How does the #42 overview show on a phone? Alex has not said.”');
  },
};

/** With alex-person, whom the message that starts the thread does not name: the question it asked alex-person shows as a card of its own, its answer and what was said on it inside, and no row points at a card that is not shown. */
export const WithAShipDeepInAThread: Story = {
  args: { ...THREAD_ARGS, filter: { categories: new Set(['messages']), withShipId: ALEX.id } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByTestId('ship-message')).toHaveLength(1);
    await expect(canvasElement.querySelector(`#message-${PHONE_MESSAGE}`)).toBeNull();
    const question = cardOf(canvasElement, PHONE_QUESTION);
    await expect(question.getByTestId('ship-message-question-title')).toHaveTextContent('Dashboard Q11: the overview on a phone');
    await expect(question.getByTestId('ship-message-answer')).toHaveTextContent('2. Cards, one per runner');
    await expect(question.getByTestId('ship-message-answer-replies')).toHaveTextContent('Cards on a phone, the table from a tablet up: drawing both.');
    await expect(canvas.getAllByTestId('ship-timeline-entry')).toHaveLength(2);
    await expect(canvas.getAllByTestId('ship-timeline-jump').map((jump) => jump.textContent)).toEqual(['replied on an answer', 'answered “Dashboard Q11: the overview on a phone” with 2']);
  },
};

/** A filter that keeps no loaded row says so, with the way back. */
export const FilterMatchesNothing: Story = {
  args: { filter: { categories: new Set(['alerts']), withShipId: null } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('No row loaded so far matches the filter.')).toBeVisible();
    await userEvent.click(canvas.getByTestId('ship-timeline-clear'));
    await waitFor(() => expect(canvas.getAllByTestId('ship-message').length).toBeGreaterThan(0));
  },
};

/** A card whose message is being read shows the shape that is coming; its row and its sheet work meanwhile. */
export const CardsLoading: Story = {
  args: { cards: new Map() },
  play: async ({ canvasElement }) => {
    const cards = within(canvasElement).getAllByTestId('ship-message');
    await expect(cards[0]).toHaveAttribute('data-state', 'pending');
    await expect(within(cards[0] ?? canvasElement).getByTestId('ship-message-loading')).toBeVisible();
  },
};

/** A card whose read failed says so and offers to read it again. */
export const CardFailed: Story = {
  args: { cards: new Map([...WORKING_CARDS].filter(([messageId]) => messageId !== CHECK_MESSAGE)), unreadCardState: 'failed' },
  play: async ({ canvasElement, args }) => {
    const card = cardOf(canvasElement, CHECK_MESSAGE);
    await expect(card.getByTestId('ship-message-failed')).toHaveTextContent('Couldn’t load this message.');
    await userEvent.click(card.getByRole('button', { name: 'Try again' }));
    await expect(args.onRetryCard).toHaveBeenCalledWith(CHECK_MESSAGE);
  },
};

const LONG_PATH = '/workspace/reports/verylongunbrokenreferenceverylongunbrokenreferenceverylongunbrokenreferenceverylongunbrokenreference';
const REVIEWER_ARGS = { shipId: REVIEWER.id, entries: TIMELINE, cards: new Map(), isWorking: false, now: NOW } as const;

/** A single event between two messages shows as its own row, and a long report wraps inside it at phone and desktop width. */
export const LongReport: Story = {
  args: {
    ...REVIEWER_ARGS,
    entries: [
      ...TIMELINE.slice(0, 2),
      { seq: 10, id: 'evt_01j8xk4tqzr3a9w6m2v5n7yb40', type: 'ShipReported', occurredAt: TIMELINE[1]?.occurredAt ?? NOW.toISOString(), actor: REVIEWER, ship: REVIEWER, message: null, signedInAccountId: null, details: { state: 'working', note: LONG_PATH } },
      ...TIMELINE.slice(2),
    ],
  },
  play: async ({ canvas }) => {
    const sentence = canvas.getByText(`Reported working: ${LONG_PATH}`);
    const row = canvas.getAllByTestId('ship-timeline-entry').find((entry) => entry.contains(sentence));
    if (row === undefined) {
      throw new globalThis.Error('Expected the report as a row of its own');
    }
    await expect(canvas.queryAllByTestId('ship-timeline-fold').some((fold) => fold.contains(row))).toBe(false);
    const range = document.createRange();
    range.selectNodeContents(sentence);

    async function expectFullSentence(shown: Element) {
      const bounds = shown.getBoundingClientRect();
      for (const line of range.getClientRects()) {
        await expect(line.left).toBeGreaterThanOrEqual(bounds.left);
        await expect(line.right).toBeLessThanOrEqual(bounds.right);
        await expect(line.right).toBeLessThanOrEqual(window.innerWidth);
        await expect(line.bottom).toBeLessThanOrEqual(bounds.bottom);
      }
      await expect(shown.querySelector('time')).toBeVisible();
      await expect(shown.querySelector('svg')).toBeVisible();
      await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    }

    if (!('__vitest_browser__' in window)) {
      await expectFullSentence(row);
      return;
    }
    const { page } = await import('vitest/browser');
    const original = { width: window.innerWidth, height: window.innerHeight };
    try {
      for (const width of [390, 1440]) {
        await page.viewport(width, 1200);
        await expectFullSentence(row);
      }
    } finally {
      await page.viewport(original.width, original.height);
    }
  },
};

/** Retirement names the recorded new owner, including argo as the fallback. */
export const OwnerRetired: Story = {
  args: {
    ...REVIEWER_ARGS,
    entries: [PLANNER, ARGO].map((owner, index) => ({
      seq: index + 1,
      id: `evt_01j8xk4tqzr3a9w6m2v5n7yb4${String(index)}`,
      type: 'OwnerChanged',
      occurredAt: NOW.toISOString(),
      actor: REVIEWER,
      signedInAccountId: null,
      ship: REVIEWER,
      message: null,
      details: { why: 'ownerRetired', toShipId: owner.id },
    })),
    ownerNames: new Map([[PLANNER.id, PLANNER.name], [ARGO.id, ARGO.name]]),
    open: ['fold-evt_01j8xk4tqzr3a9w6m2v5n7yb41'],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const owner of [PLANNER, ARGO]) {
      const link = canvas.getByRole('link', { name: owner.name });
      await expect(link).toHaveAttribute('href', `/ships/${owner.id}`);
      await expect(canvas.getAllByTestId('ship-timeline-entry').find((entry) => entry.contains(link))).toHaveTextContent(' owns it now');
    }
  },
};
/** A ping from argo, taken and answered with pong: three rows of one fold, never a card. */
export const Pinged: Story = {
  args: { ...REVIEWER_ARGS, entries: [...PING_TIMELINE, ...TIMELINE] },
  play: async ({ canvasElement }) => {
    const [fold] = within(canvasElement).getAllByTestId('ship-timeline-fold');
    await userEvent.click(within(fold ?? canvasElement).getByTestId('ship-timeline-fold-toggle'));
    await expect(within(fold ?? canvasElement).getAllByTestId('ship-timeline-entry').map((row) => row.getAttribute('data-type'))).toEqual(['DeliveryAcknowledged', 'DeliveryHanded', 'MessageAccepted', 'DeliveryAcknowledged']);
  },
};
/** argo pinged it while an account was signed in as argo, which the account app names (decision 0054): the row says by whom, beside its time. */
export const BySignedInAccount: Story = {
  args: { ...REVIEWER_ARGS, entries: SIGNED_IN_PING_TIMELINE, accountNames: { [SIGNED_IN_ACCOUNT_ID]: 'mathilde@acme.example' }, filter: { categories: new Set(['messages']), withShipId: null } },
  play: async ({ canvasElement }) => {
    const rows = within(canvasElement).getAllByTestId('ship-timeline-account');
    await expect(rows.map((row) => row.textContent)).toEqual([' · by mathilde@acme.example']);
  },
};
/** The same while the account app gives no name, or none runs: the account shows by its id. */
export const BySignedInAccountUnnamed: Story = {
  args: { ...REVIEWER_ARGS, entries: SIGNED_IN_PING_TIMELINE, filter: { categories: new Set(['messages']), withShipId: null } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('ship-timeline-account')).toHaveTextContent('by acc-01mathilde');
  },
};
/** One event alone shows as its own row. */
export const JustCommissioned: Story = {
  args: { ...REVIEWER_ARGS, entries: TIMELINE.slice(-1) },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getAllByTestId('ship-timeline-entry')).toHaveLength(1);
    await expect(within(canvasElement).queryByTestId('ship-timeline-fold')).toBeNull();
  },
};
export const Empty: Story = { args: { ...REVIEWER_ARGS, entries: [] } };
export const Loading: Story = { args: { state: 'loading' } };
export const Error: Story = {
  args: { state: 'error' },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Try again' }));
    await expect(args.onRetry).toHaveBeenCalled();
  },
};

const PREVIEW_IMAGE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function AttachmentExample({ previewUrl = PREVIEW_IMAGE, ...props }: TimelineExampleProps & { previewUrl?: string }) {
  const card = props.cards.get(CHECK_MESSAGE);
  if (card === undefined) throw new globalThis.Error('Missing message for the attachment example');
  const media = [{ id: idSchema('media').parse('med_01ma0fd9r1k41vrn84q47h38x5'), name: 'screenshot.jpg', contentType: 'image/jpeg', bytes: 114027, previewUrl }];
  const cards = new Map(props.cards).set(CHECK_MESSAGE, { ...card, media });
  return <TimelineExample {...props} cards={cards} />;
}

export const WithAttachment: Story = {
  render: (args) => <AttachmentExample {...args} />,
  play: async ({ canvasElement }) => {
    const row = cardOf(canvasElement, CHECK_MESSAGE);
    await expect(row.getByText('screenshot.jpg')).toBeVisible();
    await expect(row.getByText('image/jpeg')).toBeVisible();
    await expect(row.getByText('114,027 bytes')).toBeVisible();
  },
};

export const OpensImageAttachment: Story = {
  render: (args) => <AttachmentExample {...args} />,
  play: async ({ canvasElement }) => {
    const row = cardOf(canvasElement, CHECK_MESSAGE);
    const button = row.getByRole('button', { name: 'Open image: screenshot.jpg' });
    flushSync(() => { void fireEvent.click(button); });
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await expect(await row.findByRole('img', { name: 'screenshot.jpg' })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Close image: screenshot.jpg' })).toBeEnabled();
  },
};

export const ImageAttachmentUnavailable: Story = {
  render: (args) => <AttachmentExample {...args} previewUrl="data:image/gif;base64,invalid" />,
  play: async ({ canvasElement }) => {
    const row = cardOf(canvasElement, CHECK_MESSAGE);
    await userEvent.click(row.getByRole('button', { name: 'Open image: screenshot.jpg' }));
    await expect(await row.findByRole('alert')).toHaveTextContent('Couldn’t open the image. Try again.');
    await expect(row.getByRole('button', { name: 'Try again: screenshot.jpg' })).toBeEnabled();
  },
};

const ATTACHMENT_DOWNLOAD_URL = '/api/v1/console/media?messageId=example&mediaId=example';

export const DownloadsOtherAttachment: Story = {
  render: (args) => {
    const card = args.cards.get(CHECK_MESSAGE);
    if (card === undefined) throw new globalThis.Error('Missing message for the attachment example');
    const media = [{
      id: idSchema('media').parse('med_01ma0fd9r1k41vrn84q47h38x5'),
      name: 'report.pdf',
      contentType: 'application/pdf',
      bytes: 114027,
      downloadUrl: ATTACHMENT_DOWNLOAD_URL,
    }];
    return <TimelineExample {...args} cards={new Map(args.cards).set(CHECK_MESSAGE, { ...card, media })} />;
  },
  play: async ({ canvasElement }) => {
    const row = cardOf(canvasElement, CHECK_MESSAGE);
    const download = row.getByRole('link', { name: 'Download: report.pdf' });
    await expect(download).toHaveTextContent('Download');
    await expect(download).toHaveAttribute('href', ATTACHMENT_DOWNLOAD_URL);
  },
};

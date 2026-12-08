import { ANSWER_CONTENT_TYPE, idSchema, QUESTION_CONTENT_TYPE, type EventType, type MessageId, type Party, type ShipDetail, type ShipOpenQuestion, type ShipWay, type TimelineEntry } from '@aeolus-fleet/common';

import { messageTextOf } from '../message-text';
import type { CardQuestion, MessageCardContent, ShipMessageCard } from '../ship-message-card';
import { CREWED_SHIP } from './ship-page.fixtures';

/**
 * The approved mockup's example (docs/design/ship-page): design-dashboard, a
 * designer ship that asked its owner nine questions on the night of 3
 * December, got them answered and draws its mockups; then the same ship an
 * hour later, its crew request crashed with a message and a question waiting.
 */

const shipId = (suffix: string) => idSchema('ship').parse(`shp_01m8wexamp1e0000000000${suffix}`);
const messageId = (number: number): MessageId => idSchema('message').parse(`msg_01m8wexamp1e0000000000${String(number).padStart(4, '0')}`);

export const DESIGN_DASHBOARD: Party = { id: shipId('wkdy'), name: 'design-dashboard' };
export const LEAD: Party = { id: shipId('e67g'), name: 'lead-1' };
export const ALEX: Party = { id: shipId('q4pq'), name: 'alex-person' };
export const TRIERARCH_1: Party = { id: shipId('tr01'), name: 'trierarch-1' };

/** The moment each example shows. */
export const WORKING_NOW = new Date('2026-12-03T00:57:00Z');
export const PROBLEM_NOW = new Date('2026-12-03T01:36:00Z');

const at = (clock: string) => `2026-12-03T${clock}Z`;
const MODEL = 'claude-opus-5-5';

type Draft = Omit<TimelineEntry, 'seq' | 'id'>;

function event(type: EventType, clock: string): Draft {
  return { type, occurredAt: at(clock), actor: DESIGN_DASHBOARD, signedInAccountId: null, ship: DESIGN_DASHBOARD, message: null, details: {} };
}

const toolCall = (clock: string, tool: string): Draft => ({ ...event('ToolCallObserved', clock), details: { tool, outcome: 'allowed' } });
const turn = (clock: string, state: 'busy' | 'idle'): Draft => ({ ...event('TurnReported', clock), details: { turn: state } });
const crewStatus = (clock: string, status: string): Draft => ({ ...event('CrewStatusChanged', clock), actor: TRIERARCH_1, details: { status } });

/** The envelope an event carries of a card's message. */
function envelopeOf(card: ShipMessageCard, contentType: string): NonNullable<TimelineEntry['message']> {
  return { id: card.id, sender: card.sender, recipient: card.recipient, contentType, isPing: false, model: card.model };
}

function accepted(card: ShipMessageCard, contentType = 'text/markdown'): Draft {
  return { type: 'MessageAccepted', occurredAt: card.sentAt, actor: card.sender, signedInAccountId: null, ship: card.recipient.kind === 'ship' ? card.recipient.ship : null, message: envelopeOf(card, contentType), details: {} };
}

function handled(clock: string, card: ShipMessageCard): Draft {
  return { ...event('DeliveryHandled', clock), message: envelopeOf(card, 'text/markdown') };
}

/** design-dashboard takes a message: of one sent to its type, the only event of its timeline that names it. */
function handed(clock: string, card: ShipMessageCard): Draft {
  return { ...event('DeliveryHanded', clock), message: envelopeOf(card, 'text/markdown') };
}

interface CardFields {
  number: number;
  clock: string;
  from: Party;
  to: Party;
  inReplyTo?: MessageId;
  model?: string | null;
  delivery?: ShipMessageCard['delivery'];
}

function card({ number, clock, from, to, inReplyTo, model = MODEL, delivery }: CardFields, content: MessageCardContent): ShipMessageCard {
  return {
    id: messageId(number),
    sender: from,
    recipient: { kind: 'ship', ship: to },
    inReplyTo: inReplyTo ?? null,
    sentAt: at(clock),
    model,
    delivery: delivery ?? { state: 'acknowledged', since: at(clock) },
    sealing: 'plain',
    content,
  };
}

const text = (payload: string): MessageCardContent => ({ kind: 'text', text: messageTextOf({ contentType: 'text/markdown', payload }), isCut: false });

const QUESTIONS: readonly { key: string; title: string; context: string; options: readonly string[]; answeredAt: string; answer?: { option: number; note: string } }[] = [
  { key: 'Q1', title: 'one page or one page per runner', context: 'The hub can show every runner on one page, or give each runner its own page with a switcher.', options: ['One page for every runner', 'A page per runner, with a switcher', 'Both'], answeredAt: '00:34:05' },
  { key: 'Q2', title: 'which runner ran a run', context: 'With several runners, a run needs to say where it ran.', options: ['The runner name on every run', 'Only in the run’s details'], answeredAt: '00:34:40' },
  { key: 'Q3', title: 'which runner takes new work', context: 'New work can go to whichever runner has room, or follow a fixed rule.', options: ['The runner with free capacity', 'Round robin', 'A fixed runner per repository'], answeredAt: '00:35:10' },
  { key: 'Q4', title: 'pause one runner or all', context: 'Pausing today stops the one runner there is.', options: ['Per runner, plus Pause all', 'Only all at once'], answeredAt: '00:35:50' },
  { key: 'Q5', title: 'how runners show on Runs', context: 'The Runs page lists runs from every runner.', options: ['A Runner column', 'A runner filter', 'Neither'], answeredAt: '00:37:05', answer: { option: 4, note: 'A column and a filter' } },
  { key: 'Q6', title: 'capacity per runner', context: 'Each runner holds a number of sessions at once.', options: ['A plain count per runner', 'A bar per runner'], answeredAt: '00:37:20' },
  { key: 'Q7', title: 'configuration with several runners', context: 'Each runner reads its own configuration today.', options: ['One config file per runner', 'One shared file'], answeredAt: '00:37:40' },
  { key: 'Q8', title: 'updating several runners', context: 'An update can roll out runner by runner or everywhere at once.', options: ['One at a time, each with its own result', 'All at once'], answeredAt: '00:38:05' },
  { key: 'Q9', title: 'which repositories the page reads', context: 'The page shows the repositories a runner works on.', options: ['Only the repositories in each runner’s config', 'Every repository of the fleet'], answeredAt: '00:38:20' },
];

const questionUuid = (index: number) => `0b9f6f0e-3a54-4c9e-9a53-2f5f0f0d7a${String(index + 10)}`;

function questionOf(index: number, fields: { title: string; context: string; options: readonly string[]; why: string }): CardQuestion {
  return {
    id: questionUuid(index),
    title: fields.title,
    context: fields.context,
    options: [...fields.options.map((label, at) => ({ key: at + 1, label, detail: '' })), { key: fields.options.length + 1, label: 'None of these', detail: 'Answer with a note' }],
    pick: { option: 1, why: fields.why },
    isApproval: false,
    replaces: null,
  };
}

/** A second after a clock time: when a ship handles what it was just sent. */
function soonAfter(clock: string): string {
  return new Date(new Date(at(clock)).getTime() + 2000).toISOString().slice(11, 19);
}

interface Example {
  drafts: Draft[];
  cards: ShipMessageCard[];
}

function workingExample(): Example {
  const drafts: Draft[] = [];
  const cards: ShipMessageCard[] = [];
  QUESTIONS.forEach((asked, index) => {
    const question = card(
      { number: 100 + index, clock: `00:28:${String(10 + index * 4)}`, from: DESIGN_DASHBOARD, to: ALEX },
      { kind: 'question', question: questionOf(index, { title: `Dashboard ${asked.key}: ${asked.title}`, context: asked.context, options: asked.options, why: 'Matches how the single-runner page works today.' }) },
    );
    const answer = card(
      { number: 200 + index, clock: asked.answeredAt, from: ALEX, to: DESIGN_DASHBOARD, inReplyTo: question.id, model: null },
      { kind: 'answer', answer: { questionId: questionUuid(index), option: asked.answer?.option ?? 1, note: asked.answer?.note ?? null } },
    );
    cards.push(question, answer);
    drafts.push(accepted(question, QUESTION_CONTENT_TYPE), accepted(answer, ANSWER_CONTENT_TYPE), handled(soonAfter(asked.answeredAt), answer));
    if (asked.key === 'Q5') {
      const reply = card(
        { number: 300, clock: '00:38:40', from: DESIGN_DASHBOARD, to: ALEX, inReplyTo: question.id },
        text('Dashboard Q5: taken as both, and the app switcher is in the design.\n\n**Runners on the page:** an **All runners** overview with one row per runner, and a runner filter on Runs.'),
      );
      cards.push(reply);
      drafts.push(accepted(reply));
    }
  });
  const purpose = card(
    { number: 400, clock: '00:29:00', from: DESIGN_DASHBOARD, to: LEAD },
    text('design-dashboard: #42 purpose approved; nine question cards sent\n\n- Alex approved the purpose and the lessons to check against\n- Nine question cards are with alex-person, one decision each'),
  );
  const answered = card(
    { number: 401, clock: '00:39:00', from: DESIGN_DASHBOARD, to: LEAD },
    text('design-dashboard: Alex answered all nine #42 questions; drawing mockups now\n\n- Q1 to Q4 and Q6 to Q9: option 1\n- Q5: none of these, taken as both (a column and a filter)\n- Mockups next, in acme-app docs/mockups'),
  );
  const check = card({ number: 402, clock: '00:56:00', from: LEAD, to: DESIGN_DASHBOARD, model: null }, text('How far are the #42 mockups? Send the PR link once they are up.'));
  cards.push(purpose, answered, check);
  drafts.push(accepted(purpose), accepted(answered), accepted(check));
  drafts.push(turn('00:29:20', 'idle'), turn('00:34:12', 'busy'));
  const early = [['00:35:30', 'Read'], ['00:35:41', 'Read'], ['00:36:02', 'Bash'], ['00:36:30', 'Read'], ['00:36:55', 'Bash'], ['00:37:30', 'Read'], ['00:37:52', 'Bash'], ['00:38:10', 'Bash'], ['00:38:30', 'Write'], ['00:38:50', 'Bash']] as const;
  const late = [['00:48:31', 'Bash'], ['00:48:58', 'Read'], ['00:49:10', 'Read'], ['00:49:40', 'Read'], ['00:50:02', 'Read'], ['00:50:30', 'Bash'], ['00:50:51', 'Bash'], ['00:51:12', 'Bash'], ['00:51:40', 'Bash'], ['00:52:05', 'Bash'], ['00:52:28', 'Bash'], ['00:52:50', 'Write'], ['00:53:10', 'Bash'], ['00:53:22', 'Bash'], ['00:53:40', 'Bash'], ['00:53:55', 'Bash']] as const;
  for (const [clock, tool] of [...early, ...late]) {
    drafts.push(toolCall(clock, tool));
  }
  drafts.push(turn('00:54:01', 'idle'), handled('00:56:05', check), turn('00:56:08', 'busy'));
  for (const [clock, tool] of [['00:56:30', 'Bash'], ['00:56:44', 'Read'], ['00:56:52', 'Bash']] as const) {
    drafts.push(toolCall(clock, tool));
  }
  return { drafts, cards };
}

function problemExample(): Example {
  const { drafts, cards } = workingExample();
  for (const [clock, tool] of [['00:57:20', 'Bash'], ['00:58:02', 'Write'], ['01:01:40', 'Bash'], ['01:03:10', 'Bash']] as const) {
    drafts.push(toolCall(clock, tool));
  }
  const drafted = card(
    { number: 403, clock: '01:04:00', from: DESIGN_DASHBOARD, to: LEAD },
    text('design-dashboard: #42 mockups drafted; one question left for Alex\n\n- Before and after mockups are in acme-app docs/mockups\n- The overview layout waits on one answer'),
  );
  const tenth = card(
    { number: 109, clock: '01:05:00', from: DESIGN_DASHBOARD, to: ALEX },
    {
      kind: 'question',
      question: questionOf(9, {
        title: 'Dashboard Q10: the overview as a table or as cards',
        context: 'The All runners overview can list runners as table rows or as cards.',
        options: ['A table, one row per runner', 'Cards'],
        why: 'A table scales to every runner of the fleet.',
      }),
    },
  );
  const link = card(
    { number: 404, clock: '01:22:00', from: LEAD, to: DESIGN_DASHBOARD, model: null, delivery: { state: 'pending', since: at('01:22:00') } },
    text('PR link for the #42 mockups? Alex wants to look at them in the morning.'),
  );
  cards.push(drafted, tenth, link);
  drafts.push(accepted(drafted), accepted(tenth, QUESTION_CONTENT_TYPE), accepted(link));
  drafts.push(turn('01:05:20', 'idle'), turn('01:18:40', 'busy'), toolCall('01:19:02', 'Bash'));
  drafts.push({ ...event('ToolCallObserved', '01:19:30'), details: { tool: 'Write', outcome: 'refused', reason: 'Path outside the allowed directory' } });
  drafts.push(crewStatus('01:21:10', 'crashed'), crewStatus('01:21:40', 'restarting'), crewStatus('01:23:05', 'crashed'));
  return { drafts, cards };
}

/**
 * design-dashboard at 02:20, in one thread with two ships: lead-1 asked how
 * the overview shows on a phone; design-dashboard told lead-1 it would ask,
 * asked alex-person in the same thread, got the answer and replied on it.
 * Before that it took a message lead-1 sent to any designer, stored sealed.
 */
function threadExample(): Example {
  const taken: ShipMessageCard = {
    ...card({ number: 500, clock: '02:00:00', from: LEAD, to: DESIGN_DASHBOARD, model: null }, text('Any designer: the #42 overview needs a second look before morning.\n\n- The pull request is up\n- Alex reads it at nine')),
    recipient: { kind: 'type', type: 'designer' },
    sealing: 'sealed',
  };
  const asked = card({ number: 501, clock: '02:05:00', from: LEAD, to: DESIGN_DASHBOARD, model: null }, text('How does the #42 overview show on a phone? Alex has not said.'));
  const asking = card({ number: 502, clock: '02:06:00', from: DESIGN_DASHBOARD, to: LEAD, inReplyTo: asked.id }, text('Asking Alex now; you have the answer within the hour.'));
  const question = card(
    { number: 503, clock: '02:07:00', from: DESIGN_DASHBOARD, to: ALEX, inReplyTo: asked.id },
    {
      kind: 'question',
      question: questionOf(10, {
        title: 'Dashboard Q11: the overview on a phone',
        context: 'The overview is a table on a desktop. A phone has no room for its columns.',
        options: ['The same table, scrolling sideways', 'Cards, one per runner'],
        why: 'One layout to build and to test.',
      }),
    },
  );
  const answer = card(
    { number: 504, clock: '02:12:00', from: ALEX, to: DESIGN_DASHBOARD, inReplyTo: question.id, model: null },
    { kind: 'answer', answer: { questionId: questionUuid(10), option: 2, note: 'Nothing scrolls sideways on a phone.' } },
  );
  const taking = card({ number: 505, clock: '02:13:00', from: DESIGN_DASHBOARD, to: ALEX, inReplyTo: answer.id }, text('Cards on a phone, the table from a tablet up: drawing both.'));
  const drafts: Draft[] = [
    handed('02:00:30', taken),
    turn('02:00:32', 'busy'),
    toolCall('02:01:10', 'Read'),
    turn('02:03:00', 'idle'),
    accepted(asked),
    handled(soonAfter('02:05:00'), asked),
    turn('02:05:10', 'busy'),
    accepted(asking),
    accepted(question, QUESTION_CONTENT_TYPE),
    turn('02:07:20', 'idle'),
    accepted(answer, ANSWER_CONTENT_TYPE),
    handled(soonAfter('02:12:00'), answer),
    turn('02:12:10', 'busy'),
    accepted(taking),
    toolCall('02:14:00', 'Write'),
    toolCall('02:15:30', 'Bash'),
  ];
  return { drafts, cards: [taken, asked, asking, question, answer, taking] };
}

/** The events numbered as the fleet numbers them, oldest first, then listed newest first as `fleet.shipTimeline` answers them. */
function timelineOf(drafts: readonly Draft[]): TimelineEntry[] {
  return drafts
    .toSorted((one, other) => one.occurredAt.localeCompare(other.occurredAt))
    .map((draft, index) => ({ ...draft, seq: index + 1, id: idSchema('event').parse(`evt_01m8wexamp1e000000000${String(index + 1).padStart(5, '0')}`) }))
    .toReversed();
}

const cardsOf = (cards: readonly ShipMessageCard[]) => new Map(cards.map((each) => [each.id, each]));

const WORKING = workingExample();
const PROBLEM = problemExample();

/** design-dashboard at 00:57, working: its events newest first, and the cards of its messages. */
export const WORKING_TIMELINE: TimelineEntry[] = timelineOf(WORKING.drafts);
export const WORKING_CARDS: ReadonlyMap<MessageId, ShipMessageCard> = cardsOf(WORKING.cards);

/** design-dashboard at 01:36: its crew request crashed again after restarting, a message pending and a question waiting. */
export const PROBLEM_TIMELINE: TimelineEntry[] = timelineOf(PROBLEM.drafts);
export const PROBLEM_CARDS: ReadonlyMap<MessageId, ShipMessageCard> = cardsOf(PROBLEM.cards);

const THREAD = threadExample();

/** design-dashboard at 02:20: a thread with lead-1 and alex-person, and a message to its type it took. */
export const THREAD_NOW = new Date('2026-12-03T02:20:00Z');
export const THREAD_TIMELINE: TimelineEntry[] = timelineOf(THREAD.drafts);
export const THREAD_CARDS: ReadonlyMap<MessageId, ShipMessageCard> = cardsOf(THREAD.cards);
/** The message to any designer it took, lead-1's message that starts the thread, the question it asked alex-person in it, and the answer. */
export const TAKEN_MESSAGE = messageId(500);
export const PHONE_MESSAGE = messageId(501);
export const PHONE_QUESTION = messageId(503);
export const PHONE_ANSWER = messageId(504);

/** The messages the examples jump to and open. */
export const QUESTION_5 = messageId(104);
export const QUESTION_10 = messageId(109);
export const PR_LINK_MESSAGE = messageId(404);
export const CHECK_MESSAGE = messageId(402);

/** What the fleet answers for design-dashboard's open questions at 01:36 and after: its tenth question waits for alex-person since 01:05. */
export const PROBLEM_OPEN_QUESTIONS: readonly ShipOpenQuestion[] = [{ messageId: QUESTION_10, questionId: questionUuid(9), asked: ALEX, askedAt: at('01:05:00') }];

const MOCKUPS_ISSUE = { kind: 'url' as const, url: 'https://github.com/acme/acme-app/issues/42' };

/** design-dashboard, working: its report says what it is doing, in full. */
export const WORKING_SHIP: ShipDetail = {
  ...CREWED_SHIP,
  id: DESIGN_DASHBOARD.id,
  name: DESIGN_DASHBOARD.name,
  type: 'designer',
  location: { kind: 'DEVICE', description: null },
  lastSeenAt: new Date(WORKING_NOW.getTime() - 12_000).toISOString(),
  scopes: ['messages:send', 'messages:receive', 'fleet:read'],
  harness: 'claude-code',
  model: { id: MODEL, statedAt: at('00:28:00') },
  owner: LEAD,
  ownerShipId: LEAD.id,
  commissionedByShipId: LEAD.id,
  commissionedAt: '2026-12-02T23:50:00Z',
  crewedSince: '2026-12-02T23:58:00Z',
  startingPrompt: null,
  inFlightDeliveries: 0,
  openDeliveries: 0,
  statement: {
    by: 'crew',
    version: 3,
    summary: 'Designs screens for the acme dashboard: purpose first, then questions, then mockups you can click through. It works from an issue and answers with a pull request of before and after mockups.',
    capabilities: [
      { name: 'design_screen', title: 'Design a screen', description: 'From an issue to approved mockups' },
      { name: 'review_mockup', title: 'Review a mockup' },
    ],
  },
  report: {
    state: 'working',
    note: '#42 dashboard: all questions answered; writing the before and after mockups for the dashboard and its overview, in acme-app docs/mockups',
    task: MOCKUPS_ISSUE,
    step: { at: 3, of: 4 },
    reportedAt: at('00:56:40'),
    reportChangedAt: at('00:39:00'),
    detailsVersion: 0,
    details: null,
    detailsBytes: null,
  },
  crewRequest: {
    settings: {},
    settingsVersion: 2,
    requestedAt: '2026-12-02T23:52:00Z',
    requestedBy: LEAD,
    assignedTo: TRIERARCH_1,
    status: 'running',
    reason: null,
    crewedBy: TRIERARCH_1,
    attempt: 0,
    startedAt: '2026-12-02T23:58:00Z',
    guard: null,
    approvals: null,
    givenBack: [],
  },
};

/** The same ship at 01:36: its crew request crashed again, and it was last seen 9 minutes ago. */
export const CRASHED_SHIP: ShipDetail = {
  ...WORKING_SHIP,
  lastSeenAt: new Date(PROBLEM_NOW.getTime() - 9 * 60_000).toISOString(),
  inFlightDeliveries: 0,
  openDeliveries: 1,
  report: {
    state: 'working',
    note: '#42 dashboard: mockups drafted; waiting on Alex for the overview layout (Q10)',
    task: MOCKUPS_ISSUE,
    step: { at: 3, of: 4 },
    reportedAt: at('01:05:10'),
    reportChangedAt: at('01:05:00'),
    detailsVersion: 0,
    details: null,
    detailsBytes: null,
  },
  crewRequest: WORKING_SHIP.crewRequest === null ? null : { ...WORKING_SHIP.crewRequest, status: 'crashed', attempt: 2, startedAt: null },
};

const SERVED_BY_TRIERARCH = { kind: 'trierarch' as const, trierarch: TRIERARCH_1 };

/** Its side of the way while it works: its trierarch serves it, its turn runs, nothing waits. */
export const WORKING_WAY: ShipWay = { lease: { by: SERVED_BY_TRIERARCH, turn: { turn: 'busy', at: at('00:56:08') } }, waiting: 0, oldest: null };

/** Its side of the way after the crash: lead-1's message has waited since 01:22. */
export const PROBLEM_WAY: ShipWay = {
  lease: { by: SERVED_BY_TRIERARCH, turn: { turn: 'idle', at: at('01:23:05') } },
  waiting: 1,
  oldest: {
    messageId: PR_LINK_MESSAGE,
    sentAt: at('01:22:00'),
    contentType: 'text/markdown',
    delivery: {
      id: idSchema('delivery').parse('dlv_01m8wexamp1e00000000000404'),
      state: 'pending',
      attempts: 0,
      way: { holder: { kind: 'fleet' }, since: at('01:22:00'), isPulled: false, overdue: null, lease: { by: SERVED_BY_TRIERARCH, isEnded: false, turn: { turn: 'idle', at: at('01:23:05') } }, crew: { status: 'crashed', attempt: 2, startedAt: null } },
    },
  },
};

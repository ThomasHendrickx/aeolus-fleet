import { ANSWER_CONTENT_TYPE, idSchema, QUESTION_CONTENT_TYPE, type MessageId, type Party, type TimelineEntry } from '@aeolus-fleet/common';
import { describe, expect, it } from 'vitest';

import type { MessageText } from '../../../lib/message-document';
import type { MessageCardContent, ShipMessageCard } from '../../../lib/ship-message-card';
import { foldSummaryOf, streamMessageIds, timelineStream, type StreamItem } from './timeline-stream';

/** The approved mockup's example: design-dashboard, its lead lead-1 and its owner alex-person, on 3 Dec from 00:28. */
const shipId = (suffix: string) => idSchema('ship').parse(`shp_01m8wexamp1e0000000000${suffix}`);
const SHIP: Party = { id: shipId('wkdy'), name: 'design-dashboard' };
const LEAD: Party = { id: shipId('e67g'), name: 'lead-1' };
const ALEX: Party = { id: shipId('q4pq'), name: 'alex-person' };
const TRIERARCH: Party = { id: shipId('tr01'), name: 'trierarch-1' };

const at = (clock: string) => `2026-12-03T${clock}Z`;
let seq = 0;

function anEvent({ type, clock }: { type: TimelineEntry['type']; clock: string }, over: Partial<TimelineEntry> = {}): TimelineEntry {
  seq += 1;
  return { seq, id: idSchema('event').parse(`evt_01m8wexamp1e000000000${String(seq).padStart(5, '0')}`), type, occurredAt: at(clock), actor: SHIP, signedInAccountId: null, ship: SHIP, message: null, details: {}, ...over };
}

const messageId = (suffix: string): MessageId => idSchema('message').parse(`msg_01m8wexamp1e0000000000${suffix}`);

function aMessageEvent({ id, clock, from, to }: { id: MessageId; clock: string; from: Party; to: Party }, contentType = 'text/markdown'): TimelineEntry {
  return anEvent({ type: 'MessageAccepted', clock }, { actor: from, ship: to, message: { id, sender: from, recipient: { kind: 'ship', ship: to }, contentType, isPing: false, model: 'claude-opus-5-5' } });
}

const toolCall = (clock: string, tool: string) => anEvent({ type: 'ToolCallObserved', clock }, { details: { tool, outcome: 'allowed' } });
const turn = (clock: string, state: 'busy' | 'idle') => anEvent({ type: 'TurnReported', clock }, { details: { turn: state } });
const handled = (clock: string, { from, id }: { from: Party; id: MessageId }) =>
  anEvent({ type: 'DeliveryHandled', clock }, { message: { id, sender: from, recipient: { kind: 'ship', ship: SHIP }, contentType: 'text/markdown', isPing: false, model: null } });

/** A ship takes a message sent to any ship of the type designer: the hand names the ship that took it. */
const handedToItsType = ({ id, clock, from }: { id: MessageId; clock: string; from: Party }, by: Party = SHIP) =>
  anEvent({ type: 'DeliveryHanded', clock }, { actor: by, ship: by, message: { id, sender: from, recipient: { kind: 'type', type: 'designer' }, contentType: 'text/markdown', isPing: false, model: 'claude-opus-5-5' } });

const text = (headline: string): MessageText => ({ headline, summary: '', body: [], lineCount: 0, links: [] });

function aCard({ id, clock, from, to, inReplyTo = null }: { id: MessageId; clock: string; from: Party; to: Party; inReplyTo?: MessageId | null }, content: MessageCardContent): ShipMessageCard {
  return { id, sender: from, recipient: { kind: 'ship', ship: to }, inReplyTo, sentAt: at(clock), model: 'claude-opus-5-5', delivery: { state: 'acknowledged', since: at(clock) }, sealing: 'plain', content };
}

const Q5 = messageId('00q5');
const A5 = messageId('00a5');
const R5 = messageId('00r5');
const CHECK = messageId('0chk');
const ANSWERED = messageId('0ans');
const Q5_UUID = '0b9f6f0e-3a54-4c9e-9a53-2f5f0f0d7a11';

const QUESTION_CONTENT: MessageCardContent = {
  kind: 'question',
  question: {
    id: Q5_UUID,
    title: 'Dashboard Q5: how runners show on Runs',
    context: 'The Runs page lists runs from every runner.',
    options: [
      { key: 1, label: 'A Runner column', detail: '' },
      { key: 2, label: 'A runner filter', detail: '' },
      { key: 3, label: 'Neither', detail: '' },
      { key: 4, label: 'None of these', detail: 'Answer with a note' },
    ],
    pick: { option: 1, why: 'Matches how the single-runner page works today.' },
    isApproval: false,
    replaces: null,
  },
};

/** Newest first, as the fleet answers a page of the timeline. */
function exampleEntries(): TimelineEntry[] {
  seq = 0;
  const oldestFirst = [
    aMessageEvent({ id: Q5, clock: '00:28:26', from: SHIP, to: ALEX }, QUESTION_CONTENT_TYPE),
    turn('00:29:20', 'idle'),
    turn('00:34:12', 'busy'),
    toolCall('00:35:30', 'Read'),
    toolCall('00:36:02', 'Bash'),
    aMessageEvent({ id: A5, clock: '00:37:05', from: ALEX, to: SHIP }, ANSWER_CONTENT_TYPE),
    handled('00:37:07', { from: ALEX, id: A5 }),
    toolCall('00:38:10', 'Bash'),
    aMessageEvent({ id: R5, clock: '00:38:40', from: SHIP, to: ALEX }),
    aMessageEvent({ id: ANSWERED, clock: '00:39:00', from: SHIP, to: LEAD }),
    toolCall('00:48:31', 'Bash'),
    toolCall('00:48:58', 'Read'),
    toolCall('00:50:30', 'Bash'),
    toolCall('00:52:50', 'Write'),
    turn('00:54:01', 'idle'),
    aMessageEvent({ id: CHECK, clock: '00:56:00', from: LEAD, to: SHIP }),
    handled('00:56:05', { from: LEAD, id: CHECK }),
    turn('00:56:08', 'busy'),
    toolCall('00:56:30', 'Bash'),
    toolCall('00:56:44', 'Read'),
    toolCall('00:56:52', 'Bash'),
  ];
  return oldestFirst.toReversed();
}

function exampleCards(): Map<MessageId, ShipMessageCard> {
  return new Map([
    [Q5, aCard({ id: Q5, clock: '00:28:26', from: SHIP, to: ALEX }, QUESTION_CONTENT)],
    [A5, aCard({ id: A5, clock: '00:37:05', from: ALEX, to: SHIP, inReplyTo: Q5 }, { kind: 'answer', answer: { questionId: Q5_UUID, option: 4, note: 'A column and a filter' } })],
    [R5, aCard({ id: R5, clock: '00:38:40', from: SHIP, to: ALEX, inReplyTo: Q5 }, { kind: 'text', text: text('Dashboard Q5: taken as both'), isCut: false })],
    [ANSWERED, aCard({ id: ANSWERED, clock: '00:39:00', from: SHIP, to: LEAD }, { kind: 'text', text: text('design-dashboard: Alex answered all nine #42 questions'), isCut: false })],
    [CHECK, aCard({ id: CHECK, clock: '00:56:00', from: LEAD, to: SHIP }, { kind: 'text', text: text('How far are the #42 mockups?'), isCut: false })],
  ]);
}

/**
 * lead-1's message to design-dashboard, which design-dashboard answered and
 * also took up with alex-person, who replied: one thread with two ships.
 */
function aThreadWithTwoShips() {
  const ids = { top: messageId('thr1'), toLead: messageId('thr2'), toAlex: messageId('thr3'), fromAlex: messageId('thr4') };
  const entries = [
    aMessageEvent({ id: ids.top, clock: '00:10:00', from: LEAD, to: SHIP }),
    turn('00:11:00', 'busy'),
    aMessageEvent({ id: ids.toLead, clock: '00:12:00', from: SHIP, to: LEAD }),
    aMessageEvent({ id: ids.toAlex, clock: '00:13:00', from: SHIP, to: ALEX }),
    aMessageEvent({ id: ids.fromAlex, clock: '00:14:00', from: ALEX, to: SHIP }),
  ].toReversed();
  const said = (headline: string): MessageCardContent => ({ kind: 'text', text: text(headline), isCut: false });
  const cards = new Map([
    [ids.top, aCard({ id: ids.top, clock: '00:10:00', from: LEAD, to: SHIP }, said('Is the overview a table?'))],
    [ids.toLead, aCard({ id: ids.toLead, clock: '00:12:00', from: SHIP, to: LEAD, inReplyTo: ids.top }, said('Asking Alex'))],
    [ids.toAlex, aCard({ id: ids.toAlex, clock: '00:13:00', from: SHIP, to: ALEX, inReplyTo: ids.top }, said('Table or cards for the overview?'))],
    [ids.fromAlex, aCard({ id: ids.fromAlex, clock: '00:14:00', from: ALEX, to: SHIP, inReplyTo: ids.toAlex }, said('A table'))],
  ]);
  return { entries, cards, ids };
}

/** Each item in a word or two, to read a stream at a glance. */
function shape(items: readonly StreamItem[]): string[] {
  return items.map((item) => {
    if (item.kind === 'message') {
      return `message ${item.message.messageId.slice(-4)}`;
    }
    if (item.kind === 'event') {
      return `event ${item.event.reply === null ? item.event.entry.type : item.event.reply.kind}`;
    }
    return `${item.isLive ? 'live' : 'fold'} of ${String(item.events.length)}`;
  });
}

describe('a ship’s Timeline as one stream', () => {
  it('shows messages as cards, newest first, with the ship’s events between them', () => {
    // Given the example's events and its cards
    const stream = timelineStream(exampleEntries(), { shipId: SHIP.id, cards: exampleCards(), isWorking: false });

    // Then the messages are cards in the order they were sent, newest first, and the events between them fold
    expect(shape(stream.items)).toEqual(['fold of 5', 'message 0chk', 'fold of 5', 'message 0ans', 'fold of 8', 'message 00q5']);
  });

  it('puts every reply inside the message it answers, with a small row at the reply’s time', () => {
    const stream = timelineStream(exampleEntries(), { shipId: SHIP.id, cards: exampleCards(), isWorking: false });

    // The reply sits inside the question, its answer apart from it
    const question = stream.messages.get(Q5);
    expect(question?.replies.map(({ messageId }) => messageId)).toEqual([R5]);
    // Neither shows as a card of its own
    expect(shape(stream.items)).not.toContain('message 00r5');
    expect(shape(stream.items)).not.toContain('message 00a5');
    // Each has a row at its own time, which names the message it sits in
    const rows = stream.items.flatMap((item) => (item.kind === 'fold' ? item.events : item.kind === 'event' ? [item.event] : [])).filter(({ reply }) => reply !== null);
    expect(rows.map(({ at: when, reply }) => [when, reply?.by.name, reply?.words, reply?.parentId])).toEqual([
      [at('00:38:40'), 'design-dashboard', 'replied on “Dashboard Q5: how runners show on Runs”', Q5],
      [at('00:37:05'), 'alex-person', 'answered “Dashboard Q5: how runners show on Runs” with 4', Q5],
    ]);
    expect(stream.cardOf.get(R5)).toBe(Q5);
  });

  it('gives a question its answer: the chosen option’s text, the note, who answered and when', () => {
    const stream = timelineStream(exampleEntries(), { shipId: SHIP.id, cards: exampleCards(), isWorking: false });

    expect(stream.messages.get(Q5)?.answer).toEqual({ messageId: A5, by: ALEX, at: at('00:37:05'), option: 4, optionLabel: 'None of these', note: 'A column and a filter', isSealed: false, replies: [] });
  });

  it('keeps a reply to a question’s answer inside the answer, apart from the replies to the question', () => {
    // Given design-dashboard replied to alex-person's answer itself
    const onAnswer = messageId('0rpa');
    const cards = exampleCards();
    cards.set(onAnswer, aCard({ id: onAnswer, clock: '00:38:50', from: SHIP, to: ALEX, inReplyTo: A5 }, { kind: 'text', text: text('Both it is, thanks'), isCut: false }));
    const entries = [...exampleEntries(), aMessageEvent({ id: onAnswer, clock: '00:38:50', from: SHIP, to: ALEX })].toSorted((one, other) => other.occurredAt.localeCompare(one.occurredAt));

    const stream = timelineStream(entries, { shipId: SHIP.id, cards, isWorking: false });

    // Then the answer holds its reply, the question its own, and both sit in the question's card
    const question = stream.messages.get(Q5);
    expect(question?.answer?.replies.map(({ messageId: id }) => id)).toEqual([onAnswer]);
    expect(question?.replies.map(({ messageId: id }) => id)).toEqual([R5]);
    expect(stream.cardOf.get(onAnswer)).toBe(Q5);
    expect(shape(stream.items)).not.toContain('message 0rpa');
    const rows = stream.items.flatMap((item) => (item.kind === 'fold' ? item.events : [])).filter(({ reply }) => reply?.parentId === A5);
    expect(rows.map(({ reply }) => reply?.words)).toEqual(['replied on an answer']);
  });

  it('marks the answer of a question sealed when its payload is stored sealed', () => {
    const cards = exampleCards();
    const answer = cards.get(A5);
    cards.set(A5, { ...aCard({ id: A5, clock: '00:37:05', from: ALEX, to: SHIP, inReplyTo: Q5 }, answer?.content ?? { kind: 'unreadable' }), sealing: 'sealed' });

    const stream = timelineStream(exampleEntries(), { shipId: SHIP.id, cards, isWorking: false });

    expect(stream.messages.get(Q5)?.answer?.isSealed).toBe(true);
  });

  it('says a question without an answer waits for one, and counts it open', () => {
    // Given the question before alex-person answered it
    const cards = exampleCards();
    cards.delete(A5);
    const entries = exampleEntries().filter(({ message }) => message?.id !== A5);

    const stream = timelineStream(entries, { shipId: SHIP.id, cards, isWorking: false });

    expect(stream.messages.get(Q5)?.answer).toBeNull();
    expect(stream.openQuestions).toEqual([{ messageId: Q5, to: ALEX, askedAt: at('00:28:26'), isApproval: false }]);
  });

  it('counts an answered question as no longer open', () => {
    expect(timelineStream(exampleEntries(), { shipId: SHIP.id, cards: exampleCards(), isWorking: false }).openQuestions).toEqual([]);
  });

  it('counts a question its asker withdrew as no longer open, and marks it withdrawn', () => {
    const cards = exampleCards();
    cards.delete(A5);
    const withdrawal = messageId('0wdr');
    cards.set(withdrawal, aCard({ id: withdrawal, clock: '00:36:00', from: SHIP, to: ALEX }, { kind: 'withdrawal', questionId: Q5_UUID }));
    const entries = [aMessageEvent({ id: withdrawal, clock: '00:36:00', from: SHIP, to: ALEX }), ...exampleEntries().filter(({ message }) => message?.id !== A5)];

    const stream = timelineStream(entries, { shipId: SHIP.id, cards, isWorking: false });

    expect(stream.messages.get(Q5)?.stale).toEqual({ kind: 'withdrawn', at: at('00:36:00') });
    expect(stream.openQuestions).toEqual([]);
  });

  it('folds two or more events between messages into one line and shows a single event as its own row', () => {
    // Given one event between two messages, then three between the next two
    seq = 0;
    const first = messageId('0001');
    const second = messageId('0002');
    const third = messageId('0003');
    const entries = [
      aMessageEvent({ id: first, clock: '00:10:00', from: LEAD, to: SHIP }),
      turn('00:11:00', 'busy'),
      aMessageEvent({ id: second, clock: '00:12:00', from: SHIP, to: LEAD }),
      toolCall('00:13:00', 'Bash'),
      toolCall('00:14:00', 'Read'),
      turn('00:15:00', 'idle'),
      aMessageEvent({ id: third, clock: '00:16:00', from: SHIP, to: LEAD }),
    ].toReversed();

    const stream = timelineStream(entries, { shipId: SHIP.id, cards: new Map(), isWorking: false });

    expect(shape(stream.items)).toEqual(['message 0003', 'fold of 3', 'message 0002', 'event TurnReported', 'message 0001']);
  });

  it('never folds a refused tool call, a crash or an alert', () => {
    seq = 0;
    const entries = [
      toolCall('01:19:02', 'Bash'),
      anEvent({ type: 'ToolCallObserved', clock: '01:19:30' }, { details: { tool: 'Write', outcome: 'refused', reason: 'Path outside the allowed directory' } }),
      anEvent({ type: 'CrewStatusChanged', clock: '01:21:10' }, { actor: TRIERARCH, details: { status: 'crashed' } }),
      anEvent({ type: 'CrewStatusChanged', clock: '01:21:40' }, { actor: TRIERARCH, details: { status: 'restarting' } }),
      anEvent({ type: 'AlertRaised', clock: '01:22:00' }, { actor: null, details: { signal: 'delivery-overdue' } }),
      toolCall('01:23:00', 'Bash'),
      toolCall('01:23:05', 'Bash'),
    ].toReversed();

    const stream = timelineStream(entries, { shipId: SHIP.id, cards: new Map(), isWorking: false });

    expect(shape(stream.items)).toEqual(['fold of 2', 'event AlertRaised', 'event CrewStatusChanged', 'event CrewStatusChanged', 'event ToolCallObserved', 'event ToolCallObserved']);
    expect(stream.items.flatMap((item) => (item.kind === 'event' ? [item.event.isAttention] : []))).toEqual([true, false, true, true, false]);
  });

  it('shows a working ship’s current turn as its live line', () => {
    const stream = timelineStream(exampleEntries(), { shipId: SHIP.id, cards: exampleCards(), isWorking: true });

    const [live] = stream.items;
    expect(live).toMatchObject({ kind: 'fold', isLive: true, from: at('00:56:05'), to: at('00:56:52') });
    expect(live?.kind === 'fold' ? live.summary : null).toEqual({ lead: null, parts: [], tools: { text: '3 tool calls allowed', breakdown: 'Bash 2 · Read 1' } });
    // Only the newest run is live
    expect(stream.items.filter((item) => item.kind === 'fold' && item.isLive)).toHaveLength(1);
  });

  it('shows the live line of a working ship before its turn shows any event', () => {
    seq = 0;
    const only = messageId('0001');

    const stream = timelineStream([aMessageEvent({ id: only, clock: '00:10:00', from: SHIP, to: LEAD })], { shipId: SHIP.id, cards: new Map(), isWorking: true });

    expect(shape(stream.items)).toEqual(['live of 0', 'message 0001']);
  });

  it('counts the rows of each kind, for the Show filter: of messages its three cards, an answer and a reply inside one counted with it', () => {
    const stream = timelineStream(exampleEntries(), { shipId: SHIP.id, cards: exampleCards(), isWorking: false });

    expect(stream.counts).toEqual({ messages: 3, turns: 4, tools: 10, deliveries: 2, crew: 0, setup: 0, alerts: 0 });
  });

  it('offers the other ships its rows name, by name, for the With filter', () => {
    const stream = timelineStream(exampleEntries(), { shipId: SHIP.id, cards: exampleCards(), isWorking: false });

    expect(stream.ships.map(({ name }) => name)).toEqual(['alex-person', 'lead-1']);
  });

  it('shows every row of the chosen kinds on its own while the filter is on', () => {
    // When Show keeps turns and tool calls
    const stream = timelineStream(exampleEntries(), { shipId: SHIP.id, cards: exampleCards(), isWorking: true, filter: { categories: new Set(['turns', 'tools']), withShipId: null } });

    // Then nothing folds and only those rows show
    expect(stream.isFiltering).toBe(true);
    expect(stream.items.every((item) => item.kind === 'event')).toBe(true);
    expect(stream.items).toHaveLength(14);
  });

  it('keeps only the rows with the chosen ship', () => {
    const stream = timelineStream(exampleEntries(), { shipId: SHIP.id, cards: exampleCards(), isWorking: false, filter: { categories: new Set(), withShipId: LEAD.id } });

    expect(shape(stream.items)).toEqual(['event DeliveryHandled', 'message 0chk', 'message 0ans']);
  });

  it('keeps, with a ship chosen, only the replies with that ship inside a card, and their rows', () => {
    // Given lead-1's message, which design-dashboard answered and also took up with alex-person, who replied
    seq = 0;
    const { entries, cards, ids } = aThreadWithTwoShips();

    // When With keeps lead-1
    const stream = timelineStream(entries, { shipId: SHIP.id, cards, isWorking: false, filter: { categories: new Set(), withShipId: LEAD.id } });

    // Then the card holds the reply to lead-1 alone, and only that reply has a row
    expect(shape(stream.items)).toEqual(['event reply', 'message thr1']);
    const [row, card] = stream.items;
    expect(row?.kind === 'event' ? row.event.reply?.by.name : null).toBe('design-dashboard');
    expect(card?.kind === 'message' ? card.message.replies.map(({ messageId: id }) => id) : null).toEqual([ids.toLead]);
    // And the whole thread stays loaded, for when the filter is cleared
    expect(stream.messages.get(ids.top)?.replies.map(({ messageId: id }) => id)).toEqual([ids.toLead, ids.toAlex]);
  });

  it('shows, with a ship chosen, a reply with that ship to a message with another as a card of its own, never as a bare row', () => {
    seq = 0;
    const { entries, cards, ids } = aThreadWithTwoShips();

    // When With keeps alex-person, whom the message from lead-1 does not name
    const stream = timelineStream(entries, { shipId: SHIP.id, cards, isWorking: false, filter: { categories: new Set(), withShipId: ALEX.id } });

    // Then the reply to alex-person is a card, alex-person's reply inside it with its row, and lead-1's message is left out
    expect(shape(stream.items)).toEqual(['event reply', 'message thr3']);
    const [row, card] = stream.items;
    expect(row?.kind === 'event' ? [row.event.reply?.by.name, row.event.reply?.parentId] : null).toEqual(['alex-person', ids.toAlex]);
    expect(card?.kind === 'message' ? card.message.replies.map(({ messageId: id }) => id) : null).toEqual([ids.fromAlex]);
  });

  it('keeps, with Show and With both on, a matching reply’s card only when messages are shown', () => {
    seq = 0;
    const { entries, cards } = aThreadWithTwoShips();

    const turnsOnly = timelineStream(entries, { shipId: SHIP.id, cards, isWorking: false, filter: { categories: new Set(['turns']), withShipId: ALEX.id } });
    const messagesOnly = timelineStream(entries, { shipId: SHIP.id, cards, isWorking: false, filter: { categories: new Set(['messages']), withShipId: ALEX.id } });

    expect(shape(turnsOnly.items)).toEqual([]);
    expect(shape(messagesOnly.items)).toEqual(['event reply', 'message thr3']);
  });

  it('shows a reply as a card of its own while the message it answers is not loaded', () => {
    // Given only the reply's page of events
    const cards = exampleCards();
    const entries = exampleEntries().filter(({ message }) => message?.id === R5);

    const stream = timelineStream(entries, { shipId: SHIP.id, cards, isWorking: false });

    expect(shape(stream.items)).toEqual(['message 00r5']);
  });
});

describe('a message to its type that the ship took', () => {
  const TAKEN = messageId('0tkn');
  const takenCard = (): Map<MessageId, ShipMessageCard> => new Map([[TAKEN, { ...aCard({ id: TAKEN, clock: '00:09:58', from: LEAD, to: SHIP }, { kind: 'text', text: text('Any designer: review the #42 purpose'), isCut: false }), recipient: { kind: 'type', type: 'designer' } }]]);

  it('shows as a card at the hand, the only event of its timeline that names the message, with the hand’s row over it', () => {
    // Given lead-1 sent any designer a message and design-dashboard took it: no event accepts it for design-dashboard
    seq = 0;
    const entries = [turn('00:09:00', 'idle'), handedToItsType({ id: TAKEN, clock: '00:10:00', from: LEAD }), turn('00:10:02', 'busy')].toReversed();

    const stream = timelineStream(entries, { shipId: SHIP.id, cards: takenCard(), isWorking: false });

    // Then the message is a card with what it says, and the hand still shows as the delivery's event
    expect(shape(stream.items)).toEqual(['fold of 2', 'message 0tkn', 'event TurnReported']);
    const [fold, card] = stream.items;
    expect(fold?.kind === 'fold' ? fold.events.map(({ entry }) => entry.type) : null).toEqual(['TurnReported', 'DeliveryHanded']);
    expect(card?.kind === 'message' ? card.message.card?.content : null).toEqual({ kind: 'text', text: text('Any designer: review the #42 purpose'), isCut: false });
    expect(stream.counts).toMatchObject({ messages: 1, deliveries: 1 });
    expect(streamMessageIds(entries, SHIP.id)).toEqual([TAKEN]);
  });

  it('keeps its card at the first hand when the ship took it once more', () => {
    seq = 0;
    const first = handedToItsType({ id: TAKEN, clock: '00:10:00', from: LEAD });
    const onceMore = { ...handedToItsType({ id: TAKEN, clock: '00:20:00', from: LEAD }), details: { onceMore: true } };
    const entries = [first, turn('00:15:00', 'idle'), onceMore].toReversed();

    const stream = timelineStream(entries, { shipId: SHIP.id, cards: takenCard(), isWorking: false, filter: { categories: new Set(['messages', 'deliveries']), withShipId: null } });

    expect(stream.items.map((item) => (item.kind === 'event' ? item.event.at : item.kind === 'message' ? `card ${item.message.entry.occurredAt}` : null))).toEqual([at('00:20:00'), at('00:10:00'), `card ${at('00:10:00')}`]);
  });

  it('keeps its card and its hand with the ship that sent it', () => {
    seq = 0;
    const entries = [aMessageEvent({ id: CHECK, clock: '00:08:00', from: ALEX, to: SHIP }), handedToItsType({ id: TAKEN, clock: '00:10:00', from: LEAD })].toReversed();

    const stream = timelineStream(entries, { shipId: SHIP.id, cards: takenCard(), isWorking: false, filter: { categories: new Set(), withShipId: LEAD.id } });

    expect(shape(stream.items)).toEqual(['event DeliveryHanded', 'message 0tkn']);
    expect(stream.ships.map(({ name }) => name)).toEqual(['alex-person', 'lead-1']);
  });

  it('shows its reply inside the message it answers when that one is loaded', () => {
    // Given the message design-dashboard took answers one it sent lead-1
    seq = 0;
    const cards = takenCard();
    const taken = cards.get(TAKEN);
    cards.set(ANSWERED, aCard({ id: ANSWERED, clock: '00:05:00', from: SHIP, to: LEAD }, { kind: 'text', text: text('Who reviews the #42 purpose?'), isCut: false }));
    cards.set(TAKEN, { ...aCard({ id: TAKEN, clock: '00:09:58', from: LEAD, to: SHIP, inReplyTo: ANSWERED }, taken?.content ?? { kind: 'unreadable' }), recipient: { kind: 'type', type: 'designer' } });
    const entries = [aMessageEvent({ id: ANSWERED, clock: '00:05:00', from: SHIP, to: LEAD }), handedToItsType({ id: TAKEN, clock: '00:10:00', from: LEAD })].toReversed();

    const stream = timelineStream(entries, { shipId: SHIP.id, cards, isWorking: false });

    expect(stream.messages.get(ANSWERED)?.replies.map(({ messageId: id }) => id)).toEqual([TAKEN]);
    expect(shape(stream.items)).toEqual(['fold of 2', 'message 0ans']);
    const [fold] = stream.items;
    expect(fold?.kind === 'fold' ? fold.events.map(({ key, reply }) => [key.startsWith('reply-'), reply?.words ?? null]) : null).toEqual([
      [false, null],
      [true, 'replied on “Who reviews the #42 purpose?”'],
    ]);
  });

  it('shows no card for a hand to another ship, which stays that ship’s event', () => {
    // Given the timeline of trierarch-1, which caused a hand to design-dashboard
    seq = 0;
    const entries = [{ ...handedToItsType({ id: TAKEN, clock: '00:10:00', from: LEAD }), actor: TRIERARCH }];

    const stream = timelineStream(entries, { shipId: TRIERARCH.id, cards: new Map(), isWorking: false });

    expect(shape(stream.items)).toEqual(['event DeliveryHanded']);
    expect(streamMessageIds(entries, TRIERARCH.id)).toEqual([]);
  });

  it('shows at the event that accepts it once that one is loaded, as any message', () => {
    // Given a message design-dashboard sent to its own type and took itself
    seq = 0;
    const accept = anEvent({ type: 'MessageAccepted', clock: '00:09:58' }, { ship: null, message: { id: TAKEN, sender: SHIP, recipient: { kind: 'type', type: 'designer' }, contentType: 'text/markdown', isPing: false, model: null } });
    const entries = [accept, handedToItsType({ id: TAKEN, clock: '00:10:00', from: SHIP })].toReversed();

    const stream = timelineStream(entries, { shipId: SHIP.id, cards: new Map(), isWorking: false });

    expect(shape(stream.items)).toEqual(['event DeliveryHanded', 'message 0tkn']);
    expect(stream.messages.get(TAKEN)?.entry.type).toBe('MessageAccepted');
  });
});

describe('a message to a label', () => {
  const TO_LABEL = messageId('0tag');
  const envelope: NonNullable<TimelineEntry['message']> = {
    id: TO_LABEL,
    sender: LEAD,
    recipient: { kind: 'label', values: [{ valueId: idSchema('labelValue').parse('lbv_01m8wexamp1e00000000000001'), key: 'team', value: 'design' }] },
    contentType: 'text/markdown',
    isPing: false,
    model: null,
  };
  const toLabel = (clock: string, ship: Party) => anEvent({ type: 'MessageAccepted', clock }, { actor: LEAD, ship, message: envelope });

  it('shows as a card on each ship it went to, at the event that accepted it for that ship; its hand is a row', () => {
    seq = 0;
    const entries = [toLabel('00:10:00', SHIP), anEvent({ type: 'DeliveryHanded', clock: '00:10:05' }, { message: envelope })].toReversed();

    const stream = timelineStream(entries, { shipId: SHIP.id, cards: new Map(), isWorking: false });

    expect(shape(stream.items)).toEqual(['event DeliveryHanded', 'message 0tag']);
    expect(stream.messages.get(TO_LABEL)?.entry.type).toBe('MessageAccepted');
  });

  it('shows as one card on the page of the ship that sent it, however many ships it went to', () => {
    seq = 0;
    const entries = [toLabel('00:10:00', SHIP), toLabel('00:10:00', ALEX)].toReversed();

    const stream = timelineStream(entries, { shipId: LEAD.id, cards: new Map(), isWorking: false });

    expect(shape(stream.items)).toEqual(['message 0tag']);
    expect(stream.counts.messages).toBe(1);
  });
});

describe('the messages a Timeline reads a card for', () => {
  it('reads each message its events accept once, and no card for a ping, which is an event row', () => {
    seq = 0;
    const ping = messageId('0png');
    const entries = [
      handled('00:56:05', { from: LEAD, id: CHECK }),
      aMessageEvent({ id: CHECK, clock: '00:56:00', from: LEAD, to: SHIP }),
      anEvent({ type: 'MessageAccepted', clock: '00:40:00' }, { message: { id: ping, sender: LEAD, recipient: { kind: 'ship', ship: SHIP }, contentType: 'application/vnd.aeolus.ping', isPing: true, model: null } }),
      aMessageEvent({ id: Q5, clock: '00:28:26', from: SHIP, to: ALEX }, QUESTION_CONTENT_TYPE),
    ];

    expect(streamMessageIds(entries, SHIP.id)).toEqual([CHECK, Q5]);
  });
});

describe('the one line of a fold', () => {
  it('reads its turns, how long it took and its tool calls with a count per tool', () => {
    seq = 0;
    const events = [turn('00:34:12', 'busy'), toolCall('00:35:30', 'Read'), toolCall('00:36:02', 'Bash'), toolCall('00:36:30', 'Bash'), turn('00:44:12', 'idle')].toReversed();
    const stream = timelineStream(events, { shipId: SHIP.id, cards: new Map(), isWorking: false });
    const [fold] = stream.items;

    expect(fold?.kind === 'fold' ? fold.summary : null).toEqual({ lead: 'Turn', parts: ['10 min'], tools: { text: '3 tool calls allowed', breakdown: 'Bash 2 · Read 1' } });
  });

  it('counts a turn that ended in the run and one that started in it as two turns', () => {
    seq = 0;
    const events = [toolCall('00:53:10', 'Bash'), turn('00:54:01', 'idle'), turn('00:56:08', 'busy'), toolCall('00:56:30', 'Bash')].toReversed();
    const [fold] = timelineStream(events, { shipId: SHIP.id, cards: new Map(), isWorking: false }).items;

    expect(fold?.kind === 'fold' ? fold.summary.lead : null).toBe('2 turns');
  });

  it('leads with the answers a ship got, then its replies, turns, duration and tool calls', () => {
    const stream = timelineStream(exampleEntries(), { shipId: SHIP.id, cards: exampleCards(), isWorking: false });
    const fold = stream.items.find((item) => item.kind === 'fold' && item.events.some(({ reply }) => reply?.kind === 'answer'));

    expect(fold?.kind === 'fold' ? fold.summary : null).toEqual({ lead: '1 answer from alex-person', parts: ['1 reply', '2 turns', '9 min'], tools: { text: '3 tool calls allowed', breakdown: 'Bash 2 · Read 1' } });
  });

  it('says how many events a run without turns or tool calls holds', () => {
    seq = 0;
    const events = [anEvent({ type: 'ShipClaimed', clock: '00:20:00' }), anEvent({ type: 'StartingPromptIssued', clock: '00:19:00' })];
    const [fold] = timelineStream(events, { shipId: SHIP.id, cards: new Map(), isWorking: false }).items;

    expect(fold?.kind === 'fold' ? fold.summary : null).toEqual({ lead: '2 events', parts: ['1 min'], tools: null });
    expect(foldSummaryOf([], true)).toEqual({ lead: null, parts: [], tools: null });
  });
});

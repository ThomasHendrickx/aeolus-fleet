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

    expect(stream.messages.get(Q5)?.answer).toEqual({ messageId: A5, by: ALEX, at: at('00:37:05'), option: 4, optionLabel: 'None of these', note: 'A column and a filter' });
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

  it('shows a reply as a card of its own while the message it answers is not loaded', () => {
    // Given only the reply's page of events
    const cards = exampleCards();
    const entries = exampleEntries().filter(({ message }) => message?.id === R5);

    const stream = timelineStream(entries, { shipId: SHIP.id, cards, isWorking: false });

    expect(shape(stream.items)).toEqual(['message 00r5']);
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

    expect(streamMessageIds(entries)).toEqual([CHECK, Q5]);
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

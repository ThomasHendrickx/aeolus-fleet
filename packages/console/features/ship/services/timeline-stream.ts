import type { MessageId, Party, ShipId, TimelineEntry } from '@aeolus-fleet/common';

import { duration } from '../../../lib/relative-time';
import { counted } from '../../../lib/sentence';
import type { ShipMessageCard } from '../../../lib/ship-message-card';
import { timelineCategoryOf, type TimelineCategory } from './timeline-category';
import { timelineSentence } from './timeline-sentence';

/**
 * A ship's Timeline as one stream, newest first (docs/design/ship-page, views
 * 1 and 2): its messages as cards, each reply inside the message it answers,
 * and its events between them, folded into one line where two or more follow
 * each other. An event in the attention tone (a refused tool call, a crash, an
 * alert) never folds. With a filter on, every row shows on its own.
 */

/** The answer a question has among its replies: who chose what, and when. */
export interface StreamAnswer {
  messageId: MessageId;
  by: Party;
  at: string;
  /** The option chosen; null for a note alone. */
  option: number | null;
  /** The chosen option's text; null for a note alone, or an option the question does not have. */
  optionLabel: string | null;
  note: string | null;
}

/** The event that accepted a message, which names it. */
export type MessageEntry = TimelineEntry & { message: NonNullable<TimelineEntry['message']> };

/** A message of the stream: its event, its card once read, and the replies inside it. */
export interface StreamMessage {
  messageId: MessageId;
  /** The event that accepted it: its parties, its model and when. */
  entry: MessageEntry;
  /** Undefined until its card is read. */
  card: ShipMessageCard | undefined;
  /** A question's answer; null while it waits for one, and for any other message. */
  answer: StreamAnswer | null;
  /** A question its asker withdrew or replaced before it was answered; null otherwise. */
  stale: { kind: 'withdrawn' | 'replaced'; at: string } | null;
  /** The replies that sit inside it, oldest first, its answer left out. */
  replies: StreamMessage[];
}

/** One event row. A reply's row names the message it sits in. */
export interface StreamEvent {
  key: string;
  at: string;
  entry: TimelineEntry;
  category: TimelineCategory;
  /** In the attention tone: it never folds. */
  isAttention: boolean;
  reply: { kind: 'answer' | 'reply'; parentId: MessageId; by: Party; words: string } | null;
}

/** A fold's one line: what led it, then its turns, how long it took, and its tool calls with a count per tool. */
export interface FoldSummary {
  /** "2 turns", "9 answers from alex-person", "5 events"; null for the live line, which leads with Working now. */
  lead: string | null;
  /** "1 reply", "2 turns", "10 min". */
  parts: string[];
  /** "16 tool calls allowed" and "Bash 11 · Read 4 · Write 1"; null without tool calls. */
  tools: { text: string; breakdown: string } | null;
}

export type StreamItem =
  | { kind: 'message'; key: string; message: StreamMessage }
  | { kind: 'event'; key: string; event: StreamEvent }
  | {
      kind: 'fold';
      key: string;
      /** Newest first; none for a working ship's turn that shows no event yet. */
      events: StreamEvent[];
      summary: FoldSummary;
      /** The working ship's current turn: the live line. */
      isLive: boolean;
      /** Its oldest and newest event's times; null without events. */
      from: string | null;
      to: string | null;
    };

/** What the Show and With filters keep: no kind means every kind, no ship means any ship. */
export interface StreamFilter {
  categories: ReadonlySet<TimelineCategory>;
  withShipId: ShipId | null;
}

export const NO_FILTER: StreamFilter = { categories: new Set(), withShipId: null };

/** A question the page's ship asked that waits for its answer. */
export interface OpenQuestion {
  messageId: MessageId;
  /** The ship it asked; null for a question to a type, a label or a meeting. */
  to: Party | null;
  askedAt: string;
  isApproval: boolean;
}

export interface TimelineStream {
  items: StreamItem[];
  /** How many rows of each kind the events loaded so far hold; of messages, the cards. */
  counts: Record<TimelineCategory, number>;
  /** The other ships the rows name, by name: what With offers. */
  ships: Party[];
  isFiltering: boolean;
  /** Every message of the stream by its id, replies included. */
  messages: ReadonlyMap<MessageId, StreamMessage>;
  /** The message that shows as a card for each message: itself, or the message it sits in. */
  cardOf: ReadonlyMap<MessageId, MessageId>;
  /** The questions the ship asked that wait for an answer, oldest first. */
  openQuestions: OpenQuestion[];
}

const MINUTE_MS = 60_000;

function isMessageEntry(entry: TimelineEntry): entry is MessageEntry {
  return entry.type === 'MessageAccepted' && entry.message !== null && !entry.message.isPing;
}

/** The messages the loaded events show as cards, or as replies inside one: every message they accept, a ping left out (it is an event row). */
export function streamMessageIds(entries: readonly TimelineEntry[]): MessageId[] {
  return [...new Set(entries.filter(isMessageEntry).map((entry) => entry.message.id))];
}

/** The ships an event names, other than the page's own. */
function otherPartiesOf(entry: TimelineEntry, shipId: ShipId): Party[] {
  const named = [entry.actor, entry.ship, entry.message?.sender ?? null, entry.message?.recipient.kind === 'ship' ? entry.message.recipient.ship : null];
  const others = new Map<ShipId, Party>();
  for (const party of named) {
    if (party !== null && party.id !== shipId) {
      others.set(party.id, party);
    }
  }
  return [...others.values()];
}

/** What a message is called in a reply's row: its question's title, its headline, or "a message" while its card is not read. */
function nameOf(message: StreamMessage | undefined): string {
  const content = message?.card?.content;
  if (content?.kind === 'question') {
    return `“${content.question.title}”`;
  }
  if (content?.kind === 'text' && content.text.headline !== '') {
    return `“${content.text.headline}”`;
  }
  return 'a message';
}

/** The messages of the loaded events as a tree: each reply inside the message it answers, when that one is loaded too. */
function messageTree(entries: readonly TimelineEntry[], cards: ReadonlyMap<MessageId, ShipMessageCard>) {
  const messages = new Map<MessageId, StreamMessage>();
  for (const entry of entries) {
    if (isMessageEntry(entry) && !messages.has(entry.message.id)) {
      messages.set(entry.message.id, { messageId: entry.message.id, entry, card: cards.get(entry.message.id), answer: null, stale: null, replies: [] });
    }
  }
  const parentOf = new Map<MessageId, MessageId>();
  // Oldest first, so each message's replies are in the order they were sent.
  for (const message of [...messages.values()].toReversed()) {
    const parent = message.card?.inReplyTo == null ? undefined : messages.get(message.card.inReplyTo);
    if (parent !== undefined) {
      parentOf.set(message.messageId, parent.messageId);
      parent.replies.push(message);
    }
  }
  const all = [...messages.values()];
  for (const message of all) {
    const content = message.card?.content;
    if (content?.kind !== 'question') {
      continue;
    }
    const { question } = content;
    const answered = message.replies.find((reply) => reply.card?.content.kind === 'answer' && reply.card.content.answer.questionId === question.id);
    if (answered?.card?.content.kind === 'answer') {
      const { option, note } = answered.card.content.answer;
      message.answer = {
        messageId: answered.messageId,
        by: answered.card.sender,
        at: answered.card.sentAt,
        option,
        optionLabel: question.options.find(({ key }) => key === option)?.label ?? null,
        note,
      };
      message.replies = message.replies.filter((reply) => reply !== answered);
      continue;
    }
    const ender = all.find(
      (other) =>
        other.card?.sender.id === message.card?.sender.id &&
        ((other.card?.content.kind === 'withdrawal' && other.card.content.questionId === question.id) ||
          (other.card?.content.kind === 'question' && other.card.content.question.replaces === question.id)),
    );
    if (ender?.card !== undefined) {
      message.stale = { kind: ender.card.content.kind === 'withdrawal' ? 'withdrawn' : 'replaced', at: ender.card.sentAt };
    }
  }
  return { messages, parentOf };
}

/** The message that shows as a card for this one: the top of the replies it sits in. */
function topOf(messageId: MessageId, parentOf: ReadonlyMap<MessageId, MessageId>): MessageId {
  let top = messageId;
  for (let parent = parentOf.get(top); parent !== undefined; parent = parentOf.get(top)) {
    top = parent;
  }
  return top;
}

function replyRowOf(message: StreamMessage, { parent, parentId }: { parent: StreamMessage | undefined; parentId: MessageId }): NonNullable<StreamEvent['reply']> {
  const by = message.entry.message.sender;
  if (parent?.answer?.messageId === message.messageId) {
    const { option } = parent.answer;
    return { kind: 'answer', parentId, by, words: `answered ${nameOf(parent)} with ${option === null ? 'a note' : String(option)}` };
  }
  return { kind: 'reply', parentId, by, words: `replied on ${nameOf(parent)}` };
}

/** How many turns a run of events touches, read oldest first: a start opens one; an end with none open closes one begun earlier. */
function turnsIn(events: readonly StreamEvent[]): number {
  let turns = 0;
  let isOpen = false;
  for (const { entry } of events.toReversed()) {
    if (entry.type !== 'TurnReported') {
      continue;
    }
    if (entry.details.turn === 'busy') {
      turns += 1;
      isOpen = true;
    } else {
      turns += isOpen ? 0 : 1;
      isOpen = false;
    }
  }
  return turns;
}

/** "10 min", at least "1 min": how long a run of events took, from its oldest to its newest. */
function tookWords(from: string, to: string): string {
  const fromAt = new Date(from);
  const toAt = new Date(to);
  return toAt.getTime() - fromAt.getTime() < MINUTE_MS ? '1 min' : duration(fromAt, toAt);
}

/** The one line of a fold (newest first): turns, duration, tool calls with a count per tool. */
export function foldSummaryOf(events: readonly StreamEvent[], isLive: boolean): FoldSummary {
  const toolCalls = events.filter(({ entry }) => entry.type === 'ToolCallObserved');
  const perTool = new Map<string, number>();
  for (const { entry } of toolCalls) {
    const tool = typeof entry.details.tool === 'string' ? entry.details.tool : 'Tool';
    perTool.set(tool, (perTool.get(tool) ?? 0) + 1);
  }
  const breakdown = [...perTool.entries()]
    .toSorted(([oneTool, one], [otherTool, other]) => other - one || oneTool.localeCompare(otherTool))
    .map(([tool, count]) => `${tool} ${String(count)}`)
    .join(' · ');
  const answers = events.filter(({ reply }) => reply?.kind === 'answer');
  const replies = events.filter(({ reply }) => reply?.kind === 'reply');
  // Tool calls with no turn event beside them belong to one turn that started before the run.
  const turns = turnsIn(events) || (toolCalls.length > 0 ? 1 : 0);
  const turnWords = counted(turns, { one: 'turn', many: 'turns' });
  const [firstAnswer] = answers;
  const isOneAnswerer = firstAnswer !== undefined && answers.every(({ reply }) => reply?.by.id === firstAnswer.reply?.by.id);
  const answerWords = `${counted(answers.length, { one: 'answer', many: 'answers' })}${isOneAnswerer ? ` from ${firstAnswer.reply?.by.name ?? ''}` : ''}`;
  let lead: string | null = null;
  if (!isLive) {
    lead = answers.length > 0 ? answerWords : turns > 1 ? turnWords : turns === 1 ? 'Turn' : counted(events.length, { one: 'event', many: 'events' });
  }
  const oldest = events.at(-1);
  const newest = events.at(0);
  return {
    lead,
    parts: [
      ...(replies.length > 0 ? [counted(replies.length, { one: 'reply', many: 'replies' })] : []),
      ...(answers.length > 0 && turns > 0 ? [turnWords] : []),
      ...(!isLive && oldest !== undefined && newest !== undefined ? [tookWords(oldest.at, newest.at)] : []),
    ],
    tools: toolCalls.length === 0 ? null : { text: `${counted(toolCalls.length, { one: 'tool call', many: 'tool calls' })} allowed`, breakdown },
  };
}

type Unit = { kind: 'message'; message: StreamMessage; others: Party[] } | { kind: 'event'; event: StreamEvent; others: Party[] };

function foldOf(events: StreamEvent[], isLive: boolean): StreamItem {
  const oldest = events.at(-1);
  return { kind: 'fold', key: `fold-${oldest?.key ?? 'live'}`, events, summary: foldSummaryOf(events, isLive), isLive, from: oldest?.at ?? null, to: events.at(0)?.at ?? null };
}

/** The units as they show without a filter: each run of two or more events that fold as one line, the working ship's newest run as its live line. */
function folded(units: readonly Unit[], isWorking: boolean): StreamItem[] {
  const items: StreamItem[] = [];
  let run: StreamEvent[] = [];
  let isNewest = true;
  const flush = () => {
    const [only] = run;
    if (isNewest && isWorking) {
      items.push(foldOf(run, true));
    } else if (run.length > 1) {
      items.push(foldOf(run, false));
    } else if (only !== undefined) {
      items.push({ kind: 'event', key: only.key, event: only });
    }
    run = [];
    isNewest = false;
  };
  for (const unit of units) {
    if (unit.kind === 'event' && !unit.event.isAttention) {
      run.push(unit.event);
      continue;
    }
    flush();
    items.push(unit.kind === 'message' ? { kind: 'message', key: unit.message.messageId, message: unit.message } : { kind: 'event', key: unit.event.key, event: unit.event });
  }
  flush();
  return items;
}

/**
 * The stream of a ship's page from the events loaded so far, newest first,
 * and the cards read so far. `isWorking` says its session's turn runs now: its
 * newest run of events is then the live line.
 */
export function timelineStream(
  entries: readonly TimelineEntry[],
  context: { shipId: ShipId; cards: ReadonlyMap<MessageId, ShipMessageCard>; isWorking: boolean; filter?: StreamFilter; ownerNames?: ReadonlyMap<ShipId, string> },
): TimelineStream {
  const { shipId, cards, isWorking, filter = NO_FILTER, ownerNames } = context;
  const { messages, parentOf } = messageTree(entries, cards);
  const seen = new Set<MessageId>();
  const units: Unit[] = [];
  for (const entry of entries) {
    const others = otherPartiesOf(entry, shipId);
    if (!isMessageEntry(entry)) {
      const isAttention = timelineSentence(entry, { shipId, ownerNames }).tone === 'attention';
      units.push({ kind: 'event', event: { key: entry.id, at: entry.occurredAt, entry, category: timelineCategoryOf(entry.type), isAttention, reply: null }, others });
      continue;
    }
    const message = messages.get(entry.message.id);
    if (message === undefined || seen.has(message.messageId)) {
      continue;
    }
    seen.add(message.messageId);
    const parentId = parentOf.get(message.messageId);
    if (parentId === undefined) {
      units.push({ kind: 'message', message, others });
    } else {
      const reply = replyRowOf(message, { parent: messages.get(parentId), parentId });
      units.push({ kind: 'event', event: { key: entry.id, at: entry.occurredAt, entry, category: 'messages', isAttention: false, reply }, others });
    }
  }

  const counts: Record<TimelineCategory, number> = { messages: 0, turns: 0, tools: 0, deliveries: 0, crew: 0, setup: 0, alerts: 0 };
  const ships = new Map<ShipId, Party>();
  for (const unit of units) {
    // A reply's row points at a message that is counted already, inside its card or as one.
    if (unit.kind === 'message' || unit.event.reply === null) {
      counts[unit.kind === 'message' ? 'messages' : unit.event.category] += 1;
    }
    for (const party of unit.others) {
      ships.set(party.id, party);
    }
  }

  const isFiltering = filter.categories.size > 0 || filter.withShipId !== null;
  const kept = units.filter((unit) => {
    const category = unit.kind === 'message' ? 'messages' : unit.event.category;
    const isKind = filter.categories.size === 0 || filter.categories.has(category);
    return isKind && (filter.withShipId === null || unit.others.some(({ id }) => id === filter.withShipId));
  });
  const items = isFiltering
    ? kept.map((unit): StreamItem => (unit.kind === 'message' ? { kind: 'message', key: unit.message.messageId, message: unit.message } : { kind: 'event', key: unit.event.key, event: unit.event }))
    : folded(units, isWorking);

  const openQuestions = [...messages.values()]
    .flatMap((message): OpenQuestion[] => {
      const card = message.card;
      if (card?.content.kind !== 'question' || card.sender.id !== shipId || message.answer !== null || message.stale !== null) {
        return [];
      }
      return [{ messageId: message.messageId, to: card.recipient.kind === 'ship' ? card.recipient.ship : null, askedAt: card.sentAt, isApproval: card.content.question.isApproval }];
    })
    .toSorted((one, other) => one.askedAt.localeCompare(other.askedAt));

  return {
    items,
    counts,
    ships: [...ships.values()].toSorted((one, other) => one.name.localeCompare(other.name)),
    isFiltering,
    messages,
    cardOf: new Map([...messages.keys()].map((messageId) => [messageId, topOf(messageId, parentOf)])),
    openQuestions,
  };
}

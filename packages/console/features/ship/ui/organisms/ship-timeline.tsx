'use client';

import type { AccountId, MessageId, Party, ShipId } from '@aeolus-fleet/common';
import type { ReactNode } from 'react';
import {
  Activity,
  Anchor,
  Archive,
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleHelp,
  CirclePause,
  CornerDownRight,
  Flag,
  KeyRound,
  LockKeyhole,
  LogIn,
  LogOut,
  MailCheck,
  MailMinus,
  MailX,
  MessageSquareReply,
  MessageSquareText,
  PackageX,
  PenLine,
  Play,
  RefreshCw,
  RotateCw,
  Send,
  ShieldAlert,
  TriangleAlert,
  Undo2,
  type LucideIcon,
} from 'lucide-react';

import { LoadingSkeleton, Button, classNames, EmptyState, InlineError } from '@aeolus-fleet/ui';
import { ShipName } from '../../../../components/molecules/ship-name';
import { fullDateTime, sinceTime } from '../../../../lib/relative-time';
import { OPERATOR_NAME } from '../../../../lib/sentence';
import type { TimelineCategory } from '../../services/timeline-category';
import { timelineSentence, type TimelineIcon } from '../../services/timeline-sentence';
import type { StreamEvent, StreamFilter, StreamItem, TimelineStream } from '../../services/timeline-stream';
import { MessageCard, type CardState } from '../molecules/message-card';
import { Sentence } from '../molecules/sentence';
import { TimelineFilter } from '../molecules/timeline-filter';

/** Row icons, named for what happened. StatusBadge's icons stay its own (docs/design/conventions.md). */
const ICONS: Record<TimelineIcon, LucideIcon> = {
  received: ArrowDownLeft,
  sent: ArrowUpRight,
  claimed: LogIn,
  released: LogOut,
  prompt: KeyRound,
  commissioned: Flag,
  acknowledged: MailCheck,
  returned: Undo2,
  undeliverable: MailX,
  secret: LockKeyhole,
  fleet: Anchor,
  password: ShieldAlert,
  retired: Archive,
  abandoned: PackageX,
  dismissed: MailMinus,
  renamed: PenLine,
  reported: MessageSquareText,
};

interface ShipTimelineProps {
  /** The ship whose page this is: sentences speak from its point of view. */
  shipId: ShipId;
  /** The stream of the events loaded so far (services/timeline-stream.ts). */
  stream: TimelineStream;
  state: 'ready' | 'loading' | 'error';
  onRetry?: () => void;
  /** What ends the list while older events follow: Load older. */
  more?: ReactNode;
  /** The time its times are measured from. */
  now: Date;
  /** Opens the message a card or a row is about. */
  onOpenMessage: (messageId: MessageId) => void;
  /** Shows the card a reply's row or a header chip names. */
  onJump: (messageId: MessageId) => void;
  filter: StreamFilter;
  onFilterChange: (filter: StreamFilter) => void;
  /** How the card of each message stands. */
  cardStateOf: (messageId: MessageId) => CardState;
  onRetryCard: (messageId: MessageId) => void;
  /** The folds and questions opened, by their key. */
  openKeys: ReadonlySet<string>;
  onToggle: (key: string) => void;
  /** The card just jumped to. */
  highlightedId?: MessageId;
  /** Its highlight has faded. */
  onHighlightEnd?: () => void;
  /** The names the account app gives the accounts signed in as argo that rows name (decision 0054); a row whose account has none shows its id. */
  accountNames?: Readonly<Partial<Record<AccountId, string>>>;
  /** Current names of the recorded new owners in retirement events; ids while unavailable. */
  ownerNames?: ReadonlyMap<ShipId, string>;
  /** A retired ship that was removed (decision 0070): its history is what the fleet still keeps, so no message among it reads "No messages kept". */
  isShipRemoved?: boolean;
}

type RowContext = Pick<ShipTimelineProps, 'shipId' | 'now' | 'onOpenMessage' | 'onJump' | 'accountNames' | 'ownerNames'>;

/** A row's icon: the sentence's own, or what the row is in the stream (a reply, a fault, a turn, a tool call). */
type RowIcon = TimelineIcon | 'answer' | 'reply' | 'attention' | 'turnStarted' | 'turnEnded' | 'toolCall' | 'crewStatus';

const ROW_ICONS: Record<RowIcon, LucideIcon> = { ...ICONS, answer: MessageSquareReply, reply: CornerDownRight, attention: TriangleAlert, turnStarted: Play, turnEnded: CirclePause, toolCall: Check, crewStatus: RefreshCw };

function rowIconOf(event: StreamEvent, sentenceIcon: TimelineIcon): RowIcon {
  if (event.reply !== null) {
    return event.reply.kind;
  }
  if (event.isAttention) {
    return 'attention';
  }
  if (event.entry.type === 'TurnReported') {
    return event.entry.details.turn === 'busy' ? 'turnStarted' : 'turnEnded';
  }
  if (event.entry.type === 'CrewStatusChanged') {
    return 'crewStatus';
  }
  return event.entry.type === 'ToolCallObserved' ? 'toolCall' : sentenceIcon;
}

function Time({ at, now, className }: { at: string; now: Date; className?: string }) {
  const when = new Date(at);
  return (
    <time dateTime={at} title={fullDateTime(when)} className={classNames('shrink-0 whitespace-nowrap text-meta text-muted-foreground tabular-nums', className)}>
      {sinceTime(when, now)}
    </time>
  );
}

function PartyName({ party }: { party: Party }) {
  return <ShipName name={party.name} shipId={party.id} isSuffixShown={party.name !== OPERATOR_NAME} className="align-baseline" />;
}

const ROW_BUTTON = 'min-w-0 rounded-xs text-left underline decoration-border underline-offset-3 hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

/**
 * One event in a line: its icon, its sentence and its time. In the attention
 * tone it reads as a fault: the warning icon and its words, never colour
 * alone. A reply's row names the message the reply sits in and shows it. A
 * row about a message opens it.
 */
function EventRow({ event, context }: { event: StreamEvent; context: RowContext }) {
  const { shipId, now, onOpenMessage, onJump, accountNames = {}, ownerNames } = context;
  const { entry, reply } = event;
  const { parts, icon } = timelineSentence(entry, { shipId, ownerNames });
  const Icon = ROW_ICONS[rowIconOf(event, icon)];
  const { message } = entry;
  return (
    <div
      data-testid="ship-timeline-entry"
      data-type={entry.type}
      data-category={event.category}
      data-attention={event.isAttention ? '' : undefined}
      className={classNames('flex min-h-6.5 min-w-0 items-start gap-2 py-0.5 text-body', event.isAttention ? 'font-medium text-tone-attention-fg' : 'text-foreground')}
    >
      <Icon aria-hidden className={classNames('mt-0.5 size-(--size-icon-sm) shrink-0', event.isAttention ? 'text-tone-attention-fg' : 'text-muted-foreground')} />
      <span className="min-w-0 flex-1 wrap-anywhere">
        {reply !== null ? (
          <>
            <PartyName party={reply.by} />{' '}
            <button type="button" data-testid="ship-timeline-jump" className={ROW_BUTTON} onClick={() => { onJump(reply.parentId); }}>
              {reply.words}
            </button>
          </>
        ) : message !== null ? (
          <button type="button" data-testid="ship-timeline-open" className={classNames(ROW_BUTTON, 'no-underline hover:underline')} onClick={() => { onOpenMessage(message.id); }}>
            <Sentence parts={parts} />
          </button>
        ) : (
          <Sentence parts={parts} />
        )}
        {entry.signedInAccountId === null ? null : (
          <span data-testid="ship-timeline-account" className="text-meta font-normal text-muted-foreground">
            {' · by '}
            {accountNames[entry.signedInAccountId] ?? entry.signedInAccountId}
          </span>
        )}
      </span>
      <Time at={event.at} now={now} className="pl-3" />
    </div>
  );
}

/** The mark of an item on the stream's line: a tile for a message, a dot for an event, the live tile for a working ship's turn. */
function Node({ item, shipId }: { item: StreamItem; shipId: ShipId }) {
  if (item.kind === 'message') {
    const isQuestion = item.message.card?.content.kind === 'question';
    const Icon = isQuestion ? CircleHelp : item.message.entry.message.sender.id === shipId ? ArrowUpRight : ArrowDownLeft;
    return (
      <span aria-hidden className="relative z-10 mt-2.25 flex size-6 items-center justify-center rounded-full border border-border bg-card text-muted-foreground [&_svg]:size-3.25">
        <Icon />
      </span>
    );
  }
  if (item.kind === 'fold' && item.isLive) {
    return (
      <span aria-hidden className="relative z-10 mt-1 flex size-6 items-center justify-center rounded-full border border-tone-active-border bg-tone-active-bg text-tone-active-fg [&_svg]:size-3.25">
        <Activity />
      </span>
    );
  }
  const isAttention = item.kind === 'event' && item.event.isAttention;
  return <span aria-hidden className={classNames('relative z-10 mt-2.75 ml-1.875 size-2.25 rounded-full', isAttention ? 'bg-tone-attention-fg' : 'bg-border')} />;
}

/**
 * Two or more events as one line: what led them, their turns, how long they
 * took and their tool calls with a count per tool; opened, every row with its
 * time. The working ship's current turn reads "Working now", live.
 */
function Fold({ item, isOpen, onToggle, context }: { item: Extract<StreamItem, { kind: 'fold' }>; isOpen: boolean; onToggle: () => void; context: RowContext }) {
  const { summary, isLive, events, from, to } = item;
  const { now } = context;
  const hasRows = events.length > 0;
  const line = (
    <>
      {hasRows ? <ChevronRight aria-hidden className={classNames('size-(--size-icon-sm) shrink-0 transition-transform duration-(--duration-fast) motion-reduce:transition-none', isOpen ? 'rotate-90' : undefined)} /> : null}
      <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
        {isLive ? (
          <span data-testid="ship-timeline-live" className="inline-flex items-center gap-1.5 font-medium text-tone-active-fg">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-tone-active-fg opacity-60 [animation-duration:var(--duration-pulse)] motion-reduce:hidden" />
              <span className="relative inline-flex size-2 rounded-full bg-tone-active-fg" />
            </span>
            Working now
          </span>
        ) : (
          <span className="font-medium text-foreground">{summary.lead}</span>
        )}
        {summary.parts.map((part) => (
          <span key={part} className="inline-flex items-center gap-1.5">
            <span aria-hidden>·</span>
            {part}
          </span>
        ))}
        {summary.tools === null ? null : (
          <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5">
            <span aria-hidden>·</span>
            <span>{summary.tools.text}</span>
            <span>({summary.tools.breakdown})</span>
          </span>
        )}
      </span>
      {from === null || to === null ? null : (
        <span className="ml-auto pl-3 whitespace-nowrap tabular-nums max-sm:hidden">
          {isLive ? (
            <>
              since <Time at={from} now={now} />
            </>
          ) : (
            <>
              <Time at={from} now={now} /> to <Time at={to} now={now} />
            </>
          )}
        </span>
      )}
    </>
  );
  const frame = 'flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left text-meta text-muted-foreground';
  return (
    <div data-testid="ship-timeline-fold" data-live={isLive ? '' : undefined} className="-ml-2 min-w-0">
      {hasRows ? (
        <button type="button" aria-expanded={isOpen} data-testid="ship-timeline-fold-toggle" className={classNames(frame, 'transition-colors duration-(--duration-fast) hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring')} onClick={onToggle}>
          {line}
        </button>
      ) : (
        <div className={frame}>{line}</div>
      )}
      {isOpen && hasRows ? (
        <div data-testid="ship-timeline-fold-rows" className="mt-0.5 mb-1 ml-3.5 border-l border-dashed border-border pl-2.5">
          {events.map((event) => (
            <EventRow key={event.key} event={event} context={context} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * A ship's Timeline (docs/design/ship-page, views 1 and 2): one stream,
 * newest first, its messages as cards and its events between them. Two or
 * more events between messages fold into one line; a refused tool call, a
 * crash and an alert never fold and show in the attention tone; a working
 * ship's current turn is the live "Working now" line. Show picks kinds and
 * With one ship: with either on, every row shows on its own. Each card opens
 * the message's sheet. A removed ship whose kept history holds no message
 * says so.
 */
export function ShipTimeline({ shipId, stream, state, onRetry, more, now, onOpenMessage, onJump, filter, onFilterChange, cardStateOf, onRetryCard, openKeys, onToggle, highlightedId, onHighlightEnd, accountNames, ownerNames, isShipRemoved = false }: ShipTimelineProps) {
  if (state === 'loading') {
    return <LoadingSkeleton variant="list" rows={4} label="Loading the timeline" />;
  }
  if (state === 'error') {
    return (
      <div data-testid="ship-timeline" className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3">
        <InlineError title="Couldn’t load the timeline" description="The rest of the page is current. Try again in a moment." />
        {onRetry ? (
          <Button size="sm" icon={<RotateCw aria-hidden />} onClick={onRetry} className="self-start">
            Try again
          </Button>
        ) : null}
      </div>
    );
  }
  const context: RowContext = { shipId, now, onOpenMessage, onJump, accountNames, ownerNames };
  const questionTitles = new Map<string, string>();
  for (const message of stream.messages.values()) {
    if (message.card?.content.kind === 'question') {
      questionTitles.set(message.card.content.question.id, message.card.content.question.title);
    }
  }
  const categories: TimelineCategory[] = [...filter.categories];
  const clear = () => {
    onFilterChange({ categories: new Set(), withShipId: null });
  };
  return (
    <div data-testid="ship-timeline" data-filtering={stream.isFiltering ? '' : undefined} className="flex max-w-235 min-w-0 flex-col gap-2.5">
      <TimelineFilter
        categories={categories}
        counts={stream.counts}
        withShipId={filter.withShipId}
        ships={stream.ships}
        onCategoriesChange={(next) => {
          onFilterChange({ ...filter, categories: new Set(next) });
        }}
        onWithShipChange={(withShipId) => {
          onFilterChange({ ...filter, withShipId });
        }}
        onClear={clear}
      />
      {stream.items.length === 0 && stream.isFiltering ? (
        <EmptyState variant="no-results" title="No row loaded so far matches the filter." />
      ) : null}
      {stream.items.length === 0 && !stream.isFiltering && !more && !isShipRemoved ? <EmptyState variant="section" title="Nothing yet." description="Claims, releases and messages appear here as they happen." /> : null}
      {stream.items.length === 0 ? null : (
        <ol aria-label="Timeline" className="relative flex min-w-0 flex-col before:absolute before:top-1.5 before:bottom-1.5 before:left-2.75 before:w-px before:bg-border">
          {stream.items.map((item) => (
            <li key={item.key} data-kind={item.kind} className="relative grid min-w-0 grid-cols-[1.5rem_minmax(0,1fr)] gap-3 py-1.25">
              <Node item={item} shipId={shipId} />
              {item.kind === 'message' ? (
                <MessageCard
                  message={item.message}
                  shipId={shipId}
                  now={now}
                  stateOf={cardStateOf}
                  onRetry={onRetryCard}
                  onOpenMessage={onOpenMessage}
                  isOpen={openKeys.has(item.key)}
                  onToggle={() => {
                    onToggle(item.key);
                  }}
                  questionTitles={questionTitles}
                  isHighlighted={highlightedId === item.message.messageId}
                  onHighlightEnd={onHighlightEnd}
                />
              ) : item.kind === 'event' ? (
                <EventRow event={item.event} context={context} />
              ) : (
                <Fold
                  item={item}
                  isOpen={openKeys.has(item.key)}
                  onToggle={() => {
                    onToggle(item.key);
                  }}
                  context={context}
                />
              )}
            </li>
          ))}
        </ol>
      )}
      {more}
      {/* Everything kept is loaded and no message is among it (docs/design/retired-ships, scenario 21); the page says under it from when the fleet keeps its history. */}
      {isShipRemoved && stream.messages.size === 0 && !stream.isFiltering && !more ? <EmptyState icon={<Send />} title="No messages kept" /> : null}
    </div>
  );
}

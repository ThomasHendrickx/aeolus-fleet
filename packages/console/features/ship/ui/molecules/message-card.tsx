import type { MessageId, Party, ShipId } from '@aeolus-fleet/common';
import { Check, ChevronDown, ChevronRight, CornerDownRight, Hourglass, PanelRightOpen, RotateCw, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';

import { Badge, Button, classNames, Skeleton, StatusBadge } from '@aeolus-fleet/ui';
import { MessageBody } from '../../../../components/molecules/message-body';
import { PayloadNotReachable } from '../../../../components/molecules/payload-not-reachable';
import { SealedMark } from '../../../../components/molecules/sealed-mark';
import { ShipName } from '../../../../components/molecules/ship-name';
import { recipientGroupWords } from '../../../../lib/recipient';
import { duration, fullDateTime, sinceTime } from '../../../../lib/relative-time';
import type { CardQuestion, ShipMessageCard } from '../../../../lib/ship-message-card';
import type { StreamMessage } from '../../services/timeline-stream';
import { MessageAttachments } from './message-attachments';

/** How a message's card stands: read, on its way, or its read failed. */
export type CardState = 'ready' | 'loading' | 'failed';

export interface MessageCardProps {
  message: StreamMessage;
  /** The ship whose page this is: a message it sent reads "To", any other "From". */
  shipId: ShipId;
  now: Date;
  /** How the card of each message stands, the replies inside it included. */
  stateOf: (messageId: MessageId) => CardState;
  onRetry: (messageId: MessageId) => void;
  /** Opens the message's sheet: the message, its deliveries and its thread. */
  onOpenMessage: (messageId: MessageId) => void;
  /** Whether a question shows its context and options: the card's own, or one among its replies. */
  isOpenOf: (messageId: MessageId) => boolean;
  onToggle: (messageId: MessageId) => void;
  /** The titles of the questions the Timeline has loaded, by their uuid: an answer or a withdrawal on its own names its question by it. */
  questionTitles: ReadonlyMap<string, string>;
  /** Just jumped to: it shows the highlight, which fades. */
  isHighlighted?: boolean;
  /** The highlight has faded. */
  onHighlightEnd?: () => void;
}

function Party({ party }: { party: Party }) {
  return <ShipName name={party.name} shipId={party.id} href={`/ships/${party.id}`} className="align-baseline" />;
}

function Time({ at, now }: { at: string; now: Date }) {
  const when = new Date(at);
  return (
    <time dateTime={at} title={fullDateTime(when)} className="shrink-0 text-meta text-muted-foreground tabular-nums">
      {sinceTime(when, now)}
    </time>
  );
}

/** "To lead-1" for a message the page's ship sent, "From lead-1" for any other. */
function Parties({ message, shipId }: { message: StreamMessage; shipId: ShipId }) {
  const { sender, recipient } = message.entry.message;
  if (sender.id !== shipId) {
    return (
      <span className="inline-flex min-w-0 items-baseline gap-1 text-body">
        From <Party party={sender} />
      </span>
    );
  }
  return (
    <span className="inline-flex min-w-0 items-baseline gap-1 text-body">
      To {recipient.kind === 'ship' ? <Party party={recipient.ship} /> : <span className="font-medium wrap-anywhere">{recipientGroupWords(recipient)}</span>}
    </span>
  );
}

/** A delivery that is not acknowledged shows its state; a pending one, how long it has waited. */
function DeliveryChip({ delivery, now }: { delivery: NonNullable<ShipMessageCard['delivery']>; now: Date }) {
  if (delivery.state === 'pending') {
    return (
      <span data-testid="ship-message-delivery" data-state="pending" className="inline-flex h-5.5 shrink-0 items-center gap-1.25 rounded-full border border-tone-waiting-border bg-tone-waiting-bg px-2 text-caption font-medium text-tone-waiting-fg tabular-nums [&_svg]:size-(--size-icon-sm)">
        <Hourglass aria-hidden />
        Pending · {duration(new Date(delivery.since), now)}
      </span>
    );
  }
  return (
    <span data-testid="ship-message-delivery" data-state={delivery.state} className="inline-flex shrink-0">
      <StatusBadge status={delivery.state} look="pill" />
    </span>
  );
}

/** The question's options: the chosen one marked, the ship's pick named, then why it picked it. */
function QuestionDetail({ question, chosen }: { question: CardQuestion; chosen: number | null }) {
  return (
    <div data-testid="ship-message-question-detail" className="mt-2 flex flex-col gap-2">
      {question.context === '' ? null : <p className="text-prose text-muted-foreground wrap-anywhere">{question.context}</p>}
      <ol aria-label="Options" className="flex flex-col gap-0.5">
        {question.options.map((option) => {
          const isChosen = chosen === option.key;
          return (
            <li key={option.key} data-chosen={isChosen ? '' : undefined} className={classNames('grid grid-cols-[1.375rem_minmax(0,1fr)_auto] gap-1.5 rounded-md px-2 py-1.5 text-body', isChosen ? 'bg-accent font-medium' : undefined)}>
              <span className="tabular-nums">{isChosen ? <Check aria-label="Chosen" className="size-(--size-icon-sm)" /> : `${String(option.key)}.`}</span>
              <span className="min-w-0 wrap-anywhere">
                {option.label}
                {option.detail === '' ? null : <span className="font-normal text-muted-foreground"> · {option.detail}</span>}
              </span>
              {question.pick?.option === option.key ? <span className="font-normal text-muted-foreground">ship’s pick</span> : null}
            </li>
          );
        })}
      </ol>
      {question.pick === null ? null : (
        <p className="text-prose text-muted-foreground wrap-anywhere">
          Why the ship picked {question.pick.option}: {question.pick.why}
        </p>
      )}
    </div>
  );
}

/** What the parts inside a card share: the time, the questions opened, the titles, and how each card stands. */
type Shared = Pick<MessageCardProps, 'now' | 'isOpenOf' | 'onToggle' | 'questionTitles' | 'onOpenMessage' | 'stateOf' | 'onRetry'>;

/** What a message says, by what it is. */
function Content({ message, isReply = false, ...shared }: Shared & { message: StreamMessage; isReply?: boolean }): ReactNode {
  const { now, isOpenOf, onToggle, questionTitles, onOpenMessage } = shared;
  const isOpen = isOpenOf(message.messageId);
  const content = message.card?.content;
  if (content === undefined) {
    return null;
  }
  switch (content.kind) {
    case 'unreadable':
      return (
        <div className="mt-2">
          <PayloadNotReachable testId="ship-message-not-reachable" />
        </div>
      );
    case 'withdrawal':
      return <p className="mt-1.5 text-prose text-foreground wrap-anywhere">Withdrew the question {questionTitles.has(content.questionId) ? `“${questionTitles.get(content.questionId) ?? ''}”` : 'it asked'}.</p>;
    case 'answer': {
      const { option, note, questionId } = content.answer;
      return (
        <div className="mt-1.5 flex flex-col gap-1 text-prose text-foreground">
          <p className="wrap-anywhere">
            Answered {questionTitles.has(questionId) ? `“${questionTitles.get(questionId) ?? ''}”` : 'a question'}
            {option === null ? ' with a note' : ` with option ${String(option)}`}.
          </p>
          {note === null ? null : (
            <p className="wrap-anywhere">
              <span className="text-muted-foreground">Note:</span> {note}
            </p>
          )}
        </div>
      );
    }
    case 'question': {
      const { question } = content;
      const { answer, stale } = message;
      return (
        <>
          <p data-testid="ship-message-question-title" className="mt-1.5 text-prose font-medium text-foreground wrap-anywhere">
            {question.title}
          </p>
          {answer !== null ? (
            <>
              <div data-testid="ship-message-answer" className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 rounded-md bg-muted px-2.5 py-1.75">
                <span className="min-w-0 text-prose wrap-anywhere">
                  {answer.option === null ? (
                    'Answered with a note'
                  ) : (
                    <>
                      <span className="font-semibold tabular-nums">{answer.option}.</span> {answer.optionLabel ?? 'An option the question does not have'}
                    </>
                  )}
                </span>
                <span className="inline-flex items-center gap-1 text-meta text-muted-foreground">
                  {answer.by.name} · <Time at={answer.at} now={now} />
                  {answer.isSealed ? <SealedMark variant="icon" testId="ship-message-sealed" /> : null}
                </span>
                {answer.note === null ? null : (
                  <p className="basis-full text-body text-foreground wrap-anywhere">
                    <span className="text-muted-foreground">Note:</span> {answer.note}
                  </p>
                )}
              </div>
              {answer.replies.length === 0 ? null : (
                // What was said on the answer itself sits under it, a step in from the replies to the question.
                <div data-testid="ship-message-answer-replies" className="ml-2.5 flex flex-col">
                  <Replies replies={answer.replies} {...shared} />
                </div>
              )}
            </>
          ) : stale !== null ? (
            <p data-testid="ship-message-stale" className="mt-2 flex flex-wrap items-center gap-x-2 text-meta text-muted-foreground">
              {stale.kind === 'withdrawn' ? 'Withdrawn' : 'Replaced by a new question'} at <Time at={stale.at} now={now} />
            </p>
          ) : (
            <p data-testid="ship-message-waiting" className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="inline-flex items-center gap-1.25 text-meta font-medium text-tone-waiting-fg [&_svg]:size-(--size-icon-sm)">
                <Hourglass aria-hidden />
                Waiting for answer
              </span>
              <span className="text-meta text-muted-foreground">
                since <Time at={message.entry.occurredAt} now={now} />
              </span>
            </p>
          )}
          <Replies replies={message.replies} {...shared} />
          <button
            type="button"
            aria-expanded={isOpen}
            data-testid="ship-message-question-toggle"
            className="mt-2 inline-flex items-center gap-1 self-start rounded-xs py-0.5 text-meta font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&_svg]:size-(--size-icon-sm)"
            onClick={() => { onToggle(message.messageId); }}
          >
            {isOpen ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
            {isOpen ? 'Hide question and options' : 'Show question and options'}
          </button>
          {isOpen ? <QuestionDetail question={question} chosen={answer?.option ?? null} /> : null}
        </>
      );
    }
    case 'text':
      return (
        <>
          {content.text.headline === '' ? null : (
            // A headline stands out over the body under it; a message of one line, and a reply, read as plain text.
            <p data-testid="ship-message-headline" className={classNames('mt-1.5 text-prose text-foreground wrap-anywhere', content.text.body.length > 0 && !isReply ? 'font-medium' : undefined)}>
              {content.text.headline}
            </p>
          )}
          <MessageBody blocks={content.text.body} lineCount={content.text.lineCount} isCompact area="ship" className="mt-1" />
          {content.isCut ? (
            <Button variant="ghost" size="xs" className="mt-1 -ml-2 self-start" data-testid="ship-message-rest" onClick={() => { onOpenMessage(message.messageId); }}>
              Open the message for the rest
            </Button>
          ) : null}
        </>
      );
  }
}

/** The body of a card or a reply: its content, or how its read stands. */
function Body({ message, state, onRetry, children }: { message: StreamMessage; state: CardState; onRetry: (messageId: MessageId) => void; children: ReactNode }) {
  if (state === 'loading') {
    return (
      <div aria-busy data-testid="ship-message-loading" className="mt-2 flex flex-col gap-1.5">
        <span className="sr-only">Loading the message</span>
        <Skeleton className="h-4.5 w-3/5" />
        <Skeleton className="h-4.5 w-4/5" />
      </div>
    );
  }
  if (state === 'failed') {
    return (
      <p role="alert" data-testid="ship-message-failed" className="mt-2 flex flex-wrap items-center gap-2 text-meta text-muted-foreground">
        Couldn’t load this message. Its row and its sheet still work.
        <Button size="xs" icon={<RotateCw aria-hidden />} onClick={() => { onRetry(message.messageId); }}>
          Try again
        </Button>
      </p>
    );
  }
  return children;
}

/**
 * Replies inside a message, oldest first, each with who sent it and when, and
 * a lock when its payload is stored sealed; a reply's own replies sit inside
 * it. A question among them reads as any question: its answer, and its
 * context and options once opened.
 */
function Replies({ replies, ...shared }: Shared & { replies: readonly StreamMessage[] }) {
  const { now, stateOf, onRetry } = shared;
  return replies.map((reply) => (
    <div key={reply.messageId} data-testid="ship-message-reply" className="mt-2 flex flex-col border-l-2 border-border py-2 pr-2.5 pl-3">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-meta text-muted-foreground [&_svg]:size-(--size-icon-sm) [&_svg]:shrink-0">
        <CornerDownRight aria-hidden />
        <span className="font-medium text-foreground">{reply.entry.message.sender.name}</span>
        <span aria-hidden>·</span>
        <Time at={reply.entry.occurredAt} now={now} />
        {reply.card?.sealing === 'sealed' ? <SealedMark variant="icon" testId="ship-message-sealed" /> : null}
      </div>
      <Body message={reply} state={stateOf(reply.messageId)} onRetry={onRetry}>
        <Content message={reply} isReply {...shared} />
        <MessageAttachments media={reply.card?.media} />
      </Body>
      {/* A question shows its replies itself, under its answer. */}
      {reply.card?.content.kind === 'question' ? null : <Replies replies={reply.replies} {...shared} />}
    </div>
  ));
}

/**
 * One message of a ship's Timeline as a card (docs/design/ship-page, view 1):
 * who it is to or from, its delivery only when that is not acknowledged, a
 * lock when its payload is stored sealed (decision 0068, N1), the model its
 * sender stated, when, and the way to its sheet. A text shows its headline
 * and its body laid out for reading. A question shows its title and its
 * answer (the chosen option's text, the note, who answered and when, and what
 * was said on the answer) or that it waits for one; opened, its context,
 * every option and the ship's pick with why. Every reply sits inside the
 * message it answers, a question among them as any question.
 */
export function MessageCard({ message, shipId, now, stateOf, onRetry, onOpenMessage, isOpenOf, onToggle, questionTitles, isHighlighted = false, onHighlightEnd }: MessageCardProps) {
  const { card } = message;
  const shared: Shared = { now, isOpenOf, onToggle, questionTitles, onOpenMessage, stateOf, onRetry };
  const state = stateOf(message.messageId);
  const { model } = message.entry.message;
  return (
    <article
      id={`message-${message.messageId}`}
      data-testid="ship-message"
      data-state={state === 'loading' ? 'pending' : state === 'failed' ? 'failure' : 'success'}
      data-kind={card?.content.kind}
      aria-label={`Message ${message.entry.message.sender.id === shipId ? 'to' : 'from'} ${message.entry.message.sender.id === shipId && message.entry.message.recipient.kind === 'ship' ? message.entry.message.recipient.ship.name : message.entry.message.sender.name}`}
      data-highlighted={isHighlighted ? '' : undefined}
      // A jump puts the keyboard on the card it shows.
      tabIndex={-1}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) {
          onHighlightEnd?.();
        }
      }}
      className={classNames(
        'flex min-w-0 scroll-mt-20 flex-col rounded-lg border border-border bg-card px-3.5 pt-2.5 pb-3 focus-visible:outline-2 focus-visible:outline-ring',
        // Without motion the highlight stays until the next jump, so the card jumped to still stands out.
        isHighlighted ? 'animate-highlight motion-reduce:animate-none motion-reduce:bg-highlight' : undefined,
      )}
    >
      <div className="flex min-h-6 min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <Parties message={message} shipId={shipId} />
        {card?.content.kind === 'question' ? <Badge variant="outline">{card.content.question.isApproval ? 'approval request' : 'question'}</Badge> : null}
        <span className="flex-1" />
        {card?.delivery != null && card.delivery.state !== 'acknowledged' ? <DeliveryChip delivery={card.delivery} now={now} /> : null}
        {card?.sealing === 'sealed' ? <SealedMark variant="icon" testId="ship-message-sealed" /> : null}
        {model === null ? null : (
          <span title={`Model stated: ${model}`} className="inline-flex min-w-0 items-center gap-1.25 font-mono text-id text-muted-foreground max-sm:hidden [&_svg]:size-(--size-icon-sm) [&_svg]:shrink-0">
            <Sparkles aria-hidden />
            <span className="truncate">{model}</span>
          </span>
        )}
        <Time at={message.entry.occurredAt} now={now} />
        <Button size="xs" variant="ghost" isIconOnly aria-label="Open message" title="Open message" icon={<PanelRightOpen />} data-testid="ship-message-open" onClick={() => { onOpenMessage(message.messageId); }} />
      </div>
      <Body message={message} state={state} onRetry={onRetry}>
        <Content message={message} {...shared} />
        <MessageAttachments media={card?.media} />
        {card?.content.kind === 'question' ? null : <Replies replies={message.replies} {...shared} />}
      </Body>
    </article>
  );
}

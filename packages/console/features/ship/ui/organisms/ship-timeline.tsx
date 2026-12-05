import type { AccountId, MessageId, ShipId, TimelineEntry } from '@aeolus-fleet/common';
import type { ReactNode } from 'react';
import {
  Anchor,
  Archive,
  ArrowDownLeft,
  ArrowUpRight,
  Flag,
  KeyRound,
  LockKeyhole,
  LogIn,
  LogOut,
  MailCheck,
  MailMinus,
  MailX,
  MessageSquareText,
  PackageX,
  PenLine,
  RotateCw,
  ShieldAlert,
  Undo2,
  type LucideIcon,
} from 'lucide-react';

import { LoadingSkeleton, Button, classNames, InlineError } from '@aeolus-fleet/ui';
import { fullDateTime, relativeTime } from '../../../../lib/relative-time';
import { timelineSentence, type TimelineIcon, type TimelineTone } from '../../services/timeline-sentence';
import { Sentence } from '../molecules/sentence';

/** Tile icons, named for what happened. StatusBadge's icons stay its own (docs/design/conventions.md). */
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

const TONES: Record<TimelineTone, string> = {
  waiting: 'border-tone-waiting-border bg-tone-waiting-bg text-tone-waiting-fg',
  active: 'border-tone-active-border bg-tone-active-bg text-tone-active-fg',
  ok: 'border-tone-ok-border bg-tone-ok-bg text-tone-ok-fg',
  attention: 'border-tone-attention-border bg-tone-attention-bg text-tone-attention-fg',
  ended: 'border-tone-ended-border bg-tone-ended-bg text-tone-ended-fg',
};

const ROW = 'flex w-full gap-3 px-3.5 py-3 text-left';

interface ShipTimelineProps {
  /** The ship whose page this is: sentences speak from its point of view. */
  shipId: ShipId;
  /** Newest first. */
  entries: readonly TimelineEntry[];
  state: 'ready' | 'loading' | 'error';
  onRetry?: () => void;
  /** What ends the list while older events follow: Load more. */
  more?: ReactNode;
  /** The time relative times are measured from. */
  now: Date;
  /** Opens the message a row is about. */
  onOpenMessage: (messageId: MessageId) => void;
  /** The names the account app gives the accounts signed in as argo that rows name (decision 0054); a row whose account has none shows its id. */
  accountNames?: Readonly<Partial<Record<AccountId, string>>>;
  /** Current names of the recorded new owners in retirement events; ids while unavailable. */
  ownerNames?: ReadonlyMap<ShipId, string>;
}

function Row({
  entry,
  shipId,
  now,
  onOpenMessage,
  accountNames = {},
  ownerNames,
}: Pick<ShipTimelineProps, 'shipId' | 'now' | 'onOpenMessage' | 'accountNames' | 'ownerNames'> & { entry: TimelineEntry }) {
  const { parts, tone, icon } = timelineSentence(entry, { shipId, ownerNames });
  const Icon = ICONS[icon];
  const at = new Date(entry.occurredAt);
  const content = (
    <>
      <span
        aria-hidden
        className={classNames(
          'flex size-7 shrink-0 items-center justify-center rounded-md border [&_svg]:size-(--size-icon-sm)',
          TONES[tone],
        )}
      >
        <Icon />
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <Sentence parts={parts} className="text-body text-foreground wrap-anywhere max-sm:text-body-touch" />
        <span className="text-meta text-muted-foreground">
          <time dateTime={entry.occurredAt} title={fullDateTime(at)} className="tabular-nums">
            {relativeTime(at, now)}
          </time>
          {entry.signedInAccountId === null ? null : (
            <span data-testid="ship-timeline-account">
              {' · by '}
              {accountNames[entry.signedInAccountId] ?? entry.signedInAccountId}
            </span>
          )}
        </span>
      </span>
    </>
  );
  const { message } = entry;
  return (
    <li data-testid="ship-timeline-entry" data-type={entry.type} className="border-b border-border last:border-b-0">
      {message ? (
        <button
          type="button"
          className={classNames(ROW, 'transition-colors duration-(--duration-fast) hover:bg-accent')}
          onClick={() => {
            onOpenMessage(message.id);
          }}
        >
          {content}
        </button>
      ) : (
        <div className={ROW}>{content}</div>
      )}
    </li>
  );
}

/**
 * Every change to a ship, newest first (docs/design/png/ShipTimeline.png):
 * messages in and out, claims, releases, prompts. Each row: a tone tile with
 * its icon, one sentence with the parties as ShipName, and the time, then
 * the account signed in as argo when argo did it. A row about a message
 * opens it.
 */
export function ShipTimeline({ shipId, entries, state, onRetry, more, now, onOpenMessage, accountNames, ownerNames }: ShipTimelineProps) {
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
  return (
    <div data-testid="ship-timeline" className="overflow-hidden rounded-lg border border-border bg-card">
      <ol aria-label="Timeline">
        {entries.map((entry) => (
          <Row key={entry.id} entry={entry} shipId={shipId} now={now} onOpenMessage={onOpenMessage} accountNames={accountNames} ownerNames={ownerNames} />
        ))}
      </ol>
      {more}
      {entries.length <= 1 && !more ? (
        <p className="border-t border-border px-3.5 py-3 text-center text-meta text-muted-foreground first:border-t-0">
          Nothing else yet. Claims, releases and messages appear here as they happen.
        </p>
      ) : null}
    </div>
  );
}

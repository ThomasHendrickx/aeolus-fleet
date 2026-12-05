import type { DeliveryId, ShipStatus, StuckCause } from '@aeolus-fleet/common';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { LoadingSkeleton, Button, Checkbox, EmptyState, InlineError, Badge, StatusBadge, statusLabel } from '@aeolus-fleet/ui';
import { duration, relativeTime, shortDateTime } from '../../../../lib/relative-time';
import { CAUSE_SENTENCES, messagePathOn, nextStepOf, placeName, waitMinutes, type StuckPlace } from '../../services/health-view';
import { WaitStrip } from '../molecules/wait-strip';

/** What the drill-down shows of a stuck ship besides the health read. */
export interface DrilldownShip {
  status: ShipStatus;
  type: string;
  lastSeenAt: string | null;
}

/** What a row shows of a stuck delivery's message, once read. */
export interface DrilldownMessage {
  preview: string;
  sender: { id: string; name: string };
  isPing: boolean;
}

interface StuckDrilldownProps {
  cause: StuckCause;
  state: 'loading' | 'error' | 'ready';
  places: readonly StuckPlace[];
  ships: ReadonlyMap<string, DrilldownShip>;
  messages: ReadonlyMap<string, DrilldownMessage>;
  onRetry: () => void;
  /** Resend and Dismiss, on an undeliverable delivery; none for a viewer. */
  onResend?: (deliveryId: DeliveryId) => void;
  onDismiss?: (deliveryId: DeliveryId) => void;
  pendingIds: ReadonlySet<DeliveryId>;
  selectedIds?: ReadonlySet<DeliveryId>;
  onSelect?: (deliveryId: DeliveryId, isSelected: boolean) => void;
  onSelectAll?: (isSelected: boolean) => void;
  onDismissSelected?: () => void;
  onResendSelected?: () => void;
  failures?: ReadonlyMap<DeliveryId, string>;
  isActing?: boolean;
  /** Load more, after the places shown, when more follow; none when they are all. */
  more?: ReactNode;
  now: Date;
}

const STATE_BADGES = { pending: 'pending', received: 'received', handed: 'handed', undeliverable: 'undeliverable' } as const;

function PlaceHeader({ place, ship, now }: { place: StuckPlace; ship: DrilldownShip | undefined; now: Date }) {
  const where = place.place;
  const step = place.cause === 'undeliverable' ? null : nextStepOf(place);
  return (
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-2">
        <h2 className="flex flex-wrap items-center gap-2 text-section font-semibold text-foreground">
          {where.kind === 'ship' ? where.ship.name : <Badge variant="type">{where.type}</Badge>}
          {ship !== undefined && <StatusBadge status={ship.status} />}
          {ship !== undefined && <Badge variant="type">{ship.type}</Badge>}
        </h2>
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-meta">
          {where.kind === 'ship' && ship?.lastSeenAt != null && (
            <div>
              <dt className="text-muted-foreground">Session last seen</dt>
              <dd className="text-foreground" title={shortDateTime(new Date(ship.lastSeenAt))}>
                {relativeTime(new Date(ship.lastSeenAt), now)}
              </dd>
            </div>
          )}
          {where.kind === 'ship' && where.machine !== null && (
            <div>
              <dt className="text-muted-foreground">Machine</dt>
              <dd className="text-foreground">
                {where.machine.name}
                {where.machine.lastSeenAt !== null && ` · last seen ${relativeTime(new Date(where.machine.lastSeenAt), now)}`}
              </dd>
            </div>
          )}
          {where.kind === 'type' && (
            <div>
              <dt className="text-muted-foreground">Sent to</dt>
              <dd className="text-foreground">Any ship of type {where.type}</dd>
            </div>
          )}
        </dl>
      </div>
      {step !== null && (
        <Button variant="secondary" size="sm" nativeButton={false} render={<Link href={step.href} />} className="max-sm:h-(--size-control-touch) max-sm:w-full" data-testid="drilldown-next-step">
          {step.label}
        </Button>
      )}
    </header>
  );
}

/**
 * One cause opened (mock-up A, drill-down): per place, the facts that
 * explain it and its one next step, then its deliveries one by one, with
 * the message, how long on the shared scale, since when and the state each
 * waits in. An undeliverable one offers Resend (never a ping) and Dismiss.
 */
export function StuckDrilldown({ cause, state, places, ships, messages, onRetry, onResend, onDismiss, pendingIds, selectedIds, onSelect, onSelectAll, onDismissSelected, onResendSelected, failures, isActing = false, more, now }: StuckDrilldownProps) {
  if (state === 'error') {
    return <InlineError variant="page" title="Couldn’t load the stuck deliveries" description="Nothing changed in the fleet. The page tries again by itself." onRetry={onRetry} />;
  }
  if (state === 'loading') {
    return <LoadingSkeleton variant="cards" rows={2} label="Loading the stuck deliveries" />;
  }
  if (places.length === 0) {
    return (
      <div className="flex flex-col gap-3" data-state={isActing ? 'pending' : 'idle'}>
        {isActing && <p role="status" className="text-meta text-muted-foreground">Processing selected deliveries…</p>}
        <EmptyState
          title={more ? 'Nothing in the places shown' : `Nothing ${statusLabel(cause).toLowerCase()}`}
          description={more ? 'Load more to see the other places.' : 'No delivery is stuck for this cause now.'}
          action={more ? undefined : (
            <Button variant="secondary" nativeButton={false} render={<Link href="/fleet-health" />}>
              <ArrowLeft aria-hidden />
              Back to Health
            </Button>
          )}
        />
        {more}
      </div>
    );
  }
  const deliveries = places.flatMap((place) => place.deliveries);
  const selected = deliveries.filter((delivery) => selectedIds?.has(delivery.deliveryId));
  const canResendSelected = selected.length > 0 && selected.every((delivery) => messages.get(delivery.messageId)?.isPing === false);
  return (
    <div data-testid="drilldown" className="flex flex-col gap-5 max-sm:gap-3.5">
      <p className="text-body text-muted-foreground max-sm:text-body-touch">{CAUSE_SENTENCES[cause]}</p>
      {cause === 'undeliverable' && onSelectAll !== undefined && (
        <div className="flex flex-wrap items-center gap-3" data-state={isActing ? 'pending' : 'idle'}>
          <div className="flex items-center gap-2 text-body">
            <Checkbox id="drilldown-select-all" checked={selected.length > 0 && selected.length === deliveries.length} onCheckedChange={onSelectAll} disabled={isActing} data-testid="drilldown-select-all" />
            <label htmlFor="drilldown-select-all">Select all shown</label>
          </div>
          <span className="text-meta text-muted-foreground" aria-live="polite">{selected.length} selected</span>
          {isActing && <span role="status" className="text-meta text-muted-foreground">Processing selected deliveries…</span>}
          <Button size="sm" variant="secondary" disabled={isActing || !canResendSelected} onClick={onResendSelected} data-testid="drilldown-resend-selected">Resend selected</Button>
          <Button size="sm" variant="secondary" disabled={isActing || selected.length === 0} onClick={onDismissSelected} data-testid="drilldown-dismiss-selected">Dismiss selected</Button>
          {selected.length > 0 && !canResendSelected && <span className="text-meta text-muted-foreground">Resend is available for messages, not pings or messages still loading.</span>}
        </div>
      )}
      {places.map((place) => {
        const ship = place.place.kind === 'ship' ? ships.get(place.place.ship.id) : undefined;
        return (
          <section
            key={place.place.kind === 'ship' ? place.place.ship.id : place.place.type}
            aria-label={placeName(place.place)}
            data-testid="drilldown-place"
            className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3"
          >
            <PlaceHeader place={place} ship={ship} now={now} />
            <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto_auto] gap-x-4 max-sm:grid-cols-1">
              <div className="col-span-4 grid grid-cols-subgrid border-b border-border pb-2 text-caption font-medium text-muted-foreground max-sm:hidden">
                <span>Message</span>
                <span>How long (1 min to 7 d)</span>
                <span>Since</span>
                <span>State</span>
              </div>
              <ul className="col-span-4 grid grid-cols-subgrid divide-y divide-border max-sm:col-span-1">
                {place.deliveries.map((delivery) => {
                  const message = messages.get(delivery.messageId);
                  const opensOn = place.place.kind === 'ship' ? place.place.ship.id : message?.sender.id;
                  const isPending = pendingIds.has(delivery.deliveryId);
                  return (
                    <li key={delivery.deliveryId} data-testid="drilldown-row" data-delivery-id={delivery.deliveryId} className="col-span-4 grid grid-cols-subgrid items-center gap-y-2 py-3 max-sm:col-span-1">
                      <div className="flex min-w-0 flex-col gap-0.5">
                        {delivery.state === 'undeliverable' && onSelect !== undefined && (
                          <Checkbox aria-label={message === undefined ? `Select delivery to ${placeName(place.place)} (message loading)` : `Select delivery: ${message.preview} from ${message.sender.name}`} checked={selectedIds?.has(delivery.deliveryId) ?? false} onCheckedChange={(isSelected) => { onSelect(delivery.deliveryId, isSelected); }} disabled={isActing} data-testid="drilldown-select" />
                        )}
                        {opensOn === undefined ? (
                          <span className="truncate text-body text-foreground">{message?.preview ?? '…'}</span>
                        ) : (
                          <Link href={messagePathOn(opensOn, delivery.messageId)} className="truncate text-body text-foreground hover:underline" data-testid="drilldown-open">
                            {message === undefined ? 'Open the message' : message.preview}
                          </Link>
                        )}
                        {message !== undefined && <span className="text-meta text-muted-foreground">from {message.sender.name}</span>}
                        {failures?.get(delivery.deliveryId) !== undefined && <span role="alert" className="text-meta text-destructive-text">{failures.get(delivery.deliveryId)}</span>}
                      </div>
                      <WaitStrip waits={[waitMinutes(delivery.since, now)]} label={`Waiting ${duration(new Date(delivery.since), now)}`} />
                      <span className="text-meta tabular-nums text-muted-foreground" title={shortDateTime(new Date(delivery.since))}>
                        {shortDateTime(new Date(delivery.since))} · {duration(new Date(delivery.since), now)}
                      </span>
                      <span className="flex flex-wrap items-center gap-2">
                        <StatusBadge status={STATE_BADGES[delivery.state]} />
                        {delivery.state === 'undeliverable' && onResend !== undefined && message !== undefined && !message.isPing && (
                          <Button variant="secondary" size="xs" disabled={isPending || isActing} onClick={() => { onResend(delivery.deliveryId); }} data-testid="drilldown-resend" className="max-sm:h-(--size-control-touch)">
                            Resend
                          </Button>
                        )}
                        {delivery.state === 'undeliverable' && onDismiss !== undefined && (
                          <Button variant="ghost" size="xs" disabled={isPending || isActing} onClick={() => { onDismiss(delivery.deliveryId); }} data-testid="drilldown-dismiss" className="max-sm:h-(--size-control-touch)">
                            Dismiss
                          </Button>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>
        );
      })}
      {more}
    </div>
  );
}

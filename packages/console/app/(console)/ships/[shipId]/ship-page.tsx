'use client';

import type { MessageId, Party, ShipId } from '@aeolus-fleet/common';
import { useRouter } from 'next/navigation';
import { startTransition, useOptimistic, useState } from 'react';

import { Tabs, TabsContent, TabsCount, TabsList, TabsTrigger } from '@aeolus-fleet/ui';

import { ComposeMessage } from '../../../../features/compose/organisms/compose-message';
import { ShipCrewRequest } from '../../../../features/ship/state/ship-crew-request';
import { ShipSquadron } from '../../../../features/ship/state/ship-squadron';
import { ShipActions } from '../../../../features/ship-actions/state/ship-actions';
import { NewCrewLineFlow } from '../../../../features/squadrons/state/get-new-crew-line';
import { ShipHeader } from '../../../../features/ship/ui/organisms/ship-header';
import { ShipSetup } from '../../../../features/ship/ui/organisms/ship-setup';
import { ShipWayLines } from '../../../../features/ship/ui/molecules/ship-way-lines';
import { deliveryWayLines } from '../../../../features/ship/services/ship-way';
import { gatewayReaderOf, gatewayShipOf } from '../../../../features/ship/services/gateway-reader';
import { ShipPageLabels } from '../../../../features/ship/state/ship-page-labels';
import { ShipPagePermissions } from '../../../../features/ship/state/ship-page-permissions';
import { ShipPageOwner } from '../../../../features/ship/state/ship-page-owner';
import { ShipTimeline } from '../../../../features/ship/ui/organisms/ship-timeline';
import { MessageDeliveries } from '../../../../features/ship/ui/organisms/message-deliveries';
import { LoadMore } from '../../../../components/molecules/load-more';
import { HistoryKeptFrom } from '../../../../components/molecules/history-kept-from';
import { useFleetLimits } from '../../../../lib/fleet-limits';
import { useMessageJump } from '../../../../features/ship/hooks/use-message-jump';
import { useShipMessageCards } from '../../../../features/ship/hooks/use-ship-message-cards';
import { useShipSchedules } from '../../../../features/ship/hooks/use-ship-schedules';
import { useSignedInAccountNames } from '../../../../features/ship/hooks/use-signed-in-account-names';
import { useTimelineOwnerNames } from '../../../../features/ship/hooks/use-timeline-owner-names';
import { DetailPage } from '../../../../components/organisms/detail-page';
import { useConsoleFrame } from '../../../../lib/console-frame';
import { statusChangedAt } from '../../../../lib/crew-request';
import { lazyDialog } from '../../../../lib/lazy-dialog';
import { useAccess } from '../../../../lib/access';
import { trpcErrorCode } from '../../../../lib/errors';
import { useLiveFleet } from '../../../../lib/live-fleet';
import { useNow } from '../../../../lib/now';
import { useSessionFleetId } from '../../../../lib/session-fleet-id';
import { usePluginShipIds } from '../../../../lib/plugin-ships';
import { useGatewaySettings } from '../../../../lib/gateway';
import { useFleetSealing } from '../../../../lib/sealing';
import { useSignInWhenSessionEnds } from '../../../../lib/session';
import { useMessage, useMessageDeliveries, useShip, useShipOpenQuestions, useShipTimeline, useShipWay } from '../../../../lib/ship';
import type { ShipMessageCard } from '../../../../lib/ship-message-card';
import { useSquadrons } from '../../../../lib/squadrons-api';
import { NotHandled } from './not-handled';
import { useMachines, useTrierarchPluginSettings } from '../../../../lib/trierarch-plugin';
import { shipsInSquadrons } from '../../../../lib/squadrons-view';
import { usageLinkOf } from '../../../../lib/usage-link';
import { openQuestionsOf, shipNeedsOf, type NeedTarget } from '../../../../features/ship/services/ship-needs';
import { shipProblemsOf } from '../../../../features/ship/services/ship-problem';
import { SHIP_TABS, shipTabOf, type ShipTab } from '../../../../features/ship/services/ship-tab';
import type { TimelineCategory } from '../../../../features/ship/services/timeline-category';
import { showValueOf } from '../../../../features/ship/services/timeline-filter';
import { streamMessageIds, timelineStream, type StreamFilter } from '../../../../features/ship/services/timeline-stream';
import { ShipPageSchedules } from '../../../../features/ship/state/ship-page-schedules';

// Dialogs load when first opened, not with the page.
const MessageSheet = lazyDialog(() => import('../../../../features/ship/ui/organisms/message-sheet').then((module) => module.MessageSheet), (props) => props.isOpen);

/** The ship page's view, kept in the URL: its tab, the open message and the Timeline's filter. */
export interface ShipPageView {
  tab: ShipTab;
  messageId?: MessageId;
  /** The kinds Show keeps; none for every kind. */
  categories: readonly TimelineCategory[];
  /** The ship With keeps. */
  withShipId?: ShipId;
}

function pathOf(shipId: ShipId, view: ShipPageView): string {
  const params = new URLSearchParams();
  if (view.tab !== SHIP_TABS.timeline) {
    params.set('tab', view.tab);
  }
  if (view.messageId !== undefined) {
    params.set('message', view.messageId);
  }
  const show = showValueOf(view.categories);
  if (show !== undefined) {
    params.set('show', show);
  }
  if (view.withShipId !== undefined) {
    params.set('with', view.withShipId);
  }
  const query = params.toString();
  return query === '' ? `/ships/${shipId}` : `/ships/${shipId}?${query}`;
}

/**
 * A ship's page, live (docs/design/ship-page): its header with its report in
 * full, then its tabs. The Timeline is one stream of its messages as cards
 * and its events between them, each card opening in the MessageSheet with
 * its delivery history; Schedules, for a session that manages the fleet;
 * and Setup, what sets the ship up. Under the Timeline, where the fleet's
 * kept history begins. The tab, the open message and the Timeline's filter
 * live in the URL, parsed on the web app's server (page.tsx).
 */
export function ShipPageFor({ shipId, view }: { shipId: ShipId; view: ShipPageView }) {
  const router = useRouter();
  const now = useNow();
  const viewerFleetId = useSessionFleetId();
  const pluginShipIds = usePluginShipIds();
  // The view shows at once; the URL follows.
  const [shown, setShown] = useOptimistic(view);
  const { tab, messageId } = shown;

  const ship = useShip(shipId);
  const timeline = useShipTimeline(shipId);
  const entries = timeline.items ?? [];
  const accountNames = useSignedInAccountNames(entries);
  const ownerNames = useTimelineOwnerNames(entries);
  // The questions it asked that wait come from a read of their own: one asked before the events loaded so far still counts.
  const asked = useShipOpenQuestions(shipId);
  const askedMessageIds = (asked.data?.items ?? []).map(({ messageId }) => messageId);
  const cardReads = useShipMessageCards([...new Set([...streamMessageIds(entries, shipId), ...askedMessageIds])]);
  const message = useMessage(messageId);
  // Only a send to a label lists its deliveries; each other message has one, on its way.
  const deliveries = useMessageDeliveries((message.data?.recipient.kind === 'label' || message.data?.recipient.kind === 'meeting') ? message.data.id : undefined);
  const way = useShipWay(shipId);
  const sealing = useFleetSealing();
  const gateway = useGatewaySettings();
  const keptFrom = useFleetLimits().data?.retention.keptFrom ?? null;
  const machines = useMachines();
  const plugin = useTrierarchPluginSettings();
  const liveFleet = useLiveFleet();
  const frame = useConsoleFrame();
  const squadrons = useSquadrons();
  const access = useAccess();
  const jump = useMessageJump();
  const [replyTo, setReplyTo] = useState<{ messageId: MessageId; sender: Party }>();
  const [openKeys, setOpenKeys] = useState<ReadonlySet<string>>(new Set());

  // A ship the session does not read whole shows as one it cannot find (decision 0034).
  const isNotFound = trpcErrorCode(ship.error) === 'NOT_FOUND' || ship.data === null;
  const isRemoved = ship.data?.removedAt != null;
  // Listing schedules needs fleet:manage (0062). A removed ship's schedules are gone (0070).
  const canShowSchedules = ship.data != null && !isRemoved && access.canManage;
  const schedules = useShipSchedules(shipId, canShowSchedules);
  useSignInWhenSessionEnds([ship.error, timeline.error, asked.error, message.error, deliveries.error, schedules.error, liveFleet.error]);

  const show = (next: ShipPageView) => {
    startTransition(() => {
      setShown(next);
      router.replace(pathOf(shipId, next), { scroll: false });
    });
  };
  const openMessageAt = (id: MessageId) => {
    show({ ...shown, messageId: id });
  };

  // argo's own side is this console; a ship no session crews has none.
  const isSessionCrewed = ship.data?.kind === 'agent' || ship.data?.kind === 'trierarch';
  const shipWay = isSessionCrewed ? way.data : undefined;
  const hasTrierarchs = plugin.data !== undefined && plugin.data.state !== 'none';
  // In a sealed fleet, a ship the gateway reads says so (decision 0068, B19); nothing until the sealing is read.
  const gatewayReader = ship.data
    ? gatewayReaderOf({
        isSealed: sealing.data !== undefined && sealing.data.state !== 'none',
        ship: ship.data,
        leaseBy: way.data?.lease?.by ?? null,
        gateway: gatewayShipOf(gateway.data),
      })
    : undefined;
  // A ship in a squadron sits below it: Squadrons, then its squadron.
  const inSquadron = shipsInSquadrons(squadrons.data ?? []).get(shipId);
  // A removed ship keeps its name, type and dates alone (docs/design/retired-ships, screen 2): none of its setup is left to show.
  const canShowSetup = !isRemoved;
  const shownTab = (tab === SHIP_TABS.schedules && !canShowSchedules) || (tab === SHIP_TABS.setup && !canShowSetup) ? SHIP_TABS.timeline : tab;

  const cards = new Map<MessageId, ShipMessageCard>();
  for (const [id, read] of cardReads) {
    if (read.card !== undefined) {
      cards.set(id, read.card);
    }
  }
  const filter: StreamFilter = { categories: new Set(shown.categories), withShipId: shown.withShipId ?? null };
  const stream = timelineStream(entries, { shipId, cards, isWorking: shipWay?.lease?.turn?.turn === 'busy', filter, ownerNames });
  const problems = ship.data ? shipProblemsOf(ship.data, { way: shipWay, crewStatusChangedAt: statusChangedAt(entries), now }) : [];
  // Its card tells a question from an approval request: the chips count them once every card is read, or its read failed.
  const hasReadAskedCards = askedMessageIds.every((id) => cardReads.get(id)?.card !== undefined || cardReads.get(id)?.isFailed === true);
  const openQuestions = hasReadAskedCards ? openQuestionsOf(asked.data?.items ?? [], cards) : [];
  const needs = ship.data
    ? shipNeedsOf({ way: shipWay, openQuestions, hasMoreOpenQuestions: asked.data?.nextCursor != null, openApprovals: ship.data.crewRequest?.approvals?.open ?? 0, now })
    : [];

  /** Shows the card a message sits in: the Timeline, its filter cleared, the card opened and scrolled to. A message the events loaded so far do not hold opens in its sheet. */
  const jumpToMessage = (id: MessageId) => {
    const cardId = stream.cardOf.get(id);
    if (cardId === undefined) {
      openMessageAt(id);
      return;
    }
    setOpenKeys((open) => new Set([...open, cardId]));
    jump.jumpTo(cardId);
    if (shownTab !== SHIP_TABS.timeline || stream.isFiltering) {
      show({ tab: SHIP_TABS.timeline, messageId, categories: [] });
    }
  };
  const jumpTo = (target: NeedTarget) => {
    if (target.kind === 'setup') {
      show({ ...shown, tab: SHIP_TABS.setup });
    } else {
      jumpToMessage(target.messageId);
    }
  };

  return (
    <DetailPage
      switcher={frame.switcher}
      switcherState={frame.switcherState}
      account={frame.account}
      onCompose={frame.onCompose}
      onSearch={frame.onSearch}
      banner={frame.banner}
      title={ship.data?.name ?? 'Ship'}
      parents={
        inSquadron && !isRemoved
          ? [
              { href: '/squadrons', label: 'Squadrons' },
              { href: `/squadrons/${inSquadron.squadronId}`, label: inSquadron.squadronId },
            ]
          : [{ href: '/', label: 'Fleet overview' }]
      }
      live={liveFleet.live}
      header={
        <>
        <ShipHeader
          ship={ship.data ?? undefined}
          shipId={shipId}
          state={isNotFound ? 'not-found' : ship.data ? 'ready' : 'loading'}
          now={now}
          viewerFleetId={viewerFleetId}
          actions={ship.data ? <ShipActions ship={ship.data} compose={ComposeMessage} crewLineFlow={NewCrewLineFlow} isCrewActionPrimary={problems.length > 0} /> : undefined}
          isPluginShip={pluginShipIds.has(shipId)}
          servedBy={way.data?.lease?.by}
          hasTrierarchs={hasTrierarchs}
          {...(hasTrierarchs ? { usageHref: usageLinkOf({ ship: shipId }) } : {})}
          gatewayReader={gatewayReader}
          problems={problems}
          needs={needs}
          onJump={jumpTo}
        />
        {isNotFound || isRemoved ? null : <ShipSquadron shipId={shipId} now={now} />}
        {isNotFound || isRemoved ? null : <NotHandled shipId={shipId} />}
        </>
      }
      sheet={
        <MessageSheet
          message={message.data}
          messageId={messageId}
          state={trpcErrorCode(message.error) === 'NOT_FOUND' ? 'not-found' : message.data ? 'ready' : 'loading'}
          isOpen={messageId !== undefined}
          now={now}
          machines={machines.data ?? []}
          deliveries={
            <MessageDeliveries
              deliveries={deliveries.items ?? []}
              state={deliveries.isFailed ? 'error' : deliveries.items ? 'ready' : 'loading'}
              onRetry={deliveries.retry}
              more={
                deliveries.hasMore ? (
                  <LoadMore what="more deliveries" isLoading={deliveries.isLoadingMore} isFailed={deliveries.isLoadMoreFailed} onLoad={deliveries.loadMore} area="message-deliveries" />
                ) : null
              }
              now={now}
            />
          }
          onOpenMessage={openMessageAt}
          onOpenChange={(isOpen) => {
            if (!isOpen) {
              show({ ...shown, messageId: undefined });
            }
          }}
          onReply={
            ship.data != null && !isRemoved && access.canSend
              ? (replied) => {
                  setReplyTo({ messageId: replied.id, sender: replied.sender });
                }
              : undefined
          }
        />
      }
    >
      <>
      {isNotFound ? null : (
        <Tabs
          value={shownTab}
          onValueChange={(value) => {
            show({ ...shown, tab: shipTabOf(typeof value === 'string' ? value : undefined) });
          }}
        >
          <TabsList variant="line" aria-label={`${ship.data?.name ?? 'Ship'} page`}>
            <TabsTrigger variant="line" value={SHIP_TABS.timeline} data-testid="ship-tab-timeline">
              Timeline
            </TabsTrigger>
            {canShowSchedules ? (
              <TabsTrigger variant="line" value={SHIP_TABS.schedules} data-testid="ship-tab-schedules">
                Schedules
                {schedules.items === undefined ? null : (
                  <TabsCount
                    data-testid="ship-tab-schedules-count"
                    aria-label={`${String(schedules.items.length)}${schedules.hasMore ? ' or more' : ''} schedules`}
                    // Nothing scheduled reads muted; a count of the page loaded and "+" while older schedules follow.
                    className={schedules.items.length === 0 ? 'group-data-active/tab:text-muted-foreground' : 'text-foreground in-data-[variant=line]:w-auto in-data-[variant=line]:min-w-5 in-data-[variant=line]:px-1.5'}
                  >
                    {schedules.items.length}
                    {schedules.hasMore ? '+' : ''}
                  </TabsCount>
                )}
              </TabsTrigger>
            ) : null}
            {canShowSetup ? (
              <TabsTrigger variant="line" value={SHIP_TABS.setup} data-testid="ship-tab-setup">
                Setup
              </TabsTrigger>
            ) : null}
          </TabsList>
          <TabsContent value={SHIP_TABS.timeline}>
            <div className="flex flex-col gap-3">
            <ShipTimeline
              shipId={shipId}
              stream={stream}
              state={timeline.isFailed ? 'error' : timeline.items ? 'ready' : 'loading'}
              onRetry={timeline.retry}
              more={
                timeline.hasMore ? (
                  <LoadMore what="older events" isLoading={timeline.isLoadingMore} isFailed={timeline.isLoadMoreFailed} onLoad={timeline.loadMore} area="ship-timeline" />
                ) : null
              }
              now={now}
              onOpenMessage={openMessageAt}
              onJump={jumpToMessage}
              filter={filter}
              onFilterChange={(next) => {
                show({ ...shown, categories: [...next.categories], withShipId: next.withShipId ?? undefined });
              }}
              cardStateOf={(id) => {
                const read = cardReads.get(id);
                return read?.card !== undefined ? 'ready' : read?.isFailed ? 'failed' : 'loading';
              }}
              onRetryCard={(id) => {
                cardReads.get(id)?.retry();
              }}
              openKeys={openKeys}
              onToggle={(key) => {
                setOpenKeys((open) => new Set(open.has(key) ? [...open].filter((each) => each !== key) : [...open, key]));
              }}
              highlightedId={jump.highlightedId}
              onHighlightEnd={jump.endHighlight}
              accountNames={accountNames}
              ownerNames={ownerNames}
              isShipRemoved={isRemoved}
            />
            <HistoryKeptFrom keptFrom={keptFrom} area="ship-timeline" />
            </div>
          </TabsContent>
          {canShowSchedules ? (
            <TabsContent value={SHIP_TABS.schedules}>
              <ShipPageSchedules shipId={shipId} now={now} onOpenMessage={openMessageAt} />
            </TabsContent>
          ) : null}
          {canShowSetup ? (
          <TabsContent value={SHIP_TABS.setup}>
            <ShipSetup
              ship={ship.data ?? undefined}
              now={now}
              viewerFleetId={viewerFleetId}
              servedBy={way.data?.lease?.by}
              crewRequest={
                ship.data ? (
                  <ShipCrewRequest
                    ship={ship.data}
                    timeline={entries}
                    now={now}
                    servedBy={way.data?.lease?.by}
                    {...(shipWay?.lease ? { deliveryWay: <ShipWayLines lines={deliveryWayLines(shipWay, { now, machines: machines.data ?? [] })} /> } : {})}
                  />
                ) : undefined
              }
              owner={ship.data && ship.data.ownerShipId !== null ? <ShipPageOwner ship={ship.data} /> : undefined}
              permissions={ship.data ? <ShipPagePermissions ship={ship.data} /> : undefined}
              labels={ship.data ? <ShipPageLabels ship={ship.data} /> : undefined}
            />
          </TabsContent>
          ) : null}
        </Tabs>
      )}
      <ComposeMessage
        isOpen={replyTo !== undefined}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setReplyTo(undefined);
          }
        }}
        replyTo={replyTo}
      />
      </>
    </DetailPage>
  );
}

'use client';

import type { MessageId, Party, ShipId } from '@aeolus-fleet/common';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@aeolus-fleet/ui';

import { ComposeMessage } from '../../../../features/compose/organisms/compose-message';
import { MessageThreads } from '../../../../features/ship/ui/organisms/message-threads';
import { ShipCrewRequest } from '../../../../features/ship/state/ship-crew-request';
import { ShipSquadron } from '../../../../features/ship/state/ship-squadron';
import { ShipActions } from '../../../../features/ship-actions/organisms/ship-actions';
import { NewCrewLineFlow } from '../../../../features/squadrons/state/get-new-crew-line';
import { ShipHeader } from '../../../../features/ship/ui/organisms/ship-header';
import { ShipWayLines } from '../../../../features/ship/ui/molecules/ship-way-lines';
import { shipWayView } from '../../../../features/ship/services/ship-way';
import { sessionComputerOf } from '../../../../features/ship/services/session-computer';
import { gatewayReaderOf, gatewayShipOf } from '../../../../features/ship/services/gateway-reader';
import { ShipPageLabels } from '../../../../features/ship/state/ship-page-labels';
import { ShipPagePermissions } from '../../../../features/ship/state/ship-page-permissions';
import { ShipPageOwner } from '../../../../features/ship/state/ship-page-owner';
import { ShipTimeline } from '../../../../features/ship/ui/organisms/ship-timeline';
import { MessageDeliveries } from '../../../../features/ship/ui/organisms/message-deliveries';
import { LoadMore } from '../../../../components/molecules/load-more';
import { HistoryKeptFrom } from '../../../../components/molecules/history-kept-from';
import { useFleetLimits } from '../../../../lib/fleet-limits';
import { useSignedInAccountNames } from '../../../../features/ship/hooks/use-signed-in-account-names';
import { useTimelineOwnerNames } from '../../../../features/ship/hooks/use-timeline-owner-names';
import { DetailPage } from '../../../../components/organisms/detail-page';
import { useConsoleFrame } from '../../../../lib/console-frame';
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
import { useMessage, useMessageDeliveries, useShip, useShipMessages, useShipTimeline, useShipWay } from '../../../../lib/ship';
import { useSquadrons } from '../../../../lib/squadrons-api';
import { NotHandled } from './not-handled';
import { useMachines } from '../../../../lib/trierarch-plugin';
import { shipsInSquadrons } from '../../../../lib/squadrons-view';
import { SHIP_TABS, shipTabOf, type ShipTab } from '../../../../features/ship/services/ship-tab';
import { ShipPageSchedules } from '../../../../features/ship/state/ship-page-schedules';

// Dialogs load when first opened, not with the page.
const MessageSheet = lazyDialog(() => import('../../../../features/ship/ui/organisms/message-sheet').then((module) => module.MessageSheet), (props) => props.isOpen);

/** The ship page's view in the URL: its tab and the open message. */
function pathOf(shipId: ShipId, view: { tab: ShipTab; messageId?: MessageId }): string {
  const params = new URLSearchParams();
  if (view.tab !== SHIP_TABS.timeline) {
    params.set('tab', view.tab);
  }
  if (view.messageId !== undefined) {
    params.set('message', view.messageId);
  }
  const query = params.toString();
  return query === '' ? `/ships/${shipId}` : `/ships/${shipId}?${query}`;
}

/**
 * A ship's page, live: its header, its timeline from the event log and its
 * messages grouped into threads, each opening in the MessageSheet with its
 * delivery history, and, for a session that manages the fleet, its schedules.
 * Under the timeline and the threads, where the fleet's kept history begins.
 * The tab and the open message live in the URL, parsed on the web app's
 * server (page.tsx).
 */
export function ShipPageFor({ shipId, tab, messageId }: { shipId: ShipId; tab: ShipTab; messageId?: MessageId }) {
  const router = useRouter();
  const now = useNow();
  const viewerFleetId = useSessionFleetId();
  const pluginShipIds = usePluginShipIds();

  const ship = useShip(shipId);
  const timeline = useShipTimeline(shipId);
  const accountNames = useSignedInAccountNames(timeline.items ?? []);
  const ownerNames = useTimelineOwnerNames(timeline.items ?? []);
  const messages = useShipMessages(shipId);
  const message = useMessage(messageId);
  // Only a send to a label lists its deliveries; each other message has one, on its way.
  const deliveries = useMessageDeliveries((message.data?.recipient.kind === 'label' || message.data?.recipient.kind === 'meeting') ? message.data.id : undefined);
  const way = useShipWay(shipId);
  const sealing = useFleetSealing();
  const gateway = useGatewaySettings();
  const keptFrom = useFleetLimits().data?.retention.keptFrom ?? null;
  const machines = useMachines();
  const liveFleet = useLiveFleet();
  const frame = useConsoleFrame();
  const squadrons = useSquadrons();
  const access = useAccess();
  const [replyTo, setReplyTo] = useState<{ messageId: MessageId; sender: Party }>();
  useSignInWhenSessionEnds([ship.error, timeline.error, messages.error, message.error, deliveries.error, liveFleet.error]);

  const show = (view: { tab: ShipTab; messageId?: MessageId }) => {
    router.replace(pathOf(shipId, view), { scroll: false });
  };
  const openMessageAt = (id: MessageId) => {
    show({ tab, messageId: id });
  };

  // A ship the session does not read whole shows as one it cannot find (decision 0034).
  const isNotFound = trpcErrorCode(ship.error) === 'NOT_FOUND' || ship.data === null;
  const isRemoved = ship.data?.removedAt != null;
  // argo's own side is this console; a ship no session crews has none.
  const wayView = way.data && (ship.data?.kind === 'agent' || ship.data?.kind === 'trierarch') ? shipWayView(way.data, { now, machines: machines.data ?? [] }) : undefined;
  // In a sealed fleet, a ship the gateway reads says so (decision 0068, B19); nothing until the sealing is read.
  const gatewayReader = ship.data
    ? gatewayReaderOf({
        isSealed: sealing.data !== undefined && sealing.data.state !== 'none',
        ship: ship.data,
        leaseBy: way.data?.lease?.by ?? null,
        gateway: gatewayShipOf(gateway.data),
      })
    : undefined;
  // One computer, one name (#2152): the trierarch's, where the lease says one serves the session.
  const sessionComputer = ship.data ? sessionComputerOf(ship.data, way.data?.lease?.by ?? null) : null;
  // A ship in a squadron sits below it: Squadrons, then its squadron.
  const inSquadron = shipsInSquadrons(squadrons.data ?? []).get(shipId);
  // Listing schedules needs fleet:manage (0062). A removed ship's schedules are gone (0070).
  const canShowSchedules = ship.data != null && !isRemoved && access.canManage;
  const shownTab = tab === SHIP_TABS.schedules && !canShowSchedules ? SHIP_TABS.timeline : tab;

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
          actions={ship.data ? <ShipActions ship={ship.data} compose={ComposeMessage} crewLineFlow={NewCrewLineFlow} /> : undefined}
          crewRequest={ship.data ? <ShipCrewRequest ship={ship.data} sessionComputer={sessionComputer} timeline={timeline.items ?? []} now={now} /> : undefined}
          labels={ship.data ? <ShipPageLabels ship={ship.data} /> : undefined}
          permissions={ship.data ? <ShipPagePermissions ship={ship.data} /> : undefined}
          owner={ship.data && ship.data.ownerShipId !== null ? <ShipPageOwner ship={ship.data} /> : undefined}
          isPluginShip={pluginShipIds.has(shipId)}
          way={wayView && way.data?.lease ? <ShipWayLines view={wayView} onOpenMessage={openMessageAt} /> : undefined}
          gatewayReader={gatewayReader}
          sessionComputer={sessionComputer}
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
              show({ tab });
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
            show({ tab: shipTabOf(typeof value === 'string' ? value : undefined), messageId });
          }}
        >
          <TabsList variant="line" aria-label={`${ship.data?.name ?? 'Ship'} history`}>
            <TabsTrigger variant="line" value={SHIP_TABS.timeline}>
              Timeline
            </TabsTrigger>
            <TabsTrigger variant="line" value={SHIP_TABS.messages}>
              Messages
            </TabsTrigger>
            {canShowSchedules ? (
              <TabsTrigger variant="line" value={SHIP_TABS.schedules}>
                Schedules
              </TabsTrigger>
            ) : null}
          </TabsList>
          <TabsContent value={SHIP_TABS.timeline} className="pt-4">
            <div className="flex flex-col gap-3">
            <ShipTimeline
              shipId={shipId}
              entries={timeline.items ?? []}
              state={timeline.isFailed ? 'error' : timeline.items ? 'ready' : 'loading'}
              onRetry={timeline.retry}
              more={
                timeline.hasMore ? (
                  <LoadMore what="older events" isLoading={timeline.isLoadingMore} isFailed={timeline.isLoadMoreFailed} onLoad={timeline.loadMore} area="ship-timeline" />
                ) : null
              }
              now={now}
              onOpenMessage={openMessageAt}
              accountNames={accountNames}
              ownerNames={ownerNames}
            />
            <HistoryKeptFrom keptFrom={keptFrom} area="ship-timeline" />
            </div>
          </TabsContent>
          <TabsContent value={SHIP_TABS.messages} className="pt-4">
            <div className="flex flex-col gap-3">
            <MessageThreads
              shipId={shipId}
              isShipRemoved={isRemoved}
              messages={messages.items ?? []}
              state={messages.isFailed ? 'error' : messages.items ? 'ready' : 'loading'}
              onRetry={messages.retry}
              more={
                messages.hasMore ? (
                  <LoadMore what="older messages" isLoading={messages.isLoadingMore} isFailed={messages.isLoadMoreFailed} onLoad={messages.loadMore} area="message-threads" />
                ) : null
              }
              now={now}
              onOpenMessage={openMessageAt}
            />
            <HistoryKeptFrom keptFrom={keptFrom} area="message-threads" />
            </div>
          </TabsContent>
          {canShowSchedules ? (
            <TabsContent value={SHIP_TABS.schedules} className="pt-4">
              <ShipPageSchedules shipId={shipId} now={now} onOpenMessage={openMessageAt} />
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

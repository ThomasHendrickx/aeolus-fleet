'use client';

import type { StuckCause } from '@aeolus-fleet/common';
import { LoadMore } from '../../../components/molecules/load-more';
import { useAccess } from '../../../lib/access';
import { useStuckPlaces } from '../../../lib/fleet-health';
import { useListedShips } from '../../../lib/listed-ships';
import { useNow } from '../../../lib/now';
import { useStuckMessages } from '../hooks/use-stuck-messages';
import { useUndeliverableActions } from '../hooks/use-undeliverable-actions';
import { StuckDrilldown, type DrilldownShip } from '../ui/organisms/stuck-drilldown';

/**
 * One cause opened, read live: its places a page at a time, each
 * ship's status, type and last seen, read by id, and each stuck
 * delivery's message. A manager resends or dismisses an undeliverable one,
 * with a toast either way.
 */
export function DrilldownContainer({ cause }: { cause: StuckCause }) {
  const now = useNow();
  const stuck = useStuckPlaces(cause);
  const access = useAccess();
  const source = stuck.items ?? [];
  const actions = useUndeliverableActions(source, cause === 'undeliverable' && access.canResend);
  const { messages } = useStuckMessages(source.flatMap((place) => place.deliveries.map((delivery) => delivery.messageId)));
  const listed = useListedShips(actions.places.flatMap(({ place }) => (place.kind === 'ship' ? [place.ship.id] : [])));
  const ships = new Map<string, DrilldownShip>([...(listed?.values() ?? [])].map((ship) => [ship.id, { status: ship.status, type: ship.type, lastSeenAt: ship.lastSeenAt }]));

  return (
    <StuckDrilldown
      cause={cause}
      state={stuck.isFailed ? 'error' : stuck.items ? 'ready' : 'loading'}
      {...actions}
      ships={ships}
      messages={messages}
      onRetry={stuck.retry}
      more={stuck.hasMore ? <LoadMore what="more places" isLoading={stuck.isLoadingMore} isFailed={stuck.isLoadMoreFailed} onLoad={stuck.loadMore} area="drilldown" /> : null}
      now={now}
    />
  );
}

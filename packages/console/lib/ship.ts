import type { MessageId, ShipDetail, ShipId } from '@aeolus-fleet/common';
import { isInReadReach } from '@aeolus-fleet/common/rules';
import type { TimelineCategory } from '@aeolus-fleet/common/rules';
import { skipToken, useInfiniteQuery, useQueries, useQuery } from '@tanstack/react-query';

import { LAST_SEEN_REFRESH_MS } from './fleet';
import { CONSOLE_PAGE_SIZE, nextCursorOf, pagedListOf } from './paged-list';
import { useTRPC } from './trpc';

/**
 * One ship for its page, or for a dialog's numbers: the overview's facts,
 * when it was commissioned, crewed and retired, and its deliveries in flight
 * and open. Idle while no ship is given; null for a ship the session does not
 * read whole (decision 0034).
 */
export function useShip(shipId: ShipId | undefined) {
  const trpc = useTRPC();
  return useQuery(
    trpc.fleet.ship.queryOptions(shipId === undefined ? skipToken : { shipId }, {
      refetchInterval: LAST_SEEN_REFRESH_MS,
      select: (ship): ShipDetail | null => (isInReadReach(ship) ? ship : null),
    }),
  );
}

/**
 * Several ships as their pages read them, by id: for a squadron's members,
 * their report, location and open deliveries.
 */
export function useShips(shipIds: readonly ShipId[]): ReadonlyMap<string, ShipDetail> {
  const trpc = useTRPC();
  const ships = useQueries({ queries: shipIds.map((shipId) => trpc.fleet.ship.queryOptions({ shipId }, { refetchInterval: LAST_SEEN_REFRESH_MS })) });
  const byId = new Map<string, ShipDetail>();
  for (const ship of ships) {
    if (ship.data && isInReadReach(ship.data)) {
      byId.set(ship.data.id, ship.data);
    }
  }
  return byId;
}

/** Every change to the ship, newest first, a page at a time. */
export function useShipTimeline(shipId: ShipId, filter: { categories: readonly TimelineCategory[]; withShipId?: ShipId }) {
  const trpc = useTRPC();
  const query = useInfiniteQuery(trpc.fleet.shipTimeline.infiniteQueryOptions({ shipId, limit: CONSOLE_PAGE_SIZE, categories: [...filter.categories], withShipId: filter.withShipId }, { getNextPageParam: nextCursorOf }));
  const first = query.data?.pages[0];
  return { ...pagedListOf(query), counts: first?.counts, ships: first?.ships, crewStatusChangedAt: first?.crewStatusChangedAt ?? undefined, pages: query.data?.pages };
}

/** One message with its delivery's history; idle while no message is open. */
export function useMessage(messageId: MessageId | undefined) {
  const trpc = useTRPC();
  return useQuery(trpc.fleet.message.queryOptions(messageId === undefined ? skipToken : { messageId }, { refetchInterval: LAST_SEEN_REFRESH_MS }));
}

/** The deliveries of a send to a label, by id, a page at a time; idle while no message is given. */
export function useMessageDeliveries(messageId: MessageId | undefined) {
  const trpc = useTRPC();
  return pagedListOf(
    useInfiniteQuery(
      trpc.fleet.messageDeliveries.infiniteQueryOptions(messageId === undefined ? skipToken : { messageId, limit: CONSOLE_PAGE_SIZE }, { getNextPageParam: nextCursorOf, refetchInterval: LAST_SEEN_REFRESH_MS }),
    ),
  );
}

/** The exact unanswered-question and approval totals and oldest jump targets, independently of the Timeline. */
export function useShipQuestionSummary(shipId: ShipId) {
  const trpc = useTRPC();
  return useQuery(trpc.fleet.shipQuestionSummary.queryOptions({ shipId }, { refetchInterval: LAST_SEEN_REFRESH_MS }));
}

/** A ship's side of the way: the part that serves it, its turn and its oldest delivery waiting (#756). */
export function useShipWay(shipId: ShipId) {
  const trpc = useTRPC();
  return useQuery(trpc.fleet.shipWay.queryOptions({ shipId }, { refetchInterval: LAST_SEEN_REFRESH_MS }));
}

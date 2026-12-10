'use client';

import type { MessageId } from '@aeolus-fleet/common';
import { useQueries } from '@tanstack/react-query';

import { fetchConsoleRead } from '../../../lib/fetch-console-read';
import { useSignInWhenSessionEnds } from '../../../lib/session';
import { SHIP_MESSAGE_CARD_KEY, type ShipMessageCard } from '../../../lib/ship-message-card';

/** One card as read so far: the card, or that its read failed, with the way to read it again. */
export interface CardRead {
  card: ShipMessageCard | undefined;
  isFailed: boolean;
  retry: () => void;
}

/**
 * The cards of the messages a page of the Timeline shows, in one read per
 * page. Loading another page leaves the earlier pages' cards in their cache.
 * A live event reloads only the batches containing its message.
 */
export function useShipMessageCards(pages: readonly (readonly MessageId[])[]): ReadonlyMap<MessageId, CardRead> {
  const seen = new Set<MessageId>();
  const batches = pages.map((page) => page.filter((id) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  })).filter((page) => page.length > 0);
  const reads = useQueries({
    queries: batches.map((messageIds) => ({
      queryKey: [SHIP_MESSAGE_CARD_KEY, ...messageIds] as const,
      queryFn: () => fetchConsoleRead({ read: 'ship-message-cards', input: { messageIds } }),
    })),
  });
  useSignInWhenSessionEnds(reads.map((read) => read.error));
  const cards = new Map<MessageId, CardRead>();
  batches.forEach((messageIds, index) => {
    const read = reads[index];
    if (read !== undefined) {
      const byId = new Map(read.data?.map((card) => [card.id, card]));
      for (const messageId of messageIds) {
        const card = byId.get(messageId);
        cards.set(messageId, { card, isFailed: card === undefined && (read.isError || read.isSuccess), retry: () => { void read.refetch(); } });
      }
    }
  });
  return cards;
}

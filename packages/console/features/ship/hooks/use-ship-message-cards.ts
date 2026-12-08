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
 * The cards of the messages a ship's Timeline shows, each read by its id on
 * its own (lib/ship-message-card-read.ts), so each shows its own loading and
 * one slow read holds up no other. A card stays as read until a live event
 * concerns its message (its delivery moved on), which reloads it
 * (lib/live-fleet.ts); it shows what was read before meanwhile.
 */
export function useShipMessageCards(messageIds: readonly MessageId[]): ReadonlyMap<MessageId, CardRead> {
  const reads = useQueries({
    queries: messageIds.map((messageId) => ({
      queryKey: [SHIP_MESSAGE_CARD_KEY, messageId] as const,
      queryFn: () => fetchConsoleRead({ read: 'ship-message-card', input: { messageId } }),
    })),
  });
  useSignInWhenSessionEnds(reads.map((read) => read.error));
  const cards = new Map<MessageId, CardRead>();
  messageIds.forEach((messageId, index) => {
    const read = reads[index];
    if (read !== undefined) {
      cards.set(messageId, {
        card: read.data,
        isFailed: read.isError && read.data === undefined,
        retry: () => {
          void read.refetch();
        },
      });
    }
  });
  return cards;
}

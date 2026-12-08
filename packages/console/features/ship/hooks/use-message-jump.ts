'use client';

import type { MessageId } from '@aeolus-fleet/common';
import { useEffect, useRef, useState } from 'react';

/** The id a message's card has in the page, which a jump scrolls to. */
export function messageCardElementId(messageId: MessageId): string {
  return `message-${messageId}`;
}

/**
 * A jump to a message's card in a ship's Timeline (docs/design/ship-page: a
 * header chip and a reply's row each jump to their card): the card scrolls
 * into view, takes the keyboard and shows the highlight until it fades. The
 * card may show only after the tab has changed or its filter has cleared, so
 * the jump waits for it to be in the page.
 */
export function useMessageJump(): { highlightedId: MessageId | undefined; jumpTo: (messageId: MessageId) => void; endHighlight: () => void } {
  const [highlightedId, setHighlightedId] = useState<MessageId>();
  const pending = useRef<MessageId | undefined>(undefined);

  // Scrolling is the browser's: after each render, a jump whose card is in the page now is carried out once.
  useEffect(() => {
    const messageId = pending.current;
    const card = messageId === undefined ? null : document.getElementById(messageCardElementId(messageId));
    if (card === null) {
      return;
    }
    pending.current = undefined;
    card.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    card.focus({ preventScroll: true });
  });

  return {
    highlightedId,
    jumpTo: (messageId) => {
      pending.current = messageId;
      setHighlightedId(messageId);
    },
    endHighlight: () => {
      setHighlightedId(undefined);
    },
  };
}

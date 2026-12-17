import type { DeliveryState, MediaMetadata, MessageId, MessageRecipient, Party } from '@aeolus-fleet/common';

import type { MessageText } from './message-document';
import type { PayloadSealing } from './payload-sealing';

/**
 * One message of a ship's Timeline as the web app's server lays it out
 * (docs/design/ship-page, decision 0033): its parties, the message it
 * answers, its delivery now, and what it says: a text laid out for reading, a
 * question, an answer, or a withdrawal. The browser imports only these types.
 */

/** The key every card's read is cached under, then its message's id; a live event that concerns the message reloads it (lib/live-fleet.ts). */
export const SHIP_MESSAGE_CARD_KEY = 'ship-message-card';

export interface CardQuestion {
  /** The question's own uuid, which its answer and its withdrawal name. */
  id: string;
  title: string;
  context: string;
  options: { key: number; label: string; detail: string }[];
  /** The option the asking ship would choose, and why; null when it named none. */
  pick: { option: number; why: string } | null;
  /** Whether it is an approval request (docs/design/approval-path). */
  isApproval: boolean;
  /** The uuid of the question it replaces; null for a question that replaces none. */
  replaces: string | null;
}

export interface CardAnswer {
  /** The uuid of the question it answers. */
  questionId: string;
  /** The option chosen; null for a note alone. */
  option: number | null;
  note: string | null;
}

export type MessageCardContent =
  /** A text: its headline and body; `isCut` when the body is longer than the card carries. */
  | { kind: 'text'; text: MessageText; isCut: boolean }
  | { kind: 'question'; question: CardQuestion }
  | { kind: 'answer'; answer: CardAnswer }
  /** The asking ship withdrew the question with this uuid. */
  | { kind: 'withdrawal'; questionId: string }
  /** Its payload is sealed and its key not reachable (decision 0068). */
  | { kind: 'unreadable' };

export interface ShipMessageCard {
  id: MessageId;
  sender: Party;
  recipient: MessageRecipient;
  /** The message it answers; null when it answers none. */
  inReplyTo: MessageId | null;
  sentAt: string;
  model: string | null;
  /** Its one delivery as it stands, and since when; null for a send with several deliveries, which its sheet lists. */
  delivery: { state: DeliveryState; since: string } | null;
  media?: readonly (MediaMetadata & { previewUrl?: string; downloadUrl?: string })[];
  sealing: PayloadSealing;
  content: MessageCardContent;
}

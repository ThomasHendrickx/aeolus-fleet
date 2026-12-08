import type { MessageId, Party, ShipOpenQuestion, ShipWay } from '@aeolus-fleet/common';

import { duration } from '../../../lib/relative-time';
import { counted } from '../../../lib/sentence';
import type { ShipMessageCard } from '../../../lib/ship-message-card';

/**
 * What waits on or for a ship, as chips in its header (docs/design/ship-page,
 * views 1 and 3): its deliveries pending, the questions it asked that wait
 * for an answer, and its open approvals. A count of zero shows nothing. Each
 * chip jumps to its item: a message in the Timeline, or the Setup tab. The
 * questions come from a read of their own (`fleet.shipOpenQuestions`), never
 * from the events the Timeline has loaded: an old question that still waits
 * counts as much as a new one.
 */

/** A question the page's ship asked that waits for its answer. */
export interface OpenQuestion {
  messageId: MessageId;
  /** The ship it asked. */
  to: Party;
  askedAt: string;
  /** Whether it is an approval request (docs/design/approval-path). */
  isApproval: boolean;
}

/**
 * The open questions of a ship as the fleet answers them, oldest first, each
 * told apart as a question or an approval request by its card: the fleet
 * never reads a payload, so the web app's server lays it out (decision 0033).
 */
export function openQuestionsOf(asked: readonly ShipOpenQuestion[], cards: ReadonlyMap<MessageId, ShipMessageCard>): OpenQuestion[] {
  return asked.map(({ messageId, asked: to, askedAt }) => {
    const content = cards.get(messageId)?.content;
    return { messageId, to, askedAt, isApproval: content?.kind === 'question' && content.question.isApproval };
  });
}

export type NeedTarget = { kind: 'message'; messageId: MessageId } | { kind: 'setup' };

export interface ShipNeed {
  kind: 'pendingDeliveries' | 'openQuestions' | 'openApprovals';
  /** "1 delivery pending · 14 min". */
  text: string;
  target: NeedTarget;
}

function pendingDeliveries(way: ShipWay | undefined, now: Date): ShipNeed[] {
  if (way === undefined || way.waiting === 0 || way.oldest === null) {
    return [];
  }
  const waited = duration(new Date(way.oldest.delivery.way.since), now);
  return [{ kind: 'pendingDeliveries', text: `${counted(way.waiting, { one: 'delivery', many: 'deliveries' })} pending · ${waited}`, target: { kind: 'message', messageId: way.oldest.messageId } }];
}

/** "3 questions", or "20+ questions" when more wait than the page read holds. */
function atLeast(count: number, of: { hasMore: boolean; words: { one: string; many: string } }): string {
  return of.hasMore ? `${String(count)}+ ${of.words.many}` : counted(count, of.words);
}

function openQuestions(questions: readonly OpenQuestion[], { hasMore, now }: { hasMore: boolean; now: Date }): ShipNeed[] {
  const [oldest] = questions;
  if (oldest === undefined) {
    return [];
  }
  // With more than the page read, the rest may wait for another ship.
  const isOneShip = !hasMore && questions.every(({ to }) => to.id === oldest.to.id);
  const whom = isOneShip ? ` for ${oldest.to.name}` : '';
  return [
    {
      kind: 'openQuestions',
      text: `${atLeast(questions.length, { hasMore, words: { one: 'question', many: 'questions' } })} waiting${whom} · ${duration(new Date(oldest.askedAt), now)}`,
      target: { kind: 'message', messageId: oldest.messageId },
    },
  ];
}

/**
 * The trierarch of a ship counts its open approvals with its crew request. A
 * ship crewed by hand has no crew request to count them: its open approvals
 * are the approval requests it asked that wait. The chip jumps to the oldest
 * request, or to the crew request on the Setup tab when none of them is read.
 */
function openApprovals(countedByTrierarch: number, { requests, hasMore }: { requests: readonly OpenQuestion[]; hasMore: boolean }): ShipNeed[] {
  const open = Math.max(countedByTrierarch, requests.length);
  if (open === 0) {
    return [];
  }
  const [oldest] = requests;
  // More may wait than the page read holds only when the requests are counted from it.
  const words = atLeast(open, { hasMore: hasMore && open === requests.length, words: { one: 'approval', many: 'approvals' } });
  return [{ kind: 'openApprovals', text: `${words} open`, target: oldest === undefined ? { kind: 'setup' } : { kind: 'message', messageId: oldest.messageId } }];
}

/**
 * The chips of a ship's header. An approval request is a question too
 * (docs/design/approval-path): it counts as an approval, never as both.
 * `openApprovals` is what its crew request counts; 0 for a ship without one.
 * `hasMoreOpenQuestions` says more questions wait than `openQuestions`, the
 * first page read, holds: its counts then read "20+".
 */
export function shipNeedsOf(needs: { way: ShipWay | undefined; openQuestions: readonly OpenQuestion[]; hasMoreOpenQuestions?: boolean; openApprovals: number; now: Date }): ShipNeed[] {
  const { way, now, hasMoreOpenQuestions: hasMore = false } = needs;
  const requests = needs.openQuestions.filter(({ isApproval }) => isApproval);
  const questions = needs.openQuestions.filter(({ isApproval }) => !isApproval);
  return [...pendingDeliveries(way, now), ...openQuestions(questions, { hasMore, now }), ...openApprovals(needs.openApprovals, { requests, hasMore })];
}

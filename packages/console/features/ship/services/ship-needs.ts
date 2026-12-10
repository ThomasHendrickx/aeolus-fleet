import type { MessageId, ShipQuestionSummary, ShipWay } from '@aeolus-fleet/common';

import { duration } from '../../../lib/relative-time';
import { counted } from '../../../lib/sentence';

/**
 * What waits on or for a ship, as chips in its header (docs/design/ship-page,
 * views 1 and 3): its deliveries pending, the questions it asked that wait
 * for an answer, and its open approvals. A count of zero shows nothing. Each
 * chip jumps to its item: a message in the Timeline, or the Setup tab. The
 * questions come from the server summary (`fleet.shipQuestionSummary`), never
 * from the events the Timeline has loaded: an old question that still waits
 * counts as much as a new one.
 */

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

function openQuestions(questions: ShipQuestionSummary['questions'] | undefined, now: Date): ShipNeed[] {
  const oldest = questions?.oldest;
  if (questions === undefined || oldest == null) {
    return [];
  }
  const whom = questions.isOneShip ? ` for ${oldest.asked.name}` : '';
  return [
    {
      kind: 'openQuestions',
      text: `${counted(questions.count, { one: 'question', many: 'questions' })} waiting${whom} · ${duration(new Date(oldest.askedAt), now)}`,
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
function openApprovals(countedByTrierarch: number, requests: ShipQuestionSummary['approvals'] | undefined): ShipNeed[] {
  const open = Math.max(countedByTrierarch, requests?.count ?? 0);
  if (open === 0) {
    return [];
  }
  const oldest = requests?.oldest;
  const words = counted(open, { one: 'approval', many: 'approvals' });
  return [{ kind: 'openApprovals', text: `${words} open`, target: oldest == null ? { kind: 'setup' } : { kind: 'message', messageId: oldest.messageId } }];
}

/**
 * The chips of a ship's header. An approval request is a question too
 * (docs/design/approval-path): it counts as an approval, never as both.
 * `openApprovals` is what its crew request counts; 0 for a ship without one.
 * The summary is independent of the timeline's pages and filters.
 */
export function shipNeedsOf(needs: { way: ShipWay | undefined; summary: ShipQuestionSummary | undefined; openApprovals: number; now: Date }): ShipNeed[] {
  const { way, now, summary } = needs;
  return [...pendingDeliveries(way, now), ...openQuestions(summary?.questions, now), ...openApprovals(needs.openApprovals, summary?.approvals)];
}

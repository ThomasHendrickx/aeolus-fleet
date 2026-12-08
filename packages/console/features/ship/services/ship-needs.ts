import type { MessageId, ShipWay } from '@aeolus-fleet/common';

import { duration } from '../../../lib/relative-time';
import { counted } from '../../../lib/sentence';
import type { OpenQuestion } from './timeline-stream';

/**
 * What waits on or for a ship, as chips in its header (docs/design/ship-page,
 * views 1 and 3): its deliveries pending, the questions it asked that wait
 * for an answer, and its open approvals. A count of zero shows nothing. Each
 * chip jumps to its item: a message in the Timeline, or the Setup tab.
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

function openQuestions(questions: readonly OpenQuestion[], now: Date): ShipNeed[] {
  const [oldest] = questions;
  if (oldest === undefined) {
    return [];
  }
  const isOneShip = oldest.to !== null && questions.every(({ to }) => to?.id === oldest.to?.id);
  const whom = isOneShip && oldest.to !== null ? ` for ${oldest.to.name}` : '';
  return [
    {
      kind: 'openQuestions',
      text: `${counted(questions.length, { one: 'question', many: 'questions' })} waiting${whom} · ${duration(new Date(oldest.askedAt), now)}`,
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
function openApprovals(countedByTrierarch: number, requests: readonly OpenQuestion[]): ShipNeed[] {
  const open = Math.max(countedByTrierarch, requests.length);
  if (open === 0) {
    return [];
  }
  const [oldest] = requests;
  return [{ kind: 'openApprovals', text: `${counted(open, { one: 'approval', many: 'approvals' })} open`, target: oldest === undefined ? { kind: 'setup' } : { kind: 'message', messageId: oldest.messageId } }];
}

/**
 * The chips of a ship's header. An approval request is a question too
 * (docs/design/approval-path): it counts as an approval, never as both.
 * `openApprovals` is what its crew request counts; 0 for a ship without one.
 */
export function shipNeedsOf(needs: { way: ShipWay | undefined; openQuestions: readonly OpenQuestion[]; openApprovals: number; now: Date }): ShipNeed[] {
  const { way, now } = needs;
  const requests = needs.openQuestions.filter(({ isApproval }) => isApproval);
  const questions = needs.openQuestions.filter(({ isApproval }) => !isApproval);
  return [...pendingDeliveries(way, now), ...openQuestions(questions, now), ...openApprovals(needs.openApprovals, requests)];
}

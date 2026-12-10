import { inboxQuestionOf, type ShipId } from '@aeolus-fleet/common';

import type { Caller } from './caller.js';
import { refuse, type DomainError } from './errors.js';
import type { ShipHistory, ShipOpenQuestion, ShipQuestionCount } from './history.js';
import { listedMessages } from './plain-history.js';
import { ok, type Result } from './result.js';
import type { PayloadSealing } from '../messaging/public.js';
import { readsShip, type ReadReachOf } from '../registry/public.js';

export interface ShipQuestionSummary {
  questions: ShipQuestionCount;
  approvals: ShipQuestionCount;
}

export type ReadShipQuestionSummary = (caller: Caller, input: { shipId: ShipId }) => Promise<Result<ShipQuestionSummary, DomainError<'SHIP_NOT_FOUND'>>>;

function addQuestion(count: ShipQuestionCount, item: ShipOpenQuestion): ShipQuestionCount {
  const oldest = count.oldest;
  return {
    count: count.count + 1,
    oldest: oldest === null || item.messageId < oldest.messageId ? item : oldest,
    isOneShip: oldest === null || (count.isOneShip && item.asked.id === oldest.asked.id),
  };
}

/** Exact open counts, independent of timeline and page size. Approval presence is payload information:
 * it is not added to the readable metadata of a sealed message. Ordinary plain questions are
 * counted in the database; only potential approvals are read to classify or unseal in one batch.
 * The header receives counts and oldest jump targets, not those payloads. */
export function createReadShipQuestionSummary(deps: { history: ShipHistory; readReach: ReadReachOf; sealing: PayloadSealing }): ReadShipQuestionSummary {
  return async (caller, { shipId }) => {
    const reach = await deps.readReach(caller);
    const askedShipIds = reach.kind === 'some' && !readsShip(reach, shipId) ? reach.shipIds : undefined;
    const open = await deps.history.openQuestionSummary(caller.fleetId, { shipId, askedShipIds });
    if (open === undefined) return refuse('SHIP_NOT_FOUND', `No ship ${shipId} in this fleet`);
    const listed = await listedMessages({ fleetId: caller.fleetId, sealing: deps.sealing }, open.candidates);
    let questions = open.knownQuestions;
    let approvals: ShipQuestionCount = { count: 0, oldest: null, isOneShip: false };
    for (const { messageId, questionId, asked, askedAt, contentType, payload } of listed) {
      const isApproval = typeof payload === 'string' && inboxQuestionOf({ message: { contentType, payload }, replies: [] })?.approval !== undefined;
      const item = { messageId, questionId, asked, askedAt };
      if (isApproval) approvals = addQuestion(approvals, item);
      else questions = addQuestion(questions, item);
    }
    return ok({ questions, approvals });
  };
}

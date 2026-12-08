import { PAGE_SIZE_DEFAULT, type MessageId, type ShipId } from '@aeolus-fleet/common';

import type { Caller } from './caller.js';
import { refuse, type DomainError } from './errors.js';
import { readsMessage, type ReadReachOf } from '../registry/public.js';
import type { ShipHistory, ShipOpenQuestion } from './history.js';
import type { Page } from './page.js';
import { ok, type Result } from './result.js';

export type ReadShipOpenQuestions = (
  caller: Caller,
  input: { shipId: ShipId; cursor?: MessageId; limit?: number },
) => Promise<Result<Page<ShipOpenQuestion, MessageId>, DomainError<'SHIP_NOT_FOUND'>>>;

/**
 * Use case: a page of the questions a ship asked another ship that wait for
 * their answer, oldest first (decision 0038): a question or a replacement the
 * asked ship has not answered and the ship has not withdrawn or replaced,
 * asked of a ship that is not retired. Each tells the message that asked it,
 * the question's uuid, the ship it asked and when, never its payload, so a
 * sealed fleet's read the same. However many messages the ship sent since, an
 * open question stays in this read: a ship's page reads it apart from its
 * timeline. Only the questions the caller reads, through the ship or the
 * ship it asked (decision 0034). The caller's scope (fleet:read) is checked
 * before this runs.
 */
export function createReadShipOpenQuestions(deps: { history: ShipHistory; readReach: ReadReachOf }): ReadShipOpenQuestions {
  return async (caller, { shipId, cursor, limit = PAGE_SIZE_DEFAULT }) => {
    const questions = await deps.history.openQuestions(caller.fleetId, { shipId, cursor, limit });
    if (!questions) {
      return refuse('SHIP_NOT_FOUND', `No ship ${shipId} in this fleet`);
    }
    const reach = await deps.readReach(caller);
    const read = questions.items.filter((question) => readsMessage(reach, { senderId: shipId, recipient: { kind: 'ship', shipId: question.asked.id }, claimedBy: null }));
    return ok({ items: read, nextCursor: questions.nextCursor });
  };
}

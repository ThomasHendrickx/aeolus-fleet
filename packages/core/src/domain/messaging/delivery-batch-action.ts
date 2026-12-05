import type { DeliveryBatchOutcome, DeliveryId } from '@aeolus-fleet/common';

import type { Caller } from '../shared/caller.js';
import type { DomainError } from '../shared/errors.js';
import type { Result } from '../shared/result.js';

export type DeliveryBatchAction = (caller: Caller, input: { deliveryIds: readonly DeliveryId[] }) => Promise<DeliveryBatchOutcome[]>;

/** Each delivery keeps its single-action transaction and refusal semantics.
 * Process in order so a batch does not multiply concurrent database work.
 */
export async function deliveryBatchAction(
  action: (caller: Caller, input: { deliveryId: DeliveryId }) => Promise<Result<unknown, DomainError>>,
  input: { caller: Caller; deliveryIds: readonly DeliveryId[] },
): Promise<DeliveryBatchOutcome[]> {
  const outcomes: DeliveryBatchOutcome[] = [];
  for (const deliveryId of new Set(input.deliveryIds)) {
    const result = await action(input.caller, { deliveryId });
    outcomes.push(result.isOk ? { deliveryId, isOk: true } : { deliveryId, isOk: false, reason: result.error.message });
  }
  return outcomes;
}

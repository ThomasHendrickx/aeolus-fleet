import type { DeliveryBatchOutcome, DeliveryId } from '@aeolus-fleet/common';
import { PAGE_SIZE_MAX } from '@aeolus-fleet/common/rules';
import { showToast } from '@aeolus-fleet/ui';
import { useState } from 'react';

import { DISMISSED_TOAST, useDismissDeliveryBatch, useResendDeliveryBatch } from '../../../lib/needs-attention';
import { hiddenAfterBatch, visibleStuckPlaces, type StuckPlace } from '../services/health-view';

/** Selection and optimistic actions over the deliveries already loaded by Health. */
export function useUndeliverableActions(source: readonly StuckPlace[], canAct: boolean) {
  const resend = useResendDeliveryBatch();
  const dismiss = useDismissDeliveryBatch();
  const [hiddenIds, setHiddenIds] = useState<ReadonlySet<DeliveryId>>(new Set());
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<DeliveryId>>(new Set());
  const [failures, setFailures] = useState<ReadonlyMap<DeliveryId, string>>(new Map());
  const places = visibleStuckPlaces(source, hiddenIds);
  const isActing = resend.isPending || dismiss.isPending;
  const shownIds = places.flatMap((place) => place.deliveries.map((delivery) => delivery.deliveryId));
  const selected = shownIds.filter((id) => selectedIds.has(id));
  const onSelect = (id: DeliveryId, isSelected: boolean) => {
    setSelectedIds((previous) => isSelected ? new Set([...previous, id]) : new Set([...previous].filter((one) => one !== id)));
  };
  const onSelectAll = (isSelected: boolean) => { setSelectedIds(new Set(isSelected ? shownIds : [])); };
  const act = async (deliveryIds: DeliveryId[], action: 'resend' | 'dismiss') => {
    if (!canAct || isActing || deliveryIds.length === 0) return;
    if (deliveryIds.length > PAGE_SIZE_MAX) {
      showToast({ title: 'Too many deliveries selected', description: `Select at most ${PAGE_SIZE_MAX} deliveries at a time.`, tone: 'error' });
      return;
    }
    setHiddenIds((previous) => new Set([...previous, ...deliveryIds]));
    setSelectedIds((previous) => new Set([...previous].filter((id) => !deliveryIds.includes(id))));
    setFailures((previous) => new Map([...previous].filter(([id]) => !deliveryIds.includes(id))));
    let outcomes: DeliveryBatchOutcome[];
    try {
      outcomes = await (action === 'resend' ? resend : dismiss).mutateAsync({ deliveryIds });
    } catch (error) {
      outcomes = deliveryIds.map((deliveryId) => ({ deliveryId, isOk: false, reason: messageOf(error) }));
    }
    const refused = outcomes.filter((outcome) => !outcome.isOk);
    // Successful deliveries are terminal: keep them hidden even if an older live read arrives.
    setHiddenIds((previous) => hiddenAfterBatch(previous, outcomes));
    setFailures((previous) => new Map([...previous, ...refused.map((outcome): [DeliveryId, string] => [outcome.deliveryId, outcome.reason])]));
    const succeeded = outcomes.length - refused.length;
    if (succeeded > 0) {
      const toast = action === 'dismiss' ? DISMISSED_TOAST : { title: 'Message resent', description: 'The original is dismissed.' };
      showToast({ ...toast, title: succeeded === 1 ? toast.title : `${succeeded} deliveries ${action === 'resend' ? 'resent' : 'dismissed'}`, tone: 'success' });
    }
    if (refused.length > 0) {
      showToast({ title: `Couldn’t ${action} ${refused.length === 1 ? 'the delivery' : `${refused.length} deliveries`}`, description: refused[0]?.reason ?? 'Try again in a moment.', tone: 'error' });
    }
  };
  return {
    places,
    pendingIds: hiddenIds,
    selectedIds,
    failures,
    isActing,
    onSelect: canAct ? onSelect : undefined,
    onSelectAll: canAct ? onSelectAll : undefined,
    onResend: canAct ? (id: DeliveryId) => { void act([id], 'resend'); } : undefined,
    onDismiss: canAct ? (id: DeliveryId) => { void act([id], 'dismiss'); } : undefined,
    onResendSelected: canAct ? () => { void act(selected, 'resend'); } : undefined,
    onDismissSelected: canAct ? () => { void act(selected, 'dismiss'); } : undefined,
  };
}

/** The refusal's words, safe to show: the server's message. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Try again in a moment.';
}

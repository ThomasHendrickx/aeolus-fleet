import type { MessageId, Party, ShipId, TimelineEntry } from '@aeolus-fleet/common';
import { emptyTimelineCounts, timelineCategoryOf } from '@aeolus-fleet/common/rules';

import type { ShipMessageCard } from '../../../lib/ship-message-card';
import { streamMessageIds } from './timeline-stream';

/** A mocked server summary of a story's finite fixture history. Product reads use the API's summary instead. */
export function timelineSummaryFixture(entries: readonly TimelineEntry[], context: { shipId: ShipId; cards: ReadonlyMap<MessageId, ShipMessageCard>; withShipId?: ShipId | null }) {
  const { shipId, cards, withShipId } = context;
  const partiesOf = (entry: TimelineEntry) => [entry.actor, entry.ship, entry.message?.sender, entry.message?.recipient.kind === 'ship' ? entry.message.recipient.ship : null];
  const ships = new Map<ShipId, Party>();
  for (const entry of entries) {
    for (const party of partiesOf(entry)) if (party && party.id !== shipId) ships.set(party.id, party);
  }
  const matching = entries.filter((entry) => withShipId == null || partiesOf(entry).some((party) => party?.id === withShipId));
  const counts = emptyTimelineCounts();
  for (const entry of matching) {
    if (entry.type !== 'MessageAccepted' || entry.message === null || entry.message.isPing) counts[timelineCategoryOf(entry.type)] += 1;
  }
  const ids = new Set(streamMessageIds(matching, shipId));
  for (const id of ids) {
    const parent = cards.get(id)?.inReplyTo;
    if (parent == null || !ids.has(parent)) counts.messages += 1;
  }
  return { counts, ships: [...ships.values()].sort((first, second) => first.name.localeCompare(second.name)) };
}

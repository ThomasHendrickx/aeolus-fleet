'use client';

import type { Party, ShipId } from '@aeolus-fleet/common';
import { ListFilter } from 'lucide-react';

import { Select, SelectContent, SelectItem, SelectTrigger } from '../../../../components/atoms/select';
import { FilterSelect } from '../../../../components/molecules/filter-select';
import { TIMELINE_CATEGORIES, type TimelineCategory } from '@aeolus-fleet/common/rules';

const CATEGORY_WORDS: Readonly<Record<string, string>> = Object.fromEntries(TIMELINE_CATEGORIES.map(({ key, label }) => [key, label]));

/** The With item that stands for no ship picked. */
const ANY_SHIP = 'any';

function isCategory(value: string): value is TimelineCategory {
  return TIMELINE_CATEGORIES.some(({ key }) => key === value);
}

export interface TimelineFilterProps {
  /** The kinds picked; none is every kind. */
  categories: readonly TimelineCategory[];
  /** How many rows of each kind the retained readable history holds for With. */
  counts: Readonly<Record<TimelineCategory, number>>;
  /** The one ship picked; null is any ship. */
  withShipId: ShipId | null;
  /** The other ships the retained readable history names, by name. */
  ships: readonly Party[];
  onCategoriesChange: (categories: TimelineCategory[]) => void;
  onWithShipChange: (shipId: ShipId | null) => void;
  onClear: () => void;
}

/**
 * The Timeline's filter (docs/design/ship-page, view 2), to dive deep when
 * needed: Show picks several kinds, each with its server total; With picks
 * one ship. With either on, a line says every row shows on its own, with
 * Clear filter. A ship picked that the retained history no longer
 * name still shows as picked, by its id.
 */
export function TimelineFilter({ categories, counts, withShipId, ships, onCategoriesChange, onWithShipChange, onClear }: TimelineFilterProps) {
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const picked = ships.find(({ id }) => id === withShipId);
  const isOn = categories.length > 0 || withShipId !== null;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2" data-testid="ship-timeline-filter">
        <FilterSelect
          label="Show"
          items={CATEGORY_WORDS}
          allWord="Everything"
          picked={categories}
          counts={{ total, of: counts }}
          onPickedChange={(next) => {
            onCategoriesChange(next.filter(isCategory));
          }}
          testId="ship-timeline-show"
        />
        <Select
          value={withShipId ?? ANY_SHIP}
          onValueChange={(next) => {
            const ship = ships.find(({ id }) => id === next);
            onWithShipChange(ship?.id ?? null);
          }}
        >
          <SelectTrigger size="sm" aria-label="With" data-testid="ship-timeline-with">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="text-muted-foreground">With</span>
              <span className="max-w-40 truncate font-medium">{withShipId === null ? 'Any ship' : (picked?.name ?? withShipId)}</span>
            </span>
          </SelectTrigger>
          <SelectContent className="min-w-55">
            <SelectItem value={ANY_SHIP}>Any ship</SelectItem>
            {ships.map((ship) => (
              <SelectItem key={ship.id} value={ship.id}>
                {ship.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {isOn ? (
        <p role="status" data-testid="ship-timeline-filter-on" className="flex flex-wrap items-center gap-2 text-meta text-muted-foreground [&_svg]:size-(--size-icon-sm) [&_svg]:shrink-0">
          <ListFilter aria-hidden />
          Filter on: every row shows on its own.
          <button type="button" data-testid="ship-timeline-clear" className="rounded-xs text-foreground underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={onClear}>
            Clear filter
          </button>
        </p>
      ) : null}
    </div>
  );
}

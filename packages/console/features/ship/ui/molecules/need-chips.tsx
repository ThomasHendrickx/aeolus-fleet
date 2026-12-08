import { CircleHelp, Hourglass, ShieldQuestion, type LucideIcon } from 'lucide-react';

import type { NeedTarget, ShipNeed } from '../../services/ship-needs';

const ICONS: Record<ShipNeed['kind'], LucideIcon> = {
  pendingDeliveries: Hourglass,
  openQuestions: CircleHelp,
  openApprovals: ShieldQuestion,
};

/**
 * What waits on or for a ship, one chip per count above zero
 * (docs/design/ship-page, view 3), in the waiting tone as a count badge
 * carries it (docs/design/console-conventions.md, "Colour"). Each is a button
 * that jumps to its item. Nothing while nothing waits.
 */
export function NeedChips({ needs, onJump }: { needs: readonly ShipNeed[]; onJump: (target: NeedTarget) => void }) {
  if (needs.length === 0) {
    return null;
  }
  return (
    <ul data-testid="ship-needs" aria-label="Waiting" className="flex min-w-0 flex-wrap gap-2">
      {needs.map((need) => {
        const Icon = ICONS[need.kind];
        return (
          <li key={need.kind} className="min-w-0">
            <button
              type="button"
              data-testid={`ship-need-${need.kind}`}
              className="inline-flex min-h-5.5 max-w-full items-center gap-1.25 rounded-full border border-tone-waiting-border bg-tone-waiting-bg px-2 text-left text-caption font-medium text-tone-waiting-fg tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&_svg]:size-(--size-icon-sm) [&_svg]:shrink-0"
              onClick={() => {
                onJump(need.target);
              }}
            >
              <Icon aria-hidden />
              {need.text}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

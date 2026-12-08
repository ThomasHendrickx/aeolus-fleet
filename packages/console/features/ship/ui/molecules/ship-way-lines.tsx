import type { WayLine } from '../../services/message-way';
import { WayLineItem } from './way-lines';

/**
 * How a ship's deliveries reach it (#756), on its Setup tab: the part that
 * serves it, and a silent trierarch in the attention tone. Status never by
 * colour alone: every line carries its words.
 */
export function ShipWayLines({ lines }: { lines: readonly WayLine[] }) {
  return (
    <ul data-testid="ship-way" aria-label="How deliveries reach it" className="flex min-w-0 flex-col gap-1">
      {lines.map((line) => (
        <WayLineItem key={line.text} line={line} testId="ship-way-line" />
      ))}
    </ul>
  );
}

import type { DiscoveredStatement } from '@aeolus-fleet/common';

import { Badge } from '@aeolus-fleet/ui';

/** Who stated it, beside the card's title: its crew, with the version; or that it is the commission note. */
export function statementSource(statement: DiscoveredStatement): string | null {
  if (statement === null) {
    return null;
  }
  return statement.by === 'crew' ? `stated by its crew · version ${String(statement.version)}` : 'commission note, until a crew states one';
}

/**
 * What a ship is and offers, in full (decision 0047; docs/design/ship-page,
 * view 4): its crew's whole summary and each capability it offers, else the
 * note it was commissioned with. A claim its crew makes, never checked.
 */
export function ShipStatement({ statement, testId }: { statement: DiscoveredStatement; testId?: string }) {
  if (statement === null) {
    return (
      <p data-testid={testId} className="text-body text-muted-foreground">
        No statement
      </p>
    );
  }
  if (statement.by === 'commission') {
    return (
      <p data-testid={testId} className="text-prose whitespace-pre-line text-foreground wrap-anywhere">
        {statement.note}
      </p>
    );
  }
  return (
    <div data-testid={testId} className="flex min-w-0 flex-col gap-2.5">
      <p className="text-prose whitespace-pre-line text-foreground wrap-anywhere">{statement.summary}</p>
      {statement.capabilities.length === 0 ? null : (
        <div className="grid min-w-0 grid-cols-[9.375rem_minmax(0,1fr)] gap-x-3 gap-y-0.5 max-sm:grid-cols-1">
          <span className="text-body text-muted-foreground">Offers</span>
          <ul aria-label="Offers" className="flex min-w-0 flex-col gap-1.5">
            {statement.capabilities.map((capability) => (
              <li key={capability.name} className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-body">
                <Badge variant="type" className="max-w-full">
                  <span className="truncate">{capability.name}</span>
                </Badge>
                {capability.title === undefined ? null : <span className="text-foreground wrap-anywhere">{capability.title}</span>}
                {capability.description === undefined ? null : <span className="text-muted-foreground wrap-anywhere">{capability.description}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

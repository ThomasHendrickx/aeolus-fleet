import type { ComputerSide, FleetId, ShipDetail } from '@aeolus-fleet/common';
import type { ReactNode } from 'react';

import { Skeleton } from '@aeolus-fleet/ui';
import { CopyButton } from '../../../../components/atoms/copy-button';
import { LocationTag } from '../../../../components/molecules/location-tag';
import { expectationLines } from '../../../../lib/expectations';
import { clockTime, dayDate, duration, fullDateTime, shortDateTime } from '../../../../lib/relative-time';
import { shipLocationDescription } from '../../services/ship-location';
import { SetupRow as Row } from '../molecules/setup-row';
import { ShipStatement, statementSource } from '../molecules/ship-statement';

const DAY_MS = 24 * 60 * 60 * 1000;

interface ShipSetupProps {
  /** The ship, once loaded. */
  ship: ShipDetail | undefined;
  now: Date;
  /** The viewer's fleet, for an expectation's message task; undefined until the session is known. */
  viewerFleetId: FleetId | undefined;
  /** The part that serves its current lease, when known: its trierarch names where it runs. */
  servedBy?: ComputerSide | null;
  /** Its crew request card; none for argo, the viewer ship and a retired ship, which hold none. */
  crewRequest?: ReactNode;
  /** Who owns it, with Change owner where the session may; none for argo and the viewer, which no ship owns. */
  owner?: ReactNode;
  /** Its Permissions row, with its editor under it where the session may. */
  permissions?: ReactNode;
  /** Its labels, read-only or with yours to change. */
  labels?: ReactNode;
}

const CARD = 'flex min-w-0 flex-col gap-2.5 rounded-lg border border-border bg-card px-3.5 pt-3 pb-3.5';
const TITLE = 'text-section font-semibold';

/** "14:21 · 11 min", or "26 Sep, 08:02 · 1 d 2 h" for a crew aboard over a day. */
function crewedSince(since: Date, now: Date): string {
  const when = now.getTime() - since.getTime() < DAY_MS ? clockTime(since) : shortDateTime(since);
  return `${when} · ${duration(since, now)}`;
}

/**
 * The Setup tab of a ship's page (docs/design/ship-page, view 4): what sets
 * the ship up, apart from what it is doing. Its crew request; its statement
 * in full, with its version; its owner, permissions and labels, each with its
 * edit action on its row; and the ship itself: its id to copy, when it was
 * commissioned, since when it is crewed and where it runs, with what its
 * owner expects of it when that is set. Two columns, one on a narrow screen.
 */
export function ShipSetup({ ship, now, viewerFleetId, servedBy, crewRequest, owner, permissions, labels }: ShipSetupProps) {
  if (ship === undefined) {
    return (
      <div aria-busy data-testid="ship-setup" className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] items-start gap-4 max-lg:grid-cols-1">
        <span className="sr-only">Loading the setup</span>
        <Skeleton className="h-48 w-full rounded-lg" />
        <Skeleton className="h-48 w-full rounded-lg" />
      </div>
    );
  }
  const isOperator = ship.kind === 'operator';
  const since = ship.crewedSince === null ? null : new Date(ship.crewedSince);
  const commissionedAt = new Date(ship.commissionedAt);
  const expectations = expectationLines(ship.expectations, { reportTask: ship.report?.task ?? null, now, viewerFleetId });
  const source = statementSource(ship.statement);
  return (
    <div data-testid="ship-setup" className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] items-start gap-4 max-lg:grid-cols-1">
      <div className="flex min-w-0 flex-col gap-4 empty:hidden">
        {crewRequest}
        {isOperator ? null : (
          <section aria-label="Statement" className={CARD}>
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h2 className={TITLE}>Statement</h2>
              {source === null ? null : <span className="text-meta text-muted-foreground">{source}</span>}
            </div>
            <ShipStatement statement={ship.statement} testId="ship-statement" />
          </section>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <section aria-label="Owner and permissions" className={CARD}>
          <h2 className={TITLE}>Owner and permissions</h2>
          <div className="flex min-w-0 flex-col gap-2">
            {owner === undefined ? null : (
              <Row label="Owner" testId="ship-owner">
                {owner}
              </Row>
            )}
            {permissions}
            {labels === undefined ? null : (
              <Row label="Labels" testId="ship-labels">
                {labels}
              </Row>
            )}
          </div>
        </section>
        <section aria-label="Ship" className={CARD}>
          <h2 className={TITLE}>Ship</h2>
          <div className="flex min-w-0 flex-col gap-2">
            <Row label="Ship id" testId="ship-id">
              <span className="font-mono text-id break-all">{ship.id}</span>
              <CopyButton value={ship.id} label="Copy ship id" />
            </Row>
            <Row label="Commissioned">
              <time dateTime={ship.commissionedAt} title={fullDateTime(commissionedAt)} className="tabular-nums">
                {isOperator ? `Fleet created ${dayDate(commissionedAt)}` : `${dayDate(commissionedAt)}, ${clockTime(commissionedAt)}`}
              </time>
            </Row>
            <Row label="Crewed since" testId="ship-crewed-since">
              {since ? (
                <time dateTime={ship.crewedSince ?? undefined} title={fullDateTime(since)} className="tabular-nums">
                  {crewedSince(since, now)}
                </time>
              ) : (
                <span className="text-muted-foreground">Not crewed</span>
              )}
            </Row>
            <Row label="Location" testId="ship-location">
              <LocationTag kind={ship.location?.kind ?? null} description={shipLocationDescription(ship, servedBy)} size="md" />
            </Row>
            {expectations.length === 0 ? null : (
              <Row label="Expectations" testId="ship-expectations">
                <span className="flex min-w-0 flex-col gap-0.5">
                  {expectations.map((line) =>
                    line.key === 'reportChangesWithin' ? (
                      <span key={line.key} className="text-body text-foreground">
                        {line.text}
                      </span>
                    ) : (
                      <span key={line.key} title={line.title} className="text-meta text-muted-foreground tabular-nums">
                        {line.text}
                      </span>
                    ),
                  )}
                </span>
              </Row>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

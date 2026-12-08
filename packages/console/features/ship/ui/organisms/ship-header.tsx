import type { ComputerSide, FleetId, ShipDetail, ShipId } from '@aeolus-fleet/common';
import { Archive, CircleAlert, Eye, Info, Monitor, Plug, UserRound } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { Button, EmptyState, ShipState, Skeleton, Badge, StatusBadge } from '@aeolus-fleet/ui';
import { clockTime, dayDate, fullDateTime } from '../../../../lib/relative-time';
import type { GatewayReader } from '../../services/gateway-reader';
import type { NeedTarget, ShipNeed } from '../../services/ship-needs';
import type { ShipProblem } from '../../services/ship-problem';
import { shipLocationDescription } from '../../services/ship-location';
import { statementSummaryOf } from '../../services/statement-summary';
import { PluginReadFact } from '../molecules/plugin-read-fact';
import { ShipFacts } from '../molecules/ship-facts';
import { ShipReportCard } from '../molecules/ship-report-card';
import { ShipName } from '../../../../components/molecules/ship-name';

interface ShipHeaderProps {
  /** The ship, once loaded. */
  ship: ShipDetail | undefined;
  /** The id the page was opened with, named when no such ship exists. */
  shipId?: ShipId;
  state: 'ready' | 'loading' | 'not-found';
  /** The ship's actions, as its state allows. None for argo or a retired ship. */
  actions?: ReactNode;
  /** The time its times are measured to. */
  now: Date;
  /** The viewer's fleet, for a report's message task; undefined until the session is known. */
  viewerFleetId: FleetId | undefined;
  /** Where "Back to fleet overview" goes. */
  backHref?: string;
  /** The ship one of the console's plugins runs as: it shows a plugin chip (#368). */
  isPluginShip?: boolean;
  /** The part that serves its current lease, when known: its trierarch is the computer the facts name. */
  servedBy?: ComputerSide | null;
  /** Whether the trierarch plugin is on: a trierarch then links to its machine, and Usage shows. */
  hasTrierarchs?: boolean;
  /** The Usage page filtered to this ship; none without the trierarch plugin. */
  usageHref?: string;
  /** In a sealed fleet, why the gateway reads its payloads (decision 0068, B19); no mark without it. */
  gatewayReader?: GatewayReader;
  /** What is wrong with the ship, the one to lead with first (services/ship-problem.ts). */
  problems?: readonly ShipProblem[];
  /** Its counts above zero, as chips (services/ship-needs.ts). */
  needs?: readonly ShipNeed[];
  /** Jumps to the item a chip counts. */
  onJump?: (target: NeedTarget) => void;
}

function ShipTypeAndKind({ ship, isPluginShip }: { ship: ShipDetail; isPluginShip: boolean | undefined }) {
  return (
    <>
      {isPluginShip ? (
        <Badge variant="kind" data-testid="ship-plugin">
          <Plug aria-hidden />
          plugin
        </Badge>
      ) : null}
      <Badge variant="type">{ship.type}</Badge>
      {ship.kind === 'trierarch' ? (
        <Badge variant="kind" data-testid="ship-kind">
          <Monitor aria-hidden />
          Kind: Trierarch
        </Badge>
      ) : null}
    </>
  );
}

/** Decision 0070 keeps the ship's identity and lifecycle dates for its retained history. */
function RemovedShipHeader({ ship, retiredAt, removedAt }: { ship: ShipDetail; retiredAt: string; removedAt: string }) {
  const dates = [
    { label: 'Commissioned', value: ship.commissionedAt },
    { label: 'Retired', value: retiredAt },
    { label: 'Removed', value: removedAt },
  ];

  return (
    <div data-testid="ship-header" className="flex flex-col gap-4 max-sm:gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2.5 max-sm:flex-col max-sm:items-start max-sm:gap-1.5">
        <h1 className="min-w-0">
          <ShipName name={ship.name} shipId={ship.id} size="title" isSuffixShown />
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status="retired" look="pill" />
          <ShipTypeAndKind ship={ship} isPluginShip={ship.kind === 'plugin'} />
        </div>
      </div>
      <Notice icon={<Archive aria-hidden />}>
        Retired on <ShipDateTime value={retiredAt} />, removed on <ShipDateTime value={removedAt} />. Kept: its name, type and the history that names it.
      </Notice>
      <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-border bg-border">
        {dates.map(({ label, value }) => (
          <div key={label} className="flex min-w-0 flex-col gap-0.5 bg-card px-3.5 py-2.5">
            <dt className="text-meta text-muted-foreground">{label}</dt>
            <dd className="text-body text-foreground"><time dateTime={value}>{dayDate(new Date(value))}</time></dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function ShipDateTime({ value }: { value: string }) {
  const date = new Date(value);
  return <time dateTime={value}>{dayDate(date)}, {clockTime(date)}</time>;
}

function Notice({ icon, children, testId }: { icon: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <p data-testid={testId} className="flex items-center gap-2 rounded-lg border border-border bg-muted px-3.5 py-2.5 text-meta text-muted-foreground [&_svg]:size-(--size-icon-sm) [&_svg]:shrink-0">
      {icon}
      <span>{children}</span>
    </p>
  );
}

/** The gateway's ship, linked to its page when the console knows its id. */
function GatewayName({ gateway }: { gateway: GatewayReader['gateway'] }) {
  return gateway.shipId === undefined ? (
    <span className="font-medium text-foreground">{gateway.name}</span>
  ) : (
    <Link href={`/ships/${gateway.shipId}`} className="font-medium text-foreground underline underline-offset-2">
      {gateway.name}
    </Link>
  );
}

/** That the gateway reads the ship's payloads, and why, naming the gateway's ship (decision 0068, D4, B19). */
function GatewayMark({ reader }: { reader: GatewayReader }) {
  return (
    <Notice icon={<Eye aria-hidden />} testId="ship-gateway-mark">
      The gateway reads this ship’s payloads:{' '}
      {reader.as === 'crew' ? (
        <>
          <GatewayName gateway={reader.gateway} /> crews it.
        </>
      ) : (
        <>
          it is <GatewayName gateway={reader.gateway} />’s proxy ship for an outside party.
        </>
      )}
    </Notice>
  );
}

/** The computer the facts line names: the trierarch that serves the ship, linked, or the place its session named. */
function computerOf(ship: ShipDetail, { servedBy, hasTrierarchs }: { servedBy: ComputerSide | null | undefined; hasTrierarchs: boolean }): { name: string; href?: string } | null {
  if (servedBy?.kind === 'trierarch') {
    return { name: servedBy.trierarch.name, href: hasTrierarchs ? `/trierarchs/${servedBy.trierarch.id}` : `/ships/${servedBy.trierarch.id}` };
  }
  // A place of its own words (OTHER) already shows as where it runs.
  const description = ship.location?.kind === 'OTHER' ? null : shipLocationDescription(ship, servedBy);
  return description === null ? null : { name: description };
}

/**
 * The top of the ship page (docs/design/ship-page, views 1 and 3): its name
 * with its type chip and its actions, the summary of its statement, one line
 * of key facts (harness, location, model, computer, owner, usage), then its
 * report in full, which a problem leads and its counts follow as chips. Its
 * status (Crewed) does not show beside its state; Retired still does. argo
 * says it is the operator's ship; a retired ship is read-only. In a sealed
 * fleet a ship the gateway reads says so, naming the gateway's ship. What
 * sets a ship up (its crew request, statement, owner, permissions, labels
 * and ids) is the Setup tab's.
 */
export function ShipHeader({ ship, shipId, state, actions, now, viewerFleetId, backHref = '/', isPluginShip = false, servedBy, hasTrierarchs = false, usageHref, gatewayReader, problems = [], needs = [], onJump }: ShipHeaderProps) {
  if (state === 'loading' || (state === 'ready' && ship === undefined)) {
    return (
      <div aria-busy data-testid="ship-header" className="flex flex-col gap-3">
        <span className="sr-only">Loading the ship</span>
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-5.5 w-16" />
        </div>
        <Skeleton className="h-5 w-3/5" />
        <Skeleton className="h-4.5 w-2/5" />
        <Skeleton className="h-24 w-full rounded-lg" />
      </div>
    );
  }
  if (state === 'not-found' || ship === undefined) {
    return (
      <div data-testid="ship-header">
        <EmptyState
          variant="section"
          icon={<CircleAlert />}
          title="Ship not found"
          description={
            <>
              No ship with the id {shipId ? <span className="font-mono text-id">{shipId}</span> : 'given'} exists in
              this fleet. The link may be incomplete. Retired ships keep their page.
            </>
          }
          action={
            <Button
              size="sm"
              nativeButton={false}
              render={({ children, ...props }) => (
                <Link href={backHref} {...props}>
                  {children}
                </Link>
              )}
            >
              Back to fleet overview
            </Button>
          }
        />
      </div>
    );
  }

  if (ship.removedAt !== null && ship.retiredAt !== null) {
    return <RemovedShipHeader ship={ship} retiredAt={ship.retiredAt} removedAt={ship.removedAt} />;
  }

  const isOperator = ship.kind === 'operator';
  const isRetired = ship.status === 'retired';
  const summary = isOperator ? null : statementSummaryOf(ship.statement);
  return (
    <div data-testid="ship-header" className="flex min-w-0 flex-col">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <h1 className="min-w-0">
            <ShipName name={ship.name} shipId={ship.id} size="title" isSuffixShown={isRetired} />
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            {isRetired ? <ShipState state="retired" /> : null}
            {isOperator ? (
              <Badge variant="kind">
                <UserRound aria-hidden />
                operator
              </Badge>
            ) : (
              <ShipTypeAndKind ship={ship} isPluginShip={isPluginShip} />
            )}
          </div>
        </div>
        {actions && !isRetired ? <div className="ml-auto flex min-w-0 max-sm:ml-0 max-sm:w-full">{actions}</div> : null}
      </div>
      {summary === null ? null : (
        <p data-testid="ship-statement-summary" className="mt-1.5 max-w-200 text-prose text-muted-foreground wrap-anywhere">
          {summary}
        </p>
      )}
      {isRetired ? null : (
        <div className="mt-2">
          <ShipFacts
            harness={ship.harness}
            isHarnessUnknown={ship.kind === 'agent' && ship.status === 'crewed' && ship.harness === null}
            location={ship.location}
            model={ship.model}
            computer={computerOf(ship, { servedBy, hasTrierarchs })}
            owner={ship.owner === null ? null : { name: ship.owner.name, href: `/ships/${ship.owner.id}` }}
            usageHref={usageHref}
            now={now}
          />
        </div>
      )}
      <div className="mt-4 flex min-w-0 flex-col gap-3 empty:hidden">
        {isOperator ? (
          <Notice icon={<Info aria-hidden />}>
            argo is your ship. This console session crews it. It can’t be released, renamed or retired.
          </Notice>
        ) : null}
        {isRetired && ship.retiredAt !== null ? (
          <Notice icon={<Archive aria-hidden />}>
            Retired on {fullDateTime(new Date(ship.retiredAt))}. Read-only.
          </Notice>
        ) : null}
        {gatewayReader === undefined ? null : <GatewayMark reader={gatewayReader} />}
        {isRetired ? null : (
          <ShipReportCard
            ship={ship}
            now={now}
            viewerFleetId={viewerFleetId}
            problems={problems}
            needs={needs}
            onJump={(target) => {
              onJump?.(target);
            }}
          />
        )}
        {ship.kind === 'plugin' && <PluginReadFact reads={ship.pluginReads} />}
      </div>
    </div>
  );
}

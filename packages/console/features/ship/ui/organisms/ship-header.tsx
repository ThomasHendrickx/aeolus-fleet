import type { AlertOutput, ComputerSide, FleetId, ShipDetail, ShipId } from '@aeolus-fleet/common';
import { Archive, CircleAlert, Eye, Info, KeyRound, Monitor, Plug, UserRound } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { Button, classNames, EmptyState, ShipState, Skeleton, Badge, StatusBadge } from '@aeolus-fleet/ui';
import { clockTime, dayDate, duration, fullDateTime, lastSeen, relativeTime, shortDateTime } from '../../../../lib/relative-time';
import { CopyButton } from '../../../../components/atoms/copy-button';
import { LocationTag } from '../../../../components/molecules/location-tag';
import type { GatewayReader } from '../../services/gateway-reader';
import { shipLocationDescription } from '../../services/ship-location';
import { ModelLine } from '../molecules/model-line';
import { PingStatus } from '../molecules/ping-status';
import { ReportDetails } from '../molecules/report-details';
import { PluginReadFact } from '../molecules/plugin-read-fact';
import { ShipStatement } from '../molecules/ship-statement';
import { ReportLine } from '../../../../components/molecules/report-line';
import { ActivityLine } from '../../../../components/molecules/activity-line';
import { AlertPanel } from '../../../../components/molecules/alert-panel';
import { alertShipPanel } from '../../../../lib/alert';
import { expectationLines } from '../../../../lib/expectations';
import { ShipName } from '../../../../components/molecules/ship-name';

const DAY_MS = 24 * 60 * 60 * 1000;

interface ShipHeaderProps {
  /** The ship, once loaded. */
  ship: ShipDetail | undefined;
  /** The id the page was opened with, named when no such ship exists. */
  shipId?: ShipId;
  state: 'ready' | 'loading' | 'not-found';
  /** The ship's actions, as its state allows: Get starting prompt, Release. None for argo or a retired ship. */
  actions?: ReactNode;
  permissions?: ReactNode;
  /** The ship's crew request card, between its head and its meta strip (canvas CrShipA). */
  crewRequest?: ReactNode;
  /** The time "Crewed since" is measured to. */
  now: Date;
  /** The viewer's fleet, for a report's message task; undefined until the session is known. */
  viewerFleetId: FleetId | undefined;
  /** Where "Back to fleet overview" goes. */
  backHref?: string;
  /** The ship's labels, read-only or with yours to change, once the fleet's labels are read (#102); no Labels row until then. */
  labels?: ReactNode;
  /** Who owns it, with Change owner when the session may (docs/design/ship-owners); no Owner row for argo and the viewer, which no ship owns. */
  owner?: ReactNode;
  /** The ship one of the console's plugins runs as: it shows a plugin chip (#368). */
  isPluginShip?: boolean;
  /** Its side of the way (#756): the part that serves it, its turn and its oldest delivery waiting; no Delivery row without it. */
  way?: ReactNode;
  /** The part that serves its current lease, when known. */
  servedBy?: ComputerSide | null;
  /** In a sealed fleet, why the gateway reads its payloads (decision 0068, B19); no mark without it. */
  gatewayReader?: GatewayReader;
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

/** An open alert above the meta strip (docs/design/monitoring, 4.8): what parted and for how long, the expectation, since when, the owner told, "clears by itself". */
function ShipOpenAlert({ alert, now }: { alert: AlertOutput; now: Date }) {
  const { headline, detail, caption } = alertShipPanel(alert, now);
  return <AlertPanel heading={headline} lines={[{ key: alert.id, text: detail ?? '', caption }]} testId="ship-open-alert" />;
}

function MetaCell({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={classNames('flex min-w-0 flex-col gap-1 bg-card px-3.5 py-3', className)}>
      <dt className="text-meta text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 items-center gap-1.5 text-body text-foreground">{children}</dd>
    </div>
  );
}

/** "14:21 · 11 min", or "26 Sep, 08:02 · 1 d 2 h" for a crew aboard over a day. */
function crewedSince(since: Date, now: Date): string {
  const when = now.getTime() - since.getTime() < DAY_MS ? clockTime(since) : shortDateTime(since);
  return `${when} · ${duration(since, now)}`;
}

function MetaStrip({
  ship,
  now,
  viewerFleetId,
  labels,
  owner,
  way,
  servedBy,
}: {
  ship: ShipDetail;
  now: Date;
  viewerFleetId: FleetId | undefined;
  labels: ReactNode;
  owner: ReactNode;
  way: ReactNode;
  servedBy: ComputerSide | null | undefined;
}) {
  const isOperator = ship.kind === 'operator';
  const expectations = expectationLines(ship.expectations, { reportTask: ship.report?.task ?? null, now, viewerFleetId });
  const since = ship.crewedSince === null ? null : new Date(ship.crewedSince);
  const commissionedAt = new Date(ship.commissionedAt);
  const reportCellWidth = ship.report === null ? undefined : 'max-sm:col-span-2';
  return (
    <dl className="grid grid-cols-4 gap-px overflow-hidden rounded-lg border border-border bg-border max-sm:grid-cols-2">
      <MetaCell label="Location" className={reportCellWidth}>
        <span className="inline-flex min-w-0 flex-col gap-0.5">
          <LocationTag kind={ship.location?.kind ?? null} description={shipLocationDescription(ship, servedBy)} size="md" />
          <ModelLine harness={ship.harness} model={ship.model?.id ?? null} isHarnessUnknown={ship.kind === 'agent' && ship.status === 'crewed' && ship.harness === null} testId="ship-model" />
          {ship.lastSeenAt === null ? null : (
            <time
              dateTime={ship.lastSeenAt}
              title={fullDateTime(new Date(ship.lastSeenAt))}
              data-testid="ship-last-seen"
              className="text-meta text-muted-foreground tabular-nums"
            >
              {lastSeen(new Date(ship.lastSeenAt), now)}
            </time>
          )}
          <PingStatus ping={ship.ping} now={now} testId="ship-ping-status" />
          {ship.kind !== 'agent' && ship.kind !== 'plugin' && ship.kind !== 'trierarch' ? null : <ReportLine report={ship.report} now={now} variant="full" viewerFleetId={viewerFleetId} testId="ship-report" />}
          <ActivityLine activity={ship.activity} now={now} variant="full" testId="ship-activity" />
        </span>
      </MetaCell>
      <MetaCell label="Crewed since">
        {since ? (
          <time dateTime={ship.crewedSince ?? undefined} title={fullDateTime(since)} className="tabular-nums">
            {crewedSince(since, now)}
          </time>
        ) : (
          <span className="text-muted-foreground">Not crewed</span>
        )}
      </MetaCell>
      <MetaCell label="Commissioned">
        <time dateTime={ship.commissionedAt} title={fullDateTime(commissionedAt)}>
          {isOperator ? `Fleet created ${dayDate(commissionedAt)}` : dayDate(commissionedAt)}
        </time>
      </MetaCell>
      <MetaCell label="Ship id" className={reportCellWidth}>
        <span className="truncate font-mono text-id">{ship.id}</span>
        <CopyButton value={ship.id} label="Copy ship id" />
      </MetaCell>
      {way === undefined ? null : (
        <div className="col-span-4 flex min-w-0 items-start gap-4 bg-card px-3.5 py-2.5 max-sm:col-span-2 max-sm:flex-col max-sm:gap-1.5" data-testid="ship-delivery">
          <dt className="shrink-0 text-meta text-muted-foreground">Delivery</dt>
          <dd className="min-w-0 flex-1">{way}</dd>
        </div>
      )}
      {expectations.length === 0 ? null : (
        <div className="col-span-4 flex min-w-0 items-start gap-4 bg-card px-3.5 py-2.5 max-sm:col-span-2 max-sm:flex-col max-sm:gap-1.5" data-testid="ship-expectations">
          <dt className="shrink-0 text-meta text-muted-foreground">Expectations</dt>
          <dd className="flex min-w-0 flex-1 flex-col gap-0.5">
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
          </dd>
        </div>
      )}
      {owner === undefined ? null : (
        <div className="col-span-4 flex min-w-0 items-center gap-4 bg-card px-3.5 py-2.5 max-sm:col-span-2 max-sm:flex-col max-sm:items-start max-sm:gap-1.5" data-testid="ship-owner">
          <dt className="shrink-0 text-meta text-muted-foreground">Owner</dt>
          <dd className="min-w-0 flex-1 text-body text-foreground">{owner}</dd>
        </div>
      )}
      {isOperator ? null : (
        <div className="col-span-4 flex min-w-0 items-start gap-4 bg-card px-3.5 py-2.5 max-sm:col-span-2 max-sm:flex-col max-sm:gap-1.5">
          <dt className="shrink-0 text-meta text-muted-foreground">Statement</dt>
          <dd className="min-w-0 flex-1">
            <ShipStatement statement={ship.statement} testId="ship-statement" />
          </dd>
        </div>
      )}
      {labels === undefined ? null : (
        <div className="col-span-4 flex min-w-0 items-center gap-4 bg-card px-3.5 py-2.5 max-sm:col-span-2 max-sm:flex-col max-sm:items-start max-sm:gap-1.5" data-testid="ship-labels">
          <dt className="shrink-0 text-meta text-muted-foreground">Labels</dt>
          <dd className="min-w-0 flex-1">{labels}</dd>
        </div>
      )}
    </dl>
  );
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

/**
 * The top of the ship page (docs/design/png/ShipHeader.png): name, status,
 * type or the operator chip, the actions its state allows, and a meta strip
 * of where it runs, since when it is crewed, when it was commissioned and its
 * id, with its side of the way (#756), its owner (decision 0045), its statement (decision 0047) and its labels at its foot (#102), then its crew's report details, folded, when it has any. Its crew
 * request card, when given, sits above the meta strip, and its open alerts below that (decision 0071). argo says it is the operator's ship; a retired ship is read-only. In a sealed fleet a ship the gateway reads says so, naming the gateway's ship.
 */
export function ShipHeader({ ship, shipId, state, actions, permissions, crewRequest, now, viewerFleetId, backHref = '/', labels, owner, isPluginShip = false, way, servedBy, gatewayReader }: ShipHeaderProps) {
  if (state === 'loading' || (state === 'ready' && ship === undefined)) {
    return (
      <div aria-busy data-testid="ship-header" className="flex flex-col gap-4">
        <span className="sr-only">Loading the ship</span>
        <div className="flex items-center gap-2">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-6 w-20" />
          <Skeleton className="h-6 w-16" />
        </div>
        <Skeleton className="h-16 w-full rounded-lg" />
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
  return (
    <div data-testid="ship-header" className="flex flex-col gap-4 max-sm:gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5 max-sm:flex-col max-sm:items-start max-sm:gap-1.5">
          <h1 className="min-w-0">
            <ShipName name={ship.name} shipId={ship.id} size="title" isSuffixShown={isRetired} />
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            <ShipState state={ship.status} />
            {ship.openAlertCount > 0 ? <ShipState state="alert" isBadge /> : null}
            {isOperator ? (
              <Badge variant="kind">
                <UserRound aria-hidden />
                operator
              </Badge>
            ) : (
              <>
                <ShipTypeAndKind ship={ship} isPluginShip={isPluginShip} />
              </>
            )}
            {ship.status === 'awaitingCrew' && ship.startingPrompt === null ? (
              <span className="inline-flex items-center gap-1.5 text-meta text-muted-foreground [&_svg]:size-(--size-icon-sm)">
                <KeyRound aria-hidden />
                No starting prompt issued
              </span>
            ) : null}
            {ship.status === 'awaitingCrew' && ship.startingPrompt !== null ? (
              <span className="inline-flex items-center gap-1.5 text-meta text-muted-foreground [&_svg]:size-(--size-icon-sm)">
                <KeyRound aria-hidden />
                <span>
                  Prompt issued{' '}
                  <time dateTime={ship.startingPrompt.issuedAt} title={fullDateTime(new Date(ship.startingPrompt.issuedAt))}>
                    {relativeTime(new Date(ship.startingPrompt.issuedAt), now)}
                  </time>
                  {ship.startingPrompt.isClaimed ? ', claimed' : ', not claimed yet'}
                </span>
              </span>
            ) : null}
          </div>
        </div>
        {actions && !isRetired ? (
          <div className={classNames('flex flex-wrap items-center gap-2', 'max-sm:w-full max-sm:[&>*]:flex-1')}>
            {actions}
          </div>
        ) : null}
      </div>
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
      {crewRequest}
      {ship.openAlerts.map((alert) => (
        <ShipOpenAlert key={alert.id} alert={alert} now={now} />
      ))}
      <MetaStrip ship={ship} now={now} viewerFleetId={viewerFleetId} labels={labels} owner={owner} way={way} servedBy={servedBy} />
      {ship.kind === 'plugin' && <PluginReadFact reads={ship.pluginReads} />}
      {permissions ?? (ship.kind === 'operator' || ship.kind === 'viewer' ? null : <div className="flex flex-col gap-3"><h2 className="text-section font-semibold">Permissions</h2><div className="flex flex-wrap gap-1.5">{ship.scopes.map((scope) => <Badge key={scope} variant="type" data-testid="ship-fleet-scope">{scope}</Badge>)}</div></div>)}
      {(ship.kind === 'agent' || ship.kind === 'plugin' || ship.kind === 'trierarch') && ship.report?.details && ship.report.detailsBytes !== null ? (
        <ReportDetails details={ship.report.details} bytes={ship.report.detailsBytes} version={ship.report.detailsVersion} testId="ship-report-details" />
      ) : null}
    </div>
  );
}

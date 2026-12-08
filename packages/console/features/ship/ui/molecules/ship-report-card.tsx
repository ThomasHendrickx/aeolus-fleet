import type { FleetId, ShipDetail } from '@aeolus-fleet/common';
import { RotateCcw } from 'lucide-react';

import { classNames, ShipState } from '@aeolus-fleet/ui';
import { ActivityLine } from '../../../../components/molecules/activity-line';
import { ReportLine } from '../../../../components/molecules/report-line';
import { fullDateTime, sinceTime } from '../../../../lib/relative-time';
import type { NeedTarget, ShipNeed } from '../../services/ship-needs';
import type { ShipProblem } from '../../services/ship-problem';
import { NeedChips } from './need-chips';
import { PingStatus } from './ping-status';
import { ReportDetails } from './report-details';

interface ShipReportCardProps {
  ship: ShipDetail;
  now: Date;
  /** The viewer's fleet, for a report's message task; undefined until the session is known. */
  viewerFleetId: FleetId | undefined;
  /** What is wrong with the ship, the one to lead with first; none while it does its job. */
  problems: readonly ShipProblem[];
  /** Its counts above zero, as chips. */
  needs: readonly ShipNeed[];
  onJump: (target: NeedTarget) => void;
}

/** The mark of a problem: the Alert badge, the Awaiting crew state, or the restart mark beside its words. */
function ProblemMark({ problem }: { problem: ShipProblem }) {
  if (problem.kind === 'awaitingCrew') {
    return <ShipState state="awaitingCrew" className="text-body-touch" />;
  }
  return problem.tone === 'attention' ? <ShipState state="alert" isBadge /> : <RotateCcw aria-hidden className="size-(--size-icon) shrink-0 text-tone-waiting-fg" />;
}

/** One problem: its mark, what is wrong, then since when and what else is known. */
function ProblemLine({ problem, now, isLead }: { problem: ShipProblem; now: Date; isLead: boolean }) {
  const since = problem.since === null ? null : new Date(problem.since);
  return (
    <div data-testid="ship-problem" data-kind={problem.kind} data-tone={problem.tone} className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
      <ProblemMark problem={problem} />
      {/* Awaiting crew is its own state: its mark already says the words. */}
      {problem.kind === 'awaitingCrew' ? null : (
        <span className={classNames('min-w-0 font-medium wrap-anywhere', isLead ? 'text-body-touch' : 'text-body', problem.tone === 'attention' ? 'text-tone-attention-fg' : 'text-tone-waiting-fg')}>{problem.what}</span>
      )}
      <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-meta text-muted-foreground">
        {since === null ? null : (
          <span>
            since{' '}
            <time dateTime={problem.since ?? undefined} title={fullDateTime(since)} className="tabular-nums">
              {sinceTime(since, now)}
            </time>
          </span>
        )}
        {since !== null && problem.detail !== null ? <span aria-hidden>·</span> : null}
        {problem.detail === null ? null : <span>{problem.detail}</span>}
      </span>
    </div>
  );
}

/**
 * The report of a ship's header (docs/design/ship-page, views 1 and 3): its
 * state word, its report in full and never cut off, its task and step, when
 * it changed and when the ship was last seen. A problem replaces the state
 * word: the card takes the problem's tone, leads with what is wrong, and the
 * report moves under "Last report". Its counts above zero show as chips that
 * jump to their item. Then what its trierarch last saw of the session and how
 * its last ping stands, and the report's details, folded.
 */
export function ShipReportCard({ ship, now, viewerFleetId, problems, needs, onJump }: ShipReportCardProps) {
  const [lead, ...others] = problems;
  const hasReport = ship.kind === 'agent' || ship.kind === 'plugin' || ship.kind === 'trierarch';
  const report = hasReport ? (
    <ReportLine report={ship.report} now={now} variant="full" viewerFleetId={viewerFleetId} lastSeenAt={ship.lastSeenAt} isLast={lead !== undefined} testId="ship-report" />
  ) : null;
  const hasFoot = ship.activity !== null || ship.ping !== null;
  if (lead === undefined && report === null && needs.length === 0 && !hasFoot) {
    return null;
  }
  return (
    <section
      aria-label={lead === undefined ? 'Report' : 'Problem and last report'}
      data-testid="ship-report-card"
      data-problem={lead?.kind}
      className={classNames(
        'flex min-w-0 flex-col rounded-lg border bg-card px-4 py-3',
        lead === undefined ? 'border-border' : lead.tone === 'attention' ? 'border-tone-attention-border' : 'border-tone-waiting-border',
      )}
    >
      {lead === undefined ? (
        report
      ) : (
        <div className="flex min-w-0 flex-col gap-1.5">
          <ProblemLine problem={lead} now={now} isLead />
          {others.map((problem) => (
            <ProblemLine key={problem.key} problem={problem} now={now} isLead={false} />
          ))}
        </div>
      )}
      {needs.length === 0 ? null : (
        <div className="mt-2.5">
          <NeedChips needs={needs} onJump={onJump} />
        </div>
      )}
      {/* Without a report there is no last report to show: a ship awaiting crew has none. */}
      {lead !== undefined && report !== null && ship.report !== null ? <div className="mt-3 border-t border-border pt-2.5">{report}</div> : null}
      {hasFoot ? (
        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
          <ActivityLine activity={ship.activity} now={now} variant="full" testId="ship-activity" />
          <PingStatus ping={ship.ping} now={now} testId="ship-ping-status" />
        </div>
      ) : null}
      {hasReport && ship.report?.details && ship.report.detailsBytes !== null ? (
        <div className="mt-3">
          <ReportDetails details={ship.report.details} bytes={ship.report.detailsBytes} version={ship.report.detailsVersion} testId="ship-report-details" />
        </div>
      ) : null}
    </section>
  );
}

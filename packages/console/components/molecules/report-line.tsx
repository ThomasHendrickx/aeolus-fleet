import type { FleetId, ListedShip, ReportTask } from '@aeolus-fleet/common';
import { CircleDot, CircleHelp, GitPullRequest, Link, Mail, type LucideIcon } from 'lucide-react';

import { classNames, ShipState } from '@aeolus-fleet/ui';
import { fullDateTime, lastSeen } from '../../lib/relative-time';
import { reportAge, reportChangedWhen, reportedWhen, reportText } from '../../lib/report';
import { reportStepText, reportTaskLabel, type ReportTaskLabel } from '../../lib/report-task';

const TASK_ICONS: Record<ReportTaskLabel['icon'], LucideIcon> = {
  pullRequest: GitPullRequest,
  issue: CircleDot,
  link: Link,
  message: Mail,
  unknown: CircleHelp,
};

type Report = NonNullable<ListedShip['report']>;

/**
 * What a ship says it is doing (docs/design/png/ReportLine.png,
 * docs/design/monitoring): the state as ShipState draws it (docs/design/state-colours), the task
 * per kind and the step, the note in the foreground. In a row, the note is cut to
 * one line with when it reported, short ("2 min"), or both times in the
 * title. On the ship page (docs/design/ship-page) the note wraps in full and
 * is never cut off at any width: the state word leads, with when the report
 * last changed ("changed 4 min ago") and when the ship was last seen beside
 * it, the note under it, then the task and the step. Under a problem it reads
 * as the last report: labelled so, its note muted. "No report yet" before the
 * crew reports. Never colour alone: the icon and the word say the state.
 */
export function ReportLine({
  report,
  now,
  variant,
  viewerFleetId,
  isTimeInTitle = false,
  lastSeenAt = null,
  isLast = false,
  testId,
}: {
  report: ListedShip['report'];
  now: Date;
  variant: 'row' | 'full';
  /** The ship page: when its session last called the fleet, beside when the report changed; null while no session crews it. */
  lastSeenAt?: string | null;
  /** The ship page under a problem: the report reads as the last one. */
  isLast?: boolean;
  /** The viewer's fleet: a message task in it reads "a message"; undefined until the session is known. */
  viewerFleetId: FleetId | undefined;
  /** FleetTable: the times move to the title, as LastSeen carries recency there. */
  isTimeInTitle?: boolean;
  /** The test id of the line, by where it shows. */
  testId: string;
}) {
  if (report === null) {
    return (
      <span
        data-testid={testId}
        data-state="none"
        className={classNames('flex min-w-0 items-center gap-1.5 text-muted-foreground', variant === 'full' ? 'flex-wrap gap-x-2.5 gap-y-1 text-body' : 'text-meta')}
      >
        No report yet
        {variant === 'full' && lastSeenAt !== null ? (
          <time dateTime={lastSeenAt} title={fullDateTime(new Date(lastSeenAt))} data-testid="ship-last-seen" className="ml-auto text-meta tabular-nums max-sm:ml-0 max-sm:w-full">
            {lastSeenWords(new Date(lastSeenAt), now)}
          </time>
        ) : null}
      </span>
    );
  }
  return variant === 'full' ? (
    <FullReport report={report} now={now} viewerFleetId={viewerFleetId} lastSeenAt={lastSeenAt} isLast={isLast} testId={testId} />
  ) : (
    <RowReport report={report} now={now} viewerFleetId={viewerFleetId} isTimeInTitle={isTimeInTitle} testId={testId} />
  );
}

function RowReport({
  report,
  now,
  viewerFleetId,
  isTimeInTitle,
  testId,
}: {
  report: Report;
  now: Date;
  viewerFleetId: FleetId | undefined;
  isTimeInTitle: boolean;
  testId: string;
}) {
  const reportedAt = new Date(report.reportedAt);
  const title = isTimeInTitle
    ? `${reportText(report)} · ${reportChangedWhen(new Date(report.reportChangedAt), now)} · ${reportedWhen(reportedAt, now)}`
    : reportText(report);
  return (
    <span data-testid={testId} data-state={report.state} title={title} className="flex min-w-0 items-center gap-1.5 text-meta">
      <ShipState state={report.state} className="shrink-0" />
      {report.task === null ? null : <TaskLabel task={{ ...report.task, canOpen: report.taskView?.canOpen === true, fleetName: report.taskView?.fleetName ?? null }} viewerFleetId={viewerFleetId} testId={`${testId}-task`} />}
      {report.step === null ? null : <StepText text={reportStepText(report.step, 'row')} testId={`${testId}-step`} />}
      {report.note === null ? null : <span className="min-w-0 truncate text-foreground">{report.note}</span>}
      {isTimeInTitle ? null : (
        <time dateTime={report.reportedAt} title={fullDateTime(reportedAt)} className="shrink-0 text-muted-foreground tabular-nums">
          {reportAge(reportedAt, now)}
        </time>
      )}
    </span>
  );
}

/** "last seen 12 s ago": the words of LastSeen inside a line. */
function lastSeenWords(at: Date, now: Date): string {
  return lastSeen(at, now).replace(/^Last/, 'last');
}

function FullReport({
  report,
  now,
  viewerFleetId,
  lastSeenAt,
  isLast,
  testId,
}: {
  report: Report;
  now: Date;
  viewerFleetId: FleetId | undefined;
  lastSeenAt: string | null;
  isLast: boolean;
  testId: string;
}) {
  const changedAt = new Date(report.reportChangedAt);
  return (
    <div data-testid={testId} data-state={report.state} className="flex min-w-0 flex-col">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
        {isLast ? <span className="text-caption font-medium text-muted-foreground">Last report</span> : null}
        <ShipState state={report.state} className="shrink-0" />
        <span className="ml-auto text-meta text-muted-foreground tabular-nums max-sm:ml-0 max-sm:w-full">
          <time dateTime={report.reportChangedAt} title={`${fullDateTime(changedAt)} · ${reportedWhen(new Date(report.reportedAt), now)}`} data-testid={`${testId}-changed`}>
            {reportChangedWhen(changedAt, now)}
          </time>
          {lastSeenAt === null ? null : (
            <>
              {' · '}
              <time dateTime={lastSeenAt} title={fullDateTime(new Date(lastSeenAt))} data-testid="ship-last-seen">
                {lastSeenWords(new Date(lastSeenAt), now)}
              </time>
            </>
          )}
        </span>
      </div>
      {report.note === null ? null : (
        // The one thing its owner checks: every word shows, at any width. The text is the phone body's size on every screen.
        <p data-testid={`${testId}-note`} className={classNames('min-w-0 whitespace-normal wrap-anywhere', isLast ? 'mt-1 text-prose text-muted-foreground' : 'mt-1.5 text-body-touch text-foreground')}>
          {report.note}
        </p>
      )}
      {report.task === null && report.step === null ? null : (
        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
          {report.task === null ? null : <TaskLabel task={{ ...report.task, canOpen: report.taskView?.canOpen === true, fleetName: report.taskView?.fleetName ?? null }} viewerFleetId={viewerFleetId} testId={`${testId}-task`} />}
          {report.step === null ? null : <StepText text={reportStepText(report.step, 'full')} testId={`${testId}-step`} />}
        </div>
      )}
    </div>
  );
}

/** The task per kind: a link where the server allows it, URL tasks in a new tab, muted text otherwise; its title holds the whole URL or the ids. */
function TaskLabel({ task, viewerFleetId, testId }: { task: ReportTask; viewerFleetId: FleetId | undefined; testId: string }) {
  const { icon, label, title, href } = reportTaskLabel(task, viewerFleetId);
  const Icon = TASK_ICONS[icon];
  const content = (
    <>
      <Icon aria-hidden className="size-(--size-icon-sm) shrink-0" />
      <span className="truncate">{label}</span>
    </>
  );
  // The label keeps its width up to a cap, so the note truncates first, as a long URL does past the cap.
  const frame = 'inline-flex min-w-0 max-w-48 shrink-0 items-center gap-1 font-mono text-meta';
  return href === null ? (
    <span data-testid={testId} title={title} className={classNames(frame, 'text-muted-foreground')}>
      {content}
    </span>
  ) : (
    <a
      data-testid={testId}
      href={href}
      target={task.kind === 'url' ? '_blank' : undefined}
      rel="noreferrer"
      title={title}
      className={classNames(frame, 'text-foreground underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring')}
    >
      {content}
    </a>
  );
}

function StepText({ text, testId }: { text: string; testId: string }) {
  return (
    <span data-testid={testId} className="shrink-0 whitespace-nowrap text-meta text-muted-foreground tabular-nums">
      {text}
    </span>
  );
}

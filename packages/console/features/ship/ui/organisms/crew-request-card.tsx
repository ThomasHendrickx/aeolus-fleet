import type { ApprovalProblem, ApprovalsStatusRead, GuardStatus, Party } from '@aeolus-fleet/common';
import { CircleX, Clock, KeyRound, ListChecks, LoaderCircle, Pen, Power, RotateCcw, ShipWheel } from 'lucide-react';
import Link from 'next/link';
import { Fragment, type ReactNode } from 'react';

import { KEY_NOTE_WORDS, LOGIN_WORDS, NEXT_TOOLTIP, SPEND_TOOLTIP, usd, type ShipLogin } from '../../../../lib/api-key-logins';
import { useConsoleConstants } from '../../../../lib/console-constants';
import { crewRequestAction, isRestartable, restartWords, type CrewRequestStage } from '../../../../lib/crew-request';
import type { SettingsRow } from '../../../../lib/crew-settings-form';
import { harnessWord } from '../../../../lib/harness';
import type { LabelChip as LabelChipData } from '../../../../lib/labels';
import { machineLabelsText, noMatchWords } from '../../../../lib/machine-labels';
import { clockTime, fullDateTime, inlineRelativeTime, shortDateTime, sinceTime } from '../../../../lib/relative-time';
import { capitalised, OPERATOR_NAME } from '../../../../lib/sentence';
import { Button, Tooltip, TooltipContent, TooltipTrigger, InlineError, StatusBadge } from '@aeolus-fleet/ui';
import { LabelChip } from '../../../../components/molecules/label-chip';

/** What the card is doing: the action whose call is out. */
export type CrewRequestBusy = 'request' | 'remove' | 'restart' | undefined;

interface CrewRequestCardProps {
  guard?: GuardStatus | null;
  /** The approvals its trierarch reported; null while unknown, which shows no Approvals row. */
  approvals?: ApprovalsStatusRead | null;
  stage: CrewRequestStage;
  /** Who asked for it, as recorded on the request; null while unknown. */
  requestedBy: Party | null;
  /** When its crew status last changed: when it stopped, crashed or was asked to release. */
  statusChangedAt?: string;
  now: Date;
  /** Whether the session may write crew requests (fleet:manage); a viewer reads only. */
  canManage: boolean;
  /** Whether the ship awaits crew, so a starting prompt crews it by hand. */
  isAwaitingCrew: boolean;
  /**
   * Whether the trierarch plugin is on: Request crew then asks for settings,
   * Edit changes them, the trierarch links to its machine, and no starting
   * prompt is offered on the card (the ship header still offers it).
   */
  hasTrierarchs?: boolean;
  /** The request's settings as rows, when they are crew settings. */
  settingsRows?: readonly SettingsRow[];
  /** The machine labels it asks for, as chips; none for any machine (#102). */
  machineLabels?: readonly LabelChipData[];
  /** The login its trierarch reports for it, what it spent on the key, and its key while not ready (aeolus-fleet-trierarch's api keys design, K12). */
  login?: ShipLogin;
  /** How its deliveries reach it (services/ship-way.ts): the Delivery row; none while no session crews it. */
  deliveryWay?: ReactNode;
  /** Edit the request's settings (decision 3); none without the plugin. */
  onEdit?: () => void;
  busy?: CrewRequestBusy;
  /** The last action that failed, with why: nothing changed. */
  error?: { action: Exclude<CrewRequestBusy, undefined>; message: string };
  onRequest: () => void;
  onRemove: () => void;
  /** Opens the release confirm. */
  onRelease: () => void;
  onRestart: () => void;
  onGetStartingPrompt: () => void;
}

const FAILED: Record<Exclude<CrewRequestBusy, undefined>, string> = {
  request: 'Couldn’t request crew',
  remove: 'Couldn’t remove the request',
  restart: 'Couldn’t restart the crew',
};

function Time({ at, now, children }: { at: string; now: Date; children?: ReactNode }) {
  return (
    <time dateTime={at} title={fullDateTime(new Date(at))} className="tabular-nums">
      {children ?? sinceTime(new Date(at), now)}
    </time>
  );
}

/** A trierarch as the card names it: a link to its machine in the Trierarchs section, or to its ship without it. */
function TrierarchLink({ trierarch, hasTrierarchs }: { trierarch: Party; hasTrierarchs: boolean }) {
  return (
    <Link
      href={hasTrierarchs ? `/trierarchs/${trierarch.id}` : `/ships/${trierarch.id}`}
      data-testid="crew-request-trierarch"
      className="inline-flex min-w-0 items-center gap-1.5 font-medium text-foreground underline decoration-input underline-offset-3 [&_svg]:size-(--size-icon-sm) [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
    >
      <ShipWheel aria-hidden />
      <span className="truncate">{trierarch.name}</span>
    </Link>
  );
}

/** Who asked for it and when: "you · 6 min ago". argo reads "you". */
function RequestedBy({ requestedBy, requestedAt, now }: { requestedBy: Party | null; requestedAt: string; now: Date }) {
  const who = requestedBy === null ? null : requestedBy.name === OPERATOR_NAME ? 'you' : requestedBy.name;
  return (
    <span data-testid="crew-request-requested-by">
      {who === null ? null : `${who} · `}
      <Time at={requestedAt} now={now}>
        {shortDateTime(new Date(requestedAt))}
      </Time>
    </span>
  );
}

const NOTE_TONES = {
  note: 'border-border bg-muted text-muted-foreground',
  waiting: 'border-tone-waiting-border bg-tone-waiting-bg text-tone-waiting-fg',
  attention: 'border-tone-attention-border bg-tone-attention-bg text-tone-attention-fg',
} as const;

/** A fact about the crew under the card's head: muted, or in its alert tone (docs/design/conventions.md, "Colour"). */
function Note({
  tone, icon, children, isHistorical = false,
}: { tone: keyof typeof NOTE_TONES; icon: ReactNode; children: ReactNode; isHistorical?: boolean }) {
  const role = isHistorical ? 'note' : tone === 'attention' ? 'alert' : tone === 'waiting' ? 'status' : 'note';
  return (
    <div
      role={role}
      data-testid={isHistorical ? 'crew-request-approval-problem' : 'crew-request-note'}
      className={`flex items-start gap-2 rounded-lg border px-3 ${isHistorical ? 'py-2' : 'py-2.5'} text-meta [&_svg]:mt-0.5 [&_svg]:size-(--size-icon-sm) [&_svg]:shrink-0 ${NOTE_TONES[tone]}`}
    >
      {icon}
      <span className={isHistorical ? 'min-w-0 break-words' : undefined}>{children}</span>
    </div>
  );
}

/** The note an assigned request shows for its status; none while it runs. */
function statusNote(stage: Extract<CrewRequestStage, { kind: 'assigned' }>, at: { statusChangedAt?: string; now: Date }): ReactNode {
  const { trierarch } = stage;
  const when = at.statusChangedAt === undefined ? null : <Time at={at.statusChangedAt} now={at.now} />;
  switch (stage.status) {
    case 'crewing':
      return (
        <Note tone="note" icon={<LoaderCircle aria-hidden />}>
          {trierarch.name} is starting the session.
        </Note>
      );
    case 'running':
      return null;
    case 'restarting':
      return (
        <Note tone="waiting" icon={<RotateCcw aria-hidden />}>
          <strong className="font-medium">{when === null ? 'The session stopped.' : <>The session stopped at {when}.</>}</strong> {trierarch.name} is
          starting it again. Once its restarts are used up it stops trying and the request shows Crashed.
        </Note>
      );
    case 'crashed':
      return (
        <Note tone="attention" icon={<CircleX aria-hidden />}>
          <strong className="font-medium">{when === null ? 'Crashed.' : <>Crashed at {when}.</>}</strong> The session kept stopping and {trierarch.name}{' '}
          stopped trying. The lease still holds, so new deliveries wait in the inbox. Restart crews it again with the same settings.
        </Note>
      );
    case 'releasing':
      return (
        <Note tone="note" icon={<Power aria-hidden />}>
          Releasing: {trierarch.name} is stopping the session and cleaning up. The request goes away once it confirms.
        </Note>
      );
  }
}

/** How the session stands beside the badge (#332): since when it runs, and its restart attempt, as the trierarch wrote them. */
function SessionMeta({ stage, now }: { stage: Extract<CrewRequestStage, { kind: 'assigned' }>; now: Date }) {
  const startedAt = stage.status === 'running' ? stage.startedAt : null;
  const restarts = restartWords(stage);
  if (startedAt === null && restarts === undefined) {
    return null;
  }
  return (
    <span className="text-meta text-muted-foreground" data-testid="crew-request-session">
      {startedAt === null ? null : (
        <>
          since <Time at={startedAt} now={now} />
        </>
      )}
      {startedAt !== null && restarts !== undefined ? ' · ' : null}
      {restarts}
    </span>
  );
}

const REPOSITORY_ROW_TEST_IDS: Readonly<Record<string, string>> = { 'Main repository': 'crew-request-main-repository', 'Sub-repositories': 'crew-request-sub-repositories' };

/** One row of the card's list: its label, then its value, which wraps; the label sits above the value on a phone. */
function Row({ label, testId, children }: { label: string; testId?: string; children: ReactNode }) {
  return (
    <div data-testid={testId} className="grid min-w-0 grid-cols-[9.375rem_minmax(0,1fr)] gap-x-3 gap-y-0.5 max-sm:grid-cols-1">
      <dt className="text-body text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 flex-wrap items-center gap-1.5 text-body wrap-anywhere">{children}</dd>
    </div>
  );
}

/** Repositories as mono chips, each with its branch after a dot when it has one (docs/design/ship-repositories). */
function Repositories({ repositories }: { repositories: NonNullable<SettingsRow['repositories']> }) {
  return repositories.map(({ repository, ref }) => (
    <span
      key={repository}
      data-testid="crew-request-repository"
      className="inline-flex h-5.5 max-w-full min-w-0 items-center rounded-sm border border-border bg-secondary px-1.5 font-mono text-id whitespace-nowrap text-foreground"
    >
      <span className="truncate font-medium">{repository}</span>
      {ref === undefined ? null : <span className="truncate text-muted-foreground">{` · ${ref}`}</span>}
    </span>
  ));
}

/** The failed 4.1 check of a rejected answer, as the console words it (docs/design/approval-problems, 4.3). */
const ANSWER_CHECK_WORDS: Record<Extract<ApprovalProblem, { kind: 'answer-not-counted' }>['cause'], string> = {
  question: 'Not an answer to an open question of this ship.',
  owner: 'Not from the owner it was asked of.',
  root: 'No person at the root of this ship’s owner chain.',
  'decided-by': 'Who decided does not match who answered.',
};

/** One problem in the attention tone: the kind, when, how often, the action and the cause; a rejected answer links to its message. */
function ApprovalProblemLine({ problem, now }: { problem: ApprovalProblem; now: Date }) {
  return (
    <Note tone="attention" icon={<CircleX aria-hidden />} isHistorical>
      <strong className="font-medium">{problem.kind === 'asking-failed' ? 'Asking failed' : 'Answer not counted'}</strong>{' '}
      <Time at={problem.at} now={now}>
        {inlineRelativeTime(new Date(problem.at), now)}
      </Time>
      {problem.count > 1 ? `, ${String(problem.count)} times` : null}: <span className="font-mono text-id break-all">{problem.action}</span>.{' '}
      {problem.kind === 'asking-failed' ? (
        problem.cause
      ) : (
        <>
          {ANSWER_CHECK_WORDS[problem.cause]}{' '}
          <Link href={`/messages/${problem.messageId}`} data-testid="crew-request-approval-message" className="font-medium underline underline-offset-3">
            Open message
          </Link>
        </>
      )}
    </Note>
  );
}

/** The Approvals row (A6): the open count, then one line per problem, newest first. The outcomes stay API only. */
function ApprovalsRow({ approvals, now }: { approvals: ApprovalsStatusRead; now: Date }) {
  return (
    <Row label="Approvals" testId="crew-request-approvals">
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="text-body tabular-nums">{approvals.open} open</span>
        {approvals.problems.map((problem) => (
          <ApprovalProblemLine key={`${problem.kind}:${problem.firstAt}:${problem.at}:${problem.action}`} problem={problem} now={now} />
        ))}
      </span>
    </Row>
  );
}

/** Whether a setting holds nothing: it then reads in the Not set line, never as a row of its own. */
function isUnset(row: SettingsRow): boolean {
  return row.repositories === undefined ? row.value === null : row.repositories.length === 0;
}

/**
 * The request as a list of label and value (docs/design/ship-page, view 4):
 * every setting that is set, the guard and the approvals its trierarch
 * reported, the machine labels it asks for, who requested it and how its
 * deliveries reach it. The settings that hold nothing read in one line: "Not
 * set: MCP servers · Squadron · Rule set".
 */
function SettingsList({
  rows = [],
  machineLabels,
  guard,
  approvals,
  requestedBy,
  requestedAt,
  deliveryWay,
  now,
}: {
  rows?: readonly SettingsRow[];
  machineLabels?: readonly LabelChipData[];
  guard?: GuardStatus | null;
  approvals?: ApprovalsStatusRead | null;
  requestedBy: Party | null;
  requestedAt: string;
  deliveryWay?: ReactNode;
  now: Date;
}) {
  const unset = [...rows.filter(isUnset).map((row) => row.label), ...(rows.length > 0 && machineLabels?.length === 0 ? ['Machine labels'] : [])];
  return (
    <>
      <dl data-testid="crew-request-settings" className="flex min-w-0 flex-col gap-2">
        {rows
          .filter((row) => !isUnset(row))
          .map((row) => (
            <Row key={row.label} label={row.label} testId={REPOSITORY_ROW_TEST_IDS[row.label]}>
              {row.repositories === undefined ? (
                <>
                  <span className={row.isMono ? 'font-mono text-id' : undefined}>{row.label === 'Harness' && row.value !== null ? harnessWord(row.value) : row.value}</span>
                  {row.meta === undefined ? null : <span className="text-meta text-muted-foreground">{row.meta}</span>}
                </>
              ) : (
                <Repositories repositories={row.repositories} />
              )}
            </Row>
          ))}
        {guard === undefined || guard === null ? null : (
          <>
            <Row label="Guard" testId="crew-request-guard">
              {guard.sets.length === 0 ? <span className="text-muted-foreground">None</span> : guard.sets.map((set) => (
                <span key={`${set.repository}:${set.name}`} title={`${set.repository} @ ${set.commit}`}
                  className="inline-flex max-w-full items-center gap-1 rounded border border-input bg-secondary px-1.5 font-mono text-id text-foreground">
                  <span className="min-w-0 break-all">{set.name}</span>
                  <span className="shrink-0 text-muted-foreground"> @ {set.commit.slice(0, 7)}</span>
                  {set.floor ? <span className="rounded border border-input px-1 font-sans text-caption">Floor</span> : null}
                </span>
              ))}
            </Row>
            <Row label="Refusals" testId="crew-request-refusals">
              <span className="tabular-nums">{guard.refusals}{guard.refusals === 0 ? null : <span className="text-meta text-muted-foreground">, see the Timeline’s tool calls</span>}</span>
            </Row>
          </>
        )}
        {approvals === undefined || approvals === null ? null : <ApprovalsRow approvals={approvals} now={now} />}
        {machineLabels === undefined || machineLabels.length === 0 ? null : (
          <Row label="Machine labels" testId="crew-request-machine-labels">
            {machineLabels.map((chip, index) => (
              <Fragment key={chip.valueId}>
                {index === 0 ? null : <span className="text-meta text-muted-foreground">and</span>}
                <LabelChip chip={chip} />
              </Fragment>
            ))}
          </Row>
        )}
        <Row label="Requested by">
          <RequestedBy requestedBy={requestedBy} requestedAt={requestedAt} now={now} />
        </Row>
        {deliveryWay === undefined ? null : (
          <Row label="Delivery" testId="crew-request-delivery">
            {deliveryWay}
          </Row>
        )}
      </dl>
      {unset.length === 0 ? null : (
        <p data-testid="crew-request-not-set" className="text-body text-muted-foreground">
          Not set: {unset.join(' · ')}
        </p>
      )}
    </>
  );
}

/** "API key", or "Subscription, next: API key" while its next start would use the other login (K3). */
function LoginWords({ login }: { login: ShipLogin }) {
  return (
    <span className="text-meta" data-testid="crew-request-login">
      <span className="text-muted-foreground">· </span>
      {LOGIN_WORDS[login.login]}
      {login.next === undefined ? null : (
        <>
          ,{' '}
          <Tooltip>
            <TooltipTrigger render={<span data-testid="crew-request-login-next" />}>next: {LOGIN_WORDS[login.next]}</TooltipTrigger>
            <TooltipContent>{NEXT_TOOLTIP}</TooltipContent>
          </Tooltip>
        </>
      )}
    </span>
  );
}

/** One note in the attention tone while its key is not ready: since when, and that deliveries wait (K9). */
function KeyNote({ keyNotReady }: { keyNotReady: NonNullable<ShipLogin['keyNotReady']> }) {
  return (
    <Note tone="attention" icon={<KeyRound aria-hidden />}>
      <strong className="font-medium">{KEY_NOTE_WORDS[keyNotReady.key]}</strong>
      {keyNotReady.at === undefined ? null : (
        <>
          {' '}since{' '}
          <time dateTime={keyNotReady.at} title={fullDateTime(new Date(keyNotReady.at))} className="tabular-nums">
            {clockTime(new Date(keyNotReady.at))}
          </time>
        </>
      )}
      . Deliveries wait.
    </Note>
  );
}

/** "Spent on key $12.50", at list prices. */
function SpentOnKey({ amount }: { amount: number }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<span data-testid="crew-request-spent-on-key" className="self-start text-meta text-muted-foreground" />}>
        Spent on key <span className="font-medium text-foreground tabular-nums">{usd(amount)}</span>
      </TooltipTrigger>
      <TooltipContent>{SPEND_TOOLTIP}</TooltipContent>
    </Tooltip>
  );
}

function Heading() {
  return <h2 className="text-section font-semibold">Crew request</h2>;
}

/**
 * A ship's crew request on its Setup tab (docs/design/ship-page, view 4;
 * canvas CrewRequest; #245): its state, the trierarch that crews it as a link
 * to its machine (to its ship without the Trierarchs section), and its
 * actions: Edit, Remove request before a crew and Release once crewed, with
 * Restart on a crashed request. Then every setting, who requested it and how
 * its deliveries reach it, and in one line the settings that hold nothing.
 * Without a request it offers Request crew, which puts the ship on the
 * operator's to-do to crew by hand, and still says how the deliveries of a
 * crewed ship reach it. A viewer reads it without actions.
 */
export function CrewRequestCard(props: CrewRequestCardProps) {
  const { noMachineMatchesReason } = useConsoleConstants();
  const { stage, requestedBy, now, canManage, isAwaitingCrew, busy, error } = props;
  const failed = error === undefined ? null : <InlineError title={FAILED[error.action]} description={`${error.message} Nothing changed.`} />;

  if (stage.kind === 'none') {
    return (
      <section aria-label="Crew request" data-testid="crew-request" className="flex min-w-0 flex-col gap-2.5 rounded-lg border border-border bg-card px-3.5 pt-3 pb-3.5">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
          <Heading />
          <p className="min-w-0 flex-1 text-meta text-muted-foreground">
            {props.hasTrierarchs
              ? 'No crew request. A crew request keeps this ship crewed: a trierarch starts a session for it and restarts it when it stops.'
              : 'No crew request. A crew request puts this ship on your Needs crew list until you crew it by hand.'}
          </p>
          {canManage ? (
            <Button size="sm" icon={<ListChecks />} isLoading={busy === 'request'} onClick={props.onRequest} data-testid="crew-request-request">
              Request crew
            </Button>
          ) : null}
        </div>
        {/* A ship crewed without a request still says how its deliveries reach it. */}
        {props.deliveryWay === undefined ? null : (
          <dl className="flex min-w-0 flex-col gap-2">
            <Row label="Delivery" testId="crew-request-delivery">
              {props.deliveryWay}
            </Row>
          </dl>
        )}
        {failed}
      </section>
    );
  }

  const action = crewRequestAction(stage);
  const isBusy = busy !== undefined;
  // What the request means while it stands as it does, in one sentence.
  const standing =
    stage.kind === 'needsCrew' && !props.hasTrierarchs
      ? 'On your Needs crew list. Crew it by hand: get a starting prompt and start a session with it. Crewing it fulfils the request; the request stays until you remove it.'
      : stage.kind === 'crewedByHand'
        ? `${stage.crewedBy.name === OPERATOR_NAME ? 'You' : stage.crewedBy.name} crewed it by hand. The request stands: if the lease ends, the ship is back on Needs crew until you crew it again or release it.`
        : stage.kind === 'assigned' && stage.status !== 'releasing'
          ? 'The trierarch keeps it crewed until you release it.'
          : null;
  return (
    <section aria-label="Crew request" data-testid="crew-request" className="flex min-w-0 flex-col gap-2.5 rounded-lg border border-border bg-card px-3.5 pt-3 pb-3.5">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
        <Heading />
        <span className="inline-flex min-w-0 items-center gap-2" data-testid="crew-request-state">
          {stage.kind === 'assigned' ? <StatusBadge status={stage.status} /> : <StatusBadge status={stage.kind} />}
          {stage.kind === 'needsCrew' ? (
            <span className="text-meta text-muted-foreground">
              {props.hasTrierarchs ? (
                'not assigned yet'
              ) : (
                stage.reason ?? (
                  <>
                    since <Time at={stage.requestedAt} now={now} />
                  </>
                )
              )}
            </span>
          ) : null}
          {stage.kind === 'crewedByHand' && stage.since !== null ? (
            <span className="text-meta text-muted-foreground">
              since <Time at={stage.since} now={now} />
            </span>
          ) : null}
          {stage.kind === 'assigned' ? <SessionMeta stage={stage} now={now} /> : null}
          {stage.kind === 'assigned' && stage.status === 'releasing' && props.statusChangedAt !== undefined ? (
            <span className="text-meta text-muted-foreground">
              asked <Time at={props.statusChangedAt} now={now} />
            </span>
          ) : null}
        </span>
        {stage.kind === 'assigned' ? (
          <span className="inline-flex min-w-0 items-center gap-1 text-meta">
            on <TrierarchLink trierarch={stage.trierarch} hasTrierarchs={props.hasTrierarchs ?? false} />
            {props.login === undefined ? null : <LoginWords login={props.login} />}
          </span>
        ) : null}
        <span className="flex-1" />
        {stage.kind === 'assigned' && stage.status === 'releasing' ? (
          <span className="text-meta text-muted-foreground">Waiting for {stage.trierarch.name}</span>
        ) : null}
        {canManage ? (
          <div className="flex flex-wrap items-center gap-2">
            {action === 'remove' ? (
              <Button size="sm" variant="ghost" isLoading={busy === 'remove'} disabled={isBusy} onClick={props.onRemove} data-testid="crew-request-remove">
                Remove request
              </Button>
            ) : null}
            {isRestartable(stage) ? (
              <Button size="sm" icon={<RotateCcw />} isLoading={busy === 'restart'} disabled={isBusy} onClick={props.onRestart} data-testid="crew-request-restart">
                Restart
              </Button>
            ) : null}
            {props.onEdit !== undefined && action !== undefined ? (
              <Button size="sm" icon={<Pen />} disabled={isBusy} onClick={props.onEdit} data-testid="crew-request-edit">
                Edit…
              </Button>
            ) : null}
            {action === 'release' ? (
              <Button size="sm" icon={<Power />} disabled={isBusy} onClick={props.onRelease} data-testid="crew-request-release">
                Release…
              </Button>
            ) : null}
            {stage.kind === 'needsCrew' && isAwaitingCrew && !props.hasTrierarchs ? (
              <Button size="sm" variant="primary" icon={<KeyRound />} disabled={isBusy} onClick={props.onGetStartingPrompt} data-testid="crew-request-prompt">
                Get starting prompt
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      {stage.kind === 'assigned' && props.login?.keyNotReady !== undefined ? <KeyNote keyNotReady={props.login.keyNotReady} /> : null}
      {stage.kind === 'assigned' ? statusNote(stage, { statusChangedAt: props.statusChangedAt, now }) : null}
      {stage.kind === 'needsCrew' && props.hasTrierarchs ? (
        stage.reason === null ? (
          <Note tone="note" icon={<LoaderCircle aria-hidden />}>
            Waiting for the trierarch plugin to assign a trierarch.
          </Note>
        ) : stage.reason === noMachineMatchesReason && props.machineLabels !== undefined && props.machineLabels.length > 0 ? (
          <Note tone="waiting" icon={<Clock aria-hidden />}>
            <strong className="font-medium">No machine matches these labels.</strong> The plugin places this ship only on a machine with {machineLabelsText(props.machineLabels)}, and none{' '}
            {noMatchWords(props.machineLabels.length).carries}. It assigns a trierarch as soon as one does; until then this ship is on Needs crew.
          </Note>
        ) : (
          <Note tone="waiting" icon={<Clock aria-hidden />}>
            <strong className="font-medium">{capitalised(stage.reason)}.</strong> The plugin assigns a trierarch as soon as one fits. Until then this ship is on Needs crew.
          </Note>
        )
      ) : null}
      {failed}
      <SettingsList rows={props.settingsRows} machineLabels={props.machineLabels} guard={props.guard} approvals={props.approvals} requestedBy={requestedBy} requestedAt={stage.requestedAt} deliveryWay={props.deliveryWay} now={now} />
      {stage.kind === 'assigned' && props.login?.spentOnKeyUsd !== undefined ? <SpentOnKey amount={props.login.spentOnKeyUsd} /> : null}
      {standing === null ? null : (
        <p data-testid="crew-request-standing" className="text-meta text-muted-foreground">
          {standing}
        </p>
      )}
    </section>
  );
}

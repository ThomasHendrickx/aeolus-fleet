import { idSchema, type AlertOutput, type ComputerSide, type ShipDetail, type ShipWay } from '@aeolus-fleet/common';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';

import { SQUADRONS_SHIP } from '../../../../lib/connect-plugin';
import { Button } from '@aeolus-fleet/ui';
import { ShipHeader } from './ship-header';
import { ARGO_SHIP, AWAITING_SHIP, CREWED_SHIP, HANDED_OVERDUE_WAY, minutesAgo, NOTHING_WAITING_WAY, NOW, PLANNER, RETIRED_SHIP, UNKNOWN_SHIP_ID, WATCHER_BUSY_WAY, questionSummaryOf } from '../../../../lib/fixtures/ship-page.fixtures';
import { VIEWER_FLEET_ID } from '../../../../lib/fixtures/report.fixtures';
import { CRASHED_SHIP, PROBLEM_NOW, PROBLEM_WAY, PR_LINK_MESSAGE, QUESTION_10, ALEX, WORKING_NOW, WORKING_SHIP } from '../../../../lib/fixtures/ship-timeline.fixtures';
import { shipNeedsOf } from '../../services/ship-needs';
import { shipProblemsOf } from '../../services/ship-problem';

const meta = {
  title: 'Organisms/ShipHeader',
  component: ShipHeader,
  args: { ship: CREWED_SHIP, state: 'ready', now: NOW, viewerFleetId: VIEWER_FLEET_ID, actions: <Button size="sm">Release…</Button>, onJump: fn() },
} satisfies Meta<typeof ShipHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The header's states as ShipState draws them (docs/design/state-colours): [word, tone]. The status Crewed is not among them. */
async function expectStates(canvasElement: HTMLElement, expected: string[][]) {
  const shown = within(within(canvasElement).getByTestId('ship-header'))
    .queryAllByTestId('ship-state')
    .map((state) => [state.textContent, state.dataset.tone ?? '']);
  await expect(shown).toEqual(expected);
}

const report = (state: 'working' | 'idle' | 'blocked', note: string): NonNullable<ShipDetail['report']> => ({ state, note, task: null, step: null, reportedAt: minutesAgo(3), reportChangedAt: minutesAgo(3), detailsVersion: 0, details: null, detailsBytes: null });

/** What the header leads with for a ship and its side of the way, as the page works it out (services/ship-problem.ts). */
function problemsOf(ship: ShipDetail, context: { way: ShipWay | undefined; now?: Date; crewStatusChangedAt?: string }) {
  return shipProblemsOf(ship, { way: context.way, now: context.now ?? NOW, ...(context.crewStatusChangedAt === undefined ? {} : { crewStatusChangedAt: context.crewStatusChangedAt }) });
}

/** View 1: a working ship. Its name and type, the summary of its statement, one line of facts and its report in full. */
export const Working: Story = {
  args: { ship: WORKING_SHIP, now: WORKING_NOW, servedBy: { kind: 'trierarch', trierarch: { id: PLANNER.id, name: 'trierarch-1' } }, hasTrierarchs: true, usageHref: `/usage?ship=${WORKING_SHIP.id}` },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expectStates(canvasElement, [['Working', 'active']]);
    await expect(canvas.getByTestId('ship-statement-summary')).toHaveTextContent('Designs screens for the acme dashboard: purpose first, then questions, then mockups you can click through.');
    await expect(canvas.getByTestId('ship-facts')).toHaveTextContent('Claude Code · Device·claude-opus-5-5·on trierarch-1·owned by lead-1·Usage');
    await expect(canvas.getByTestId('ship-computer').querySelector('a')).toHaveAttribute('href', `/trierarchs/${PLANNER.id}`);
    await expect(canvas.getByTestId('ship-usage')).toHaveAttribute('href', `/usage?ship=${WORKING_SHIP.id}`);
    await expect(canvas.getByTestId('ship-report-changed')).toHaveTextContent('changed 18 min ago');
    await expect(canvas.getByTestId('ship-last-seen')).toHaveTextContent('last seen 12 s ago');
    await expect(canvas.getByTestId('ship-report-step')).toBeVisible();
    // Crewed, Running, Busy or Idle and Nothing waiting are not the header's.
    await expect(canvas.getByTestId('ship-header')).not.toHaveTextContent(/Crewed|Running|Busy|Nothing waiting/);
    await expect(canvas.queryByTestId('ship-needs')).toBeNull();
    await expect(canvas.queryByTestId('ship-problem')).toBeNull();
  },
};
export const WorkingDark: Story = { ...Working, globals: { theme: 'dark' } };
export const WorkingPhone: Story = { ...Working, globals: { viewport: { value: 'mobile1' } } };

/** A crewed ship whose crew reported nothing yet. */
export const NoReportYet: Story = {
  play: async ({ canvasElement }) => {
    await expectStates(canvasElement, []);
    await expect(within(canvasElement).getByTestId('ship-report')).toHaveTextContent('No report yet');
    await expect(within(canvasElement).getByTestId('ship-last-seen')).toHaveTextContent('last seen 20 s ago');
  },
};

/** View 3: its crew request crashed. The problem replaces the state word, the report moves under Last report, and each count above zero is a chip that jumps to its item. */
export const CrewCrashed: Story = {
  args: {
    ship: CRASHED_SHIP,
    now: PROBLEM_NOW,
    problems: problemsOf(CRASHED_SHIP, { way: PROBLEM_WAY, now: PROBLEM_NOW, crewStatusChangedAt: '2026-12-03T01:23:05Z' }),
    needs: shipNeedsOf({ way: PROBLEM_WAY, summary: questionSummaryOf([{ messageId: QUESTION_10, to: ALEX, askedAt: '2026-12-03T01:05:00Z', isApproval: false }]), openApprovals: 0, now: PROBLEM_NOW }),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const problem = canvas.getByTestId('ship-problem');
    await expect(problem).toHaveAttribute('data-tone', 'attention');
    await expect(problem).toHaveTextContent('Crew request crashed on trierarch-1');
    await expect(problem).toHaveTextContent('2 restarts');
    await expectStates(canvasElement, [
      ['Alert', 'attention'],
      ['Working', 'active'],
    ]);
    const card = canvas.getByTestId('ship-report-card');
    await expect(card).toHaveTextContent('Last report');
    await expect(canvas.getByTestId('ship-report-note')).toHaveTextContent('#42 dashboard: mockups drafted; waiting on Alex for the overview layout (Q10)');
    await userEvent.click(canvas.getByTestId('ship-need-pendingDeliveries'));
    await expect(args.onJump).toHaveBeenLastCalledWith({ kind: 'message', messageId: PR_LINK_MESSAGE });
    await userEvent.click(canvas.getByTestId('ship-need-openQuestions'));
    await expect(args.onJump).toHaveBeenLastCalledWith({ kind: 'message', messageId: QUESTION_10 });
  },
};
export const CrewCrashedDark: Story = { ...CrewCrashed, globals: { theme: 'dark' } };
export const CrewCrashedPhone: Story = { ...CrewCrashed, globals: { viewport: { value: 'mobile1' } } };

const RESTARTING_SHIP: ShipDetail = { ...CRASHED_SHIP, crewRequest: CRASHED_SHIP.crewRequest === null ? null : { ...CRASHED_SHIP.crewRequest, status: 'restarting', attempt: 1 } };

/** Its crew request restarts: the waiting tone, since when and which attempt. */
export const CrewRestarting: Story = {
  args: { ship: RESTARTING_SHIP, now: PROBLEM_NOW, problems: problemsOf(RESTARTING_SHIP, { way: undefined, now: PROBLEM_NOW, crewStatusChangedAt: '2026-12-03T01:21:40Z' }) },
  play: async ({ canvasElement }) => {
    const problem = within(canvasElement).getByTestId('ship-problem');
    await expect(problem).toHaveAttribute('data-tone', 'waiting');
    await expect(problem).toHaveTextContent('Crew request restarting on trierarch-1');
    await expect(within(canvasElement).getByTestId('ship-report-card')).toHaveTextContent('Last report');
  },
};

/** A ship no session crews: Awaiting crew leads, with how its starting prompt stands; it has no report to show. */
export const AwaitingCrew: Story = {
  args: { ship: AWAITING_SHIP, problems: problemsOf(AWAITING_SHIP, { way: undefined }), actions: <Button variant="primary" size="sm">Get starting prompt</Button> },
  play: async ({ canvasElement }) => {
    await expectStates(canvasElement, [['Awaiting crew', 'waiting']]);
    await expect(within(canvasElement).getByTestId('ship-problem')).toHaveTextContent('No starting prompt issued');
    await expect(within(canvasElement).getByTestId('ship-report-card')).not.toHaveTextContent('Last report');
  },
};
export const AwaitingCrewDark: Story = { ...AwaitingCrew, globals: { theme: 'dark' } };

const WORKING_REPORT = report('working', 'Reviewing the store entry rename');

/** A message untaken past 10 minutes. */
export const MessageUntaken: Story = {
  args: {
    ship: { ...CREWED_SHIP, report: WORKING_REPORT },
    problems: problemsOf(CREWED_SHIP, { way: HANDED_OVERDUE_WAY }),
    needs: shipNeedsOf({ way: HANDED_OVERDUE_WAY, summary: questionSummaryOf([]), openApprovals: 0, now: NOW }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-problem')).toHaveTextContent('A message untaken for 12 min');
    await expect(canvas.getByTestId('ship-problem')).toHaveTextContent('argo told at 10 min');
    await expect(canvas.getByTestId('ship-need-pendingDeliveries')).toHaveTextContent('3 deliveries pending');
    await expect(canvas.getByTestId('ship-report-card')).toHaveTextContent('Last report');
  },
};

/** Working past 60 minutes without taking its messages. */
export const WorkingWithoutTaking: Story = {
  args: { ship: { ...CREWED_SHIP, report: WORKING_REPORT }, problems: problemsOf(CREWED_SHIP, { way: WATCHER_BUSY_WAY }), needs: shipNeedsOf({ way: WATCHER_BUSY_WAY, summary: questionSummaryOf([]), openApprovals: 0, now: NOW }) },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('ship-problem')).toHaveTextContent('Working 1 h 1 min without taking its messages');
  },
};

/** An open approval and nothing wrong: one chip, which opens the Setup tab while its request is not among the loaded events. */
export const OpenApproval: Story = {
  args: { ship: { ...CREWED_SHIP, report: WORKING_REPORT }, needs: shipNeedsOf({ way: NOTHING_WAITING_WAY, summary: questionSummaryOf([]), openApprovals: 1, now: NOW }) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-needs').querySelectorAll('button')).toHaveLength(1);
    await userEvent.click(canvas.getByTestId('ship-need-openApprovals'));
    await expect(args.onJump).toHaveBeenLastCalledWith({ kind: 'setup' });
    await expect(canvas.getByTestId('ship-report-card')).not.toHaveTextContent('Last report');
  },
};

const REPORT_UNCHANGED: AlertOutput = {
  id: idSchema('alert').parse('alt_01m66p4k2v9qz8f7x3n5c1b0td'),
  ship: { id: CREWED_SHIP.id, name: CREWED_SHIP.name },
  signal: 'report-unchanged',
  facts: { reportChangedAt: minutesAgo(190), state: 'working', minutes: 60, setBy: idSchema('ship').parse('shp_01m66p4k2v9qz8f7x3n5c1r1x0') },
  occurrenceKey: CREWED_SHIP.id,
  ownerShipId: idSchema('ship').parse('shp_01m66p4k2v9qz8f7x3n5c1r1x0'),
  since: minutesAgo(190),
  raisedAt: minutesAgo(130),
  cleared: null,
};
const ALERTED_SHIP: ShipDetail = {
  ...CREWED_SHIP,
  report: { ...WORKING_REPORT, reportChangedAt: minutesAgo(190) },
  activity: { at: minutesAgo(30), kind: 'tool', tool: 'Bash', reportedAt: minutesAgo(25), intervalSeconds: 30 },
  openAlertCount: 1,
  openAlerts: [REPORT_UNCHANGED],
};

/** The monitoring design's open alert leads the header: what parted and for how long, the expectation, since when, that it clears by itself. */
export const OpenAlert: Story = {
  args: { ship: ALERTED_SHIP, problems: problemsOf(ALERTED_SHIP, { way: NOTHING_WAITING_WAY }) },
  play: async ({ canvasElement }) => {
    await expectStates(canvasElement, [
      ['Alert', 'attention'],
      ['Working', 'active'],
    ]);
    await expect(within(canvasElement).getByText('Alert', { exact: true })).toHaveClass('rounded-full');
    const alert = within(canvasElement).getByTestId('ship-problem');
    await expect(alert).toHaveTextContent('Report unchanged 3 h 10 min');
    await expect(alert).toHaveTextContent('Expected within 60 min');
    await expect(alert).toHaveTextContent('clears by itself');
  },
};
export const OpenAlertPhone: Story = { ...OpenAlert, globals: { viewport: { value: 'mobile1' } } };
export const OpenAlertDark: Story = { ...OpenAlert, globals: { theme: 'dark' } };

/** reviewer-01 after argo pinged it: waiting, answered with pong, or acknowledged without pong. */
export const PingWaiting: Story = {
  args: { ship: { ...CREWED_SHIP, ping: { state: 'waiting', sentAt: minutesAgo(3), answeredAt: null } } },
};
export const PingAnswered: Story = {
  args: {
    ship: {
      ...CREWED_SHIP,
      ping: { state: 'answered', sentAt: minutesAgo(3), answeredAt: new Date(NOW.getTime() - 3 * 60_000 + 4_000).toISOString() },
    },
  },
};
export const PingReceived: Story = {
  args: { ship: { ...CREWED_SHIP, ping: { state: 'acknowledged', sentAt: minutesAgo(3), answeredAt: null } } },
};
/** A crew that reported it is blocked, with a note: Blocked in violet. */
export const Reported: Story = {
  play: async ({ canvasElement }) => expectStates(canvasElement, [['Blocked', 'blocked']]),
  args: { ship: { ...CREWED_SHIP, report: report('blocked', 'waiting for review on PR 88') } },
};
/** The monitoring design's Activity line under the report: what the trierarch last observed of the session. */
export const WithActivity: Story = {
  args: { ship: { ...CREWED_SHIP, activity: { at: minutesAgo(2), kind: 'tool', tool: 'Bash', reportedAt: minutesAgo(0.2), intervalSeconds: 30 } } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('ship-activity')).toHaveTextContent('Tool call 2 min ago');
  },
};
/** The trierarch stopped writing: activity unknown, with when it last reported, never stopped work. */
export const ActivityUnknown: Story = {
  args: { ship: { ...CREWED_SHIP, activity: { at: minutesAgo(30), kind: 'tool', tool: 'Bash', reportedAt: minutesAgo(25), intervalSeconds: 30 } } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('ship-activity')).toHaveTextContent('Activity unknown, trierarch last reported 25 min ago');
  },
};
export const ActivityUnknownPhone: Story = { ...ActivityUnknown, globals: { viewport: { value: 'mobile1' } } };
export const WithReportDetails: Story = {
  args: {
    ship: {
      ...CREWED_SHIP,
      report: { state: 'working', note: '4 of 6 running, 1 crashed', task: null, step: null, reportedAt: minutesAgo(1), reportChangedAt: minutesAgo(1), detailsVersion: 12, details: { running: 4, crashed: 1 }, detailsBytes: 25 },
    },
  },
};

const LONG_REPORT_NOTE = 'Checking the complete report with a long unbroken reference: verylongunbrokenreferenceverylongunbrokenreferenceverylongunbrokenreference before sending the result.';

/** The report in full, never cut off, at every width from 360 to 2560, with its task, step, when it changed and last seen. */
export const LongReport: Story = {
  args: {
    ship: {
      ...CREWED_SHIP,
      model: { id: 'claude-opus-5-5', statedAt: minutesAgo(11) },
      report: { state: 'working', note: LONG_REPORT_NOTE, task: { kind: 'url', url: 'https://github.com/acme/ops/pull/88' }, step: { at: 2, of: 3 }, reportedAt: minutesAgo(1), reportChangedAt: minutesAgo(4), detailsVersion: 0, details: null, detailsBytes: null },
      activity: { at: minutesAgo(2), kind: 'tool', tool: 'Bash', reportedAt: minutesAgo(0.2), intervalSeconds: 30 },
    },
  },
  play: async ({ canvas }) => {
    const note = canvas.getByText(LONG_REPORT_NOTE);
    const card = canvas.getByTestId('ship-report-card');
    const range = document.createRange();
    range.selectNodeContents(note);

    async function expectFullReport() {
      const bounds = card.getBoundingClientRect();
      const header = canvas.getByTestId('ship-header').getBoundingClientRect();
      if (window.innerWidth === 390) {
        await expect(note.getBoundingClientRect().width).toBeGreaterThan(header.width / 2);
      }
      await expect(getComputedStyle(note).whiteSpace).toBe('normal');
      await expect(getComputedStyle(note).textOverflow).not.toBe('ellipsis');
      await expect(note.scrollWidth).toBeLessThanOrEqual(note.clientWidth);
      for (const line of range.getClientRects()) {
        await expect(line.right).toBeLessThanOrEqual(bounds.right + 1);
        await expect(line.bottom).toBeLessThanOrEqual(bounds.bottom + 1);
      }
      await expect(within(card).getByTestId('ship-state')).toHaveTextContent('Working');
      await expect(canvas.getByTestId('ship-report-task')).toBeVisible();
      await expect(canvas.getByTestId('ship-report-task')).toHaveAttribute('href', 'https://github.com/acme/ops/pull/88');
      await expect(canvas.getByTestId('ship-report-step')).toBeVisible();
      await expect(canvas.getByTestId('ship-report-changed')).toHaveTextContent('changed 4 min ago');
      await expect(canvas.getByTestId('ship-last-seen')).toBeVisible();
      await expect(canvas.getByTestId('ship-activity')).toBeVisible();
      await expect(canvas.getByTestId('ship-model')).toBeVisible();
      await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    }

    if (!('__vitest_browser__' in window)) {
      await expectFullReport();
      return;
    }
    const { page } = await import('vitest/browser');
    const original = { width: window.innerWidth, height: window.innerHeight };
    try {
      for (const width of [360, 375, 390, 1440, 1920, 2560]) {
        await page.viewport(width, 1200);
        await expectFullReport();
      }
    } finally {
      await page.viewport(original.width, original.height);
    }
  },
};
export const LongReportPhone: Story = { ...LongReport, globals: { viewport: { value: 'mobile1' } } };
/** The same long report under a problem: the last report wraps too. */
export const LongLastReport: Story = {
  args: { ...LongReport.args, problems: problemsOf(CREWED_SHIP, { way: HANDED_OVERDUE_WAY }) },
  play: async ({ canvas }) => {
    const note = canvas.getByText(LONG_REPORT_NOTE);
    await expect(getComputedStyle(note).whiteSpace).toBe('normal');
    await expect(note.scrollWidth).toBeLessThanOrEqual(note.clientWidth);
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};
export const LongLastReportPhone: Story = { ...LongLastReport, globals: { viewport: { value: 'mobile1' } } };

export const Argo: Story = { args: { ship: ARGO_SHIP, actions: undefined } };
/** A retired ship still shows its status, Retired, and no report or facts. */
export const Retired: Story = {
  args: { ship: RETIRED_SHIP },
  play: async ({ canvasElement }) => {
    await expectStates(canvasElement, [['Retired', 'ended']]);
    await expect(within(canvasElement).queryByTestId('ship-report-card')).toBeNull();
  },
};
export const Removed: Story = {
  args: { ship: { ...RETIRED_SHIP, scopes: [], removedAt: '2026-10-04T15:00:00Z' } },
  play: async ({ canvas }) => {
    const retired = canvas.getByText('Retired', { exact: true, selector: 'span' });
    await expect(retired).toHaveAttribute('data-slot', 'status-badge');
    await expect(retired).toHaveAttribute('data-status', 'retired');
    await expect(canvas.getByRole('heading', { level: 1 })).toHaveTextContent(RETIRED_SHIP.id.slice(-4));
    await expect(canvas.getByText(/Kept: its name, type and the history that names it/)).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Release…' })).not.toBeInTheDocument();
  },
};
export const Loading: Story = { args: { ship: undefined, state: 'loading' } };
export const NotFound: Story = { args: { ship: undefined, shipId: UNKNOWN_SHIP_ID, state: 'not-found' } };
export const Phone: Story = { globals: { viewport: { value: 'mobile1' } } };

/** A plugin's own ship, squadrons' here: a plugin chip beside its type (#368). */
export const PluginShip: Story = {
  args: {
    ship: { ...CREWED_SHIP, name: SQUADRONS_SHIP.name, type: SQUADRONS_SHIP.type, scopes: ['messages:send', 'messages:receive', ...SQUADRONS_SHIP.scopes] },
    isPluginShip: true,
  },
};

/** A plugin ship reports what it does (decision 0050): its report line and details show, as an agent ship's do. */
export const PluginShipReported: Story = {
  args: {
    ship: {
      ...CREWED_SHIP,
      kind: 'plugin',
      name: SQUADRONS_SHIP.name,
      type: SQUADRONS_SHIP.type,
      model: null,
      report: { state: 'working', note: 'Watching 2 squadrons', task: null, step: null, reportedAt: minutesAgo(1), reportChangedAt: minutesAgo(1), detailsVersion: 3, details: { squadrons: 2 }, detailsBytes: 15 },
    },
    isPluginShip: true,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-report')).toHaveTextContent('Watching 2 squadrons');
    await expect(canvas.getByTestId('ship-report-details')).toBeInTheDocument();
  },
};

/** What its crew says it is (decision 0047): the first sentence of its summary under its name; the whole statement is the Setup tab's. */
export const WithStatement: Story = {
  args: { ship: { ...CREWED_SHIP, statement: { by: 'crew', version: 1, summary: 'Reviews pull requests. It reads the diff, runs the tests and answers with findings.', capabilities: [{ name: 'review_pr', title: 'Review a pull request' }] } } },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('ship-statement-summary')).toHaveTextContent(/^Reviews pull requests\.$/);
  },
};
/** A ship no crew stated yet shows the note it was commissioned with. */
export const WithCommissionNote: Story = {
  args: { ship: { ...CREWED_SHIP, statement: { by: 'commission', note: 'Reviews what the builders send it.' } } },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('ship-statement-summary')).toHaveTextContent('Reviews what the builders send it.');
  },
};

const GATEWAY = { shipId: idSchema('ship').parse('shp_01jc9t5n2w8q4r7x3k6m1v4mzk'), name: 'gateway' };
const SUPPORT_DESK = { ...CREWED_SHIP, name: 'support-desk', type: 'person', kind: 'person' as const, harness: 'gateway', location: { kind: 'CLOUD' as const, description: null } };
const ACME_INTAKE = { ...CREWED_SHIP, name: 'acme-intake', type: 'mcp-client', kind: 'app' as const, commissionedByShipId: GATEWAY.shipId };

/** A sealed fleet, a ship the gateway crews: the mark names the gateway's ship (decision 0068, B19). */
export const ReadByGatewayCrew: Story = {
  args: { ship: SUPPORT_DESK, gatewayReader: { as: 'crew', gateway: GATEWAY } },
  play: async ({ canvasElement }) => {
    const mark = within(canvasElement).getByTestId('ship-gateway-mark');
    await expect(mark).toHaveTextContent('The gateway reads this ship’s payloads: gateway crews it.');
    await expect(within(mark).getByRole('link', { name: 'gateway' })).toHaveAttribute('href', `/ships/${GATEWAY.shipId}`);
  },
};
/** A sealed fleet, the gateway's proxy ship: the mark says so. */
export const ReadByGatewayProxyShip: Story = {
  args: { ship: ACME_INTAKE, gatewayReader: { as: 'proxyShip', gateway: GATEWAY } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('ship-gateway-mark')).toHaveTextContent('The gateway reads this ship’s payloads: it is gateway’s proxy ship for an outside party.');
  },
};
/** The gateway crews it and the console does not know its connection: named, not linked. */
export const ReadByGatewayUnlinked: Story = { args: { ship: SUPPORT_DESK, gatewayReader: { as: 'crew', gateway: { name: 'gateway' } } } };
/** A ship crewed elsewhere, or any ship in a fleet without sealing: no mark. */
export const NotReadByGateway: Story = {
  args: { ship: SUPPORT_DESK },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByTestId('ship-gateway-mark')).toBeNull();
  },
};
export const ReadByGatewayCrewPhone: Story = { args: { ship: SUPPORT_DESK, gatewayReader: { as: 'crew', gateway: GATEWAY } }, globals: { viewport: { value: 'mobile1' } } };
export const ReadByGatewayProxyShipPhone: Story = { args: { ship: ACME_INTAKE, gatewayReader: { as: 'proxyShip', gateway: GATEWAY } }, globals: { viewport: { value: 'mobile1' } } };

/** A crewed agent ship whose session stated no harness (aeolus-fleet#1408): Harness unknown, a fault, in the facts line before its model. */
export const HarnessUnknown: Story = {
  args: { ship: { ...CREWED_SHIP, harness: null, model: { id: 'gpt-5.6-terra', statedAt: minutesAgo(1) } } },
  play: async ({ canvasElement }) => {
    const facts = within(canvasElement).getByTestId('ship-facts');
    await expect(within(facts).getByTestId('harness-unknown')).toHaveTextContent('Harness unknown');
    await expect(within(facts).getByTestId('ship-model')).toHaveTextContent('gpt-5.6-terra');
  },
};

/** argo's console lease states no harness, and that is no fault; no ship owns argo, so the facts name no owner. */
export const ArgoNoHarnessFault: Story = {
  args: { ship: { ...ARGO_SHIP, owner: null, ownerShipId: null }, actions: undefined },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByTestId('harness-unknown')).toBeNull();
    await expect(within(canvasElement).queryByTestId('ship-owned-by')).toBeNull();
  },
};

/** The state-colours sheet's ship pages (docs/design/state-colours): the report's state alone, Working in Sea and Idle with no tone, each in light and dark. */
export const ReportedWorking: Story = {
  args: { ship: { ...CREWED_SHIP, report: report('working', 'Drafting the partner list') } },
  play: async ({ canvasElement }) => expectStates(canvasElement, [['Working', 'active']]),
};
export const ReportedIdle: Story = {
  args: { ship: { ...CREWED_SHIP, report: report('idle', 'Nothing open') } },
  play: async ({ canvasElement }) => expectStates(canvasElement, [['Idle', 'none']]),
};
export const ReportedDark: Story = { ...Reported, globals: { theme: 'dark' } };
export const ReportedWorkingDark: Story = { ...ReportedWorking, globals: { theme: 'dark' } };
export const ReportedIdleDark: Story = { ...ReportedIdle, globals: { theme: 'dark' } };

/** The approved detail mockup keeps the free type and adds the computer's kind. */
export const Trierarch: Story = {
  args: { ship: { ...CREWED_SHIP, name: 'computer-one', type: 'trierarch', kind: 'trierarch', location: { kind: 'OTHER', description: 'label-one' }, model: null, harness: null } },
  play: async ({ canvasElement }) => {
    // Given a computer's trierarch ship, with its existing addressing type.
    const header = within(within(canvasElement).getByTestId('ship-header'));

    // When its details render.
    const kind = header.getByTestId('ship-kind');

    // Then kind and type remain separately visible.
    await expect(kind).toHaveTextContent('Kind: Trierarch');
    await expect(header.getByTestId('ship-report')).toBeVisible();
    await expect(header.getByText('trierarch', { exact: true })).toBeVisible();
  },
};

const COMPUTER = { ...PLANNER, name: 'computer-one' };
const SERVED_BY: ComputerSide = { kind: 'trierarch', trierarch: COMPUTER };
const ASSIGNED_SHIP: ShipDetail = { ...CREWED_SHIP, location: { kind: 'DEVICE', description: 'label-one' } };

/** A ship its trierarch serves: the facts name that computer, linked to its machine with the trierarch plugin on. */
export const AssignedComputer: Story = {
  args: { ship: ASSIGNED_SHIP, servedBy: SERVED_BY, hasTrierarchs: true },
  play: async ({ canvas }) => {
    const computer = canvas.getByTestId('ship-computer');
    await expect(computer).toHaveTextContent('on computer-one');
    await expect(within(computer).getByRole('link', { name: 'computer-one' })).toHaveAttribute('href', `/trierarchs/${COMPUTER.id}`);
    await expect(canvas.queryByText('label-one')).not.toBeInTheDocument();
  },
};

/** Without the trierarch plugin the computer links to the trierarch's ship, and no Usage link shows. */
export const AssignedComputerWithoutPlugin: Story = {
  args: { ship: ASSIGNED_SHIP, servedBy: SERVED_BY },
  play: async ({ canvas }) => {
    await expect(within(canvas.getByTestId('ship-computer')).getByRole('link', { name: 'computer-one' })).toHaveAttribute('href', `/ships/${COMPUTER.id}`);
    await expect(canvas.queryByTestId('ship-usage')).toBeNull();
  },
};

/** A hand crew names where it runs itself: the facts say it. */
export const HandCrewLocation: Story = {
  args: { ship: { ...CREWED_SHIP, location: { kind: 'OTHER', description: 'label-two' } } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/label-two/)).toBeVisible();
  },
};

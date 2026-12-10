import type { ShipDetail } from '@aeolus-fleet/common';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';

import { VIEWER_FLEET_ID } from '../../../../lib/fixtures/report.fixtures';
import { ARGO_SHIP, AWAITING_SHIP, CREWED_SHIP, HANDED_OVERDUE_WAY, minutesAgo, NOW, questionSummaryOf } from '../../../../lib/fixtures/ship-page.fixtures';
import { ALEX, CRASHED_SHIP, PROBLEM_NOW, PROBLEM_WAY, PR_LINK_MESSAGE, QUESTION_10, WORKING_NOW, WORKING_SHIP } from '../../../../lib/fixtures/ship-timeline.fixtures';
import { shipNeedsOf } from '../../services/ship-needs';
import { shipProblemsOf } from '../../services/ship-problem';
import { ShipReportCard } from './ship-report-card';

const WORKING_NOTE = '#42 dashboard: all questions answered; writing the before and after mockups for the dashboard and its overview, in acme-app docs/mockups';
const CRASHED_NOTE = '#42 dashboard: mockups drafted; waiting on Alex for the overview layout (Q10)';

const CRASHED_NEEDS = shipNeedsOf({ way: PROBLEM_WAY, summary: questionSummaryOf([{ messageId: QUESTION_10, to: ALEX, askedAt: '2026-12-03T01:05:00Z', isApproval: false }]), openApprovals: 0, now: PROBLEM_NOW });
const RESTARTING_SHIP: ShipDetail = { ...CRASHED_SHIP, crewRequest: CRASHED_SHIP.crewRequest === null ? null : { ...CRASHED_SHIP.crewRequest, status: 'restarting', attempt: 1 } };
const REVIEWING: NonNullable<ShipDetail['report']> = {
  state: 'working',
  note: 'Reviewing the store entry rename',
  task: null,
  step: null,
  reportedAt: minutesAgo(3),
  reportChangedAt: minutesAgo(3),
  detailsVersion: 0,
  details: null,
  detailsBytes: null,
};

const meta = {
  title: 'Molecules/ShipReportCard',
  component: ShipReportCard,
  args: { ship: WORKING_SHIP, now: WORKING_NOW, viewerFleetId: VIEWER_FLEET_ID, problems: [], needs: [], onJump: fn() },
  decorators: [
    (Story) => (
      <div className="max-w-235">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ShipReportCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The note shows every word: it wraps and is never cut off. */
async function expectWholeNote(canvasElement: HTMLElement, note: string) {
  const shown = within(canvasElement).getByTestId('ship-report-note');
  await expect(shown).toHaveTextContent(note);
  await expect(getComputedStyle(shown).whiteSpace).toBe('normal');
  await expect(getComputedStyle(shown).textOverflow).not.toBe('ellipsis');
  await expect(shown.scrollWidth).toBeLessThanOrEqual(shown.clientWidth);
}

/** View 1: a working ship. Its state word, when the report changed and when the ship was last seen, the note in full, its task and step. */
export const Working: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const card = canvas.getByRole('region', { name: 'Report' });
    await expect(card).not.toHaveAttribute('data-problem');
    const state = within(card).getByTestId('ship-state');
    await expect(state).toHaveTextContent('Working');
    await expect(state).toHaveAttribute('data-tone', 'active');
    await expect(canvas.getByTestId('ship-report-changed')).toHaveTextContent('changed 18 min ago');
    await expect(canvas.getByTestId('ship-last-seen')).toHaveTextContent('last seen 12 s ago');
    await expectWholeNote(canvasElement, WORKING_NOTE);
    await expect(canvas.getByTestId('ship-report-task')).toHaveAttribute('href', 'https://github.com/acme/acme-app/issues/42');
    await expect(canvas.getByTestId('ship-report-step')).toHaveTextContent(/3.*4/);
    await expect(card).not.toHaveTextContent('Last report');
    await expect(canvas.queryByTestId('ship-problem')).toBeNull();
    await expect(canvas.queryByTestId('ship-needs')).toBeNull();
  },
};
export const WorkingDark: Story = { ...Working, globals: { theme: 'dark' } };
/** On a phone the note still shows in full, the times move under the state word, and nothing scrolls sideways. */
export const WorkingPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expectWholeNote(canvasElement, WORKING_NOTE);
    const state = within(canvas.getByTestId('ship-report')).getByTestId('ship-state');
    await expect(canvas.getByTestId('ship-report-changed').getBoundingClientRect().top).toBeGreaterThanOrEqual(state.getBoundingClientRect().bottom);
    await expect(canvas.getByTestId('ship-last-seen')).toBeVisible();
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

/** View 3: its crew request crashed. The card takes the problem's tone and leads with what is wrong; the report moves under Last report, and its counts show as chips that jump. */
export const CrewCrashed: Story = {
  args: {
    ship: CRASHED_SHIP,
    now: PROBLEM_NOW,
    problems: shipProblemsOf(CRASHED_SHIP, { way: PROBLEM_WAY, now: PROBLEM_NOW, crewStatusChangedAt: '2026-12-03T01:23:05Z' }),
    needs: CRASHED_NEEDS,
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const card = canvas.getByRole('region', { name: 'Problem and last report' });
    await expect(card).toHaveAttribute('data-problem', 'crewCrashed');
    await expect(card).toHaveClass('border-tone-attention-border');
    const problem = canvas.getByTestId('ship-problem');
    await expect(problem).toHaveAttribute('data-kind', 'crewCrashed');
    await expect(problem).toHaveAttribute('data-tone', 'attention');
    await expect(problem).toHaveTextContent('Crew request crashed on trierarch-1');
    await expect(problem).toHaveTextContent(/since /);
    await expect(problem).toHaveTextContent('2 restarts');
    await expect(within(problem).getByTestId('ship-state')).toHaveTextContent('Alert');
    // The problem leads: it sits above the chips, and the chips above the last report.
    const report = canvas.getByTestId('ship-report');
    await expect(problem.getBoundingClientRect().bottom).toBeLessThanOrEqual(canvas.getByTestId('ship-needs').getBoundingClientRect().top);
    await expect(canvas.getByTestId('ship-needs').getBoundingClientRect().bottom).toBeLessThanOrEqual(report.getBoundingClientRect().top);
    await expect(report).toHaveTextContent('Last report');
    await expect(within(report).getByTestId('ship-state')).toHaveTextContent('Working');
    await expectWholeNote(canvasElement, CRASHED_NOTE);
    await expect(canvas.getByTestId('ship-report-changed')).toHaveTextContent('changed 31 min ago');
    await expect(canvas.getByTestId('ship-last-seen')).toHaveTextContent('last seen 9 min ago');
    await expect(canvas.getByTestId('ship-need-pendingDeliveries')).toHaveTextContent('1 delivery pending · 14 min');
    await userEvent.click(canvas.getByTestId('ship-need-pendingDeliveries'));
    await expect(args.onJump).toHaveBeenLastCalledWith({ kind: 'message', messageId: PR_LINK_MESSAGE });
    await userEvent.click(canvas.getByTestId('ship-need-openQuestions'));
    await expect(args.onJump).toHaveBeenLastCalledWith({ kind: 'message', messageId: QUESTION_10 });
  },
};
export const CrewCrashedDark: Story = { ...CrewCrashed, globals: { theme: 'dark' } };
export const CrewCrashedPhone: Story = {
  ...CrewCrashed,
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-problem')).toHaveTextContent('Crew request crashed on trierarch-1');
    await expectWholeNote(canvasElement, CRASHED_NOTE);
    await expect(canvas.getByTestId('ship-need-openQuestions')).toBeVisible();
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

/** Its crew request restarts: the waiting tone, in words and with its own mark, never the Alert badge. */
export const CrewRestarting: Story = {
  args: { ship: RESTARTING_SHIP, now: PROBLEM_NOW, problems: shipProblemsOf(RESTARTING_SHIP, { way: undefined, now: PROBLEM_NOW, crewStatusChangedAt: '2026-12-03T01:21:40Z' }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-report-card')).toHaveClass('border-tone-waiting-border');
    const problem = canvas.getByTestId('ship-problem');
    await expect(problem).toHaveAttribute('data-tone', 'waiting');
    await expect(problem).toHaveTextContent('Crew request restarting on trierarch-1');
    await expect(problem.querySelector('svg')).not.toBeNull();
    await expect(within(problem).queryByTestId('ship-state')).toBeNull();
    await expect(canvas.getByTestId('ship-report')).toHaveTextContent('Last report');
  },
};
export const CrewRestartingDark: Story = { ...CrewRestarting, globals: { theme: 'dark' } };

/** A ship no session crews: Awaiting crew leads, with since when and how its starting prompt stands. It has no report, so no Last report shows. */
export const AwaitingCrew: Story = {
  args: { ship: AWAITING_SHIP, now: NOW, problems: shipProblemsOf(AWAITING_SHIP, { way: undefined, now: NOW }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const problem = canvas.getByTestId('ship-problem');
    await expect(problem).toHaveAttribute('data-kind', 'awaitingCrew');
    await expect(within(problem).getByTestId('ship-state')).toHaveTextContent('Awaiting crew');
    await expect(problem).toHaveTextContent(/since /);
    await expect(problem).toHaveTextContent('No starting prompt issued');
    await expect(canvas.getByTestId('ship-report-card')).not.toHaveTextContent('Last report');
    await expect(canvas.queryByTestId('ship-report')).toBeNull();
  },
};

/** Two problems: the one to lead with first, the other under it. */
export const TwoProblems: Story = {
  args: {
    ship: { ...CRASHED_SHIP, report: REVIEWING },
    now: NOW,
    problems: shipProblemsOf({ ...CRASHED_SHIP, report: REVIEWING }, { way: HANDED_OVERDUE_WAY, now: NOW, crewStatusChangedAt: minutesAgo(8) }),
    needs: shipNeedsOf({ way: HANDED_OVERDUE_WAY, summary: questionSummaryOf([]), openApprovals: 0, now: NOW }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const problems = canvas.getAllByTestId('ship-problem');
    await expect(problems.map((problem) => problem.dataset.kind)).toEqual(['crewCrashed', 'messageUntaken']);
    await expect(problems[1]).toHaveTextContent('A message untaken for 12 min');
    await expect(problems[1]).toHaveTextContent('handed, not confirmed · argo told at 10 min');
    await expect(canvas.getByTestId('ship-report-card')).toHaveAttribute('data-problem', 'crewCrashed');
    await expect(canvas.getByTestId('ship-need-pendingDeliveries')).toHaveTextContent('3 deliveries pending');
  },
};

/** Crewed, before its crew reported: No report yet, with when it was last seen. */
export const NoReportYet: Story = {
  args: { ship: CREWED_SHIP, now: NOW },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-report')).toHaveTextContent('No report yet');
    await expect(canvas.getByTestId('ship-last-seen')).toHaveTextContent('last seen 20 s ago');
  },
};

/** Nothing wrong and something waits: the chips sit under the report, which keeps its state word. */
export const WithNeeds: Story = {
  args: { ship: { ...CREWED_SHIP, report: REVIEWING }, now: NOW, needs: shipNeedsOf({ way: undefined, summary: questionSummaryOf([]), openApprovals: 1, now: NOW }) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-report-card')).not.toHaveTextContent('Last report');
    await expect(canvas.getByTestId('ship-report').getBoundingClientRect().bottom).toBeLessThanOrEqual(canvas.getByTestId('ship-needs').getBoundingClientRect().top);
    await userEvent.click(canvas.getByRole('button', { name: '1 approval open' }));
    await expect(args.onJump).toHaveBeenLastCalledWith({ kind: 'setup' });
  },
};

/** Under the report: what its trierarch last saw of the session, and how its last ping stands, both in words. */
export const ActivityAndPing: Story = {
  args: {
    now: NOW,
    ship: {
      ...CREWED_SHIP,
      report: REVIEWING,
      activity: { at: minutesAgo(2), kind: 'tool', tool: 'Bash', reportedAt: minutesAgo(0.2), intervalSeconds: 30 },
      ping: { state: 'answered', sentAt: minutesAgo(3), answeredAt: new Date(NOW.getTime() - 3 * 60_000 + 4_000).toISOString() },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-activity')).toHaveTextContent('Tool call 2 min ago');
    const ping = canvas.getByTestId('ship-ping-status');
    await expect(ping).toHaveAttribute('data-state', 'answered');
    await expect(ping).toHaveTextContent('Answered ping in 4 s');
    await expect(canvas.getByTestId('ship-report').getBoundingClientRect().bottom).toBeLessThanOrEqual(ping.getBoundingClientRect().top);
  },
};
export const ActivityAndPingPhone: Story = { ...ActivityAndPing, globals: { viewport: { value: 'mobile1' } } };

/** A ping still waiting for its answer says so. */
export const PingWaiting: Story = {
  args: { now: NOW, ship: { ...CREWED_SHIP, ping: { state: 'waiting', sentAt: minutesAgo(3), answeredAt: null } } },
  play: async ({ canvasElement }) => {
    const ping = within(canvasElement).getByTestId('ship-ping-status');
    await expect(ping).toHaveAttribute('data-state', 'waiting');
    await expect(ping).toHaveTextContent('Pinged 3 min ago, no answer yet');
  },
};

/** A report with details: they sit folded under it. */
export const WithDetails: Story = {
  args: {
    now: NOW,
    ship: { ...CREWED_SHIP, kind: 'plugin', report: { ...REVIEWING, note: 'Watching 2 squadrons', detailsVersion: 3, details: { squadrons: 2 }, detailsBytes: 15 } },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-report-note')).toHaveTextContent('Watching 2 squadrons');
    await expect(canvas.getByTestId('ship-report-details')).toBeInTheDocument();
  },
};

/** A long note without a place to break still shows every character inside the card. */
export const LongNotePhone: Story = {
  args: { ship: { ...WORKING_SHIP, report: WORKING_SHIP.report === null ? null : { ...WORKING_SHIP.report, note: `${WORKING_NOTE} ${'acme-app/docs/mockups/dashboard-overview-before-and-after'.repeat(3)}` } } },
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const note = within(canvasElement).getByTestId('ship-report-note');
    const card = within(canvasElement).getByTestId('ship-report-card');
    await expect(note.scrollWidth).toBeLessThanOrEqual(note.clientWidth);
    await expect(note.getBoundingClientRect().right).toBeLessThanOrEqual(card.getBoundingClientRect().right);
    await expect(getComputedStyle(note).textOverflow).not.toBe('ellipsis');
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

/** The operator's ship reports nothing, was never pinged and has no problem: no card at all. */
export const NothingToShow: Story = {
  args: { ship: ARGO_SHIP, now: NOW },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByTestId('ship-report-card')).toBeNull();
  },
};

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';

import { ReportLine } from './report-line';
import { REPORT_TASKS, VIEWER_FLEET_ID } from '../../lib/fixtures/report.fixtures';

const NOW = new Date('2026-10-03T07:10:00.000Z');

const meta = {
  title: 'Molecules/ReportLine',
  component: ReportLine,
  args: { now: NOW, testId: 'ship-report', variant: 'row', report: null, viewerFleetId: VIEWER_FLEET_ID },
} satisfies Meta<typeof ReportLine>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The report's state as ShipState draws it (docs/design/state-colours): its word and icon in the tone that means it. */
async function expectState(canvasElement: HTMLElement, { word, tone }: { word: string; tone: string }) {
  const state = within(within(canvasElement).getByTestId('ship-report')).getByTestId('ship-state');
  await expect(state).toHaveTextContent(word);
  await expect(state.querySelector('svg')).not.toBeNull();
  await expect(state).toHaveAttribute('data-tone', tone);
}

/** Working in Sea, the active tone. */
export const WorkingRow: Story = {
  play: async ({ canvasElement }) => expectState(canvasElement, { word: 'Working', tone: 'active' }),
  args: { report: { state: 'working', note: 'Reviewing PR #322 (api)', task: null, step: null, reportedAt: '2026-10-03T07:08:00.000Z', reportChangedAt: '2026-10-03T07:08:00.000Z', detailsVersion: 0 } },
};
/** Blocked in violet: the crew says it cannot go on. */
export const BlockedRow: Story = {
  play: async ({ canvasElement }) => expectState(canvasElement, { word: 'Blocked', tone: 'blocked' }),
  args: { report: { state: 'blocked', note: 'checkout-e2e flaky, needs a decision on retries', task: null, step: null, reportedAt: '2026-10-03T07:09:26.000Z', reportChangedAt: '2026-10-03T07:09:26.000Z', detailsVersion: 0 } },
};
/** Idle carries no tone: the muted foreground. */
export const IdleRow: Story = {
  play: async ({ canvasElement }) => expectState(canvasElement, { word: 'Idle', tone: 'none' }),
  args: { report: { state: 'idle', note: 'Queue empty', task: null, step: null, reportedAt: '2026-10-03T07:09:42.000Z', reportChangedAt: '2026-10-03T07:09:42.000Z', detailsVersion: 0 } },
};
export const NoReportYet: Story = {};
/** On the ship page (docs/design/ship-page, view 1): the state word leads, with when the report last changed beside it and the note under it. */
export const ShipPage: Story = {
  args: { variant: 'full', report: { state: 'working', note: 'Reviewing PR #322 (api)', task: null, step: null, reportedAt: '2026-10-03T07:08:00.000Z', reportChangedAt: '2026-10-03T07:08:00.000Z', detailsVersion: 0 } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expectState(canvasElement, { word: 'Working', tone: 'active' });
    await expect(canvas.getByTestId('ship-report-changed')).toHaveTextContent('changed 2 min ago');
    const note = canvas.getByTestId('ship-report-note');
    await expect(note).toHaveTextContent('Reviewing PR #322 (api)');
    await expect(note.getBoundingClientRect().top).toBeGreaterThanOrEqual(canvas.getByTestId('ship-state').getBoundingClientRect().bottom);
    await expect(canvas.queryByTestId('ship-last-seen')).toBeNull();
    await expect(canvas.getByTestId('ship-report')).not.toHaveTextContent('Last report');
  },
};
export const ShipPageBlocked: Story = {
  play: async ({ canvasElement }) => expectState(canvasElement, { word: 'Blocked', tone: 'blocked' }),
  args: { variant: 'full', report: { state: 'blocked', note: 'Waiting for go on 2.15', task: null, step: null, reportedAt: '2026-10-03T07:08:00.000Z', reportChangedAt: '2026-10-03T07:08:00.000Z', detailsVersion: 0 } },
};
export const ShipPageNone: Story = {
  args: { variant: 'full' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('ship-report')).toHaveTextContent(/^No report yet$/);
  },
};

/** The monitoring design's report: a task and a step, changed 4 min ago, reported 1 min ago. */
const MERGING = {
  state: 'working',
  note: 'Merging to main',
  task: REPORT_TASKS.pullRequest,
  step: { at: 2, of: 3 },
  reportedAt: '2026-10-03T07:09:00.000Z',
  reportChangedAt: '2026-10-03T07:06:00.000Z',
  detailsVersion: 0,
} as const;

export const TaskAndStepRow: Story = { args: { report: MERGING } };
export const TaskAndStepOverview: Story = { args: { report: MERGING, isTimeInTitle: true } };
export const TaskAndStepShipPage: Story = {
  args: { variant: 'full', report: MERGING },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-report-changed')).toHaveTextContent('changed 4 min ago');
    await expect(canvas.getByTestId('ship-report-task')).toBeVisible();
    await expect(canvas.getByTestId('ship-report-step')).toHaveTextContent('step 2 of 3');
    // The task and the step sit under the note.
    await expect(canvas.getByTestId('ship-report-task').getBoundingClientRect().top).toBeGreaterThanOrEqual(canvas.getByTestId('ship-report-note').getBoundingClientRect().bottom);
  },
};
export const LongNoteRow: Story = {
  args: { report: { ...MERGING, note: 'Reviewing the complete report before sending the result to the runner' } },
  decorators: [(Story) => <div className="w-80"><Story /></div>],
  play: async ({ canvas }) => {
    const note = canvas.getByText('Reviewing the complete report before sending the result to the runner');

    await expect(getComputedStyle(note).whiteSpace).toBe('nowrap');
    await expect(getComputedStyle(note).textOverflow).toBe('ellipsis');
    await expect(note.scrollWidth).toBeGreaterThan(note.clientWidth);
    await expect(canvas.getByTestId('ship-state')).toHaveTextContent('Working');
    await expect(canvas.getByTestId('ship-report-task')).toBeVisible();
    await expect(canvas.getByTestId('ship-report-step')).toBeVisible();
    await expect(canvas.getByText('1 min')).toBeVisible();
  },
};
export const IssueTaskRow: Story = { args: { report: { ...MERGING, task: REPORT_TASKS.issue, step: null } } };
export const OtherUrlTaskRow: Story = { args: { report: { ...MERGING, task: REPORT_TASKS.otherUrl, step: null } } };
export const MessageTaskRow: Story = { args: { report: { ...MERGING, note: 'Drafting the guide', task: REPORT_TASKS.message, step: { at: 1, of: 4 } } } };
export const MessageInAnotherFleetShipPage: Story = { args: { variant: 'full', report: { ...MERGING, task: REPORT_TASKS.messageInAnotherFleet } } };
export const UnknownTaskShipPage: Story = { args: { variant: 'full', report: { ...MERGING, task: REPORT_TASKS.unknown, step: null } } };
export const StepWithoutTaskShipPage: Story = { args: { variant: 'full', report: { ...MERGING, task: null } } };

/** Monitoring W2: a message link comes only from the server's permission decision. */
export const OpenMessageTask: Story = { args: { report: { ...MERGING, task: REPORT_TASKS.message, taskView: { canOpen: true, fleetName: null } } } };
export const MessageOutsideReadReach: Story = { args: { report: { ...MERGING, task: REPORT_TASKS.message, taskView: { canOpen: false, fleetName: null } } } };
export const OpenOtherFleetMessage: Story = { args: { variant: 'full', report: { ...MERGING, task: REPORT_TASKS.messageInAnotherFleet, taskView: { fleetName: 'Other fleet', canOpen: true } } } };
export const OtherFleetMessageOutsideReadReach: Story = { args: { report: { ...MERGING, task: REPORT_TASKS.messageInAnotherFleet, taskView: { fleetName: 'Other fleet', canOpen: false } } } };

const LAST_SEEN_AT = '2026-10-03T07:09:48.000Z';
const LONG_NOTE = '#42 dashboard: all questions answered; writing the before and after mockups for the dashboard and its overview, in acme-app docs/mockups';

/** The note shows every word: it wraps and is never cut off. */
async function expectWholeNote(canvasElement: HTMLElement, note: string) {
  const shown = within(canvasElement).getByTestId('ship-report-note');
  await expect(shown).toHaveTextContent(note);
  await expect(getComputedStyle(shown).whiteSpace).toBe('normal');
  await expect(getComputedStyle(shown).textOverflow).not.toBe('ellipsis');
  await expect(getComputedStyle(shown).overflow).toBe('visible');
  await expect(shown.scrollWidth).toBeLessThanOrEqual(shown.clientWidth);
  return shown;
}

/** The ship page says when the ship was last seen beside when its report changed. */
export const ShipPageLastSeen: Story = {
  args: { variant: 'full', report: MERGING, lastSeenAt: LAST_SEEN_AT },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const changed = canvas.getByTestId('ship-report-changed');
    const seen = canvas.getByTestId('ship-last-seen');
    await expect(changed).toHaveTextContent('changed 4 min ago');
    await expect(seen).toHaveTextContent('last seen 12 s ago');
    await expect(seen).toHaveAttribute('datetime', LAST_SEEN_AT);
    // Beside each other, on the state word's line.
    await expect(seen.getBoundingClientRect().left).toBeGreaterThanOrEqual(changed.getBoundingClientRect().right);
    await expect(Math.abs(seen.getBoundingClientRect().top - changed.getBoundingClientRect().top)).toBeLessThan(2);
    await expect(changed.getBoundingClientRect().top).toBeLessThan(canvas.getByTestId('ship-state').getBoundingClientRect().bottom);
  },
};
export const ShipPageLastSeenDark: Story = { ...ShipPageLastSeen, globals: { theme: 'dark' } };
/** On a phone the two times move under the state word, and the note still shows whole. */
export const ShipPageLastSeenPhone: Story = {
  args: { variant: 'full', report: { ...MERGING, note: LONG_NOTE }, lastSeenAt: LAST_SEEN_AT },
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-report-changed').getBoundingClientRect().top).toBeGreaterThanOrEqual(canvas.getByTestId('ship-state').getBoundingClientRect().bottom);
    await expect(canvas.getByTestId('ship-last-seen')).toBeVisible();
    await expectWholeNote(canvasElement, LONG_NOTE);
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

/** The ship page's note wraps in full and is never cut off, where a row cuts the same note to one line (Long Note Row). */
export const LongNoteShipPage: Story = {
  args: { variant: 'full', report: { ...MERGING, note: LONG_NOTE }, lastSeenAt: LAST_SEEN_AT },
  decorators: [(Story) => <div className="w-80"><Story /></div>],
  play: async ({ canvasElement }) => {
    const note = await expectWholeNote(canvasElement, LONG_NOTE);
    await expect(note.getBoundingClientRect().height).toBeGreaterThan(Number.parseFloat(getComputedStyle(note).lineHeight) * 2);
    await expect(within(canvasElement).getByTestId('ship-report-task')).toBeVisible();
    await expect(within(canvasElement).getByTestId('ship-report-step')).toBeVisible();
  },
};
/** A note without a place to break still breaks inside its column. */
export const UnbrokenNoteShipPage: Story = {
  args: { variant: 'full', report: { ...MERGING, note: 'acme-app/docs/mockups/dashboard-overview-before-and-after/'.repeat(3) } },
  decorators: [(Story) => <div className="w-80"><Story /></div>],
  play: async ({ canvasElement }) => {
    const report = within(canvasElement).getByTestId('ship-report');
    const note = within(canvasElement).getByTestId('ship-report-note');
    await expect(note.scrollWidth).toBeLessThanOrEqual(note.clientWidth);
    await expect(note.getBoundingClientRect().right).toBeLessThanOrEqual(report.getBoundingClientRect().right);
  },
};

/** Under a problem the report reads as the last one: labelled so before its state word, its note muted, and still whole. */
export const LastReport: Story = {
  args: { variant: 'full', report: { ...MERGING, note: LONG_NOTE }, lastSeenAt: LAST_SEEN_AT, isLast: true },
  decorators: [(Story) => <div className="w-80"><Story /></div>],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const label = canvas.getByText('Last report');
    const state = canvas.getByTestId('ship-state');
    await expect(label.getBoundingClientRect().right).toBeLessThanOrEqual(state.getBoundingClientRect().left);
    await expect(state).toHaveTextContent('Working');
    const note = await expectWholeNote(canvasElement, LONG_NOTE);
    await expect(note).toHaveClass('text-muted-foreground');
    await expect(getComputedStyle(note).color).toBe(getComputedStyle(label).color);
    await expect(canvas.getByTestId('ship-last-seen')).toHaveTextContent('last seen 12 s ago');
  },
};
export const LastReportDark: Story = { ...LastReport, globals: { theme: 'dark' } };
/** The note of a report that is not the last one reads in the foreground. */
export const NotLastReport: Story = {
  args: { variant: 'full', report: { ...MERGING, note: LONG_NOTE }, lastSeenAt: LAST_SEEN_AT },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByText('Last report')).toBeNull();
    await expect(canvas.getByTestId('ship-report-note')).toHaveClass('text-foreground');
    await expect(getComputedStyle(canvas.getByTestId('ship-report-note')).color).not.toBe(getComputedStyle(canvas.getByTestId('ship-report-changed')).color);
  },
};

/** Crewed, before its crew reported: No report yet, with when the ship was last seen. */
export const ShipPageNoneLastSeen: Story = {
  args: { variant: 'full', lastSeenAt: LAST_SEEN_AT },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-report')).toHaveTextContent('No report yet');
    await expect(canvas.getByTestId('ship-last-seen')).toHaveTextContent('last seen 12 s ago');
  },
};
/** A row never says when the ship was last seen: its own column does. */
export const RowIgnoresLastSeen: Story = {
  args: { report: MERGING, lastSeenAt: LAST_SEEN_AT },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByTestId('ship-last-seen')).toBeNull();
    await expect(within(canvasElement).queryByTestId('ship-report-note')).toBeNull();
  },
};

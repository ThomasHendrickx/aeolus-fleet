import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, waitFor, within } from 'storybook/test';

import { MACHINE_LABELS, MACHINE_VALUES, OUT_OF_CREDIT_AT } from '../../../../lib/fixtures/machines.fixtures';
import { ARGO, minutesAgo, NOW, PLANNER } from '../../../../lib/fixtures/ship-page.fixtures';
import { ShipWayLines } from '../molecules/ship-way-lines';
import { CrewRequestCard } from './crew-request-card';

const TRIERARCH = { ...PLANNER, name: 'trierarch-mac' };

const meta = {
  title: 'Organisms/CrewRequestCard',
  component: CrewRequestCard,
  args: {
    stage: { kind: 'none' },
    requestedBy: ARGO,
    now: NOW,
    canManage: true,
    isAwaitingCrew: true,
    onRequest: () => undefined,
    onRemove: () => undefined,
    onRelease: () => undefined,
    onRestart: () => undefined,
    onGetStartingPrompt: () => undefined,
  },
} satisfies Meta<typeof CrewRequestCard>;

export default meta;
type Story = StoryObj<typeof meta>;

const assigned = (status: 'crewing' | 'running' | 'restarting' | 'crashed' | 'releasing', session: { attempt?: number; startedAt?: string } = {}) =>
  ({ kind: 'assigned', requestedAt: minutesAgo(90), trierarch: TRIERARCH, status, attempt: session.attempt ?? 0, startedAt: session.startedAt ?? null }) as const;

export const None: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByTestId('crew-request-delivery')).toBeNull();
  },
};
/** Crewed without a request: the card still says how its deliveries reach the ship. */
export const NoneCrewed: Story = {
  args: { isAwaitingCrew: false, deliveryWay: <ShipWayLines lines={[{ icon: 'pull', tone: 'neutral', text: 'Pull: nobody wakes it' }]} /> },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('region', { name: 'Crew request' })).toHaveTextContent('No crew request.');
    await expect(canvas.getByTestId('crew-request-delivery')).toHaveTextContent('DeliveryPull: nobody wakes it');
  },
};
export const NoneCrewedPhone: Story = { ...NoneCrewed, globals: { viewport: { value: 'mobile1' } } };
export const Requesting: Story = { args: { busy: 'request' } };
export const RequestFailed: Story = { args: { error: { action: 'request', message: 'The server did not answer.' } } };
export const NeedsCrew: Story = { args: { stage: { kind: 'needsCrew', requestedAt: minutesAgo(25), reason: null } } };
export const NeedsCrewWithReason: Story = { args: { stage: { kind: 'needsCrew', requestedAt: minutesAgo(25), reason: 'no trierarch has room' } } };
export const Removing: Story = { args: { ...NeedsCrew.args, busy: 'remove' } };
export const CrewedByHand: Story = {
  args: { stage: { kind: 'crewedByHand', requestedAt: minutesAgo(45), crewedBy: ARGO, since: minutesAgo(20) }, isAwaitingCrew: false },
};
export const Crewing: Story = { args: { stage: assigned('crewing'), isAwaitingCrew: false } };
export const Running: Story = { args: { stage: assigned('running', { startedAt: minutesAgo(80) }), isAwaitingCrew: false } };
export const RunningAfterRestart: Story = { args: { stage: assigned('running', { attempt: 1, startedAt: minutesAgo(12) }), isAwaitingCrew: false } };
export const Restarting: Story = { args: { stage: assigned('restarting', { attempt: 2 }), statusChangedAt: minutesAgo(3), isAwaitingCrew: false } };
export const Crashed: Story = { args: { stage: assigned('crashed', { attempt: 5 }), statusChangedAt: minutesAgo(3), isAwaitingCrew: false } };
export const RestartFailed: Story = { args: { ...Crashed.args, error: { action: 'restart', message: 'The server did not answer.' } } };
export const Releasing: Story = { args: { stage: assigned('releasing'), statusChangedAt: minutesAgo(1), isAwaitingCrew: false } };
export const RequestedByAnotherShip: Story = { args: { ...Running.args, requestedBy: PLANNER } };
export const ReadOnly: Story = { args: { ...Running.args, canManage: false } };

/** With the trierarch plugin on: settings shown, Edit offered, no starting prompt on the card. */
const ROWS = [
  { label: 'Harness', value: 'claude-code' },
  { label: 'Main repository', value: null, repositories: [{ repository: 'aeolus-fleet' }] },
  { label: 'Sub-repositories', value: null, repositories: [] },
  { label: 'model', value: 'claude-opus-5-5', isMono: true },
  { label: 'effort', value: 'high', isMono: true },
  { label: 'MCP servers', value: 'company-graph', isMono: true },
  { label: 'First prompt', value: '112 B' },
  { label: 'Squadron', value: null, isMono: true },
];
export const NoneWithPlugin: Story = { args: { hasTrierarchs: true } };
export const NeedsCrewWithPlugin: Story = {
  args: { stage: { kind: 'needsCrew', requestedAt: minutesAgo(25), reason: 'no trierarch with room: all 2 that fit are full' }, hasTrierarchs: true, settingsRows: ROWS, onEdit: () => undefined },
};
export const WaitingForAssignment: Story = { args: { stage: { kind: 'needsCrew', requestedAt: minutesAgo(1), reason: null }, hasTrierarchs: true, settingsRows: ROWS, onEdit: () => undefined } };
export const RunningWithPlugin: Story = { args: { ...Running.args, hasTrierarchs: true, settingsRows: ROWS, onEdit: () => undefined } };
/** A request that names no MCP server: it reads in the Not set line, as Squadron does, never as a row of its own. */
export const RunningWithoutMcpServers: Story = {
  args: {
    ...RunningWithPlugin.args,
    settingsRows: ROWS.map((row) => (row.label === 'MCP servers' ? { ...row, value: null } : row)),
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('crew-request-not-set')).toHaveTextContent('Not set: Sub-repositories · MCP servers · Squadron');
  },
};
export const CrashedWithPlugin: Story = { args: { ...Crashed.args, hasTrierarchs: true, settingsRows: ROWS, onEdit: () => undefined } };
/** A request for machines carrying os=linux and arch=arm64, which none does: it waits, and says why (canvas LbBlockNoMatch). */
export const NoMachineMatches: Story = {
  args: {
    stage: { kind: 'needsCrew', requestedAt: minutesAgo(2), reason: 'no machine matches its labels' },
    hasTrierarchs: true,
    settingsRows: ROWS,
    machineLabels: MACHINE_LABELS.chipsOf([MACHINE_VALUES.linux, MACHINE_VALUES.arm64]),
    onEdit: () => undefined,
  },
};
/** A running request on a machine carrying the labels it asked for. */
export const RunningWithMachineLabels: Story = { args: { ...RunningWithPlugin.args, machineLabels: MACHINE_LABELS.chipsOf([MACHINE_VALUES.macos, MACHINE_VALUES.arm64]) } };

/** On the API key: the login after the computer, and what it spent on the key (aeolus-fleet-trierarch's api keys design, K12). */
export const OnTheApiKey: Story = {
  args: { ...RunningWithPlugin.args, login: { login: 'apiKey', spentOnKeyUsd: 12.5 } },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement);
    await expect(card.getByTestId('crew-request-login')).toHaveTextContent('· API key');
    await expect(card.getByTestId('crew-request-spent-on-key')).toHaveTextContent('Spent on key $12.50');
  },
};
/** Moved to the key while it runs: its session keeps the subscription, its next start uses the key (K3). */
export const NextOnTheApiKey: Story = {
  args: { ...RunningWithPlugin.args, login: { login: 'subscription', next: 'apiKey' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('crew-request-login')).toHaveTextContent('· Subscription, next: API key');
  },
};
/** Its key out of credit: one note in the attention tone, since when, and that deliveries wait (K9). */
export const KeyOutOfCredit: Story = {
  args: { ...RunningWithPlugin.args, login: { login: 'apiKey', spentOnKeyUsd: 12.5, keyNotReady: { key: 'outOfCredit', at: OUT_OF_CREDIT_AT } } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent('API key out of credit since 14:02. Deliveries wait.');
  },
};
/** Its key refused by its vendor (K10). */
export const KeyRefused: Story = {
  args: { ...RunningWithPlugin.args, login: { login: 'apiKey', keyNotReady: { key: 'refused', at: OUT_OF_CREDIT_AT } } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent('API key refused since 14:02. Deliveries wait.');
  },
};
/** No API key on the computer. */
export const NoKey: Story = {
  args: { ...RunningWithPlugin.args, login: { login: 'apiKey', keyNotReady: { key: 'none' } } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent('No API key. Deliveries wait.');
  },
};

/**
 * The card on the Setup tab (docs/design/ship-page, view 4): every setting that
 * is set as a row, who requested it and when, how its deliveries reach it, and
 * the settings that hold nothing in one "Not set:" line. Usage is the header's.
 */
export const OnTheSetupTab: Story = {
  args: {
    ...RunningWithPlugin.args,
    requestedBy: PLANNER,
    settingsRows: [...ROWS.filter((row) => row.label !== 'MCP servers'), { label: 'MCP servers', value: null, isMono: true }, { label: 'Rule set', value: null }],
    deliveryWay: <ShipWayLines lines={[{ icon: 'computer', tone: 'neutral', text: 'Trierarch on trierarch-mac' }]} />,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('crew-request-requested-by')).toHaveTextContent(/^planner · /);
    await expect(canvas.getByTestId('crew-request-delivery')).toHaveTextContent('Trierarch on trierarch-mac');
    await expect(canvas.getByTestId('crew-request-not-set')).toHaveTextContent('Not set: Sub-repositories · Squadron · MCP servers · Rule set');
    await expect(canvas.getByRole('button', { name: 'Edit…' })).toBeVisible();
    await expect(canvas.queryByTestId('crew-request-usage')).toBeNull();
  },
};
export const OnTheSetupTabPhone: Story = { ...OnTheSetupTab, globals: { viewport: { value: 'mobile1' } } };
export const OnTheSetupTabDark: Story = { ...OnTheSetupTab, globals: { theme: 'dark' } };

/** argo's own request reads "you"; a request with nothing unset has no Not set line. */
export const RequestedByYou: Story = {
  args: { ...Running.args, hasTrierarchs: true, settingsRows: ROWS.filter((row) => row.value !== null || (row.repositories?.length ?? 0) > 0), onEdit: () => undefined },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('crew-request-requested-by')).toHaveTextContent(/^you · /);
    await expect(within(canvasElement).queryByTestId('crew-request-not-set')).toBeNull();
  },
};

/** Rows with this main repository and these sub-repositories in place of the ones above (#1761). */
const withRepositories = (main: { repository: string; ref?: string }, subRepositories: readonly { repository: string; ref?: string }[]) =>
  ROWS.map((row) => (row.label === 'Main repository' ? { ...row, repositories: [main] } : row.label === 'Sub-repositories' ? { ...row, repositories: subRepositories } : row));

/** Main repository only: a chip, and Sub-repositories in the Not set line (docs/design/ship-repositories, ship board 1; docs/design/ship-page, view 4). */
export const MainRepositoryOnly: Story = {
  args: { ...RunningWithPlugin.args },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement);
    await expect(card.getByTestId('crew-request-main-repository')).toHaveTextContent('aeolus-fleet');
    await expect(card.queryByTestId('crew-request-sub-repositories')).toBeNull();
    await expect(card.getByTestId('crew-request-not-set')).toHaveTextContent('Sub-repositories');
  },
};
/** One sub-repository (board 2). */
export const OneSubRepository: Story = { args: { ...RunningWithPlugin.args, settingsRows: withRepositories({ repository: 'aeolus-fleet' }, [{ repository: 'skills' }]) } };
/** Several sub-repositories, each chip with its branch after a dot when it has one (board 3). */
export const SeveralSubRepositories: Story = {
  args: {
    ...RunningWithPlugin.args,
    settingsRows: withRepositories({ repository: 'aeolus-fleet', ref: 'design/ship-folder' }, [{ repository: 'aeolus-fleet-trierarch', ref: 'release/0.9' }, { repository: 'skills' }, { repository: 'hemma' }]),
  },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement);
    await expect(card.getByTestId('crew-request-main-repository')).toHaveTextContent('aeolus-fleet · design/ship-folder');
    await expect(within(card.getByTestId('crew-request-sub-repositories')).getAllByTestId('crew-request-repository').map((chip) => chip.textContent)).toEqual([
      'aeolus-fleet-trierarch · release/0.9',
      'skills',
      'hemma',
    ]);
  },
};
/** A repository no machine offers: it waits on Needs crew with the plugin's reason (board 4). */
export const RepositoryNotOffered: Story = {
  args: {
    stage: { kind: 'needsCrew', requestedAt: minutesAgo(25), reason: 'no trierarch offering claude-code has repository aeolus-website' },
    hasTrierarchs: true,
    settingsRows: withRepositories({ repository: 'aeolus-fleet' }, [{ repository: 'skills' }, { repository: 'aeolus-website' }]),
    machineLabels: MACHINE_LABELS.chipsOf([MACHINE_VALUES.macos]),
    onEdit: () => undefined,
  },
};
/** A folder workspace keeps its Workspace row (board 5). */
export const FolderWorkspace: Story = {
  args: {
    ...RunningWithPlugin.args,
    settingsRows: ROWS.flatMap((row) => (row.label === 'Main repository' ? [{ label: 'Workspace', value: 'notes', meta: 'Folder, as it is' }] : row.label === 'Sub-repositories' ? [] : [row])),
  },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement);
    await expect(card.getByTestId('crew-request-settings')).toHaveTextContent('Workspace');
    await expect(card.queryByTestId('crew-request-main-repository')).toBeNull();
  },
};
/** A viewer sees the same rows without Edit (board 7). */
export const SubRepositoriesReadOnly: Story = { args: { ...SeveralSubRepositories.args, canManage: false } };


const GUARD = { sets: [
  { name: 'base', repository: 'company/rules', commit: '3f9c2a1', floor: true },
  { name: 'no-push', repository: 'company/rules', commit: '8d41e07', floor: false },
], refusals: 0, recent: [] };
const GUARDED_ROWS = [...ROWS, { label: 'Rule set', value: 'no-push', isMono: true }];

/** Guard design, ship card boards 1-4. */
export const GuardRunning: Story = {
  args: { ...RunningWithPlugin.args, settingsRows: GUARDED_ROWS, guard: GUARD },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('crew-request-guard')).toHaveTextContent('base @ 3f9c2a1');
    await expect(canvas.getByTestId('crew-request-guard')).toHaveTextContent('Floor');
    await expect(canvas.getByTestId('crew-request-guard')).toHaveTextContent('no-push @ 8d41e07');
    await expect(canvas.getByTestId('crew-request-refusals')).toHaveTextContent('0');
    await checkGuardLayout(canvas.getByTestId('crew-request'));
  },
};
export const GuardRefusals: Story = {
  args: { ...GuardRunning.args, guard: { ...GUARD, refusals: 3 } },
  play: async ({ canvasElement }) => { await expect(within(canvasElement).getByTestId('crew-request-refusals')).toHaveTextContent('3, see the Timeline’s tool calls'); await checkGuardLayout(within(canvasElement).getByTestId('crew-request')); },
};
export const GuardUnknownRuleSet: Story = {
  args: { ...NeedsCrewWithPlugin.args, settingsRows: GUARDED_ROWS, stage: { kind: 'needsCrew', requestedAt: minutesAgo(4), reason: 'rule set unknown: no-push' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('crew-request-note')).toHaveTextContent('Rule set unknown: no-push.');
    await expect(canvas.queryByTestId('crew-request-guard')).not.toBeInTheDocument();
    await checkGuardLayout(canvas.getByTestId('crew-request'));
  },
};
export const GuardNoGuardedHarness: Story = {
  args: { ...GuardUnknownRuleSet.args, settingsRows: GUARDED_ROWS.map((row) => row.label === 'Harness' ? { ...row, value: 'copilot' } : row), stage: { kind: 'needsCrew', requestedAt: minutesAgo(4), reason: 'no guarded harness: copilot' } },
  play: async ({ canvasElement }) => { await expect(within(canvasElement).getByTestId('crew-request-note')).toHaveTextContent('No guarded harness: copilot.'); await expect(within(canvasElement).getByTestId('crew-request-settings')).toHaveTextContent('Copilot'); await checkGuardLayout(within(canvasElement).getByTestId('crew-request')); },
};


async function checkGuardLayout(element: HTMLElement) {
  if (!('__vitest_browser__' in window)) return;
  const { page } = await import('vitest/browser');
  const original = { width: window.innerWidth, height: window.innerHeight, isDark: document.documentElement.classList.contains('dark') };
  try {
    for (const width of [375, 1440, 1920]) {
      await page.viewport(width, 1200);
      for (const isDark of [false, true]) {
        document.documentElement.classList.toggle('dark', isDark);
        await waitFor(async () => {
          await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
          await expect(element.getBoundingClientRect().right).toBeLessThanOrEqual(width);
        });
      }
    }
  } finally {
    document.documentElement.classList.toggle('dark', original.isDark);
    await page.viewport(original.width, original.height);
  }
}

/** Approval problems (docs/design/approval-problems, section 5): an asking failure that repeats, a rejected answer with its message. */
const ASKING_FAILED = {
  kind: 'asking-failed',
  at: new Date(NOW.getTime() - 125_000).toISOString(),
  firstAt: minutesAgo(9),
  count: 4,
  action: 'Bash: rm -rf build',
  trigger: { kind: 'harness-permission' },
  cause: 'The fleet did not answer whoami.',
} as const;
const ANSWER_NOT_COUNTED = {
  kind: 'answer-not-counted',
  at: minutesAgo(1),
  firstAt: minutesAgo(1),
  count: 1,
  action: 'Bash: git push origin main',
  trigger: { kind: 'guard-ask', rule: 'ask.commands git push', set: 'no-push', commit: '8d41e07' },
  cause: 'owner',
  messageId: 'msg_01m8vc45a920c40h6kd9ex6p84',
} as const;
const CLEARED_ASKING_FAILED = { ...ASKING_FAILED, at: minutesAgo(42), firstAt: minutesAgo(44), count: 2, cause: 'The fleet did not answer the send.' } as const;

/** Approvals unknown: no Approvals row. */
export const ApprovalsUnknown: Story = {
  args: { ...GuardRunning.args, approvals: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByTestId('crew-request-approvals')).toBeNull();
  },
};
/** State 1: running, nothing open, no problems. */
export const ApprovalsNoneOpen: Story = {
  args: { ...GuardRunning.args, approvals: { open: 0, recent: [], problems: [] } },
  play: async ({ canvasElement }) => {
    const approvals = within(canvasElement).getByTestId('crew-request-approvals');
    await expect(approvals).toHaveTextContent('Approvals0 open');
    await expect(within(approvals).queryAllByTestId('crew-request-approval-problem')).toEqual([]);
  },
};
/** State 2: running, 1 open, its ask failing 4 times. */
export const ApprovalsAskingFailed: Story = {
  args: { ...GuardRunning.args, approvals: { open: 1, recent: [], problems: [ASKING_FAILED] } },
  play: async ({ canvasElement }) => {
    const approvals = within(canvasElement).getByTestId('crew-request-approvals');
    await expect(approvals).toHaveTextContent('1 open');
    await expect(within(approvals).getAllByTestId('crew-request-approval-problem').map((line) => line.textContent)).toEqual([
      'Asking failed 2 min ago, 4 times: Bash: rm -rf build. The fleet did not answer whoami.',
    ]);
    await expect(within(approvals).getByText('2 min ago')).toHaveAttribute('dateTime', ASKING_FAILED.at);
    const at = new Date(ASKING_FAILED.at);
    const expectedTitle = `${String(at.getDate())} Sep 2026, ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}:55`;
    await expect(within(approvals).getByText('2 min ago')).toHaveAttribute('title', expectedTitle);
    await checkGuardLayout(within(canvasElement).getByTestId('crew-request'));
  },
};
/** State 3: running, 1 open, an answer not counted with its message, then an older asking failure since cleared. */
export const ApprovalsAnswerNotCounted: Story = {
  args: { ...GuardRunning.args, approvals: { open: 1, recent: [], problems: [ANSWER_NOT_COUNTED, CLEARED_ASKING_FAILED] } },
  play: async ({ canvasElement }) => {
    const approvals = within(canvasElement).getByTestId('crew-request-approvals');
    await expect(within(approvals).getAllByTestId('crew-request-approval-problem').map((line) => line.textContent)).toEqual([
      'Answer not counted 1 min ago: Bash: git push origin main. Not from the owner it was asked of. Open message',
      'Asking failed 42 min ago, 2 times: Bash: rm -rf build. The fleet did not answer the send.',
    ]);
    await expect(within(approvals).getByRole('link', { name: 'Open message' })).toHaveAttribute('href', '/messages/msg_01m8vc45a920c40h6kd9ex6p84');
    await expect(within(approvals).queryAllByRole('alert')).toEqual([]);
    await checkGuardLayout(within(canvasElement).getByTestId('crew-request'));
  },
};
/** Each failed check, worded by the console. */
export const ApprovalsEachFailedCheck: Story = {
  args: {
    ...GuardRunning.args,
    approvals: { open: 4, recent: [], problems: (['question', 'owner', 'root', 'decided-by'] as const).map((cause) => ({ ...ANSWER_NOT_COUNTED, cause })) },
  },
  play: async ({ canvasElement }) => {
    const lines = within(canvasElement).getAllByTestId('crew-request-approval-problem');
    await expect(lines[0]).toHaveTextContent('Not an answer to an open question of this ship.');
    await expect(lines[1]).toHaveTextContent('Not from the owner it was asked of.');
    await expect(lines[2]).toHaveTextContent('No person at the root of this ship’s owner chain.');
    await expect(lines[3]).toHaveTextContent('Who decided does not match who answered.');
  },
};

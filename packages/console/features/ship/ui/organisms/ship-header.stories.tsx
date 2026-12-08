import { idSchema, SHIP_LABELS_MAX, type ComputerSide, type ShipDetail } from '@aeolus-fleet/common';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { KeyRound } from 'lucide-react';
import { expect, fn, within } from 'storybook/test';

import { SQUADRONS_SHIP } from '../../../../lib/connect-plugin';
import { assignKeysOf, chipsOf, labelLimitOf } from '../../../../lib/labels';
import { Button } from '@aeolus-fleet/ui';
import { ShipLabels } from '../../../../components/molecules/ship-labels';
import { ShipHeader } from './ship-header';
import { AREA, carried, labelContext, labelledFleet, PROJECT } from '../../../../lib/fixtures/labels.fixtures';
import { ShipLabelsEdit } from './ship-labels-edit';
import { ARGO_SHIP, AWAITING_SHIP, CREWED_SHIP, minutesAgo, NOW, PULL_WAY, RETIRED_SHIP, UNKNOWN_SHIP_ID, WATCHER_BUSY_WAY, PLANNER } from '../../../../lib/fixtures/ship-page.fixtures';
import { shipWayView } from '../../services/ship-way';
import { ShipWayLines } from '../molecules/ship-way-lines';
import { ShipOwner } from '../molecules/ship-owner';
import { VIEWER_FLEET_ID } from '../../../../lib/fixtures/report.fixtures';
import { crewRequestStage } from '../../../../lib/crew-request';
import { CrewRequestCard } from './crew-request-card';

const meta = {
  title: 'Organisms/ShipHeader',
  component: ShipHeader,
  args: { ship: CREWED_SHIP, state: 'ready', now: NOW, viewerFleetId: VIEWER_FLEET_ID, actions: <Button size="sm">Release</Button> },
} satisfies Meta<typeof ShipHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The header's status and its report's state as ShipState draws them (docs/design/state-colours): [word, tone]. */
async function expectStates(canvasElement: HTMLElement, expected: string[][]) {
  const shown = within(within(canvasElement).getByTestId('ship-header'))
    .queryAllByTestId('ship-state')
    .map((state) => [state.textContent, state.dataset.tone ?? '']);
  await expect(shown).toEqual(expected);
}

export const Crewed: Story = { play: async ({ canvasElement }) => expectStates(canvasElement, [['Crewed', 'ok']]) };
export const AwaitingCrew: Story = {
  play: async ({ canvasElement }) => expectStates(canvasElement, [['Awaiting crew', 'waiting']]),
  args: {
    ship: AWAITING_SHIP,
    actions: (
      <Button variant="primary" size="sm" icon={<KeyRound aria-hidden />}>
        Get starting prompt
      </Button>
    ),
  },
};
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
/** A ship commissioned with fleet access: its fleet scopes beside its type. */
export const WithFleetScopes: Story = {
  args: { ship: { ...CREWED_SHIP, scopes: ['messages:send', 'messages:receive', 'fleet:read', 'fleet:manage'] } },
};
/** A scope outside the fleet scopes, such as scopes:declare, shows beside the others (#1297). */
export const WithEveryScope: Story = {
  args: { ship: { ...CREWED_SHIP, scopes: ['messages:send', 'messages:receive', 'scopes:declare', 'fleet:read'] } },
  play: async ({ canvasElement }) => {
    const shown = within(canvasElement).getAllByTestId('ship-fleet-scope').map((badge) => badge.textContent);
    await expect(shown).toEqual(['messages:send', 'messages:receive', 'scopes:declare', 'fleet:read']);
  },
};
/** A crew that reported it is blocked, with a note: Blocked in violet. */
export const Reported: Story = {
  play: async ({ canvasElement }) =>
    expectStates(canvasElement, [
      ['Crewed', 'ok'],
      ['Blocked', 'blocked'],
    ]),
  args: { ship: { ...CREWED_SHIP, report: { state: 'blocked', note: 'waiting for review on PR 88', task: null, step: null, reportedAt: minutesAgo(3), reportChangedAt: minutesAgo(3), detailsVersion: 0, details: null, detailsBytes: null } } },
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

export const LongReport: Story = {
  args: {
    ship: {
      ...CREWED_SHIP,
      report: { state: 'working', note: LONG_REPORT_NOTE, task: { kind: 'url', url: 'https://github.com/acme/ops/pull/88' }, step: { at: 2, of: 3 }, reportedAt: minutesAgo(1), reportChangedAt: minutesAgo(4), detailsVersion: 0, details: null, detailsBytes: null },
      activity: { at: minutesAgo(2), kind: 'tool', tool: 'Bash', reportedAt: minutesAgo(0.2), intervalSeconds: 30 },
    },
  },
  play: async ({ canvas }) => {
    const note = canvas.getByText(LONG_REPORT_NOTE);
    const report = canvas.getByTestId('ship-report');
    const range = document.createRange();
    range.selectNodeContents(note);

    async function expectFullReport() {
      const bounds = report.getBoundingClientRect();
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
      await expect(within(report).getByTestId('ship-state')).toHaveTextContent('Working');
      await expect(canvas.getByTestId('ship-report-task')).toBeVisible();
      await expect(canvas.getByTestId('ship-report-task')).toHaveAttribute('href', 'https://github.com/acme/ops/pull/88');
      await expect(canvas.getByTestId('ship-report-step')).toBeVisible();
      await expect(canvas.getByTestId('ship-report-changed')).toHaveTextContent('changed 4 min ago');
      await expect(canvas.getByTestId('ship-activity')).toBeVisible();
      await expect(canvas.getByTestId('ship-model')).toBeVisible();
      await expect(canvas.getByText('Crewed since')).toBeVisible();
      await expect(canvas.getByText('Commissioned')).toBeVisible();
      await expect(canvas.getByText('Ship id')).toBeVisible();
      await expect(canvas.getByRole('button', { name: 'Copy ship id' })).toBeVisible();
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
export const Argo: Story = { args: { ship: ARGO_SHIP, actions: undefined } };
export const Retired: Story = { args: { ship: RETIRED_SHIP }, play: async ({ canvasElement }) => expectStates(canvasElement, [['Retired', 'ended']]) };
export const Removed: Story = {
  args: { ship: { ...RETIRED_SHIP, scopes: [], removedAt: '2026-10-04T15:00:00Z' } },
  play: async ({ canvas }) => {
    const retired = canvas.getByText('Retired', { exact: true, selector: 'span' });
    await expect(retired).toHaveAttribute('data-slot', 'status-badge');
    await expect(retired).toHaveAttribute('data-status', 'retired');
    await expect(canvas.getByRole('heading', { level: 1 })).toHaveTextContent(RETIRED_SHIP.id.slice(-4));
    await expect(canvas.getByText(/Kept: its name, type and the history that names it/)).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Release' })).not.toBeInTheDocument();
  },
};
export const Loading: Story = { args: { ship: undefined, state: 'loading' } };
export const NotFound: Story = { args: { ship: undefined, shipId: UNKNOWN_SHIP_ID, state: 'not-found' } };
export const Phone: Story = { globals: { viewport: { value: 'mobile1' } } };

const LABEL_CHIPS = [
  { labelId: 'lbl_project', valueId: 'lbv_project_helix', key: 'project', value: 'helix', mark: 'none', ownerName: 'argo' },
  { labelId: 'lbl_area', valueId: 'lbv_area_backend', key: 'area', value: 'backend', mark: 'none', ownerName: 'argo' },
  { labelId: 'lbl_blueprint', valueId: 'lbv_blueprint_helix-feature', key: 'blueprint', value: 'helix-feature', mark: 'squadrons', ownerName: 'squadrons' },
] as const;

/** With labels (#102): at the foot of the meta strip, two shown, then "+1". */
export const WithLabels: Story = { args: { labels: <ShipLabels chips={LABEL_CHIPS} /> } };
/** A ship without labels says so. */
export const WithoutLabels: Story = { args: { labels: <ShipLabels chips={[]} /> } };
/** On phone, the labels row stacks under its title. */
export const WithLabelsPhone: Story = { args: { labels: <ShipLabels chips={LABEL_CHIPS} /> }, globals: { viewport: { value: 'mobile1' } } };

const ARGO_LABELS = { labels: [carried(PROJECT, 'helix'), carried(AREA, 'frontend')] };
const LABEL_CONTEXT = labelContext(labelledFleet());

/** argo's own ship takes argo's labels as any ship does (decision 0031): yours to change or remove, and Add label. */
export const ArgoWithItsLabels: Story = {
  args: {
    ship: ARGO_SHIP,
    actions: undefined,
    labels: (
      <ShipLabelsEdit
        chips={chipsOf(ARGO_LABELS, LABEL_CONTEXT)}
        keys={assignKeysOf(ARGO_LABELS, LABEL_CONTEXT)}
        limit={labelLimitOf(ARGO_LABELS, SHIP_LABELS_MAX)}
        onAssign={fn()}
        onUnassign={fn()}
        onChange={fn()}
      />
    ),
  },
};

/** A plugin's own ship, squadrons' here: a plugin chip beside its type (#368), with the scopes the console commissions it with. */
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

/** Its side of the way in the Delivery row (#756): the plugin watcher, busy, its oldest pending past 60 min. */
export const WithDelivery: Story = {
  args: { way: <ShipWayLines view={shipWayView(WATCHER_BUSY_WAY, { now: NOW })} onOpenMessage={fn()} /> },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('ship-delivery')).toHaveTextContent('Plugin watcher');
  },
};

/** A pull lease: no trierarch, no plugin. */
export const WithPullDelivery: Story = { args: { way: <ShipWayLines view={shipWayView(PULL_WAY, { now: NOW })} onOpenMessage={fn()} /> } };

export const WithDeliveryDark: Story = { ...WithDelivery, globals: { theme: 'dark' } };
export const WithDeliveryPhone: Story = { ...WithDelivery, globals: { viewport: { value: 'mobile1' } } };

/** What its crew says it is and offers (decision 0047). */
export const WithStatement: Story = {
  args: { ship: { ...CREWED_SHIP, statement: { by: 'crew', version: 1, summary: 'Reviews pull requests.', capabilities: [{ name: 'review_pr', title: 'Review a pull request' }] } } },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('ship-statement')).toHaveTextContent('Reviews pull requests.');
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

/** A crewed agent ship whose session stated no harness (aeolus-fleet#1408): Harness unknown, a fault, in the Location cell before its model. */
export const HarnessUnknown: Story = {
  args: { ship: { ...CREWED_SHIP, harness: null, model: { id: 'gpt-5.6-terra', statedAt: minutesAgo(1) } } },
  play: async ({ canvasElement }) => {
    const model = within(canvasElement).getByTestId('ship-model');
    await expect(within(model).getByTestId('harness-unknown')).toHaveTextContent('Harness unknown');
    await expect(model).toHaveTextContent('gpt-5.6-terra');
  },
};

/** argo's console lease states no harness, and that is no fault. */
export const ArgoNoHarnessFault: Story = {
  args: { ship: ARGO_SHIP, actions: undefined },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByTestId('harness-unknown')).toBeNull();
  },
};

/** The monitoring design's open alert above the meta strip, with activity unknown: what parted and for how long, the expectation, since when, the owner told. */
export const OpenAlert: Story = {
  args: {
    ship: {
      ...CREWED_SHIP,
      activity: { at: minutesAgo(30), kind: 'tool', tool: 'Bash', reportedAt: minutesAgo(25), intervalSeconds: 30 },
      openAlertCount: 1,
      openAlerts: [
        {
          id: 'alt_01m66p4k2v9qz8f7x3n5c1b0td',
          ship: { id: CREWED_SHIP.id, name: CREWED_SHIP.name },
          signal: 'report-unchanged',
          facts: { reportChangedAt: minutesAgo(190), state: 'working', minutes: 60, setBy: 'shp_01m66p4k2v9qz8f7x3n5c1r1x0' },
          occurrenceKey: CREWED_SHIP.id,
          ownerShipId: 'shp_01m66p4k2v9qz8f7x3n5c1r1x0',
          since: minutesAgo(190),
          raisedAt: minutesAgo(130),
          cleared: null,
        },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    await expectStates(canvasElement, [['Crewed', 'ok'], ['Alert', 'attention']]);
    await expect(within(canvasElement).getByText('Alert', { exact: true })).toHaveClass('rounded-full');
    const alert = within(canvasElement).getByTestId('ship-open-alert');
    await expect(alert).toHaveTextContent('Report unchanged 3 h 10 min');
    await expect(alert).toHaveTextContent('Expected within 60 min');
    await expect(alert).toHaveTextContent('owner told · clears by itself');
  },
};
export const OpenAlertPhone: Story = { ...OpenAlert, globals: { viewport: { value: 'mobile1' } } };
export const OpenAlertDark: Story = { ...OpenAlert, globals: { theme: 'dark' } };

const MERGE_PULL_REQUEST = { kind: 'url', url: 'https://github.com/acme/ops/pull/1391' };
const MERGER_SETTER = { kind: 'ship' as const, shipId: 'shp_01m66p4k2v9qz8f7x3n5c1r1x0' as const };

const WITH_EXPECTATIONS: ShipDetail = {
  ...CREWED_SHIP,
  report: { state: 'working', note: 'Merging to main', task: MERGE_PULL_REQUEST, step: { at: 2, of: 3 }, reportedAt: minutesAgo(1), reportChangedAt: minutesAgo(42), detailsVersion: 0, details: null, detailsBytes: null },
  expectations: {
    reportChangesWithin: { minutes: 60, setBy: MERGER_SETTER, setAt: minutesAgo(120) },
    taskDoneBy: { task: MERGE_PULL_REQUEST, doneBy: new Date(NOW.getTime() + 3 * 60 * 60 * 1000).toISOString(), setBy: MERGER_SETTER, setAt: minutesAgo(120) },
  },
};

/** The monitoring design's Expectations row, read only (docs/design/monitoring, 4.7): set through the ship API, read back with the ship; no "Set expectations…" without the optional console slice. */
export const Expectations: Story = {
  args: { ship: WITH_EXPECTATIONS },
  play: async ({ canvasElement }) => {
    const row = within(canvasElement).getByTestId('ship-expectations');
    await expect(row).toHaveTextContent('Report changes within 60 min');
    await expect(row).toHaveTextContent(/Task PR #1391 done by/);
    await expect(row).not.toHaveTextContent('lapsed');
    await expect(within(canvasElement).queryByText('Set expectations…')).toBeNull();
  },
};
export const ExpectationsPhone: Story = { ...Expectations, globals: { viewport: { value: 'mobile1' } } };
export const ExpectationsDark: Story = { ...Expectations, globals: { theme: 'dark' } };

/** A task done by lapses once the report names another task (docs/design/monitoring, 4.7). */
export const ExpectationsTaskLapsed: Story = {
  args: {
    ship: {
      ...WITH_EXPECTATIONS,
      report: { state: 'working', note: 'Next issue', task: { kind: 'url', url: 'https://github.com/acme/ops/issues/1407' }, step: null, reportedAt: minutesAgo(1), reportChangedAt: minutesAgo(1), detailsVersion: 0, details: null, detailsBytes: null },
    },
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('ship-expectations')).toHaveTextContent(/Task PR #1391 done by .* · lapsed/);
  },
};

/** No expectation set: no Expectations row. */
export const NoExpectations: Story = {
  args: { ship: CREWED_SHIP },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByTestId('ship-expectations')).toBeNull();
  },
};

/** The state-colours sheet's ship pages (docs/design/state-colours): Working in Sea, Idle with no tone, each in light and dark. */
export const ReportedWorking: Story = {
  args: { ship: { ...CREWED_SHIP, report: { state: 'working', note: 'Drafting the partner list', task: null, step: null, reportedAt: minutesAgo(3), reportChangedAt: minutesAgo(3), detailsVersion: 0, details: null, detailsBytes: null } } },
  play: async ({ canvasElement }) =>
    expectStates(canvasElement, [
      ['Crewed', 'ok'],
      ['Working', 'active'],
    ]),
};
export const ReportedIdle: Story = {
  args: { ship: { ...CREWED_SHIP, report: { state: 'idle', note: 'Nothing open', task: null, step: null, reportedAt: minutesAgo(3), reportChangedAt: minutesAgo(3), detailsVersion: 0, details: null, detailsBytes: null } } },
  play: async ({ canvasElement }) =>
    expectStates(canvasElement, [
      ['Crewed', 'ok'],
      ['Idle', 'none'],
    ]),
};
export const ReportedDark: Story = { ...Reported, globals: { theme: 'dark' } };
export const ReportedWorkingDark: Story = { ...ReportedWorking, globals: { theme: 'dark' } };
export const ReportedIdleDark: Story = { ...ReportedIdle, globals: { theme: 'dark' } };
export const AwaitingCrewDark: Story = { ...AwaitingCrew, globals: { theme: 'dark' } };

const CHARLOTTE = { id: idSchema('ship').parse('shp_01j8xk4tqzr3a9w6m2v5n7c4rm'), name: 'charlotte' };

/** The Owner row (docs/design/ship-owners, state 2): the owner's ship, linked, and Change owner beside it while the session holds fleet:owner. */
export const WithOwner: Story = {
  args: {
    ship: { ...CREWED_SHIP, ownerShipId: CHARLOTTE.id },
    owner: <ShipOwner owner={{ kind: 'ship', id: CHARLOTTE.id, name: CHARLOTTE.name, isYou: false }} onChange={fn()} />,
    labels: <ShipLabels chips={LABEL_CHIPS} />,
  },
  play: async ({ canvasElement }) => {
    const row = within(canvasElement).getByTestId('ship-owner');
    await expect(within(row).getByRole('link', { name: 'charlotte' })).toHaveAttribute('href', `/ships/${CHARLOTTE.id}`);
    await expect(within(row).getByRole('button', { name: 'Change owner' })).toBeVisible();
  },
};
/** On phone a ship argo owns reads "argo (you)", the row stacked under its title. */
export const WithOwnerArgoPhone: Story = {
  args: {
    owner: <ShipOwner owner={{ kind: 'ship', id: CREWED_SHIP.ownerShipId ?? CREWED_SHIP.id, name: 'argo', isYou: true }} onChange={fn()} />,
    labels: <ShipLabels chips={LABEL_CHIPS} />,
  },
  globals: { viewport: { value: 'mobile1' } },
};
/** A retired ship keeps the owner it had: shown, no Change owner (state 7). */
export const RetiredWithOwner: Story = {
  args: { ship: { ...RETIRED_SHIP, ownerShipId: CHARLOTTE.id }, owner: <ShipOwner owner={{ kind: 'ship', id: CHARLOTTE.id, name: CHARLOTTE.name, isYou: false }} /> },
  play: async ({ canvasElement }) => {
    const row = within(canvasElement).getByTestId('ship-owner');
    await expect(within(row).getByRole('link', { name: 'charlotte' })).toBeVisible();
    await expect(within(row).queryByRole('button', { name: 'Change owner' })).toBeNull();
  },
};
/** A person ship owns itself: "Owns itself", no Change owner (state 7, Q2). */
export const PersonOwnsItself: Story = {
  args: { ship: { ...CREWED_SHIP, id: CHARLOTTE.id, name: CHARLOTTE.name, type: 'person', kind: 'person', ownerShipId: CHARLOTTE.id }, owner: <ShipOwner owner={{ kind: 'itself' }} /> },
  play: async ({ canvasElement }) => {
    const row = within(canvasElement).getByTestId('ship-owner');
    await expect(row).toHaveTextContent('OwnerOwns itself');
    await expect(within(row).queryByRole('button')).toBeNull();
  },
};
/** argo's own page has no Owner row: no ship owns it. */
export const ArgoHasNoOwnerRow: Story = {
  args: { ship: ARGO_SHIP, actions: undefined },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByTestId('ship-owner')).toBeNull();
  },
};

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
    await expect(header.queryByText('label-one')).not.toBeInTheDocument();
    await expect(header.getByText('Other', { exact: true })).toBeVisible();
  },
};

const COMPUTER = { ...PLANNER, name: 'computer-one' };
const SERVED_BY: ComputerSide = { kind: 'trierarch', trierarch: COMPUTER };
const ASSIGNED_SHIP: ShipDetail = {
  ...CREWED_SHIP,
  location: { kind: 'OTHER', description: 'label-one' },
  crewRequest: { settings: {}, settingsVersion: 1, requestedAt: minutesAgo(20), requestedBy: null, assignedTo: COMPUTER, status: 'running', reason: null, crewedBy: COMPUTER, attempt: 0, startedAt: minutesAgo(11), guard: null, approvals: null, givenBack: [] },
};

function assignedCard(hasTrierarchs: boolean) {
  return <CrewRequestCard stage={crewRequestStage(ASSIGNED_SHIP)} requestedBy={null} now={NOW} canManage={false} isAwaitingCrew={false} hasTrierarchs={hasTrierarchs} onRequest={fn()} onRemove={fn()} onRelease={fn()} onRestart={fn()} onGetStartingPrompt={fn()} />;
}

export const AssignedComputer: Story = {
  args: {
    ship: ASSIGNED_SHIP,
    crewRequest: assignedCard(true),
    servedBy: SERVED_BY,
    way: <ShipWayLines view={shipWayView({ lease: { by: SERVED_BY, turn: null }, waiting: 0, oldest: null }, { now: NOW, machines: [{ shipId: COMPUTER.id, isSilent: true, lastSeenAt: minutesAgo(9) }] })} onOpenMessage={fn()} />,
  },
  play: async ({ canvas }) => {
    const requestLink = canvas.getByTestId('crew-request-trierarch');
    await expect(requestLink).toHaveTextContent('computer-one');
    await expect(requestLink).toHaveAttribute('href', `/trierarchs/${COMPUTER.id}`);
    await expect(canvas.getByTestId('ship-delivery')).toHaveTextContent('Trierarch on computer-one silent');
    await expect(canvas.getByText('Location').parentElement).toHaveTextContent('computer-one');
    await expect(canvas.queryByText('label-one')).not.toBeInTheDocument();
  },
};

export const AssignedComputerWithoutPlugin: Story = {
  args: { ship: ASSIGNED_SHIP, crewRequest: assignedCard(false) },
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('crew-request-trierarch')).toHaveAttribute('href', `/ships/${COMPUTER.id}`);
    await expect(canvas.getByText('Location').parentElement).toHaveTextContent('computer-one');
    await expect(canvas.queryByText('label-one')).not.toBeInTheDocument();
  },
};

export const HandCrewLocation: Story = {
  args: { ship: { ...CREWED_SHIP, location: { kind: 'OTHER', description: 'label-two' } } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('label-two')).toBeVisible();
  },
};

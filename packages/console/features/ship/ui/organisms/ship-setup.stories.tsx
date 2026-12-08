import { idSchema, SHIP_LABELS_MAX, type ComputerSide, type ShipDetail } from '@aeolus-fleet/common';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';

import { ShipLabels } from '../../../../components/molecules/ship-labels';
import { crewRequestStage } from '../../../../lib/crew-request';
import { AREA, carried, labelContext, labelledFleet, PROJECT } from '../../../../lib/fixtures/labels.fixtures';
import { VIEWER_FLEET_ID } from '../../../../lib/fixtures/report.fixtures';
import { ARGO_SHIP, AWAITING_SHIP, CREWED_SHIP, minutesAgo, NOW, PLANNER } from '../../../../lib/fixtures/ship-page.fixtures';
import { LEAD, WORKING_NOW, WORKING_SHIP, WORKING_WAY } from '../../../../lib/fixtures/ship-timeline.fixtures';
import { assignKeysOf, chipsOf, labelLimitOf } from '../../../../lib/labels';
import { deliveryWayLines } from '../../services/ship-way';
import { ShipOwner } from '../molecules/ship-owner';
import { ShipWayLines } from '../molecules/ship-way-lines';
import { CrewRequestCard } from './crew-request-card';
import { ShipLabelsEdit } from './ship-labels-edit';
import { ShipPermissions } from './ship-permissions';
import { ShipSetup } from './ship-setup';

const SETTINGS_ROWS = [
  { label: 'Harness', value: 'claude-code' },
  { label: 'Main repository', value: null, repositories: [{ repository: 'acme-app', ref: 'design/42-dashboard' }] },
  { label: 'Sub-repositories', value: null, repositories: [] },
  { label: 'model', value: 'claude-opus-5-5', isMono: true },
  { label: 'MCP servers', value: null, isMono: true },
  { label: 'First prompt', value: '412 B' },
];

const PERMISSION_CHOICES = [
  { scope: 'messages:send', description: 'Send messages', isLocked: true },
  { scope: 'messages:receive', description: 'Receive messages', isLocked: true },
  { scope: 'fleet:read', description: 'Read ships, timelines and messages.' },
  { scope: 'meetings:open', description: 'Invite ships to a meeting.' },
];

const LABEL_CONTEXT = labelContext(labelledFleet());
const CARRIED = { labels: [carried(PROJECT, 'aeolus'), carried(AREA, 'frontend')] };

const LABEL_CHIPS = [
  { labelId: 'lbl_project', valueId: 'lbv_project_aeolus', key: 'project', value: 'aeolus', mark: 'none', ownerName: 'argo' },
  { labelId: 'lbl_area', valueId: 'lbv_area_backend', key: 'area', value: 'backend', mark: 'none', ownerName: 'argo' },
  { labelId: 'lbl_blueprint', valueId: 'lbv_blueprint_aeolus-feature', key: 'blueprint', value: 'aeolus-feature', mark: 'squadrons', ownerName: 'squadrons' },
] as const;

/** Its crew request card as its page hands it over, with how its deliveries reach it. */
function crewRequestOf(ship: ShipDetail) {
  return (
    <CrewRequestCard
      stage={crewRequestStage(ship)}
      requestedBy={ship.crewRequest?.requestedBy ?? null}
      now={WORKING_NOW}
      canManage
      isAwaitingCrew={false}
      hasTrierarchs
      settingsRows={SETTINGS_ROWS}
      deliveryWay={<ShipWayLines lines={deliveryWayLines(WORKING_WAY, { now: WORKING_NOW })} />}
      onRequest={fn()}
      onEdit={fn()}
      onRemove={fn()}
      onRelease={fn()}
      onRestart={fn()}
      onGetStartingPrompt={fn()}
    />
  );
}

const yourLabels = (
  <ShipLabelsEdit chips={chipsOf(CARRIED, LABEL_CONTEXT)} keys={assignKeysOf(CARRIED, LABEL_CONTEXT)} limit={labelLimitOf(CARRIED, SHIP_LABELS_MAX)} onAssign={fn()} onUnassign={fn()} onChange={fn()} />
);

const meta = {
  title: 'Organisms/ShipSetup',
  component: ShipSetup,
  args: {
    ship: WORKING_SHIP,
    now: WORKING_NOW,
    viewerFleetId: VIEWER_FLEET_ID,
    servedBy: WORKING_WAY.lease?.by,
    crewRequest: crewRequestOf(WORKING_SHIP),
    owner: <ShipOwner owner={{ kind: 'ship', id: LEAD.id, name: LEAD.name, isYou: false }} onChange={fn()} />,
    permissions: <ShipPermissions shipName={WORKING_SHIP.name} scopes={WORKING_SHIP.scopes} choices={PERMISSION_CHOICES} canChange isPending={false} onSave={fn()} />,
    labels: yourLabels,
  },
  parameters: {
    viewport: {
      options: {
        desktop1440: { name: 'Desktop 1440', styles: { width: '1440px', height: '900px' } },
        desktop1920: { name: 'Desktop 1920', styles: { width: '1920px', height: '1080px' } },
      },
    },
  },
} satisfies Meta<typeof ShipSetup>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Where the tab's two halves sit: side by side as two columns, or one under the other as one. */
async function expectColumns(canvasElement: HTMLElement, columns: 1 | 2) {
  const [first, second] = [...within(canvasElement).getByTestId('ship-setup').children].map((column) => column.getBoundingClientRect());
  if (first === undefined || second === undefined) {
    throw new globalThis.Error('Expected the two halves of the Setup tab');
  }
  if (columns === 2) {
    await expect(second.left).toBeGreaterThanOrEqual(first.right);
    await expect(Math.abs(second.top - first.top)).toBeLessThanOrEqual(1);
    // The request and statement half is the wider one: 1.25 to 1.
    await expect(first.width).toBeGreaterThan(second.width);
  } else {
    await expect(second.top).toBeGreaterThanOrEqual(first.bottom);
    await expect(Math.abs(second.left - first.left)).toBeLessThanOrEqual(1);
  }
  await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
}

/** Under the stories test run the window is as wide as the story asks. */
async function expectWindowWidth(width: number) {
  if ('__vitest_browser__' in window) {
    await expect(window.innerWidth).toBe(width);
  }
}

/**
 * View 4: what sets the ship up. Its crew request, its statement in full with
 * its version, its owner, permissions and labels, each with its edit action on
 * its row, and the ship itself: its id to copy, when it was commissioned, since
 * when it is crewed and where it runs.
 */
export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // The crew request: its state, who requested it and how its deliveries reach it.
    await expect(canvas.getByTestId('crew-request-requested-by')).toHaveTextContent(/^lead-1 · /);
    await expect(canvas.getByTestId('crew-request-delivery')).toHaveTextContent('Trierarch on trierarch-1');
    await expect(canvas.getByTestId('crew-request-not-set')).toHaveTextContent('Not set: Sub-repositories · MCP servers');
    // The statement in full, with its version and what it offers.
    const statement = within(canvas.getByRole('region', { name: 'Statement' }));
    await expect(statement.getByText('stated by its crew · version 3')).toBeVisible();
    await expect(canvas.getByTestId('ship-statement')).toHaveTextContent(
      'Designs screens for the acme dashboard: purpose first, then questions, then mockups you can click through. It works from an issue and answers with a pull request of before and after mockups.',
    );
    await expect(statement.getByRole('list', { name: 'Offers' })).toHaveTextContent('design_screenDesign a screenFrom an issue to approved mockups');
    await expect(statement.getByRole('list', { name: 'Offers' })).toHaveTextContent('review_mockupReview a mockup');
    // Owner, permissions and labels: each with its edit action on its row.
    const owner = within(canvas.getByTestId('ship-owner'));
    await expect(owner.getByRole('link', { name: 'lead-1' })).toHaveAttribute('href', `/ships/${LEAD.id}`);
    await expect(owner.getByRole('button', { name: 'Change owner…' })).toBeVisible();
    const permissions = within(canvas.getByRole('group', { name: 'Permissions' }));
    await expect(permissions.getAllByTestId('ship-fleet-scope').map((scope) => scope.textContent)).toEqual(['messages:send', 'messages:receive', 'fleet:read']);
    await expect(permissions.getByRole('button', { name: 'Change permissions' })).toBeVisible();
    const labels = within(canvas.getByTestId('ship-labels'));
    await expect(labels.getByRole('button', { name: 'Add label' })).toBeVisible();
    // The ship itself.
    const ship = within(canvas.getByRole('region', { name: 'Ship' }));
    await expect(canvas.getByTestId('ship-id')).toHaveTextContent(WORKING_SHIP.id);
    await expect(ship.getByRole('button', { name: 'Copy ship id' })).toBeVisible();
    await expect(ship.getByRole('group', { name: 'Commissioned' })).toHaveTextContent(/Commissioned\d+ Dec 2026, \d\d:\d\d/);
    await expect(canvas.getByTestId('ship-crewed-since')).toHaveTextContent(/· 59 min$/);
    await expect(canvas.getByTestId('ship-location')).toHaveTextContent(/Device.*trierarch-1/);
    await expect(canvas.queryByTestId('ship-expectations')).toBeNull();
    await expectColumns(canvasElement, 2);
  },
};
export const DefaultDark: Story = { ...Default, globals: { theme: 'dark' } };

/** On a phone the two halves stack into one column, each row's label above its value, and nothing scrolls sideways. */
export const Phone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expectColumns(canvasElement, 1);
    const row = canvas.getByTestId('ship-id');
    const [label, value] = [...row.children].map((part) => part.getBoundingClientRect());
    await expect(value?.top).toBeGreaterThanOrEqual(label?.bottom ?? Number.POSITIVE_INFINITY);
  },
};
export const PhoneDark: Story = { ...Phone, globals: { viewport: { value: 'mobile1' }, theme: 'dark' } };

/** At 1440 the tab keeps two columns across the window. */
export const Desktop1440: Story = {
  globals: { viewport: { value: 'desktop1440' } },
  play: async ({ canvasElement }) => {
    await expectWindowWidth(1440);
    await expectColumns(canvasElement, 2);
  },
};
/** At 1920 too. */
export const Desktop1920: Story = {
  globals: { viewport: { value: 'desktop1920' } },
  play: async ({ canvasElement }) => {
    await expectWindowWidth(1920);
    await expectColumns(canvasElement, 2);
  },
};

/**
 * Bug 4 of #2151: Change… sits on the Permissions row, level with its label,
 * never floating mid-row; its editor opens under the whole row, as wide as the
 * card's rows.
 */
export const ChangePermissionsOnItsRow: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const row = canvas.getByRole('group', { name: 'Permissions' });
    const change = within(row).getByTestId('ship-permissions-change');
    const label = within(row).getByText('Permissions', { exact: true });
    const rowBox = row.getBoundingClientRect();
    const changeBox = change.getBoundingClientRect();
    await expect(changeBox.top).toBeGreaterThanOrEqual(rowBox.top - 1);
    await expect(changeBox.bottom).toBeLessThanOrEqual(rowBox.bottom + 1);
    // Level with its label: both start at the top of the row.
    await expect(Math.abs(changeBox.top - label.getBoundingClientRect().top)).toBeLessThanOrEqual(4);
    // At the end of the row, as Change owner sits on the row above it.
    const changeOwner = canvas.getByTestId('ship-owner-change').getBoundingClientRect();
    await expect(Math.abs(changeBox.right - changeOwner.right)).toBeLessThanOrEqual(1);

    await userEvent.click(change);
    const editor = canvas.getByRole('heading', { name: 'Change permissions' }).closest('form');
    if (editor === null) {
      throw new globalThis.Error('Expected the permissions editor');
    }
    const editorBox = editor.getBoundingClientRect();
    await expect(editorBox.top).toBeGreaterThanOrEqual(row.getBoundingClientRect().bottom);
    await expect(Math.abs(editorBox.left - rowBox.left)).toBeLessThanOrEqual(1);
    await expect(Math.abs(editorBox.right - rowBox.right)).toBeLessThanOrEqual(1);
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};
export const ChangePermissionsOnItsRowPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const row = canvas.getByRole('group', { name: 'Permissions' });
    await userEvent.click(within(row).getByTestId('ship-permissions-change'));
    const editor = canvas.getByRole('heading', { name: 'Change permissions' }).closest('form');
    await expect(editor?.getBoundingClientRect().top).toBeGreaterThanOrEqual(row.getBoundingClientRect().bottom);
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

/** No crew stated one yet: the note it was commissioned with stands in, and says so beside the title. */
export const CommissionNote: Story = {
  args: { ship: { ...WORKING_SHIP, statement: { by: 'commission', note: 'Designs the acme dashboard with Alex.' } } },
  play: async ({ canvasElement }) => {
    const statement = within(within(canvasElement).getByRole('region', { name: 'Statement' }));
    await expect(statement.getByText('commission note, until a crew states one')).toBeVisible();
    await expect(statement.getByTestId('ship-statement')).toHaveTextContent('Designs the acme dashboard with Alex.');
    await expect(statement.queryByRole('list', { name: 'Offers' })).toBeNull();
  },
};

/** Neither a crew's statement nor a commission note. */
export const NoStatement: Story = {
  args: { ship: { ...WORKING_SHIP, statement: null } },
  play: async ({ canvasElement }) => {
    const statement = within(within(canvasElement).getByRole('region', { name: 'Statement' }));
    await expect(statement.getByTestId('ship-statement')).toHaveTextContent('No statement');
    await expect(statement.queryByText(/version/)).toBeNull();
  },
};

/** argo, the operator's ship: no crew request, no statement and no owner; its fleet's creation stands for its commission. */
export const Operator: Story = {
  args: { ship: ARGO_SHIP, now: NOW, crewRequest: undefined, owner: undefined, servedBy: undefined, permissions: <ShipPermissions shipName="argo" scopes={ARGO_SHIP.scopes} choices={PERMISSION_CHOICES} canChange={false} isPending={false} onSave={fn()} /> },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('region', { name: 'Statement' })).toBeNull();
    await expect(canvas.queryByTestId('ship-owner')).toBeNull();
    await expect(canvas.queryByTestId('ship-permissions-change')).toBeNull();
    await expect(canvas.getByRole('group', { name: 'Commissioned' })).toHaveTextContent(/Fleet created \d+ Sep 2026/);
    await expect(canvas.getByTestId('ship-labels')).toBeVisible();
  },
};

/** A ship no session crews: Not crewed, and no session to place. */
export const NotCrewed: Story = {
  args: { ship: AWAITING_SHIP, now: NOW, crewRequest: undefined, servedBy: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-crewed-since')).toHaveTextContent('Crewed sinceNot crewed');
    await expect(canvas.getByTestId('ship-location')).toHaveTextContent('No session');
  },
};

/** A crew aboard over a day reads its day too, then for how long. */
export const CrewedOverADay: Story = {
  args: { ship: { ...CREWED_SHIP, crewedSince: minutesAgo(26 * 60) }, now: NOW, crewRequest: undefined },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('ship-crewed-since')).toHaveTextContent(/27 Sep, \d\d:\d\d · 1 d 2 h$/);
  },
};

const MERGE_PULL_REQUEST = { kind: 'url', url: 'https://github.com/acme/ops/pull/1391' };
const MERGER_SETTER = { kind: 'ship' as const, shipId: idSchema('ship').parse('shp_01m66p4k2v9qz8f7x3n5c1r1x0') };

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
  args: { ship: WITH_EXPECTATIONS, now: NOW, crewRequest: undefined },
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
    now: NOW,
    crewRequest: undefined,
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
  args: { ship: CREWED_SHIP, now: NOW, crewRequest: undefined },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByTestId('ship-expectations')).toBeNull();
  },
};

const CHARLOTTE = { id: idSchema('ship').parse('shp_01j8xk4tqzr3a9w6m2v5n7c4rm'), name: 'charlotte' };

/** The Owner row (docs/design/ship-owners, state 2): the owner's ship, linked, and Change owner at the end of its row while the session holds fleet:owner. */
export const WithOwner: Story = {
  args: {
    ship: { ...CREWED_SHIP, ownerShipId: CHARLOTTE.id },
    now: NOW,
    crewRequest: undefined,
    owner: <ShipOwner owner={{ kind: 'ship', id: CHARLOTTE.id, name: CHARLOTTE.name, isYou: false }} onChange={fn()} />,
    labels: <ShipLabels chips={LABEL_CHIPS} />,
  },
  play: async ({ canvasElement }) => {
    const row = within(canvasElement).getByTestId('ship-owner');
    await expect(within(row).getByRole('link', { name: 'charlotte' })).toHaveAttribute('href', `/ships/${CHARLOTTE.id}`);
    const change = within(row).getByRole('button', { name: 'Change owner…' });
    await expect(change).toBeVisible();
    // On its row, at its end.
    await expect(change.getBoundingClientRect().left).toBeGreaterThan(within(row).getByRole('link', { name: 'charlotte' }).getBoundingClientRect().right);
  },
};
/** On phone a ship argo owns reads "argo (you)", the row stacked under its label. */
export const WithOwnerArgoPhone: Story = {
  args: {
    ship: CREWED_SHIP,
    now: NOW,
    crewRequest: undefined,
    owner: <ShipOwner owner={{ kind: 'ship', id: CREWED_SHIP.ownerShipId ?? CREWED_SHIP.id, name: 'argo', isYou: true }} onChange={fn()} />,
    labels: <ShipLabels chips={LABEL_CHIPS} />,
  },
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    await expect(within(within(canvasElement).getByTestId('ship-owner')).getByRole('link', { name: 'argo (you)' })).toBeVisible();
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};
/** A person ship owns itself: "Owns itself", no Change owner (state 7, Q2). */
export const PersonOwnsItself: Story = {
  args: {
    ship: { ...CREWED_SHIP, id: CHARLOTTE.id, name: CHARLOTTE.name, type: 'person', kind: 'person', ownerShipId: CHARLOTTE.id },
    now: NOW,
    crewRequest: undefined,
    owner: <ShipOwner owner={{ kind: 'itself' }} />,
  },
  play: async ({ canvasElement }) => {
    const row = within(canvasElement).getByTestId('ship-owner');
    await expect(row).toHaveTextContent('OwnerOwns itself');
    await expect(within(row).queryByRole('button')).toBeNull();
  },
};

/** A session that may change nothing: the owner, the permissions and the labels read, with no edit action. */
export const ReadOnly: Story = {
  args: {
    ship: CREWED_SHIP,
    now: NOW,
    crewRequest: undefined,
    owner: <ShipOwner owner={{ kind: 'ship', id: CHARLOTTE.id, name: CHARLOTTE.name, isYou: false }} />,
    permissions: <ShipPermissions shipName={CREWED_SHIP.name} scopes={CREWED_SHIP.scopes} choices={PERMISSION_CHOICES} canChange={false} isPending={false} onSave={fn()} />,
    labels: <ShipLabels chips={LABEL_CHIPS} />,
  },
  play: async ({ canvasElement }) => {
    const card = within(within(canvasElement).getByRole('region', { name: 'Owner and permissions' }));
    await expect(card.queryByRole('button', { name: /Change/ })).toBeNull();
    await expect(card.queryByRole('button', { name: 'Add label' })).toBeNull();
    await expect(card.getAllByTestId('ship-label')).toHaveLength(2);
  },
};

/** A scope outside the fleet scopes, such as scopes:declare, shows beside the others (#1297). */
export const WithEveryScope: Story = {
  args: {
    ship: CREWED_SHIP,
    now: NOW,
    crewRequest: undefined,
    permissions: <ShipPermissions shipName={CREWED_SHIP.name} scopes={['messages:send', 'messages:receive', 'scopes:declare', 'fleet:read']} choices={PERMISSION_CHOICES} canChange isPending={false} onSave={fn()} />,
  },
  play: async ({ canvasElement }) => {
    const shown = within(canvasElement).getAllByTestId('ship-fleet-scope').map((badge) => badge.textContent);
    await expect(shown).toEqual(['messages:send', 'messages:receive', 'scopes:declare', 'fleet:read']);
  },
};

/** A ship that holds no permission says None. */
export const NoPermissions: Story = {
  args: { ship: CREWED_SHIP, now: NOW, crewRequest: undefined, permissions: <ShipPermissions shipName={CREWED_SHIP.name} scopes={[]} choices={PERMISSION_CHOICES} canChange isPending={false} onSave={fn()} /> },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('group', { name: 'Permissions' })).toHaveTextContent('PermissionsNone');
  },
};

/** Yours to change (decision 0031): each of your labels a menu, and Add label at the end of the Labels row. */
export const LabelsOfYours: Story = {
  args: { ship: CREWED_SHIP, now: NOW, crewRequest: undefined },
  play: async ({ canvasElement }) => {
    const row = within(canvasElement).getByTestId('ship-labels');
    const add = within(row).getByRole('button', { name: 'Add label' });
    const chips = within(row).getByTestId('ship-labels-edit').querySelectorAll('button');
    const [firstChip] = chips;
    await expect(firstChip).toBeDefined();
    await expect(add.getBoundingClientRect().left).toBeGreaterThan(firstChip?.getBoundingClientRect().right ?? Number.POSITIVE_INFINITY);
    await expect(Math.abs(add.getBoundingClientRect().right - row.getBoundingClientRect().right)).toBeLessThanOrEqual(1);
  },
};

/** A ship without labels says so. */
export const WithoutLabels: Story = {
  args: { ship: CREWED_SHIP, now: NOW, crewRequest: undefined, labels: <ShipLabels chips={[]} /> },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('ship-labels')).toHaveTextContent('LabelsNo labels');
  },
};

const COMPUTER = { ...PLANNER, name: 'computer-one' };
const SERVED_BY: ComputerSide = { kind: 'trierarch', trierarch: COMPUTER };

/** A ship its trierarch serves: Location names that computer, not the label its session reported. */
export const AssignedComputer: Story = {
  args: { ship: { ...CREWED_SHIP, location: { kind: 'OTHER', description: 'label-one' } }, now: NOW, crewRequest: undefined, servedBy: SERVED_BY },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-location')).toHaveTextContent('computer-one');
    await expect(canvas.queryByText('label-one')).not.toBeInTheDocument();
  },
};

/** A hand crew names where it runs itself. */
export const HandCrewLocation: Story = {
  args: { ship: { ...CREWED_SHIP, location: { kind: 'OTHER', description: 'label-two' } }, now: NOW, crewRequest: undefined, servedBy: undefined },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('ship-location')).toHaveTextContent('label-two');
  },
};

/** The ship still being read: the shape of the two halves, never a blank. */
export const Loading: Story = {
  args: { ship: undefined, crewRequest: undefined, owner: undefined, permissions: undefined, labels: undefined },
  play: async ({ canvasElement }) => {
    const setup = within(canvasElement).getByTestId('ship-setup');
    await expect(setup).toHaveAttribute('aria-busy', 'true');
    await expect(setup).toHaveTextContent('Loading the setup');
  },
};

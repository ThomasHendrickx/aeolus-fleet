import type { MessageId, ShipDetail, ShipOpenQuestion, ShipWay, TimelineEntry } from '@aeolus-fleet/common';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';

import { Button, Tabs, TabsContent, TabsCount, TabsList, TabsTrigger } from '@aeolus-fleet/ui';
import { ConsoleFrame } from '../../../../components/organisms/console-frame';
import { DetailPage } from '../../../../components/organisms/detail-page';
import { statusChangedAt } from '../../../../lib/crew-request';
import { AVATAR_MENU, SWITCHER } from '../../../../lib/fixtures/header.fixtures';
import { VIEWER_FLEET_ID } from '../../../../lib/fixtures/report.fixtures';
import {
  CRASHED_SHIP,
  PROBLEM_CARDS,
  PROBLEM_NOW,
  PROBLEM_OPEN_QUESTIONS,
  PROBLEM_TIMELINE,
  PROBLEM_WAY,
  QUESTION_10,
  QUESTION_5,
  THREAD_CARDS,
  THREAD_NOW,
  THREAD_TIMELINE,
  TRIERARCH_1,
  WORKING_CARDS,
  WORKING_NOW,
  WORKING_SHIP,
  WORKING_TIMELINE,
  WORKING_WAY,
} from '../../../../lib/fixtures/ship-timeline.fixtures';
import type { ShipMessageCard } from '../../../../lib/ship-message-card';
import { crewRequestStage } from '../../../../lib/crew-request';
import { questionSummaryOf } from '../../../../lib/fixtures/ship-page.fixtures';
import { shipNeedsOf } from '../../services/ship-needs';
import { shipProblemsOf } from '../../services/ship-problem';
import { SHIP_TABS, shipTabOf, type ShipTab } from '../../services/ship-tab';
import { deliveryWayLines } from '../../services/ship-way';
import { NO_FILTER, timelineStream, type StreamFilter } from '../../services/timeline-stream';
import { timelineSummaryFixture } from '../../services/timeline-stream.fixtures';
import { ShipOwner } from '../molecules/ship-owner';
import { ShipWayLines } from '../molecules/ship-way-lines';
import { ShipLabels } from '../../../../components/molecules/ship-labels';
import { CrewRequestCard } from './crew-request-card';
import { ShipHeader } from './ship-header';
import { ShipPermissions } from './ship-permissions';
import { ShipSchedules } from './ship-schedules';
import { ShipSetup } from './ship-setup';
import { ShipTimeline } from './ship-timeline';

interface ShipPageExampleProps {
  ship: ShipDetail;
  way: ShipWay;
  entries: readonly TimelineEntry[];
  cards: ReadonlyMap<MessageId, ShipMessageCard>;
  now: Date;
  tab?: ShipTab;
  /** The questions and folds open as the page shows. */
  open?: readonly string[];
  filter?: StreamFilter;
  /** The questions the ship asked that wait, as the fleet's read of its own answers them. */
  asked?: readonly ShipOpenQuestion[];
}

const SETTINGS_ROWS = [
  { label: 'Harness', value: 'claude-code' },
  { label: 'Main repository', value: null, repositories: [{ repository: 'acme-app', ref: 'design/42-dashboard' }] },
  { label: 'Sub-repositories', value: null, repositories: [] },
  { label: 'model', value: 'claude-opus-5-5', isMono: true },
  { label: 'effort', value: 'high', isMono: true },
  { label: 'MCP servers', value: null, isMono: true },
  { label: 'Squadron', value: null },
  { label: 'Rule set', value: null },
  { label: 'First prompt', value: '412 B' },
];

const LABELS = [
  { labelId: 'lbl_project', valueId: 'lbv_project_acme', key: 'project', value: 'acme-app', mark: 'none', ownerName: 'argo' },
  { labelId: 'lbl_area', valueId: 'lbv_area_design', key: 'area', value: 'design', mark: 'none', ownerName: 'argo' },
] as const;

/**
 * The ship page as its route composes it (app/(console)/ships/[shipId]): the
 * header, the tabs and each tab's part, in the console's frame, with the
 * approved mockup's example data (docs/design/ship-page, views 1 to 4). The
 * actions stand in for the ship-actions feature's buttons, which have their
 * own stories.
 */
function ShipPageExample({ ship, way, entries, cards, now, tab: firstTab = SHIP_TABS.timeline, open = [], filter: firstFilter = NO_FILTER, asked = [] }: ShipPageExampleProps) {
  const [tab, setTab] = useState<ShipTab>(firstTab);
  const [filter, setFilter] = useState(firstFilter);
  const [openKeys, setOpenKeys] = useState<ReadonlySet<string>>(new Set(open));
  const [highlightedId, setHighlightedId] = useState<MessageId>();
  const stream = timelineStream(entries, { shipId: ship.id, cards, isWorking: way.lease?.turn?.turn === 'busy', filter, ...timelineSummaryFixture(entries, { shipId: ship.id, cards, withShipId: filter.withShipId }) });
  const problems = shipProblemsOf(ship, { way, crewStatusChangedAt: statusChangedAt(entries), now });
  const needs = shipNeedsOf({ way, summary: questionSummaryOf(asked.map((question) => { const content = cards.get(question.messageId)?.content; return { messageId: question.messageId, to: question.asked, askedAt: question.askedAt, isApproval: content?.kind === 'question' && content.question.isApproval }; })), openApprovals: ship.crewRequest?.approvals?.open ?? 0, now });
  const jumpToMessage = (messageId: MessageId) => {
    const cardId = stream.cardOf.get(messageId) ?? messageId;
    setTab(SHIP_TABS.timeline);
    setFilter(NO_FILTER);
    setOpenKeys((keys) => new Set([...keys, cardId]));
    setHighlightedId(cardId);
  };
  return (
    <ConsoleFrame nav={{ active: 'overview', inboxCount: 104, stuckCount: 0 }}>
      <DetailPage
        switcher={SWITCHER}
        account={AVATAR_MENU}
        title={ship.name}
        parents={[{ href: '/', label: 'Fleet overview' }]}
        live="live"
        onCompose={fn()}
        onSearch={fn()}
        header={
          <ShipHeader
            ship={ship}
            state="ready"
            now={now}
            viewerFleetId={VIEWER_FLEET_ID}
            servedBy={way.lease?.by}
            hasTrierarchs
            usageHref={`/usage?ship=${ship.id}`}
            problems={problems}
            needs={needs}
            onJump={(target) => {
              if (target.kind === 'setup') {
                setTab(SHIP_TABS.setup);
              } else {
                jumpToMessage(target.messageId);
              }
            }}
            actions={
              <div className="flex flex-wrap items-center justify-end gap-2 max-sm:justify-start">
                <Button size="sm">Ping</Button>
                <Button size="sm" variant={problems.length > 0 ? 'primary' : 'secondary'}>
                  Re-crew…
                </Button>
                <Button size="sm">Rename…</Button>
                <span aria-hidden className="w-4 max-sm:hidden" />
                <Button size="sm" className="text-destructive-text">
                  Release…
                </Button>
                <Button size="sm" className="text-destructive-text">
                  Retire…
                </Button>
              </div>
            }
          />
        }
      >
        <Tabs
          value={tab}
          onValueChange={(value) => {
            setTab(shipTabOf(typeof value === 'string' ? value : undefined));
          }}
        >
          <TabsList variant="line" aria-label={`${ship.name} page`}>
            <TabsTrigger variant="line" value={SHIP_TABS.timeline}>
              Timeline
            </TabsTrigger>
            <TabsTrigger variant="line" value={SHIP_TABS.schedules}>
              Schedules
              <TabsCount aria-label="0 schedules" className="group-data-active/tab:text-muted-foreground">
                0
              </TabsCount>
            </TabsTrigger>
            <TabsTrigger variant="line" value={SHIP_TABS.setup}>
              Setup
            </TabsTrigger>
          </TabsList>
          <TabsContent value={SHIP_TABS.timeline}>
            <ShipTimeline
              shipId={ship.id}
              stream={stream}
              state="ready"
              now={now}
              onOpenMessage={fn()}
              onJump={jumpToMessage}
              filter={filter}
              onFilterChange={setFilter}
              cardStateOf={(messageId) => (cards.has(messageId) ? 'ready' : 'loading')}
              onRetryCard={fn()}
              openKeys={openKeys}
              onToggle={(key) => {
                setOpenKeys((keys) => new Set(keys.has(key) ? [...keys].filter((each) => each !== key) : [...keys, key]));
              }}
              highlightedId={highlightedId}
              onHighlightEnd={() => {
                setHighlightedId(undefined);
              }}
            />
          </TabsContent>
          <TabsContent value={SHIP_TABS.schedules}>
            <ShipSchedules schedules={[]} state="ready" now={now} onPause={fn()} onCancel={fn()} onOpenMessage={fn()} />
          </TabsContent>
          <TabsContent value={SHIP_TABS.setup}>
            <ShipSetup
              ship={ship}
              now={now}
              viewerFleetId={VIEWER_FLEET_ID}
              servedBy={way.lease?.by}
              crewRequest={
                <CrewRequestCard
                  stage={crewRequestStage(ship)}
                  requestedBy={ship.crewRequest?.requestedBy ?? null}
                  statusChangedAt={statusChangedAt(entries)}
                  now={now}
                  canManage
                  isAwaitingCrew={false}
                  hasTrierarchs
                  settingsRows={SETTINGS_ROWS}
                  deliveryWay={<ShipWayLines lines={deliveryWayLines(way, { now })} />}
                  onRequest={fn()}
                  onEdit={fn()}
                  onRemove={fn()}
                  onRelease={fn()}
                  onRestart={fn()}
                  onGetStartingPrompt={fn()}
                />
              }
              owner={ship.owner === null ? undefined : <ShipOwner owner={{ kind: 'ship', id: ship.owner.id, name: ship.owner.name, isYou: false }} onChange={fn()} />}
              permissions={<ShipPermissions shipName={ship.name} scopes={ship.scopes} choices={ship.scopes.map((scope) => ({ scope, description: '' }))} canChange isPending={false} onSave={fn()} />}
              labels={<ShipLabels chips={LABELS} />}
            />
          </TabsContent>
        </Tabs>
      </DetailPage>
    </ConsoleFrame>
  );
}

const meta = {
  title: 'Pages/Ship',
  component: ShipPageExample,
  args: { ship: WORKING_SHIP, way: WORKING_WAY, entries: WORKING_TIMELINE, cards: WORKING_CARDS, now: WORKING_NOW, open: [QUESTION_5] },
  parameters: {
    viewport: {
      options: {
        desktop1440: { name: 'Desktop 1440', styles: { width: '1440px', height: '900px' } },
        desktop1920: { name: 'Desktop 1920', styles: { width: '1920px', height: '1080px' } },
      },
    },
  },
  decorators: [
    (Story) => (
      <div className="-m-6">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ShipPageExample>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Nothing of the page is wider than the window: no sideways scroll at any width. */
async function expectNoSidewaysScroll() {
  await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
}

/** The window is as wide as the story says, where the test run sizes it. */
async function expectWindowWidth(width: number) {
  if ('__vitest_browser__' in window) {
    await expect(window.innerWidth).toBe(width);
  }
}

/** View 1: a working ship. Its report in full, the facts line, and the Timeline as one stream with the live line first. */
export const Working: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-report-note')).toHaveTextContent('#42 dashboard: all questions answered; writing the before and after mockups for the dashboard and its overview, in acme-app docs/mockups');
    await expect(canvas.getByTestId('ship-facts')).toHaveTextContent(`on ${TRIERARCH_1.name}`);
    await expect(canvas.queryByTestId('ship-problem')).toBeNull();
    await expect(canvas.queryByTestId('ship-needs')).toBeNull();
    await expect(canvas.getByTestId('ship-timeline-live')).toHaveTextContent('Working now');
    await expect(canvas.getByRole('tab', { name: /Timeline/ })).toHaveAttribute('aria-selected', 'true');
    await expectNoSidewaysScroll();
  },
};
export const WorkingDark: Story = { ...Working, globals: { theme: 'dark' } };
export const WorkingPhone: Story = { ...Working, globals: { viewport: { value: 'mobile1' } } };
export const WorkingPhoneDark: Story = { ...Working, globals: { viewport: { value: 'mobile1' }, theme: 'dark' } };
export const WorkingDesktop1440: Story = {
  ...Working,
  globals: { viewport: { value: 'desktop1440' } },
  play: async (context) => {
    await expectWindowWidth(1440);
    await Working.play?.(context);
  },
};
export const WorkingDesktop1920: Story = {
  ...Working,
  globals: { viewport: { value: 'desktop1920' } },
  play: async (context) => {
    await expectWindowWidth(1920);
    await Working.play?.(context);
  },
};

/** View 2: the Show filter on Tool calls. Every row shows unfolded, with Clear filter. */
export const Filtered: Story = {
  args: { filter: { categories: new Set(['tools']), withShipId: null } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByTestId('ship-timeline-fold')).toBeNull();
    await expect(canvas.getAllByTestId('ship-timeline-entry')).toHaveLength(29);
    await userEvent.click(canvas.getByTestId('ship-timeline-clear'));
    await waitFor(() => expect(canvas.getAllByTestId('ship-timeline-fold').length).toBeGreaterThan(0));
    await expectNoSidewaysScroll();
  },
};
export const FilteredPhone: Story = { ...Filtered, globals: { viewport: { value: 'mobile1' } } };

/** View 3: its crew request crashed. The problem leads, the report moves under Last report, Re-crew is the primary button, and each chip jumps to its item. */
export const Problem: Story = {
  args: { ship: CRASHED_SHIP, way: PROBLEM_WAY, entries: PROBLEM_TIMELINE, cards: PROBLEM_CARDS, now: PROBLEM_NOW, open: [], asked: PROBLEM_OPEN_QUESTIONS },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByTestId('ship-problem')[0]).toHaveTextContent('Crew request crashed on trierarch-1');
    await expect(canvas.getByTestId('ship-report-card')).toHaveTextContent('Last report');
    await expect(canvas.getByTestId('ship-need-pendingDeliveries')).toHaveTextContent('1 delivery pending · 14 min');
    await expect(canvas.getByTestId('ship-need-openQuestions')).toHaveTextContent('1 question waiting for alex-person · 31 min');
    await userEvent.click(canvas.getByTestId('ship-need-openQuestions'));
    const question = canvasElement.querySelector(`#message-${QUESTION_10}`);
    await expect(question).not.toBeNull();
    await waitFor(() => expect(within(question instanceof HTMLElement ? question : canvasElement).getByTestId('ship-message-question-detail')).toBeVisible());
    await expectNoSidewaysScroll();
  },
};
/** A question asked before the events the Timeline has loaded still counts in the header: the chip comes from the fleet's read of the ship's open questions, not from the loaded events. */
export const OldQuestionStillWaits: Story = {
  args: { ship: CRASHED_SHIP, way: WORKING_WAY, entries: THREAD_TIMELINE, cards: new Map([...THREAD_CARDS, ...PROBLEM_CARDS]), now: THREAD_NOW, asked: PROBLEM_OPEN_QUESTIONS },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // The Timeline's loaded events hold no card of the question.
    await expect(canvasElement.querySelector(`#message-${QUESTION_10}`)).toBeNull();
    await expect(canvas.getByTestId('ship-need-openQuestions')).toHaveTextContent(/^1 question waiting for alex-person · /);
    await expectNoSidewaysScroll();
  },
};
export const ProblemDark: Story = { ...Problem, globals: { theme: 'dark' } };
export const ProblemPhone: Story = { ...Problem, globals: { viewport: { value: 'mobile1' } } };
export const ProblemPhoneDark: Story = { ...Problem, globals: { viewport: { value: 'mobile1' }, theme: 'dark' } };

/** View 4: the Setup tab. Its crew request, its statement in full, its owner, permissions and labels with their actions, and the ship itself. */
export const Setup: Story = {
  args: { tab: SHIP_TABS.setup },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-statement')).toHaveTextContent('It works from an issue and answers with a pull request of before and after mockups.');
    await expect(canvas.getByTestId('crew-request-not-set')).toHaveTextContent('Not set: Sub-repositories · MCP servers · Squadron · Rule set');
    await expect(canvas.getByRole('button', { name: 'Copy ship id' })).toBeVisible();
    await expectNoSidewaysScroll();
  },
};
export const SetupDark: Story = { ...Setup, globals: { theme: 'dark' } };
export const SetupPhone: Story = { ...Setup, globals: { viewport: { value: 'mobile1' } } };
export const SetupPhoneDark: Story = { ...Setup, globals: { viewport: { value: 'mobile1' }, theme: 'dark' } };
export const SetupDesktop1440: Story = {
  ...Setup,
  globals: { viewport: { value: 'desktop1440' } },
  play: async (context) => {
    await expectWindowWidth(1440);
    await Setup.play?.(context);
  },
};
export const SetupDesktop1920: Story = {
  ...Setup,
  globals: { viewport: { value: 'desktop1920' } },
  play: async (context) => {
    await expectWindowWidth(1920);
    await Setup.play?.(context);
  },
};

/** The Schedules tab of a ship that scheduled nothing: its count reads 0, muted. */
export const NoSchedules: Story = {
  args: { tab: SHIP_TABS.schedules },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('tab', { name: /Schedules/ })).toHaveTextContent('Schedules0');
  },
};

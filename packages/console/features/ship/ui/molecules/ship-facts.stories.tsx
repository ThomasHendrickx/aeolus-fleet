import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';

import { LEAD, TRIERARCH_1, WORKING_NOW, WORKING_SHIP } from '../../../../lib/fixtures/ship-timeline.fixtures';
import { ShipFacts } from './ship-facts';

const meta = {
  title: 'Molecules/ShipFacts',
  component: ShipFacts,
  args: {
    harness: 'claude-code',
    location: { kind: 'DEVICE', description: null },
    model: { id: 'claude-opus-5-5', statedAt: '2026-12-03T00:28:00Z' },
    computer: { name: TRIERARCH_1.name, href: `/trierarchs/${TRIERARCH_1.id}` },
    owner: { name: LEAD.name, href: `/ships/${LEAD.id}` },
    usageHref: `/usage?ship=${WORKING_SHIP.id}`,
    now: WORKING_NOW,
  },
} satisfies Meta<typeof ShipFacts>;

export default meta;
type Story = StoryObj<typeof meta>;

/** View 1: one line of key facts, each apart by a middle dot: harness and where it runs, model, computer, owner, usage. */
export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('list', { name: 'Key facts' })).toHaveTextContent('Claude Code · Device·claude-opus-5-5·on trierarch-1·owned by lead-1·Usage');
    await expect(canvas.getAllByRole('listitem')).toHaveLength(5);
    await expect(canvas.getByTestId('ship-runs-on')).toHaveTextContent('Claude Code · Device');
    const model = canvas.getByTestId('ship-model');
    await expect(model).toHaveAttribute('title', 'Model, stated 29 min ago');
    await expect(model.querySelector('svg')).not.toBeNull();
    await expect(canvas.getByRole('link', { name: 'trierarch-1' })).toHaveAttribute('href', `/trierarchs/${TRIERARCH_1.id}`);
    await expect(canvas.getByRole('link', { name: 'lead-1' })).toHaveAttribute('href', `/ships/${LEAD.id}`);
    await expect(canvas.getByRole('link', { name: 'Usage' })).toHaveAttribute('href', `/usage?ship=${WORKING_SHIP.id}`);
    // At the desktop width the facts sit on one line.
    const tops = canvas.getAllByRole('listitem').map((fact) => Math.round(fact.getBoundingClientRect().top));
    await expect(new Set(tops).size).toBe(1);
  },
};
export const DefaultDark: Story = { ...Default, globals: { theme: 'dark' } };

/** On a phone the line wraps: every fact shows whole and nothing scrolls sideways. */
export const Phone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const list = canvas.getByTestId('ship-facts');
    const facts = canvas.getAllByRole('listitem');
    for (const fact of facts) {
      await expect(fact).toBeVisible();
      await expect(fact.getBoundingClientRect().right).toBeLessThanOrEqual(list.getBoundingClientRect().right + 1);
    }
    await expect(new Set(facts.map((fact) => Math.round(fact.getBoundingClientRect().top))).size).toBeGreaterThan(1);
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

/** A fact the ship does not have leaves the line, with its dot: no owner, no usage, no model. */
export const OnlyWhereItRuns: Story = {
  args: { model: null, computer: null, owner: null, usageHref: undefined, location: { kind: 'SERVER', description: 'hetzner-1' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-facts')).toHaveTextContent(/^Claude Code · Server$/);
    await expect(canvas.queryByTestId('ship-model')).toBeNull();
    await expect(canvas.queryByTestId('ship-computer')).toBeNull();
    await expect(canvas.queryByTestId('ship-owned-by')).toBeNull();
    await expect(canvas.queryByTestId('ship-usage')).toBeNull();
  },
};

/** A place of its own kind reads as its session described it. */
export const OtherLocation: Story = {
  args: { harness: null, location: { kind: 'OTHER', description: 'web console' }, model: null, computer: null, owner: null, usageHref: undefined },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('ship-runs-on')).toHaveTextContent(/^web console$/);
  },
};

/** An agent ship whose session stated no harness says so in words (#1408). */
export const HarnessUnknown: Story = {
  args: { harness: null, isHarnessUnknown: true, location: null, model: { id: 'gpt-5.6-terra', statedAt: '2026-12-03T00:56:35Z' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(within(canvas.getByTestId('ship-runs-on')).getByTestId('harness-unknown')).toHaveTextContent('Harness unknown');
    await expect(canvas.getByTestId('ship-model')).toHaveAttribute('title', 'Model, stated 25 s ago');
  },
};

/** A plugin ship states the software it runs: its title says Software. */
export const SoftwareModel: Story = {
  args: { harness: null, location: null, model: { id: '@aeolus-fleet/squadrons@0.12.0', statedAt: '2026-12-02T21:57:00Z' }, owner: null, usageHref: undefined },
  play: async ({ canvasElement }) => {
    const model = within(canvasElement).getByTestId('ship-model');
    await expect(model).toHaveTextContent('@aeolus-fleet/squadrons@0.12.0');
    await expect(model).toHaveAttribute('title', 'Software, stated 3 h ago');
  },
};

/** A computer that is not a ship of this fleet is named without a link: the place its session named. */
export const ComputerNamedByItsSession: Story = {
  args: { computer: { name: 'computer-one' } },
  play: async ({ canvasElement }) => {
    const computer = within(canvasElement).getByTestId('ship-computer');
    await expect(computer).toHaveTextContent('on computer-one');
    await expect(within(computer).queryByRole('link')).toBeNull();
  },
};

/** A long model id breaks inside the line and never widens the page. */
export const LongModelPhone: Story = {
  args: { model: { id: 'us.anthropic.claude-opus-5-5-20261101-v1:0-provisioned-throughput', statedAt: '2026-12-03T00:28:00Z' } },
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('ship-model')).toBeVisible();
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

/** A ship with no fact to show draws no line. */
export const NoFacts: Story = {
  args: { harness: null, location: null, model: null, computer: null, owner: null, usageHref: undefined },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByTestId('ship-facts')).toBeNull();
  },
};

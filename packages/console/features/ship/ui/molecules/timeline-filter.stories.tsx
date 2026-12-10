import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';

import { ALEX, DESIGN_DASHBOARD, LEAD, WORKING_CARDS, WORKING_TIMELINE } from '../../../../lib/fixtures/ship-timeline.fixtures';
import { timelineSummaryFixture } from '../../services/timeline-stream.fixtures';
import { TimelineFilter } from './timeline-filter';

/** The approved mockup's example: what design-dashboard's loaded events hold of each kind, and the ships they name. */
const WORKING = timelineSummaryFixture(WORKING_TIMELINE, { shipId: DESIGN_DASHBOARD.id, cards: WORKING_CARDS });

const meta = {
  title: 'Molecules/TimelineFilter',
  component: TimelineFilter,
  args: {
    categories: [],
    counts: WORKING.counts,
    withShipId: null,
    ships: WORKING.ships,
    onCategoriesChange: fn(),
    onWithShipChange: fn(),
    onClear: fn(),
  },
} satisfies Meta<typeof TimelineFilter>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Nothing picked: Show reads Everything, With reads Any ship, and no line says a filter is on. */
export const NothingPicked: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('combobox', { name: 'Show' })).toHaveTextContent('ShowEverything');
    await expect(canvas.getByRole('combobox', { name: 'With' })).toHaveTextContent('WithAny ship');
    await expect(canvas.queryByTestId('ship-timeline-filter-on')).toBeNull();
    await expect(canvas.queryByTestId('ship-timeline-clear')).toBeNull();
  },
};
export const NothingPickedDark: Story = { ...NothingPicked, globals: { theme: 'dark' } };

/** Show lists every kind in the menu's order, each with how many rows the loaded events hold, and Everything with them all. */
export const CountsPerKind: Story = {
  play: async ({ canvasElement }) => {
    const page = within(document.body);
    await userEvent.click(within(canvasElement).getByTestId('ship-timeline-show'));
    const options = await page.findAllByRole('option');
    await expect(options.map((option) => option.textContent)).toEqual(['Everything55', 'Messages12', 'Turns4', 'Tool calls29', 'Deliveries10', 'Crew0', 'Setup changes0', 'Alerts0']);
    await expect(page.getByRole('option', { name: /Everything/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('option', { name: /Tool calls/ })).toHaveAttribute('aria-selected', 'false');
    await userEvent.keyboard('{Escape}');
  },
};

/** Picking a kind hands its page that kind; the menu stays open for the next one. */
export const PickingAKind: Story = {
  play: async ({ canvasElement, args }) => {
    const page = within(document.body);
    await userEvent.click(within(canvasElement).getByTestId('ship-timeline-show'));
    await userEvent.click(await page.findByRole('option', { name: /Tool calls/ }));
    await expect(args.onCategoriesChange).toHaveBeenLastCalledWith(['tools']);
    // The menu fades in: the check waits for it instead of reading one instant.
    await waitFor(() => expect(page.getByRole('option', { name: /Turns/ })).toBeVisible());
    await userEvent.keyboard('{Escape}');
  },
};

/** One kind picked: the trigger names it, and the line under the filter says every row shows on its own. */
export const OneKindPicked: Story = {
  args: { categories: ['tools'] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-timeline-show')).toHaveTextContent('ShowTool calls');
    await expect(canvas.getByRole('status')).toHaveTextContent('Filter on: every row shows on its own.');
  },
};

/** Several kinds picked: the trigger counts them. Clear filter asks its page to drop the filter. */
export const KindsPicked: Story = {
  args: { categories: ['tools', 'turns'] },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-timeline-show')).toHaveTextContent('Show2 picked');
    await expect(canvas.getByTestId('ship-timeline-with')).toHaveTextContent('WithAny ship');
    const line = canvas.getByTestId('ship-timeline-filter-on');
    await expect(line).toHaveTextContent('Filter on: every row shows on its own.');
    await expect(line.querySelector('svg')).not.toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Clear filter' }));
    await expect(args.onClear).toHaveBeenCalledOnce();
    await expect(args.onCategoriesChange).not.toHaveBeenCalled();
  },
};
export const KindsPickedDark: Story = { ...KindsPicked, globals: { theme: 'dark' } };
/** On a phone the two controls and the line stay within the page. */
export const KindsPickedPhone: Story = {
  args: { categories: ['tools', 'turns'], withShipId: LEAD.id },
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-timeline-show')).toBeVisible();
    await expect(canvas.getByTestId('ship-timeline-with')).toBeVisible();
    await expect(canvas.getByTestId('ship-timeline-clear')).toBeVisible();
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

/** With kinds picked, the menu checks them, and one more pick hands its page them all in the order picked. */
export const PickingAnotherKind: Story = {
  args: { categories: ['tools'] },
  play: async ({ canvasElement, args }) => {
    const page = within(document.body);
    await userEvent.click(within(canvasElement).getByTestId('ship-timeline-show'));
    await expect(await page.findByRole('option', { name: /Tool calls/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('option', { name: /Everything/ })).toHaveAttribute('aria-selected', 'false');
    await userEvent.click(page.getByRole('option', { name: /Turns/ }));
    await expect(args.onCategoriesChange).toHaveBeenLastCalledWith(['tools', 'turns']);
    await userEvent.keyboard('{Escape}');
  },
};

/** Everything picks no kind. */
export const PickingEverything: Story = {
  args: { categories: ['tools', 'turns'] },
  play: async ({ canvasElement, args }) => {
    const page = within(document.body);
    await userEvent.click(within(canvasElement).getByTestId('ship-timeline-show'));
    await userEvent.click(await page.findByRole('option', { name: /Everything/ }));
    await expect(args.onCategoriesChange).toHaveBeenLastCalledWith([]);
    await userEvent.keyboard('{Escape}');
  },
};

/** With lists Any ship and the other ships the loaded rows name; picking one hands its page that ship. */
export const PickingAShip: Story = {
  play: async ({ canvasElement, args }) => {
    const page = within(document.body);
    await userEvent.click(within(canvasElement).getByTestId('ship-timeline-with'));
    await expect((await page.findAllByRole('option')).map((option) => option.textContent)).toEqual(['Any ship', ALEX.name, LEAD.name]);
    await userEvent.click(page.getByRole('option', { name: LEAD.name }));
    await expect(args.onWithShipChange).toHaveBeenLastCalledWith(LEAD.id);
    await waitFor(() => expect(page.queryByRole('option')).toBeNull());
  },
};

/** A ship picked: With names it, and the filter is on. */
export const ShipPicked: Story = {
  args: { withShipId: LEAD.id },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-timeline-with')).toHaveTextContent('Withlead-1');
    await expect(canvas.getByTestId('ship-timeline-show')).toHaveTextContent('ShowEverything');
    await expect(canvas.getByTestId('ship-timeline-filter-on')).toHaveTextContent('Filter on: every row shows on its own.');
    await userEvent.click(canvas.getByTestId('ship-timeline-clear'));
    await expect(args.onClear).toHaveBeenCalledOnce();
  },
};
export const ShipPickedDark: Story = { ...ShipPicked, globals: { theme: 'dark' } };

/** Any ship picks no ship. */
export const PickingAnyShip: Story = {
  args: { withShipId: LEAD.id },
  play: async ({ canvasElement, args }) => {
    const page = within(document.body);
    await userEvent.click(within(canvasElement).getByTestId('ship-timeline-with'));
    await userEvent.click(await page.findByRole('option', { name: 'Any ship' }));
    await expect(args.onWithShipChange).toHaveBeenLastCalledWith(null);
  },
};

/** A ship picked that the loaded rows no longer name still shows as picked, by its id. */
export const ShipPickedNoLongerNamed: Story = {
  args: { withShipId: LEAD.id, ships: [ALEX] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-timeline-with')).toHaveTextContent(`With${LEAD.id}`);
    await expect(canvas.getByTestId('ship-timeline-filter-on')).toBeVisible();
  },
};

/** Before any ship is named, With offers Any ship alone. */
export const NoShipsNamed: Story = {
  args: { ships: [] },
  play: async ({ canvasElement }) => {
    const page = within(document.body);
    await userEvent.click(within(canvasElement).getByTestId('ship-timeline-with'));
    await expect((await page.findAllByRole('option')).map((option) => option.textContent)).toEqual(['Any ship']);
    await userEvent.keyboard('{Escape}');
  },
};

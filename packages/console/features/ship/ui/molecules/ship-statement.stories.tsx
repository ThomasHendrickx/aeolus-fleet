import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';

import { ShipStatement, statementSource } from './ship-statement';

const SUMMARY = 'Designs screens for the acme dashboard: purpose first, then questions, then mockups you can click through. It works from an issue and answers with a pull request of before and after mockups.';

const meta = {
  title: 'Molecules/ShipStatement',
  component: ShipStatement,
  args: {
    testId: 'ship-statement',
    statement: {
      by: 'crew',
      version: 3,
      summary: SUMMARY,
      capabilities: [{ name: 'design_screen', title: 'Design a screen', description: 'From an issue to approved mockups' }, { name: 'review_mockup', title: 'Review a mockup' }, { name: 'explain_diff' }],
    },
  },
  decorators: [
    (Story) => (
      <div className="max-w-140">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ShipStatement>;

export default meta;
type Story = StoryObj<typeof meta>;

const rectOf = (element: Element) => element.getBoundingClientRect();

/** View 4: its crew's whole summary, never cut off, then each capability it offers: its name, its title and what it does. Beside the card's title it reads as stated by its crew, with the version. */
export const StatedByCrew: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const summary = canvas.getByText(SUMMARY);
    await expect(summary).toBeVisible();
    await expect(summary.scrollWidth).toBeLessThanOrEqual(summary.clientWidth);
    await expect(getComputedStyle(summary).textOverflow).not.toBe('ellipsis');
    const offers = within(canvas.getByRole('list', { name: 'Offers' })).getAllByRole('listitem');
    await expect(offers.map((offer) => offer.textContent)).toEqual(['design_screenDesign a screenFrom an issue to approved mockups', 'review_mockupReview a mockup', 'explain_diff']);
    // The Offers label sits before its list, on the same line, as a Setup row does.
    const label = canvas.getByText('Offers');
    await expect(rectOf(label).right).toBeLessThanOrEqual(rectOf(canvas.getByRole('list', { name: 'Offers' })).left);
    await expect(statementSource(args.statement)).toBe('stated by its crew · version 3');
  },
};
export const StatedByCrewDark: Story = { ...StatedByCrew, globals: { theme: 'dark' } };

/** On a phone the Offers label sits above its list, and nothing is cut off or scrolls sideways. */
export const StatedByCrewPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const list = canvas.getByRole('list', { name: 'Offers' });
    await expect(canvas.getByText(SUMMARY)).toBeVisible();
    await expect(rectOf(canvas.getByText('Offers')).bottom).toBeLessThanOrEqual(rectOf(list).top);
    for (const offer of within(list).getAllByRole('listitem')) {
      await expect(rectOf(offer).right).toBeLessThanOrEqual(rectOf(list).right + 1);
    }
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

/** A crew that offers nothing: its summary alone, and no Offers row. */
export const SummaryOnly: Story = {
  args: { statement: { by: 'crew', version: 1, summary: 'Plans the next slice.', capabilities: [] } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-statement')).toHaveTextContent(/^Plans the next slice\.$/);
    await expect(canvas.queryByRole('list', { name: 'Offers' })).toBeNull();
    await expect(canvas.queryByText('Offers')).toBeNull();
  },
};

/** A summary of several lines keeps its lines. */
export const SummaryOfSeveralLines: Story = {
  args: { statement: { by: 'crew', version: 4, summary: 'Reviews pull requests on aeolus-fleet.\nSend the link; a review comes back.', capabilities: [] } },
  play: async ({ canvasElement }) => {
    const summary = within(canvasElement).getByText(/Reviews pull requests on aeolus-fleet\./);
    await expect(getComputedStyle(summary).whiteSpace).toBe('pre-line');
    await expect(rectOf(summary).height).toBeGreaterThan(Number.parseFloat(getComputedStyle(summary).lineHeight) * 1.5);
  },
};

/** No crew stated one yet: the note it was commissioned with stands in, and reads as such beside the card's title. */
export const CommissionNote: Story = {
  args: { statement: { by: 'commission', note: 'Keeps the release keys' } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('ship-statement')).toHaveTextContent(/^Keeps the release keys$/);
    await expect(canvas.queryByRole('list', { name: 'Offers' })).toBeNull();
    await expect(statementSource(args.statement)).toBe('commission note, until a crew states one');
  },
};
export const CommissionNoteDark: Story = { ...CommissionNote, globals: { theme: 'dark' } };

/** Neither a crew's statement nor a commission note: it says so, and names no source. */
export const NoStatement: Story = {
  args: { statement: null },
  play: async ({ canvasElement, args }) => {
    await expect(within(canvasElement).getByTestId('ship-statement')).toHaveTextContent(/^No statement$/);
    await expect(statementSource(args.statement)).toBeNull();
  },
};

/** Words without a place to break still break: a long capability name is cut inside its badge, and the card never grows wider than the page. */
export const LongWordsPhone: Story = {
  args: {
    statement: {
      by: 'crew',
      version: 1,
      summary: `Reads ${'acme-app/docs/mockups/dashboard-overview-before-and-after/'.repeat(3)}`,
      capabilities: [{ name: 'review_the_dashboard_overview_mockups_before_and_after_for_every_runner', title: 'Review the mockups' }],
    },
  },
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const statement = within(canvasElement).getByTestId('ship-statement');
    await expect(statement.scrollWidth).toBeLessThanOrEqual(statement.clientWidth);
    await expect(within(statement).getByText('Review the mockups')).toBeVisible();
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};

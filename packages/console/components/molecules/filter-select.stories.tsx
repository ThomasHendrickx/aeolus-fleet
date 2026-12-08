import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import { FilterSelect, type FilterSelectProps } from './filter-select';

const KIND_WORDS = { claudeCode: 'Claude Code', codex: 'Codex', trierarch: 'Trierarch' };

/** Keeps what is picked the way the overview keeps it in the URL. */
function StatefulFilterSelect({ picked: initial, ...rest }: Pick<FilterSelectProps, 'picked' | 'size' | 'allWord' | 'counts'>) {
  const [picked, setPicked] = useState(initial);
  return <FilterSelect label="Kind" items={KIND_WORDS} picked={picked} onPickedChange={setPicked} testId="filter-select" {...rest} />;
}

const meta = {
  title: 'Molecules/FilterSelect',
  component: StatefulFilterSelect,
  args: { picked: [] },
} satisfies Meta<typeof StatefulFilterSelect>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Nothing picked: no filter, the trigger reads All. */
export const NothingPicked: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('combobox', { name: 'Kind' })).toHaveTextContent('KindAll');
  },
};

/** One value picked: the trigger names it. */
export const OnePicked: Story = {
  args: { picked: ['codex'] },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('filter-select')).toHaveTextContent('KindCodex');
  },
};

/** Several values picked: the trigger counts them. */
export const SeveralPicked: Story = {
  args: { picked: ['claudeCode', 'codex'] },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('filter-select')).toHaveTextContent('Kind2 picked');
  },
};

export const SeveralPickedDark: Story = { ...SeveralPicked, globals: { theme: 'dark' } };

export const SeveralPickedTouch: Story = { args: { picked: ['claudeCode', 'codex'], size: 'touch' } };

/** On a phone the touch-high trigger keeps its label and its count. */
export const SeveralPickedPhone: Story = {
  args: { picked: ['claudeCode', 'codex'], size: 'touch' },
  globals: { viewport: { value: 'mobile1' } },
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByTestId('filter-select');
    await expect(trigger).toHaveTextContent('Kind2 picked');
    await expect(trigger.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  },
};

/** Picking: the menu stays open, each pick is checked, the trigger follows, and All clears what is picked. */
export const Picking: Story = {
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByTestId('filter-select');
    const page = within(document.body);
    await userEvent.click(trigger);
    await expect((await page.findAllByRole('option')).map((option) => option.textContent)).toEqual(['All', 'Claude Code', 'Codex', 'Trierarch']);
    await expect(page.getByRole('option', { name: 'All' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(page.getByRole('option', { name: 'Codex' }));
    await waitFor(() => expect(trigger).toHaveTextContent('KindCodex'));
    await expect(page.getByRole('option', { name: 'Codex' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('option', { name: 'All' })).toHaveAttribute('aria-selected', 'false');
    await userEvent.click(page.getByRole('option', { name: 'Trierarch' }));
    await waitFor(() => expect(trigger).toHaveTextContent('Kind2 picked'));
    await userEvent.click(page.getByRole('option', { name: 'All' }));
    await waitFor(() => expect(trigger).toHaveTextContent('KindAll'));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(page.queryByRole('option')).toBeNull());
  },
};

/** A filter with its own word for nothing picked, as a ship's Timeline says Everything: on the trigger and as the first row. */
export const OwnWordForNothingPicked: Story = {
  args: { allWord: 'Everything' },
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByTestId('filter-select');
    const page = within(document.body);
    await expect(trigger).toHaveTextContent('KindEverything');
    await userEvent.click(trigger);
    await expect((await page.findAllByRole('option')).map((option) => option.textContent)).toEqual(['Everything', 'Claude Code', 'Codex', 'Trierarch']);
    await userEvent.click(page.getByRole('option', { name: 'Codex' }));
    await userEvent.click(page.getByRole('option', { name: 'Everything' }));
    await waitFor(() => expect(trigger).toHaveTextContent('KindEverything'));
    await userEvent.keyboard('{Escape}');
  },
};

/** With counts: each row says how many it holds, the first row how many there are in all, apart from the values by a line. */
export const Counts: Story = {
  args: { allWord: 'Everything', counts: { total: 55, of: { claudeCode: 41, codex: 14, trierarch: 0 } } },
  play: async ({ canvasElement }) => {
    const page = within(document.body);
    await userEvent.click(within(canvasElement).getByTestId('filter-select'));
    await expect((await page.findAllByRole('option')).map((option) => option.textContent)).toEqual(['Everything55', 'Claude Code41', 'Codex14', 'Trierarch0']);
    await expect(within(page.getByRole('listbox')).getByRole('separator')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
  },
};
export const CountsDark: Story = { ...Counts, globals: { theme: 'dark' } };

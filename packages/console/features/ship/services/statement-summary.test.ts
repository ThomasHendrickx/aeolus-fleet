import { describe, expect, it } from 'vitest';

import { statementSummaryOf } from './statement-summary';

const crew = (summary: string) => ({ by: 'crew' as const, version: 1, summary, capabilities: [] });

describe('the statement summary under a ship’s name', () => {
  it('is the opening sentence of its crew’s summary', () => {
    const summary = 'Designs the dashboard with Alex: the oversight page at dashboard.example.com, scaled from one team to every team (acme-app #42). Purpose, lessons, question cards, then before and after mockups.';

    expect(statementSummaryOf(crew(summary))).toBe('Designs the dashboard with Alex: the oversight page at dashboard.example.com, scaled from one team to every team (acme-app #42).');
  });

  it('is the whole summary when it is one sentence, with or without a full stop', () => {
    expect(statementSummaryOf(crew('Reviews pull requests.'))).toBe('Reviews pull requests.');
    expect(statementSummaryOf(crew('Reviews pull requests'))).toBe('Reviews pull requests');
  });

  it('ends at the first line when the summary has several', () => {
    expect(statementSummaryOf(crew('Reviews pull requests\nWorks in ThomasHendrickx/aeolus-fleet'))).toBe('Reviews pull requests');
  });

  it('is its commission note until a crew states one', () => {
    expect(statementSummaryOf({ by: 'commission', note: 'Reviews the web pull requests' })).toBe('Reviews the web pull requests');
  });

  it('is nothing for a ship with no statement', () => {
    expect(statementSummaryOf(null)).toBeNull();
  });
});

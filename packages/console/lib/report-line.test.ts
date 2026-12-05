import { REPORT_NOTE_MAX_LENGTH } from '@aeolus-fleet/common';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { ReportLine } from '../components/molecules/report-line';

// The markup of ReportLine (components/molecules/report-line.tsx); how it lays out at each width is
// proven by its stories and ShipHeader's (console:stories).
const NOTE = 'Reviewing the console fix for the report note: https://github.com/acme/ops/pull/1391/files#diff-'.padEnd(REPORT_NOTE_MAX_LENGTH, '0123456789abcdef');
const REPORT = { state: 'working', note: NOTE, task: null, step: null, reportedAt: '2026-10-03T07:08:00.000Z', reportChangedAt: '2026-10-03T07:08:00.000Z', detailsVersion: 0 } as const;

function markup(variant: 'row' | 'full'): string {
  return renderToStaticMarkup(createElement(ReportLine, { report: REPORT, now: new Date('2026-10-03T07:10:00.000Z'), variant, viewerFleetId: undefined, testId: 'ship-report' }));
}

describe('ReportLine note (#2154)', () => {
  it('shows the whole note on the ship page, wrapping and breaking long words, never truncated', () => {
    const html = markup('full');
    expect(html).toContain(`>${NOTE}<`);
    expect(html).not.toContain('truncate');
    expect(html).toContain('wrap-anywhere');
  });

  it('keeps a row on one line, the note truncated with its whole text in the title', () => {
    const html = markup('row');
    expect(html).toContain('truncate');
    expect(/^<span [^>]*title="([^"]*)"/.exec(html)?.[1]).toContain(NOTE);
  });
});

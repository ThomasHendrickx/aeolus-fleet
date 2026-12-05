import { REPORT_NOTE_MAX_LENGTH } from '@aeolus-fleet/common';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { ReportLine } from '../components/molecules/report-line';
import { REPORT_TONES, reportAge, reportDetailsJson, reportDetailsLabel, reportChangedWhen, reportedWhen, reportText } from './report';

const NOW = new Date('2026-10-03T07:10:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);

describe('REPORT_TONES', () => {
  it('maps working to active, blocked to waiting and idle to ended', () => {
    expect(REPORT_TONES).toEqual({ working: 'active', blocked: 'waiting', idle: 'ended' });
  });
});

describe('reportAge', () => {
  it.each([
    [34_000, '34 s'],
    [2 * 60_000, '2 min'],
    [3 * 3_600_000, '3 h'],
  ])('says %i ms short as %s', (ms, age) => {
    expect(reportAge(ago(ms), NOW)).toBe(age);
  });
});

describe('reportedWhen', () => {
  it('says how long ago, for the ship page', () => {
    expect(reportedWhen(ago(2 * 60_000), NOW)).toBe('reported 2 min ago');
  });

  it('says just now under a minute', () => {
    expect(reportedWhen(ago(5_000), NOW)).toBe('reported just now');
  });
});

describe('reportChangedWhen', () => {
  it('says how long ago the report changed, apart from when it was reported', () => {
    expect(reportChangedWhen(ago(4 * 60_000), NOW)).toBe('changed 4 min ago');
  });
});

describe('reportText', () => {
  it('says the state and the note', () => {
    expect(reportText({ state: 'blocked', note: 'waiting for review', task: null, step: null, reportedAt: NOW.toISOString(), reportChangedAt: NOW.toISOString(), detailsVersion: 0 })).toBe(
      'Blocked: waiting for review',
    );
  });

  it('says the state alone without a note', () => {
    expect(reportText({ state: 'idle', note: null, task: null, step: null, reportedAt: NOW.toISOString(), reportChangedAt: NOW.toISOString(), detailsVersion: 0 })).toBe('Idle');
  });
});

describe('reportDetailsJson', () => {
  it('indents the details by two spaces', () => {
    expect(reportDetailsJson({ running: 4, kept: ['a'] })).toBe('{\n  "running": 4,\n  "kept": [\n    "a"\n  ]\n}');
  });
});

describe('reportDetailsLabel', () => {
  it('names JSON and its size as the server counted it', () => {
    expect(reportDetailsLabel(13)).toBe('JSON · 13 bytes');
  });
});

// The markup of ReportLine (components/molecules/report-line.tsx); how it lays out at each width is
// proven by its stories and ShipHeader's (console:stories).
describe('ReportLine note (#2154)', () => {
  const note = 'Reviewing the console fix for the report note: https://github.com/acme/ops/pull/1391/files#diff-'.padEnd(REPORT_NOTE_MAX_LENGTH, '0123456789abcdef');
  const markup = (variant: 'row' | 'full'): string =>
    renderToStaticMarkup(
      createElement(ReportLine, {
        report: { state: 'working', note, task: null, step: null, reportedAt: NOW.toISOString(), reportChangedAt: NOW.toISOString(), detailsVersion: 0 },
        now: NOW,
        variant,
        viewerFleetId: undefined,
        testId: 'ship-report',
      }),
    );

  it('shows the whole note on the ship page, wrapping and breaking long words, never truncated', () => {
    const html = markup('full');
    expect(html).toContain(`>${note}<`);
    expect(html).not.toContain('truncate');
    expect(html).toContain('wrap-anywhere');
  });

  it('keeps a row on one line, the note truncated with its whole text in the title', () => {
    const html = markup('row');
    expect(html).toContain('truncate');
    expect(/^<span [^>]*title="([^"]*)"/.exec(html)?.[1]).toContain(note);
  });
});

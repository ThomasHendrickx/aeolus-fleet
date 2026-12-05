import { idSchema, REPORT_NOTE_MAX_LENGTH, type ReportTask } from '@aeolus-fleet/common';
import { expect } from 'storybook/test';

/** A note of the longest length a crew can report, ending in a long unbroken token (a URL with an id). */
export const LONG_REPORT_NOTE = 'Reviewing the console fix for the report note, then writing the summary for the owner: https://github.com/acme/ops/pull/1391/files#diff-'.padEnd(
  REPORT_NOTE_MAX_LENGTH,
  '0123456789abcdef',
);

/** The note reads in full (#2154): no ellipsis, nothing clipped sideways, wrapped onto several lines. */
export async function expectNoteInFull(note: HTMLElement) {
  const style = getComputedStyle(note);
  await expect(style.textOverflow).not.toBe('ellipsis');
  // An inline note has no scroll box of its own: the line that holds it must not overflow.
  const box = style.display === 'inline' ? (note.parentElement ?? note) : note;
  await expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth);
  await expect(note.getBoundingClientRect().height).toBeGreaterThan(2 * parseFloat(style.fontSize));
}

/** The fleet the stories' viewer signs in to. */
export const VIEWER_FLEET_ID = idSchema('fleet').parse('flt_01m66p4k2v9qz8f7x3n5c17acm');

/** One report task per kind the console labels (docs/design/monitoring, 4.2). */
export const REPORT_TASKS = {
  pullRequest: { kind: 'url', url: 'https://github.com/acme/ops/pull/1391' },
  issue: { kind: 'url', url: 'https://github.com/acme/ops/issues/1407' },
  otherUrl: { kind: 'url', url: 'https://linear.app/acme/issue/OPS-12' },
  message: { kind: 'message', fleetId: VIEWER_FLEET_ID, messageId: 'msg_01m66p4k2v9qz8f7x3n5c1k2q9' },
  messageInAnotherFleet: { kind: 'message', fleetId: 'flt_01m5aa4k2v9qz8f7x3n5c19q2d', messageId: 'msg_01m5aa4k2v9qz8f7x3n5c1w4hn' },
  unknown: { kind: 'deploy', environment: 'staging' },
} as const satisfies Record<string, ReportTask>;

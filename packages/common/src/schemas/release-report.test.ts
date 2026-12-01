import { describe, expect, it } from 'vitest';

import { createIdGenerator } from '../ids/index.js';
import { confirmCrewReleaseInputSchema } from './crew-request.js';
import {
  RELEASE_REPORT_FILES_MAX,
  RELEASE_REPORT_PATH_MAX_LENGTH,
  RELEASE_REPORT_REPOSITORIES_MAX,
  releaseReportInputSchema,
  shipReleaseReportSchema,
} from './release-report.js';

const newId = createIdGenerator();

function aRepository(overrides: Record<string, unknown> = {}) {
  return { repository: 'aeolus-fleet', files: [{ path: 'src/a.ts', change: 'modified' }], total: 1, isCut: false, ...overrides };
}

/** The bound on a whole report as JSON in UTF-8 (proposed: the payload bound of decision 0006). */
const REPORT_MAX_BYTES = 256 * 1024;

function bytesOf(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

/** A listed report of exactly `bytes` as JSON in UTF-8, every path within its length and every repository within its cap of files. */
function aListedReportOf(bytes: number) {
  type File = { path: string; change: 'untracked' };
  const repositories: { repository: string; files: File[]; total: number; isCut: false }[] = [];
  const report = { state: 'listed' as const, repositories };
  const fileOf = (repository: number, file: number, length = 950): File => ({ path: `${String(repository)}/${String(file)}/`.padEnd(length, 'a'), change: 'untracked' });
  while (bytesOf(report) < bytes) {
    const index = repositories.length;
    const files = Array.from({ length: RELEASE_REPORT_FILES_MAX }, (_, file) => fileOf(index, file));
    repositories.push({ repository: `r${String(index)}`, files, total: files.length, isCut: false });
  }
  const last = repositories.at(-1);
  if (last === undefined) {
    return report;
  }
  // Under the bound by less than one file, counted with the file to come; then that file, of the length that makes it exact.
  const prefix = `${String(repositories.length - 1)}/${String(RELEASE_REPORT_FILES_MAX)}/`;
  const lastPathLength = () => bytes - bytesOf(report) - bytesOf({ path: '', change: 'untracked' }) - 1;
  while (bytesOf(report) >= bytes || lastPathLength() < prefix.length) {
    last.files.pop();
    last.total = last.files.length + 1;
  }
  last.files.push(fileOf(repositories.length - 1, RELEASE_REPORT_FILES_MAX, lastPathLength()));
  return report;
}

function pathOfIssue(input: unknown): string | undefined {
  const parsed = releaseReportInputSchema.safeParse(input);
  return parsed.success ? undefined : parsed.error.issues[0]?.path.join('.');
}

describe('releaseReportInputSchema', () => {
  it('takes a listed report: per repository, its files relative to it, each modified, deleted or untracked, with the total and whether the list was cut', () => {
    const report = {
      state: 'listed',
      repositories: [
        aRepository({ files: [{ path: 'src/a.ts', change: 'modified' }, { path: 'old.md', change: 'deleted' }, { path: 'notes/new.md', change: 'untracked' }], total: 3 }),
        aRepository({ repository: 'skills', files: [], total: 0 }),
      ],
    };

    expect(releaseReportInputSchema.parse(report)).toEqual(report);
  });

  it('takes a report that could not list, with a one-line reason', () => {
    expect(releaseReportInputSchema.parse({ state: 'notListed', reason: 'git status failed' })).toEqual({ state: 'notListed', reason: 'git status failed' });
  });

  it('takes a cut list: the cap of files listed, the total counting every file', () => {
    const files = Array.from({ length: RELEASE_REPORT_FILES_MAX }, (_, index) => ({ path: `f${String(index)}.ts`, change: 'untracked' }));

    expect(releaseReportInputSchema.safeParse({ state: 'listed', repositories: [aRepository({ files, total: 5000, isCut: true })] }).success).toBe(true);
  });

  it('takes the largest report: its bound in bytes as JSON in UTF-8, every path and count within its own', () => {
    const report = aListedReportOf(REPORT_MAX_BYTES);

    expect(bytesOf(report)).toBe(REPORT_MAX_BYTES);
    expect(releaseReportInputSchema.safeParse(report).success).toBe(true);
  });

  it('refuses a report one byte over its bound, naming the report', () => {
    const report = aListedReportOf(REPORT_MAX_BYTES + 1);

    expect(bytesOf(report)).toBe(REPORT_MAX_BYTES + 1);
    expect(pathOfIssue(report)).toBe('');
    const parsed = confirmCrewReleaseInputSchema.safeParse({ shipId: newId('ship'), releaseReport: report });
    expect(parsed.success ? undefined : parsed.error.issues[0]?.path.join('.')).toBe('releaseReport');
  });

  it.each([
    ['a NUL in a path', { state: 'listed', repositories: [aRepository({ files: [{ path: 'src/a\u0000.ts', change: 'modified' }] })] }, 'repositories.0.files.0.path'],
    ['a NUL in a reason', { state: 'notListed', reason: 'git\u0000 failed' }, 'reason'],
    ['a repository that is a path', { state: 'listed', repositories: [aRepository({ repository: '../etc' })] }, 'repositories.0.repository'],
    ['a repository named twice', { state: 'listed', repositories: [aRepository(), aRepository()] }, 'repositories.1.repository'],
    ['too many repositories', { state: 'listed', repositories: Array.from({ length: RELEASE_REPORT_REPOSITORIES_MAX + 1 }, (_, index) => aRepository({ repository: `r${String(index)}` })) }, 'repositories'],
    ['more files than the cap', { state: 'listed', repositories: [aRepository({ files: Array.from({ length: RELEASE_REPORT_FILES_MAX + 1 }, (_, index) => ({ path: `f${String(index)}`, change: 'modified' })), total: RELEASE_REPORT_FILES_MAX + 1, isCut: true })] }, 'repositories.0.files'],
    ['an absolute path', { state: 'listed', repositories: [aRepository({ files: [{ path: '/home/me/a.ts', change: 'modified' }] })] }, 'repositories.0.files.0.path'],
    ['a parent segment', { state: 'listed', repositories: [aRepository({ files: [{ path: 'src/../../a.ts', change: 'modified' }] })] }, 'repositories.0.files.0.path'],
    ['a path over its length', { state: 'listed', repositories: [aRepository({ files: [{ path: 'a'.repeat(RELEASE_REPORT_PATH_MAX_LENGTH + 1), change: 'modified' }] })] }, 'repositories.0.files.0.path'],
    ['an unknown change', { state: 'listed', repositories: [aRepository({ files: [{ path: 'a.ts', change: 'renamed' }] })] }, 'repositories.0.files.0.change'],
    ['a total below the files listed', { state: 'listed', repositories: [aRepository({ total: 0 })] }, 'repositories.0.total'],
    ['a cut list that is not cut', { state: 'listed', repositories: [aRepository({ isCut: true })] }, 'repositories.0.isCut'],
    ['a whole list marked not cut', { state: 'listed', repositories: [aRepository({ total: 2 })] }, 'repositories.0.isCut'],
    ['an empty reason', { state: 'notListed', reason: ' ' }, 'reason'],
    ['a reason of two lines', { state: 'notListed', reason: 'one\ntwo' }, 'reason'],
    ['a reason over 200 characters', { state: 'notListed', reason: 'x'.repeat(201) }, 'reason'],
    ['an unknown field', { state: 'notListed', reason: 'x', files: [] }, ''],
  ])('refuses %s, naming the field', (...[, input, path]) => {
    expect(pathOfIssue(input)).toBe(path);
  });
});

describe('confirmCrewReleaseInputSchema', () => {
  it('carries the release report with the ship', () => {
    const shipId = newId('ship');

    expect(confirmCrewReleaseInputSchema.parse({ shipId, releaseReport: { state: 'notListed', reason: 'no git' } })).toEqual({ shipId, releaseReport: { state: 'notListed', reason: 'no git' } });
  });

  it('takes a confirmation without one, from a trierarch that states none', () => {
    const shipId = newId('ship');

    expect(confirmCrewReleaseInputSchema.parse({ shipId })).toEqual({ shipId });
  });
});

describe('shipReleaseReportSchema', () => {
  it.each([
    { state: 'listed', at: '2026-12-01T10:00:00.000Z', repositories: [aRepository()] },
    { state: 'notListed', at: '2026-12-01T10:00:00.000Z', reason: 'report refused: repositories.0.files' },
    { state: 'notReported', at: '2026-12-01T10:00:00.000Z', how: 'retired' },
    { state: 'notReported', at: '2026-12-01T10:00:00.000Z', how: 'releasedWithoutReport' },
  ])('reads the last release report of a ship as $state', (report) => {
    expect(shipReleaseReportSchema.parse(report)).toEqual(report);
  });
});

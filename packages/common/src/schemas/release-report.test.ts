import { describe, expect, it } from 'vitest';

import { createIdGenerator } from '../ids/index.js';
import { confirmCrewReleaseInputSchema } from './crew-request.js';
import {
  RELEASE_REPORT_FILES_MAX,
  RELEASE_REPORT_PATH_MAX_LENGTH,
  RELEASE_REPORT_REPOSITORIES_MAX,
  releaseReportCountsOf,
  releaseReportInputSchema,
  shipReleaseReportSchema,
} from './release-report.js';

const newId = createIdGenerator();

function aRepository(overrides: Record<string, unknown> = {}) {
  return { repository: 'aeolus-fleet', files: [{ path: 'src/a.ts', change: 'modified' }], total: 1, isCut: false, ...overrides };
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

  it.each([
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

describe('releaseReportCountsOf', () => {
  it('counts the files of each repository, never naming them', () => {
    const files = Array.from({ length: 7 }, (_, index) => ({ path: `f${String(index)}`, change: 'untracked' as const }));

    expect(
      releaseReportCountsOf({
        state: 'listed',
        repositories: [
          { repository: 'aeolus-fleet', files, total: 7, isCut: false },
          { repository: 'skills', files: [], total: 0, isCut: false },
        ],
      }),
    ).toEqual({ state: 'listed', repositories: [{ repository: 'aeolus-fleet', total: 7 }, { repository: 'skills', total: 0 }] });
  });

  it('keeps a report that could not list as not listed, without its reason', () => {
    expect(releaseReportCountsOf({ state: 'notListed', reason: 'no git' })).toEqual({ state: 'notListed' });
  });
});

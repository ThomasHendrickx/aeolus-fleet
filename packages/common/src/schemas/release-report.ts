import { z } from 'zod';

import { PAYLOAD_MAX_BYTES, payloadBytes } from '../rules/payload.js';
import { trierarchNameSchema } from '../trierarch/names.js';

/**
 * The release report (docs/design/guard, section 8): what a trierarch states
 * on `confirmCrewRelease` of the work a session left in its worktree that no
 * commit holds, per repository, listed before it removes the worktree. Core
 * carries and keeps it; what a requester does with it is the requester's
 * (decision 0016).
 */

/** The most files listed per repository; the total still counts every file. */
export const RELEASE_REPORT_FILES_MAX = 200;

/** The most repositories a report names. */
export const RELEASE_REPORT_REPOSITORIES_MAX = 64;

/** The longest file path, relative to its repository. */
export const RELEASE_REPORT_PATH_MAX_LENGTH = 1024;

/** The longest reason a report could not list: one line, as a crew request reason. */
export const RELEASE_REPORT_REASON_MAX_LENGTH = 200;

/**
 * The most bytes a whole report takes as JSON in UTF-8: the payload bound of
 * decision 0006. It keeps every report the schema takes
 * well within the 1 MiB HTTP body limit, so a report over it is refused here,
 * naming it, never by the body limit without a field.
 */
export const RELEASE_REPORT_MAX_BYTES = PAYLOAD_MAX_BYTES;

const NUL_MESSAGE = 'cannot hold the character U+0000 (NUL)';

const REASON_MESSAGE = `A reason is one line of 1 to ${String(RELEASE_REPORT_REASON_MAX_LENGTH)} characters`;

/** How a file differs from what a commit holds. */
export const RELEASE_REPORT_CHANGES = ['modified', 'deleted', 'untracked'] as const;

/** A path relative to its repository: no leading slash or drive, no parent segment (decision 0032: paths of the computer stay on it). */
const relativePathSchema = z
  .string()
  .min(1)
  .max(RELEASE_REPORT_PATH_MAX_LENGTH, `A path is at most ${String(RELEASE_REPORT_PATH_MAX_LENGTH)} characters`)
  .regex(/^(?![/\\])(?![A-Za-z]:)(?!.*(?:^|[/\\])\.\.(?:[/\\]|$))[^\r\n]+$/, 'A path is relative to its repository and holds no parent segment')
  .refine((path) => !path.includes('\u0000'), `A path ${NUL_MESSAGE}`);

const releaseReportRepositorySchema = z
  .strictObject({
    repository: trierarchNameSchema,
    files: z
      .array(z.strictObject({ path: relativePathSchema, change: z.enum(RELEASE_REPORT_CHANGES) }))
      .max(RELEASE_REPORT_FILES_MAX, `At most ${String(RELEASE_REPORT_FILES_MAX)} files are listed per repository`),
    total: z.int().min(0),
    isCut: z.boolean(),
  })
  .superRefine(({ files, total, isCut }, context) => {
    if (total < files.length) {
      context.addIssue({ code: 'custom', path: ['total'], message: 'total counts every file, at least those listed' });
    } else if (isCut !== total > files.length) {
      context.addIssue({ code: 'custom', path: ['isCut'], message: 'isCut is true exactly when total is more than the files listed' });
    }
  });

const reasonSchema = z
  .string()
  .trim()
  .min(1, REASON_MESSAGE)
  .max(RELEASE_REPORT_REASON_MAX_LENGTH, REASON_MESSAGE)
  .refine((reason) => !/[\r\n]/.test(reason), REASON_MESSAGE)
  .refine((reason) => !reason.includes('\u0000'), `A reason ${NUL_MESSAGE}`);

const listedSchema = z.strictObject({
  state: z.literal('listed'),
  repositories: z
    .array(releaseReportRepositorySchema)
    .max(RELEASE_REPORT_REPOSITORIES_MAX, `A report names at most ${String(RELEASE_REPORT_REPOSITORIES_MAX)} repositories`)
    .superRefine((repositories, context) => {
      const named = new Set<string>();
      repositories.forEach(({ repository }, index) => {
        if (named.has(repository)) {
          context.addIssue({ code: 'custom', path: [index, 'repository'], message: `${repository} is named twice` });
        }
        named.add(repository);
      });
    }),
});

const notListedSchema = z.strictObject({ state: z.literal('notListed'), reason: reasonSchema });

/**
 * The release report a trierarch states on `confirmCrewRelease`: listed, per
 * repository as the crew settings name it, or not listed with a one-line
 * reason, at most `RELEASE_REPORT_MAX_BYTES` as a whole. A report over its
 * limits or malformed is refused whole, naming the field; the trierarch then
 * confirms with not listed, reason `report refused: <field>`.
 */
export const releaseReportInputSchema = z.discriminatedUnion('state', [listedSchema, notListedSchema]).refine(
  (report) => payloadBytes(JSON.stringify(report)) <= RELEASE_REPORT_MAX_BYTES,
  `A release report is at most ${String(RELEASE_REPORT_MAX_BYTES)} bytes (256 KB) as JSON in UTF-8`,
);

export type ReleaseReportInput = z.infer<typeof releaseReportInputSchema>;

/** How a request went without a release report: its ship retired, or released without one (a hand crew, a trierarch that is gone or states none). */
export const RELEASE_REPORT_NOT_REPORTED_HOWS = ['retired', 'releasedWithoutReport'] as const;
export type ReleaseReportNotReportedHow = (typeof RELEASE_REPORT_NOT_REPORTED_HOWS)[number];

const at = z.iso.datetime();

/**
 * A ship's last release report as `fleet.ship` reads it (ISO 8601 in UTC),
 * one per ship, replaced by the next removal of its crew request: listed,
 * not listed, or not reported with how the request went. Absence of a report
 * never reads as clean (decision 0001).
 */
export const shipReleaseReportSchema = z.discriminatedUnion('state', [
  listedSchema.extend({ at }),
  notListedSchema.extend({ at }),
  z.strictObject({ state: z.literal('notReported'), at, how: z.enum(RELEASE_REPORT_NOT_REPORTED_HOWS) }),
]);

export type ShipReleaseReport = z.infer<typeof shipReleaseReportSchema>;

import { z } from 'zod';

import { idSchema } from '../ids/index.js';
import { trierarchNameSchema } from '../trierarch/names.js';

/** The most recent approvals kept in a crew status. */
export const APPROVALS_RECENT_MAX = 20;

export const APPROVAL_OUTCOMES = ['allowed-once', 'allowed-session', 'denied', 'not-asked', 'withdrawn'] as const;

/** The most recent approval problems kept in a crew status. */
export const APPROVALS_PROBLEMS_MAX = 20;

/** The 4.1 check a rejected answer failed: an open question of this ship, its owner, a person at the root, who decided. */
export const ANSWER_CHECKS = ['question', 'owner', 'root', 'decided-by'] as const;

const actionSchema = z.string().min(1).max(500);

const triggerSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('guard-ask'), rule: z.string().min(1), set: trierarchNameSchema.nullable(), commit: z.string().min(1).nullable() }),
  z.object({ kind: z.literal('harness-permission') }),
]);

/** One entry per request and kind (A3): `at` the latest time, `firstAt` the first, `count` how often. */
const repeated = { at: z.iso.datetime(), firstAt: z.iso.datetime(), count: z.int().min(1), action: actionSchema, trigger: triggerSchema };

/**
 * An approval that could not go on while its request stays open (#2138): asking
 * the owner failed, or an answer failed a 4.1 check. Strict, so a stray key such
 * as a name or a ship id is refused, never stripped. No entry names a ship or a person.
 */
export const approvalProblemSchema = z
  .discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('asking-failed'), ...repeated, cause: z.string().min(1).max(500) }),
    z.strictObject({ kind: z.literal('answer-not-counted'), ...repeated, cause: z.enum(ANSWER_CHECKS), messageId: idSchema('message') }),
  ])
  .refine((problem) => Date.parse(problem.firstAt) <= Date.parse(problem.at), { message: 'firstAt is no later than at', path: ['firstAt'] });

export type ApprovalProblem = z.infer<typeof approvalProblemSchema>;

/**
 * The approvals a trierarch reports with a ship's crew status (approval path,
 * 4.8): how many are open and the last 20 decided. Core stores the facts and
 * never acts on them. A person is the kind alone: no name, no ship id (4.1).
 */
export const approvalsStatusSchema = z.object({
  open: z.int().nonnegative(),
  recent: z
    .array(
      z.object({
        at: z.iso.datetime(),
        action: actionSchema,
        trigger: triggerSchema,
        outcome: z.enum(APPROVAL_OUTCOMES),
        decidedBy: z.discriminatedUnion('kind', [z.strictObject({ kind: z.literal('person') }), z.strictObject({ kind: z.enum(['agent', 'app']), name: z.string().min(1) })]).nullable(),
        chain: z.array(z.string().min(1)),
      }),
    )
    .max(APPROVALS_RECENT_MAX),
  /** The last 20 problems, newest first, kept after their request moves on (A2). Optional on the way in (A7): omitted is stored omitted. */
  problems: z.array(approvalProblemSchema).max(APPROVALS_PROBLEMS_MAX).optional(),
});

export type ApprovalsStatus = z.infer<typeof approvalsStatusSchema>;

/** The approvals as a read returns them: an omitted `problems` reads back as none (A7). */
export const approvalsStatusReadSchema = approvalsStatusSchema.extend({ problems: z.array(approvalProblemSchema).max(APPROVALS_PROBLEMS_MAX) });

export type ApprovalsStatusRead = z.infer<typeof approvalsStatusReadSchema>;

import { z } from 'zod';

import { trierarchNameSchema } from '../trierarch/names.js';

/** The most recent approvals kept in a crew status. */
export const APPROVALS_RECENT_MAX = 20;

export const APPROVAL_OUTCOMES = ['allowed-once', 'allowed-session', 'denied', 'not-asked', 'withdrawn'] as const;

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
        action: z.string().min(1).max(500),
        trigger: z.discriminatedUnion('kind', [
          z.object({ kind: z.literal('guard-ask'), rule: z.string().min(1), set: trierarchNameSchema.nullable(), commit: z.string().min(1).nullable() }),
          z.object({ kind: z.literal('harness-permission') }),
        ]),
        outcome: z.enum(APPROVAL_OUTCOMES),
        decidedBy: z.discriminatedUnion('kind', [z.strictObject({ kind: z.literal('person') }), z.strictObject({ kind: z.enum(['agent', 'app']), name: z.string().min(1) })]).nullable(),
        chain: z.array(z.string().min(1)),
      }),
    )
    .max(APPROVALS_RECENT_MAX),
});

export type ApprovalsStatus = z.infer<typeof approvalsStatusSchema>;

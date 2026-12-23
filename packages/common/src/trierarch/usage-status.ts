import { z } from 'zod';

import { idSchema } from '../ids/index.js';
import { harnessSchema } from '../schemas/ship.js';
import { percentSchema, subscriptionIdSchema } from './report-details.js';

/**
 * The trierarch plugin's answer on how much of each subscription's weekly
 * window is used and how much of that week has passed
 * (docs/design/usage-status.md): each subscription of the fleet once.
 */
export const usageStatusSchema = z.strictObject({
  subscriptions: z.array(
    z.discriminatedUnion('state', [
      z.strictObject({
        state: z.literal('known'),
        subscriptionId: subscriptionIdSchema,
        harness: harnessSchema,
        usedPercent: percentSchema,
        elapsedPercent: percentSchema,
        startsAt: z.iso.datetime(),
        resetsAt: z.iso.datetime(),
        readAt: z.iso.datetime(),
      }),
      z.strictObject({
        state: z.literal('unknown'),
        subscriptionId: subscriptionIdSchema,
        harness: harnessSchema,
        /** The last weekly reading's time, null when there was none. */
        readAt: z.iso.datetime().nullable(),
      }),
    ]),
  ),
  /** Trierarchs that run a harness on a subscription they cannot name. */
  unidentified: z.array(z.strictObject({ trierarchShipId: idSchema('ship'), harness: harnessSchema })),
});

export type UsageStatus = z.infer<typeof usageStatusSchema>;

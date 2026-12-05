import { z } from 'zod';

/** A retention as configured: a whole number of days of at least 1, or null for kept for good (decision 0066). */
export const retentionDaysSchema = z.int().min(1).nullable();

/** How a fleet's retention is set: it follows the installation default, or is set for the fleet to a number of days or to none. */
export const retentionSettingSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('default') }),
  z.strictObject({ kind: z.literal('fleet'), days: retentionDaysSchema }),
]);

export type RetentionSetting = z.infer<typeof retentionSettingSchema>;

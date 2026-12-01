import { idSchema, shipReleaseReportSchema } from '@aeolus-fleet/common';
import { z } from 'zod';

import type { ReleaseReport } from '../../domain/registry/release-report.js';
import type { ReleaseReportRepository } from '../../domain/registry/ports.js';
import type { Db } from './client.js';

/** A stored row as the domain reads it, its outcome parsed by common's schema. */
export function releaseReportOfRow(row: { fleetId: string; shipId: string; reportedAt: Date; outcome: unknown }): ReleaseReport {
  const { at, ...outcome } = shipReleaseReportSchema.parse({ ...z.record(z.string(), z.unknown()).parse(row.outcome), at: row.reportedAt.toISOString() });
  return { fleetId: idSchema('fleet').parse(row.fleetId), shipId: idSchema('ship').parse(row.shipId), at: new Date(at), outcome };
}

/** The last release report of each ship on Postgres (docs/design/guard, section 8), one row per ship. */
export function createPrismaReleaseReportRepository(db: Db): ReleaseReportRepository {
  return {
    save: async ({ fleetId, shipId, at, outcome }) => {
      await db.releaseReport.upsert({
        where: { fleetId_shipId: { fleetId, shipId } },
        create: { fleetId, shipId, reportedAt: at, outcome },
        update: { reportedAt: at, outcome },
      });
    },
  };
}

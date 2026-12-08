import { idSchema } from '@aeolus-fleet/common';
import { z } from 'zod';

import type { MediaFile } from '../../domain/messaging/media-file.js';
import type { MediaFileRepository, MediaUsage, MediaUsageRepository } from '../../domain/messaging/ports.js';
import type { Db } from './client.js';

const mediaFileRow = z.object({
  id: idSchema('media'),
  fleetId: idSchema('fleet'),
  shipId: idSchema('ship'),
  idempotencyKey: z.string(),
  state: z.enum(['inProgress', 'stored']),
  contentType: z.string(),
  name: z.string().nullable(),
  bytes: z.number().int(),
  checkValue: z.string().nullable(),
  objectNumber: z.number().int(),
  startedAt: z.date(),
  storedAt: z.date().nullable(),
});

function toMediaFile(row: unknown): MediaFile {
  return mediaFileRow.parse(row);
}

/** The media files on Postgres (decision 0076), each statement within one fleet and through an index. */
export function createPrismaMediaFileRepository(db: Db): MediaFileRepository {
  return {
    create: async (file) => {
      await db.mediaFile.create({ data: file });
    },
    findStoredByIdempotencyKey: async ({ fleetId, shipId, idempotencyKey }) => {
      // At most one row: media_files_stored_key keeps one stored media file per ship and key.
      const row = await db.mediaFile.findFirst({ where: { fleetId, shipId, idempotencyKey, state: 'stored' } });
      return row === null ? undefined : toMediaFile(row);
    },
    save: async ({ id, fleetId, ...state }) => {
      await db.mediaFile.update({ where: { fleetId_id: { fleetId, id } }, data: state });
    },
    removeInProgress: async (fleetId, mediaId) => {
      await db.mediaFile.deleteMany({ where: { fleetId, id: mediaId, state: 'inProgress' } });
    },
  };
}

const usageRow = z.object({ files: z.number().int(), bytes: z.bigint() });

/** Each fleet's media usage on Postgres (decision 0076): one row per fleet, there from its first put on. */
export function createPrismaMediaUsageRepository(db: Db): MediaUsageRepository {
  return {
    find: async (fleetId) => {
      const row = await db.mediaUsage.findUnique({ where: { fleetId }, select: { files: true, bytes: true } });
      return { files: row?.files ?? 0, bytes: Number(row?.bytes ?? 0n) };
    },
    findForUpdate: async (fleetId): Promise<MediaUsage> => {
      // Written when absent and locked, in one statement: an insert that meets
      // another transaction's waits for it and then holds its row, so a
      // fleet's first two puts take turns as any other two do.
      const rows: unknown[] = await db.$queryRaw`
        INSERT INTO media_usage (fleet_id, files, bytes) VALUES (${fleetId}, 0, 0)
        ON CONFLICT (fleet_id) DO UPDATE SET files = media_usage.files
        RETURNING files, bytes`;
      const [row] = z.array(usageRow).length(1).parse(rows);
      return { files: row?.files ?? 0, bytes: Number(row?.bytes ?? 0n) };
    },
    save: async (fleetId, usage) => {
      await db.mediaUsage.update({ where: { fleetId }, data: { files: usage.files, bytes: usage.bytes } });
    },
  };
}

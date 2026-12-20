import { idSchema, mediaMetadataSchema, type FleetId, type MediaMetadata, type MessageId } from '@aeolus-fleet/common';
import { z } from 'zod';

import type { MediaFile } from '../../domain/messaging/media-file.js';
import type { MediaFileRepository, MediaUsage, MediaUsageRepository } from '../../domain/messaging/ports.js';
import type { Db } from './client.js';

const mediaFileRow = z.object({
  id: idSchema('media'),
  fleetId: idSchema('fleet'),
  shipId: idSchema('ship'),
  idempotencyKey: z.string(),
  state: z.enum(['inProgress', 'stored', 'removed']),
  contentType: z.string(),
  name: z.string().nullable(),
  bytes: z.number().int(),
  checkValue: z.string().nullable(),
  objectNumber: z.number().int(),
  startedAt: z.date(),
  storedAt: z.date().nullable(),
  firstNamedAt: z.date().nullable(),
  dataKeyId: idSchema('dataKey').nullable(),
  sealingObjectNumber: z.number().int().nullable(),
  sealingClaimedAt: z.date().nullable(),
  plainObjectNumber: z.number().int().nullable(),
  noncePrefix: z.instanceof(Uint8Array).nullable().transform((bytes) => (bytes === null ? null : new Uint8Array(bytes))),
});

function toMediaFile(row: unknown): MediaFile {
  return mediaFileRow.parse(row);
}

/** The fleet's media files whose ids a statement answered, oldest put first. */
async function filesOf(db: Db, { fleetId, found }: { fleetId: FleetId; found: unknown[] }): Promise<MediaFile[]> {
  const ids = z.array(z.object({ id: idSchema('media') })).parse(found).map((row) => row.id);
  const rows = await db.mediaFile.findMany({ where: { fleetId, id: { in: ids } }, orderBy: [{ startedAt: 'asc' }, { id: 'asc' }] });
  return rows.map(toMediaFile);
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
    findForUpdate: async (fleetId, mediaId) => {
      await db.$queryRaw`SELECT 1 FROM media_files WHERE fleet_id = ${fleetId} AND id = ${mediaId} FOR UPDATE`;
      const row = await db.mediaFile.findUnique({ where: { fleetId_id: { fleetId, id: mediaId } } });
      return row === null ? undefined : toMediaFile(row);
    },
    fleetsWithMediaToRemove: async ({ startedBefore, storedBefore }) => {
      // Across the installation, as the pass looks for its work: through
      // media_files_unfinished_idx, which holds no stored file, and
      // media_files_unnamed_idx, which holds only stored files no message named.
      const rows: unknown[] = await db.$queryRaw`
        SELECT fleet_id AS "fleetId" FROM media_files
        WHERE state <> 'stored'::media_file_state AND (state = 'removed'::media_file_state OR started_at < ${startedBefore})
        UNION
        SELECT fleet_id FROM media_files
        WHERE state = 'stored'::media_file_state AND first_named_at IS NULL AND stored_at < ${storedBefore}`;
      return z.array(z.object({ fleetId: idSchema('fleet') })).parse(rows).map((row) => row.fleetId);
    },
    takePutsInProgress: async (fleetId, { startedBefore, limit }) => {
      // SKIP LOCKED: a put committing now holds its row, and another server's pass holds the ones it takes.
      const held: unknown[] = await db.$queryRaw`
        SELECT id FROM media_files
        WHERE fleet_id = ${fleetId} AND state = 'inProgress'::media_file_state AND started_at < ${startedBefore}
        ORDER BY started_at, id LIMIT ${limit}
        FOR UPDATE SKIP LOCKED`;
      return filesOf(db, { fleetId, found: held });
    },
    findRemoved: async (fleetId, limit) => {
      // The state as a literal, so the planner sees media_files_unfinished_idx holds every row asked for.
      const found: unknown[] = await db.$queryRaw`
        SELECT id FROM media_files
        WHERE fleet_id = ${fleetId} AND state = 'removed'::media_file_state
        ORDER BY started_at, id LIMIT ${limit}`;
      return filesOf(db, { fleetId, found });
    },
    deleteRemoved: async (fleetId, mediaIds) => {
      await db.mediaFile.deleteMany({ where: { fleetId, id: { in: [...mediaIds] }, state: 'removed' } });
    },
    takeUnnamed: async (fleetId, { storedBefore, limit }) => {
      // SKIP LOCKED: a send naming the file holds its row, and keeps it.
      const held: unknown[] = await db.$queryRaw`
        SELECT id FROM media_files
        WHERE fleet_id = ${fleetId} AND state = 'stored'::media_file_state AND first_named_at IS NULL AND stored_at < ${storedBefore}
        ORDER BY stored_at, id LIMIT ${limit}
        FOR UPDATE SKIP LOCKED`;
      return filesOf(db, { fleetId, found: held });
    },
    findOfFleet: async (fleetId, limit) => {
      const rows = await db.mediaFile.findMany({ where: { fleetId }, orderBy: { id: 'asc' }, take: limit });
      return rows.map(toMediaFile);
    },
    deleteOfFleet: async (fleetId, mediaIds) => {
      const ids = [...mediaIds];
      await db.messageMedia.deleteMany({ where: { fleetId, mediaId: { in: ids } } });
      await db.mediaFile.deleteMany({ where: { fleetId, id: { in: ids } } });
    },
    toSeal: async (fleetId, limit) => {
      // The index's own predicate, so the planner sees media_files_plain_idx holds every row asked for.
      const found: unknown[] = await db.$queryRaw`
        SELECT id FROM media_files
        WHERE fleet_id = ${fleetId} AND (data_key_id IS NULL OR plain_object_number IS NOT NULL) AND state = 'stored'::media_file_state
        ORDER BY started_at, id LIMIT ${limit}`;
      return filesOf(db, { fleetId, found });
    },
    storesPlainMedia: async (fleetId) => {
      const rows: unknown[] = await db.$queryRaw`
        SELECT EXISTS (SELECT 1 FROM media_files WHERE fleet_id = ${fleetId} AND (data_key_id IS NULL OR plain_object_number IS NOT NULL)) AS "isPlain"`;
      return z.array(z.object({ isPlain: z.boolean() })).parse(rows).some((row) => row.isPlain);
    },
    withRows: async (fleetId, objects) => {
      if (objects.length === 0) return [];
      const rows = await db.mediaFile.findMany({ where: { fleetId, id: { in: objects.map((object) => object.mediaId) } }, select: { id: true, objectNumber: true } });
      return objects.filter((object) => rows.some((row) => row.id === object.mediaId && row.objectNumber === object.number));
    },
    holdNameable: async (fleetId, { shipId, mediaIds }) => {
      // Each way a ship may name a file, through its own index: it put it, a
      // message it sent names it, or a delivery that reached it names it.
      // Held shared: sends naming one file go on together, and the removal
      // pass, which skips held rows, leaves it.
      const ids = [...mediaIds];
      const rows: unknown[] = await db.$queryRaw`
        SELECT f.id FROM media_files f
        WHERE f.fleet_id = ${fleetId} AND f.state = 'stored'::media_file_state AND f.id IN (
          SELECT p.id FROM media_files p WHERE p.fleet_id = ${fleetId} AND p.id = ANY(${ids}::text[]) AND p.ship_id = ${shipId}
          UNION
          SELECT n.media_id FROM message_media n
          JOIN messages m ON m.fleet_id = n.fleet_id AND m.id = n.message_id
          WHERE n.fleet_id = ${fleetId} AND n.media_id = ANY(${ids}::text[]) AND m.sender_ship_id = ${shipId}
          UNION
          SELECT n.media_id FROM message_media n
          JOIN deliveries d ON d.fleet_id = n.fleet_id AND d.message_id = n.message_id
          WHERE n.fleet_id = ${fleetId} AND n.media_id = ANY(${ids}::text[]) AND d.reached_ship_id = ${shipId})
        FOR SHARE OF f`;
      return z.array(z.object({ id: idSchema('media') })).parse(rows).map((row) => row.id);
    },
    findNamedStored: async (fleetId, { messageId, mediaId }) => {
      const row = await db.mediaFile.findFirst({ where: { fleetId, id: mediaId, state: 'stored', names: { some: { fleetId, messageId, mediaId } } } });
      return row === null ? undefined : toMediaFile(row);
    },
    namesOf: async (fleetId, messageIds) => {
      const result = new Map<MessageId, MediaMetadata[]>();
      if (messageIds.length === 0) return result;
      const rows = await db.$queryRaw`
        SELECT n.message_id AS "messageId", f.id, f.name, f.content_type AS "contentType", f.bytes
        FROM message_media n
        JOIN media_files f ON f.fleet_id = n.fleet_id AND f.id = n.media_id
        WHERE n.fleet_id = ${fleetId} AND n.message_id = ANY(${[...messageIds]}::text[])
        ORDER BY n.message_id, n.place`;
      for (const { messageId, ...media } of z.array(mediaMetadataSchema.extend({ messageId: idSchema('message') })).parse(rows)) {
        const names = result.get(messageId) ?? [];
        names.push(media);
        result.set(messageId, names);
      }
      return result;
    },
    namedBy: async (fleetId, messageId) => {
      const names = await db.messageMedia.findMany({ where: { fleetId, messageId }, orderBy: { place: 'asc' }, select: { mediaId: true } });
      return names.map((named) => idSchema('media').parse(named.mediaId));
    },
    name: async ({ fleetId, messageId }, { mediaIds, at }) => {
      await db.messageMedia.createMany({ data: mediaIds.map((mediaId, index) => ({ fleetId, messageId, mediaId, place: index + 1 })) });
      await db.mediaFile.updateMany({ where: { fleetId, id: { in: [...mediaIds] }, firstNamedAt: null }, data: { firstNamedAt: at } });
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

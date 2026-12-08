-- A message naming media files (decision 0076, R6): one row per file, in the
-- message's order, written in the transaction that stores the message.
CREATE TABLE "message_media" (
    "fleet_id" TEXT NOT NULL,
    "message_id" TEXT NOT NULL,
    "media_id" TEXT NOT NULL,
    "place" INTEGER NOT NULL,

    CONSTRAINT "message_media_pkey" PRIMARY KEY ("fleet_id", "message_id", "place"),
    CONSTRAINT "message_media_place_check" CHECK ("place" BETWEEN 1 AND 10)
);

CREATE UNIQUE INDEX "message_media_fleet_id_message_id_media_id_key" ON "message_media"("fleet_id", "message_id", "media_id");

-- Who names a media file: for whether a ship may name it, and in time whether a kept message still does.
CREATE INDEX "message_media_fleet_id_media_id_idx" ON "message_media"("fleet_id", "media_id");

ALTER TABLE "message_media" ADD CONSTRAINT "message_media_fleet_id_fkey" FOREIGN KEY ("fleet_id") REFERENCES "fleets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "message_media" ADD CONSTRAINT "message_media_fleet_id_message_id_fkey" FOREIGN KEY ("fleet_id", "message_id") REFERENCES "messages"("fleet_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "message_media" ADD CONSTRAINT "message_media_fleet_id_media_id_fkey" FOREIGN KEY ("fleet_id", "media_id") REFERENCES "media_files"("fleet_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- When a message first named a media file: the pass removes a file no message named for 24 hours (R11).
ALTER TABLE "media_files" ADD COLUMN "first_named_at" TIMESTAMPTZ(3);

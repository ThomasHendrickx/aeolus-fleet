-- Media files and each fleet's media usage (decision 0076).
CREATE TYPE "media_file_state" AS ENUM ('inProgress', 'stored');

CREATE TABLE "media_files" (
    "id" TEXT NOT NULL,
    "fleet_id" TEXT NOT NULL,
    "ship_id" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "state" "media_file_state" NOT NULL,
    "content_type" TEXT NOT NULL,
    "name" TEXT,
    "bytes" INTEGER NOT NULL,
    "check_value" TEXT,
    "object_number" INTEGER NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "stored_at" TIMESTAMPTZ(3),

    CONSTRAINT "media_files_pkey" PRIMARY KEY ("id"),
    -- A stored media file has its check value and the time it was stored.
    CONSTRAINT "media_files_stored_check" CHECK ("state" <> 'stored' OR ("check_value" IS NOT NULL AND "stored_at" IS NOT NULL))
);

CREATE TABLE "media_usage" (
    "fleet_id" TEXT NOT NULL,
    "files" INTEGER NOT NULL,
    "bytes" BIGINT NOT NULL,

    CONSTRAINT "media_usage_pkey" PRIMARY KEY ("fleet_id"),
    CONSTRAINT "media_usage_not_negative_check" CHECK ("files" >= 0 AND "bytes" >= 0)
);

CREATE UNIQUE INDEX "media_files_fleet_id_id_key" ON "media_files"("fleet_id", "id");

-- One stored media file per ship and idempotency key, beside that key's puts in progress.
CREATE UNIQUE INDEX "media_files_stored_key" ON "media_files"("fleet_id", "ship_id", "idempotency_key") WHERE (state = 'stored'::media_file_state);

CREATE INDEX "media_files_fleet_id_ship_id_idempotency_key_idx" ON "media_files"("fleet_id", "ship_id", "idempotency_key");

ALTER TABLE "media_files" ADD CONSTRAINT "media_files_fleet_id_fkey" FOREIGN KEY ("fleet_id") REFERENCES "fleets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "media_files" ADD CONSTRAINT "media_files_fleet_id_ship_id_fkey" FOREIGN KEY ("fleet_id", "ship_id") REFERENCES "ships"("fleet_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "media_usage" ADD CONSTRAINT "media_usage_fleet_id_fkey" FOREIGN KEY ("fleet_id") REFERENCES "fleets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

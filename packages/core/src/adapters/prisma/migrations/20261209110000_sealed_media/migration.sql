-- A media file in a sealed fleet (decision 0076, R17): the data key its
-- object is sealed under and the random prefix of its chunks' nonces, both
-- null for a file stored plain.
ALTER TABLE "media_files" ADD COLUMN "data_key_id" TEXT, ADD COLUMN "nonce_prefix" BYTEA;

-- The object number the sealing pass claimed to write a plain file's sealed
-- object under: each attempt its own, so two passes never write one object.
ALTER TABLE "media_files" ADD COLUMN "sealing_object_number" INTEGER, ADD COLUMN "sealing_claimed_at" TIMESTAMPTZ(3);

-- Once the pass swapped a file to its sealed object, the plain object still
-- to delete: the fleet reads sealed only once none is left.
ALTER TABLE "media_files" ADD COLUMN "plain_object_number" INTEGER;

ALTER TABLE "media_files" ADD CONSTRAINT "media_files_sealed_check" CHECK (("data_key_id" IS NULL) = ("nonce_prefix" IS NULL));

ALTER TABLE "media_files" ADD CONSTRAINT "media_files_fleet_id_data_key_id_fkey" FOREIGN KEY ("fleet_id", "data_key_id") REFERENCES "data_keys"("fleet_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The media files that may leave a plain object in a sealing fleet: not
-- sealed, in any state, or sealed with their plain object still to delete.
CREATE INDEX "media_files_plain_idx" ON "media_files"("fleet_id", "started_at") WHERE (data_key_id IS NULL OR plain_object_number IS NOT NULL);

-- The data key's foreign key, checked through an index when a data key goes with its fleet.
CREATE INDEX "media_files_fleet_id_data_key_id_idx" ON "media_files"("fleet_id", "data_key_id");

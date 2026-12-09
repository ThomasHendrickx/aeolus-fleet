-- A media file in a sealed fleet (decision 0076, R17): the data key its
-- object is sealed under and the random prefix of its chunks' nonces, both
-- null for a file stored plain.
ALTER TABLE "media_files" ADD COLUMN "data_key_id" TEXT, ADD COLUMN "nonce_prefix" BYTEA;

-- The object number the sealing pass claimed to write a plain file's sealed
-- object under: each attempt its own, so two passes never write one object.
ALTER TABLE "media_files" ADD COLUMN "sealing_object_number" INTEGER;

ALTER TABLE "media_files" ADD CONSTRAINT "media_files_sealed_check" CHECK (("data_key_id" IS NULL) = ("nonce_prefix" IS NULL));

ALTER TABLE "media_files" ADD CONSTRAINT "media_files_fleet_id_data_key_id_fkey" FOREIGN KEY ("fleet_id", "data_key_id") REFERENCES "data_keys"("fleet_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The stored media files a sealing fleet still holds plain, for the sealing pass.
CREATE INDEX "media_files_plain_idx" ON "media_files"("fleet_id", "stored_at") WHERE (state = 'stored'::media_file_state AND data_key_id IS NULL);

-- The data key's foreign key, checked through an index when a data key goes with its fleet.
CREATE INDEX "media_files_fleet_id_data_key_id_idx" ON "media_files"("fleet_id", "data_key_id");

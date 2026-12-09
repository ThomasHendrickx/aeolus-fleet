-- The stored media files no message named (decision 0076, R11): by when they
-- were stored, so the maintenance pass finds the ones unnamed for 24 hours
-- among a fleet's named files. A file leaves it once a message names it.
CREATE INDEX "media_files_unnamed_idx" ON "media_files"("fleet_id", "stored_at") WHERE (state = 'stored'::media_file_state AND first_named_at IS NULL);

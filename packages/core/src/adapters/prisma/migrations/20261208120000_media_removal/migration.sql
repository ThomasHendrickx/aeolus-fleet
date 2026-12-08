-- A media file marked removed (decision 0076, R12): its row stays until its
-- object is deleted from the media store, so no object is left without one.
ALTER TYPE "media_file_state" ADD VALUE 'removed';

-- The media files the maintenance pass has work in (R11): puts in progress
-- by when they started, and media files marked removed. Never a stored one.
CREATE INDEX "media_files_unfinished_idx" ON "media_files"("fleet_id", "started_at") WHERE (state <> 'stored'::media_file_state);

-- How a fleet sets its media storage limit, the bytes of media it may hold
-- (decision 0076): its own (null for no limit, 0 for no media), or the
-- installation default when not set. Bytes pass what a 32 bit column holds.
ALTER TABLE "fleets" ADD COLUMN "media_storage_limit_set" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "media_storage_limit" BIGINT;

-- The installation's default for it, null for no limit.
ALTER TABLE "installation_settings" ADD COLUMN "default_media_storage_limit" BIGINT;

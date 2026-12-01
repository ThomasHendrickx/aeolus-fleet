ALTER TABLE crew_requests ADD COLUMN approvals JSONB;
ALTER TYPE activity_kind ADD VALUE 'asked';
ALTER TYPE activity_kind ADD VALUE 'answered';

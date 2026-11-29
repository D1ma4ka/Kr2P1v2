-- Keep independent catalogue exclusions and attendance after the reviewing account is erased.
ALTER TABLE barcode_exclusions ALTER COLUMN moderator_id DROP NOT NULL;
ALTER TABLE local_badge_attendance ALTER COLUMN verified_by DROP NOT NULL;
CREATE INDEX account_deletion_due ON account_deletion_requests(erase_after) WHERE completed_at IS NULL;
CREATE TABLE erasure_media_queue (
  storage_key text PRIMARY KEY CHECK(storage_key ~ '^[0-9a-f-]{36}-(original|thumbnail)\.jpg$')
);
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='krapiva_app') THEN
    REVOKE ALL ON erasure_media_queue FROM krapiva_app;
  END IF;
END $$;

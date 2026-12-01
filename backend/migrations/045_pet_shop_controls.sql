ALTER TABLE kra_economy
 ADD COLUMN allow_checkin boolean NOT NULL DEFAULT true,
 ADD COLUMN allow_saved_venue boolean NOT NULL DEFAULT true,
 ADD COLUMN allow_wishlist boolean NOT NULL DEFAULT true;

ALTER TABLE kra_item_definitions
 ADD COLUMN archived_at timestamptz,
 ADD COLUMN event_id uuid REFERENCES discovery_events(id),
 ADD COLUMN required_client_build integer CHECK (required_client_build BETWEEN 1 AND 999999999),
 ADD CHECK (required_client_build IS NULL OR NOT enabled);

DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='krapiva_app') THEN
  REVOKE UPDATE,DELETE ON kra_economy FROM krapiva_app;
  GRANT INSERT ON kra_economy TO krapiva_app;
  GRANT UPDATE(name,personality,enabled) ON kra_pet_definitions TO krapiva_app;
  GRANT UPDATE(archived_at) ON kra_item_definitions TO krapiva_app;
 END IF;
END $$;

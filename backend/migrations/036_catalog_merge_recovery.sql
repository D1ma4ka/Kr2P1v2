CREATE TABLE admin_catalog_merges (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 source_id uuid NOT NULL REFERENCES beer_positions(id),
 target_id uuid NOT NULL REFERENCES beer_positions(id),
 snapshot jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 restored_at timestamptz,
 CHECK (source_id<>target_id)
);
CREATE UNIQUE INDEX admin_catalog_merges_pending ON admin_catalog_merges(source_id) WHERE restored_at IS NULL;

-- The panel publishes verified artwork. Runtime access permits adding content hashes
-- while existing bytes and animation definitions stay protected against replacement.
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='krapiva_app') THEN
  GRANT INSERT ON kra_art TO krapiva_app;
 END IF;
END $$;

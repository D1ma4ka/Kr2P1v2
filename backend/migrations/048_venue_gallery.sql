CREATE TABLE venue_photos (
 venue_id uuid NOT NULL REFERENCES venues(id),
 media_id uuid NOT NULL UNIQUE REFERENCES media_assets(id),
 sort_order integer NOT NULL CHECK (sort_order>0),
 source text NOT NULL CHECK (length(btrim(source)) BETWEEN 1 AND 1000),
 hidden_at timestamptz,
 PRIMARY KEY(venue_id,media_id),
 UNIQUE(venue_id,sort_order)
);

DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='krapiva_app') THEN
  REVOKE UPDATE,DELETE ON venue_photos FROM krapiva_app;
  GRANT SELECT,INSERT,UPDATE(hidden_at) ON venue_photos TO krapiva_app;
 END IF;
END $$;

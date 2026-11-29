ALTER TABLE beer_positions ADD COLUMN duplicate_of uuid REFERENCES beer_positions(id) ON DELETE SET NULL;
ALTER TABLE beer_positions ADD COLUMN community_note text;
ALTER TABLE breweries ADD COLUMN address text;
ALTER TABLE breweries ADD COLUMN website text;
ALTER TABLE breweries ADD COLUMN duplicate_of uuid REFERENCES breweries(id) ON DELETE SET NULL;
ALTER TABLE venues ADD COLUMN opening_hours text;
ALTER TABLE venues ADD COLUMN contacts text;
ALTER TABLE venues ADD COLUMN menu_notice text;
ALTER TABLE venues ADD COLUMN duplicate_of uuid REFERENCES venues(id) ON DELETE SET NULL;

CREATE TABLE catalog_corrections (
 id uuid PRIMARY KEY,
 submitter_id uuid REFERENCES users(id) ON DELETE SET NULL,
 target_type text NOT NULL CHECK (target_type IN ('position','brewery','venue','menu','barcode')),
 target_key text NOT NULL CHECK (length(target_key) BETWEEN 1 AND 36),
 target_label text NOT NULL,
 field text NOT NULL,
 before_value jsonb NOT NULL,
 proposed_value text NOT NULL,
 comment text,
 source_url text,
 evidence_id uuid REFERENCES media_assets(id) ON DELETE SET NULL,
 rights_confirmed boolean NOT NULL DEFAULT false,
 fingerprint text NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected','needs_info')),
 version integer NOT NULL DEFAULT 1 CHECK (version > 0),
 decision text,
 applied_change jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX catalog_corrections_owner ON catalog_corrections (submitter_id,created_at DESC,id DESC);
CREATE INDEX catalog_corrections_queue ON catalog_corrections (status,created_at DESC,id DESC);
CREATE UNIQUE INDEX catalog_corrections_duplicate ON catalog_corrections(submitter_id,fingerprint)
 WHERE status IN ('pending','needs_info');

CREATE TABLE catalog_correction_history (
 correction_id uuid NOT NULL REFERENCES catalog_corrections(id) ON DELETE CASCADE,
 version integer NOT NULL,
 actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
 action text NOT NULL CHECK (action IN ('submitted','accepted','rejected','needs_info','restored','clarified')),
 note text,
 changes jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (correction_id,version)
);

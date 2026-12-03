ALTER TABLE platform_settings ADD COLUMN business_menu_import boolean NOT NULL DEFAULT false;

CREATE TABLE business_menu_imports (
 business_id uuid NOT NULL REFERENCES business_verification_reviews(id) ON DELETE CASCADE,
 id uuid NOT NULL,
 actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
 filename text NOT NULL CHECK(length(filename) BETWEEN 1 AND 120),
 mode text NOT NULL CHECK(mode IN ('append','update','replace')),
 checksum text NOT NULL CHECK(checksum ~ '^[0-9a-f]{64}$'),
 imported integer NOT NULL CHECK(imported BETWEEN 1 AND 250),
 revision integer NOT NULL CHECK(revision>0),
 previous_draft jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 rolled_back_revision integer,
 PRIMARY KEY (business_id,id)
);
CREATE INDEX business_menu_imports_history ON business_menu_imports(business_id,created_at DESC,id);

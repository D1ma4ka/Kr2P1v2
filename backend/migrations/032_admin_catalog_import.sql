CREATE TABLE admin_catalog_imports (
 id uuid PRIMARY KEY,
 digest char(64) NOT NULL,
 admin_id uuid NOT NULL REFERENCES admin_accounts(id),
 count integer NOT NULL CHECK (count BETWEEN 1 AND 20000),
 applied_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 rolled_back_at timestamptz
);
ALTER TABLE beer_positions ADD COLUMN admin_import_id uuid REFERENCES admin_catalog_imports(id);
CREATE INDEX beer_positions_admin_import ON beer_positions(admin_import_id) WHERE admin_import_id IS NOT NULL;

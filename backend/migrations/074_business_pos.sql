ALTER TABLE platform_settings ADD COLUMN business_pos boolean NOT NULL DEFAULT false;
ALTER TABLE business_plan_versions ADD COLUMN pos_sync boolean NOT NULL DEFAULT false;
UPDATE business_plan_versions SET pos_sync=true WHERE code='trial' AND version=1;

CREATE TABLE business_pos_integrations (
 id uuid PRIMARY KEY,
 business_id uuid NOT NULL REFERENCES business_verification_reviews(id) ON DELETE CASCADE,
 provider text NOT NULL CHECK(provider IN ('file','fixture','iiko','rkeeper','quickresto')),
 enabled boolean NOT NULL DEFAULT false,
 version integer NOT NULL DEFAULT 1,
 encrypted_credentials bytea CHECK(octet_length(encrypted_credentials) BETWEEN 29 AND 4125),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(business_id,provider),
 UNIQUE(id,business_id)
);
CREATE TABLE business_pos_mappings (
 integration_id uuid NOT NULL REFERENCES business_pos_integrations(id) ON DELETE CASCADE,
 external_id text NOT NULL CHECK(length(btrim(external_id)) BETWEEN 1 AND 120),
 position_id uuid NOT NULL REFERENCES beer_positions(id),
 PRIMARY KEY(integration_id,external_id),
 UNIQUE(integration_id,position_id)
);
CREATE TABLE business_pos_runs (
 id uuid PRIMARY KEY,
 integration_id uuid NOT NULL,
 business_id uuid NOT NULL,
 mode text NOT NULL CHECK(mode IN ('availability','assortment')),
 state text NOT NULL CHECK(state IN ('prepared','conflict','applied')),
 source jsonb NOT NULL,
 details jsonb NOT NULL,
 checksum text NOT NULL CHECK(checksum ~ '^[0-9a-f]{64}$'),
 draft_revision integer NOT NULL,
 applied_revision integer,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(integration_id,business_id) REFERENCES business_pos_integrations(id,business_id) ON DELETE CASCADE
);
CREATE INDEX business_pos_runs_history ON business_pos_runs(integration_id,created_at DESC,id);

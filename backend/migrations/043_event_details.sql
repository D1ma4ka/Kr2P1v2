ALTER TABLE discovery_events ALTER COLUMN venue_id DROP NOT NULL,
 ADD COLUMN brewery_id uuid REFERENCES breweries(id),
 ADD COLUMN address_override text CHECK (length(address_override)<=1000),
 ADD COLUMN minimum_age smallint CHECK (minimum_age BETWEEN 18 AND 99),
 ADD COLUMN available_from timestamptz,
 ADD COLUMN available_until timestamptz,
 ADD COLUMN collection_item_id text REFERENCES kra_item_definitions(id),
 ADD COLUMN image_asset_id uuid REFERENCES media_assets(id),
 ADD COLUMN image_source text,
 ADD CHECK (venue_id IS NOT NULL OR brewery_id IS NOT NULL),
 ADD CHECK (available_from IS NULL OR available_until IS NULL OR available_until>available_from);
CREATE INDEX discovery_events_brewery ON discovery_events(brewery_id,starts_at,id) WHERE published;

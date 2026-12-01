ALTER TABLE venue_menu_items ADD COLUMN hidden boolean NOT NULL DEFAULT false;
ALTER TABLE breweries ADD COLUMN business_profile_version integer NOT NULL DEFAULT 1;
ALTER TABLE venues ADD COLUMN business_website text CHECK(length(business_website)<=1000);

CREATE TABLE business_menu_history (
 business_id uuid NOT NULL REFERENCES business_verification_reviews(id) ON DELETE CASCADE,
 revision integer NOT NULL,
 action text NOT NULL CHECK(action IN ('saved','published')),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(business_id,revision,action)
);

ALTER TABLE media_assets DROP CONSTRAINT media_assets_check;
ALTER TABLE media_assets ADD COLUMN business_owner_id uuid REFERENCES business_verification_reviews(id);
ALTER TABLE media_assets ADD CHECK(num_nonnulls(owner_id,admin_owner_id,business_owner_id)=1);
CREATE INDEX media_assets_business_owner ON media_assets(business_owner_id,created_at) WHERE business_owner_id IS NOT NULL;

CREATE TABLE business_brewery_photos (
 brewery_id uuid NOT NULL REFERENCES breweries(id),
 media_id uuid NOT NULL UNIQUE REFERENCES media_assets(id),
 PRIMARY KEY(brewery_id,media_id)
);

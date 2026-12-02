ALTER TABLE user_profiles
 ADD COLUMN intro_eligible boolean NOT NULL DEFAULT false,
 ADD COLUMN intro_completed_version smallint NOT NULL DEFAULT 0 CHECK (intro_completed_version>=0),
 ADD COLUMN preferred_style_ids uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(preferred_style_ids)<=5),
 ADD COLUMN discovery_city_id integer CHECK (discovery_city_id>0),
 ADD COLUMN discovery_city_name text CHECK (length(discovery_city_name) BETWEEN 1 AND 120),
 ADD CHECK ((discovery_city_id IS NULL)=(discovery_city_name IS NULL));

ALTER TABLE user_profiles ALTER COLUMN intro_eligible SET DEFAULT true;

ALTER TABLE platform_settings
 ADD COLUMN experience_training boolean NOT NULL DEFAULT false;

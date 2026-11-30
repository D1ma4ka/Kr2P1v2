ALTER TABLE breweries ADD COLUMN social_links jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(social_links)='object');
ALTER TABLE venues
 ADD COLUMN description text CHECK (length(description)<=5000),
 ADD COLUMN social_links jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(social_links)='object'),
 ADD COLUMN operating_state text NOT NULL DEFAULT 'unknown'
  CHECK (operating_state IN ('unknown','open','temporary_closed','closed'));

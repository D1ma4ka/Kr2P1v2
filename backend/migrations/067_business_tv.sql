ALTER TABLE platform_settings ADD COLUMN business_tv boolean NOT NULL DEFAULT false;

CREATE TABLE business_tv_settings (
 venue_id uuid PRIMARY KEY REFERENCES venues(id) ON DELETE CASCADE,
 revision integer NOT NULL CHECK(revision>0),
 enabled boolean NOT NULL,
 orientation text NOT NULL CHECK(orientation IN ('landscape','portrait')),
 resolution text NOT NULL CHECK(resolution IN ('1080p','2160p')),
 theme text NOT NULL CHECK(theme IN ('light','dark')),
 interval_seconds integer NOT NULL CHECK(interval_seconds BETWEEN 5 AND 120),
 show_prices boolean NOT NULL
);

CREATE TABLE platform_settings (
 version integer PRIMARY KEY CHECK(version>0),
 social boolean NOT NULL,
 pets boolean NOT NULL,
 nearby boolean NOT NULL,
 minimum integer NOT NULL CHECK(minimum>=0),
 recommended integer NOT NULL CHECK(recommended>=minimum),
 created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO platform_settings(version,social,pets,nearby,minimum,recommended) VALUES(1,true,true,true,0,0);

CREATE TABLE platform_announcements (
 id uuid PRIMARY KEY,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 140),
 body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 3500),
 required boolean NOT NULL,
 audience text NOT NULL CHECK(audience IN ('all','verified','recent')),
 state text NOT NULL CHECK(state IN ('draft','published','cancelled')),
 starts_at timestamptz NOT NULL,
 ends_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(ends_at IS NULL OR ends_at>starts_at)
);
CREATE INDEX platform_announcements_active ON platform_announcements(starts_at DESC,id) WHERE state='published';

CREATE TABLE platform_announcement_preferences (
 user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 enabled boolean NOT NULL
);

ALTER TABLE platform_settings
 ADD COLUMN customer_support boolean NOT NULL DEFAULT false;

CREATE TABLE support_reports (
 id uuid PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES user_profiles(user_id) ON DELETE CASCADE,
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 120),
 category text NOT NULL CHECK(category IN ('account','catalog','diary','social','pet','other')),
 details text NOT NULL CHECK(length(btrim(details)) BETWEEN 1 AND 4000),
 diagnostics jsonb,
 screenshot_id uuid UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 status text NOT NULL DEFAULT 'new' CHECK(status IN ('new','reviewing','confirmed','working','fixed','needs_info','closed')),
 priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','critical')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 FOREIGN KEY(screenshot_id,user_id) REFERENCES media_assets(id,owner_id)
);
CREATE INDEX support_reports_owner ON support_reports(user_id,created_at DESC,id);
CREATE INDEX support_reports_period ON support_reports(created_at DESC,id);

CREATE TABLE support_failure_events (
 id uuid PRIMARY KEY,
 fingerprint char(64) NOT NULL,
 device_hash char(64) NOT NULL,
 kind text NOT NULL CHECK(kind IN ('crash','anr','network','operation','loading')),
 section text NOT NULL,
 app_version text NOT NULL,
 os_version text NOT NULL,
 exception_type text,
 frames jsonb NOT NULL,
 received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX support_failure_events_period ON support_failure_events(received_at DESC,fingerprint);

CREATE TABLE support_failure_review (
 fingerprint char(64) PRIMARY KEY,
 status text NOT NULL DEFAULT 'new' CHECK(status IN ('new','reviewing','confirmed','working','fixed','needs_info','closed')),
 priority text NOT NULL CHECK(priority IN ('low','normal','high','critical')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0)
);

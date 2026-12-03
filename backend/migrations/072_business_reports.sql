ALTER TABLE platform_settings ADD COLUMN business_reports boolean NOT NULL DEFAULT false;

CREATE TABLE business_menu_view_epoch (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 first_day date NOT NULL
);
CREATE TABLE business_menu_view_days (
 venue_id uuid NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
 day date NOT NULL,
 views integer NOT NULL CHECK(views>=0),
 PRIMARY KEY(venue_id,day)
);
CREATE TABLE business_menu_view_visitors (
 venue_id uuid NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
 day date NOT NULL,
 visitor_hash text NOT NULL CHECK(visitor_hash ~ '^[0-9a-f]{64}$'),
 PRIMARY KEY(venue_id,day,visitor_hash)
);
CREATE INDEX business_menu_visitor_expiration ON business_menu_view_visitors(day);

CREATE TABLE business_report_preferences (
 business_id uuid NOT NULL REFERENCES business_verification_reviews(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 enabled boolean NOT NULL DEFAULT false,
 cadence text NOT NULL CHECK(cadence IN ('weekly','monthly')),
 send_time text NOT NULL CHECK(send_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
 timezone text NOT NULL,
 next_send_at timestamptz,
 version integer NOT NULL DEFAULT 1,
 PRIMARY KEY(business_id,user_id)
);
CREATE INDEX business_report_preferences_due ON business_report_preferences(next_send_at) WHERE enabled;

CREATE TABLE business_report_deliveries (
 id uuid PRIMARY KEY,
 business_id uuid NOT NULL REFERENCES business_verification_reviews(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 preference_version integer NOT NULL,
 cadence text NOT NULL CHECK(cadence IN ('weekly','monthly')),
 period_from date NOT NULL,
 period_to date NOT NULL,
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','sending','sent','failed','skipped','uncertain')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 4),
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(business_id,user_id,cadence,period_from)
);
CREATE INDEX business_report_deliveries_due ON business_report_deliveries(next_attempt_at) WHERE state='queued';

ALTER TABLE platform_job_status DROP CONSTRAINT platform_job_status_name_check;
ALTER TABLE platform_job_status ADD CHECK(name IN ('account_erasure','business_publications','business_reports'));

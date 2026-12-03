ALTER TABLE platform_settings ADD COLUMN business_scheduling boolean NOT NULL DEFAULT false;

CREATE TABLE business_publication_timezones (
 business_id uuid PRIMARY KEY REFERENCES business_verification_reviews(id) ON DELETE CASCADE,
 timezone text NOT NULL CHECK(length(timezone) BETWEEN 1 AND 100)
);

CREATE TABLE business_scheduled_posts (
 post_id uuid PRIMARY KEY REFERENCES business_posts(id) ON DELETE CASCADE,
 business_id uuid NOT NULL REFERENCES business_verification_reviews(id) ON DELETE CASCADE,
 requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
 state text NOT NULL CHECK(state IN ('scheduled','pending_review','published','cancelled','failed')),
 timezone text NOT NULL,
 due_at timestamptz NOT NULL,
 next_attempt_at timestamptz NOT NULL,
 post_version integer NOT NULL,
 version integer NOT NULL DEFAULT 1,
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 6),
 last_error text,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX business_scheduled_posts_due ON business_scheduled_posts(next_attempt_at,post_id) WHERE state='scheduled';
CREATE INDEX business_scheduled_posts_org ON business_scheduled_posts(business_id,due_at,post_id);

ALTER TABLE platform_job_status DROP CONSTRAINT platform_job_status_name_check;
ALTER TABLE platform_job_status ADD CHECK(name IN ('account_erasure','business_publications'));

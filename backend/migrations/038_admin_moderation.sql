ALTER TABLE users
 ADD COLUMN access_restricted_until timestamptz,
 ADD COLUMN publishing_restricted_until timestamptz,
 ADD COLUMN restriction_version integer NOT NULL DEFAULT 1 CHECK (restriction_version > 0);

ALTER TABLE reports
 ADD COLUMN priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','urgent')),
 ADD COLUMN assigned_admin_id uuid REFERENCES admin_accounts(id);

CREATE INDEX reports_assignment ON reports(assigned_admin_id,created_at,id) WHERE status='pending';

CREATE TABLE moderation_notices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 title text NOT NULL,
 body text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX moderation_notices_user ON moderation_notices(user_id,created_at DESC,id);

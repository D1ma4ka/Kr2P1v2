CREATE TABLE admin_accounts (
 id uuid PRIMARY KEY,
 login text NOT NULL UNIQUE CHECK (login ~ '^[a-z0-9][a-z0-9_.-]{2,47}$'),
 role text NOT NULL CHECK (role IN ('super_admin','administrator','moderator','content_manager','analyst')),
 password_hash text NOT NULL,
 totp_secret text NOT NULL,
 last_totp_step bigint NOT NULL DEFAULT -1,
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE admin_sessions (
 token_hash char(64) PRIMARY KEY,
 admin_id uuid NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz
);
CREATE INDEX admin_sessions_account ON admin_sessions(admin_id);
CREATE INDEX admin_sessions_expiry ON admin_sessions(expires_at);

CREATE TABLE admin_attempts (
 kind text NOT NULL,
 subject char(64) NOT NULL,
 window_no bigint NOT NULL,
 attempts smallint NOT NULL,
 PRIMARY KEY (kind, subject, window_no)
);
CREATE INDEX admin_attempts_expiry ON admin_attempts(window_no);

CREATE TABLE platform_maintenance (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 enabled boolean NOT NULL DEFAULT false,
 previous_enabled boolean,
 version integer NOT NULL DEFAULT 1 CHECK (version > 0),
 changed_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO platform_maintenance DEFAULT VALUES;

ALTER TABLE audit_events
 ADD COLUMN admin_actor_id uuid REFERENCES admin_accounts(id),
 ADD COLUMN admin_role text,
 ADD COLUMN admin_result text CHECK (admin_result IN ('success','denied')),
 ADD COLUMN before_value jsonb,
 ADD COLUMN after_value jsonb,
 ADD CHECK (NOT (actor_id IS NOT NULL AND admin_actor_id IS NOT NULL));
CREATE INDEX audit_admin_recent ON audit_events(created_at DESC,id DESC) WHERE admin_result IS NOT NULL;

-- Existing user erasure still manages legacy rows. Administrative events are append-only.
CREATE FUNCTION protect_admin_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.admin_result IS NOT NULL THEN
   RAISE EXCEPTION 'Administrative audit events are append-only';
 END IF;
 IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
 IF NEW.admin_result IS NOT NULL THEN
   RAISE EXCEPTION 'Administrative audit events must be inserted';
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER protect_admin_audit BEFORE UPDATE OR DELETE ON audit_events
 FOR EACH ROW EXECUTE FUNCTION protect_admin_audit();

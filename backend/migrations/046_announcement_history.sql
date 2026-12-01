ALTER TABLE platform_announcements ADD COLUMN kind text NOT NULL DEFAULT 'custom'
 CHECK (kind IN ('custom','maintenance','release','rules','feature','event'));

CREATE TABLE platform_announcement_deliveries (
 announcement_id uuid NOT NULL REFERENCES platform_announcements(id) ON DELETE CASCADE,
 version integer NOT NULL CHECK (version>0),
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 PRIMARY KEY(announcement_id,version,user_id)
);
CREATE INDEX platform_announcement_deliveries_user ON platform_announcement_deliveries(user_id);
CREATE INDEX audit_announcement_history ON audit_events(entity_id,id DESC)
 WHERE entity_type='announcement' AND admin_result='success';

DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='krapiva_app') THEN
  GRANT SELECT,INSERT ON platform_announcement_deliveries TO krapiva_app;
 END IF;
END $$;

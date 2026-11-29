ALTER TABLE user_profiles ADD COLUMN checkin_tagging TEXT NOT NULL DEFAULT 'friends'
  CHECK (checkin_tagging IN ('friends','none'));

CREATE TABLE checkin_companions (
  checkin_id UUID NOT NULL,
  author_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected','removed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (checkin_id,user_id),
  FOREIGN KEY (checkin_id,author_id) REFERENCES checkins(id,user_id) ON DELETE CASCADE,
  CHECK (author_id <> user_id)
);
CREATE INDEX checkin_companions_inbox ON checkin_companions (user_id,created_at DESC,checkin_id DESC)
  WHERE status IN ('pending','accepted');
CREATE INDEX checkin_companions_pairs ON checkin_companions (author_id,user_id);

CREATE FUNCTION remove_blocked_checkin_companions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM checkin_companions
  WHERE (author_id=NEW.blocker_id AND user_id=NEW.blocked_id)
     OR (author_id=NEW.blocked_id AND user_id=NEW.blocker_id);
  RETURN NEW;
END;
$$;
CREATE TRIGGER remove_blocked_checkin_companions AFTER INSERT ON user_blocks
  FOR EACH ROW EXECUTE FUNCTION remove_blocked_checkin_companions();

CREATE FUNCTION remove_deleted_checkin_companions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM checkin_companions WHERE checkin_id=NEW.id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER remove_deleted_checkin_companions AFTER UPDATE OF deleted_at ON checkins
  FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
  EXECUTE FUNCTION remove_deleted_checkin_companions();

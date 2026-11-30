-- Existing rows already use "like" and retain their original timestamps.
ALTER TABLE reactions
 DROP CONSTRAINT reactions_pkey,
 DROP CONSTRAINT reactions_type_check,
 ADD PRIMARY KEY (actor_user_id, checkin_id),
 ADD CONSTRAINT reactions_type_check CHECK (type IN ('toast','fire','like','curious','laugh'));
DROP INDEX reactions_checkin;
CREATE INDEX reactions_checkin_page ON reactions(checkin_id, created_at DESC, actor_user_id DESC);

ALTER TABLE user_profiles ADD COLUMN reaction_notifications boolean NOT NULL DEFAULT true;

-- One first notification per actor/check-in, even after the actor changes or removes the reaction.
CREATE TABLE checkin_reaction_notices (
 checkin_id uuid NOT NULL REFERENCES checkins(id) ON DELETE CASCADE,
 actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (checkin_id, actor_user_id)
);
CREATE INDEX checkin_reaction_notices_actor ON checkin_reaction_notices(actor_user_id);
CREATE INDEX checkin_reaction_notices_recent ON checkin_reaction_notices(checkin_id, created_at DESC);

CREATE FUNCTION clear_deleted_checkin_reactions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 DELETE FROM reactions WHERE checkin_id=NEW.id;
 DELETE FROM checkin_reaction_notices WHERE checkin_id=NEW.id;
 RETURN NEW;
END $$;

CREATE TRIGGER checkin_reactions_on_delete BEFORE UPDATE OF deleted_at ON checkins
 FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
 EXECUTE FUNCTION clear_deleted_checkin_reactions();

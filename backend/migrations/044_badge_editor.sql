ALTER TABLE badge_rules
 ADD COLUMN editor_rule boolean NOT NULL DEFAULT false,
 ADD COLUMN category text CHECK (category IN ('social','exploration','collection','memorial','event','partner','catalog')),
 ADD COLUMN rarity text NOT NULL DEFAULT 'common' CHECK (rarity IN ('common','uncommon','rare','epic','legendary','exclusive')),
 ADD COLUMN starts_at timestamptz,
 ADD COLUMN ends_at timestamptz,
 ADD COLUMN hidden boolean NOT NULL DEFAULT false,
 ADD COLUMN partner_reward_id text REFERENCES kra_partner_rewards(id),
 ADD COLUMN image_asset_id uuid REFERENCES media_assets(id),
 ADD COLUMN image_source text,
 ADD CHECK (NOT editor_rule OR (
  category IS NOT NULL AND starts_at IS NOT NULL AND ends_at IS NOT NULL AND ends_at>starts_at
  AND metric IN ('friendships','breweries','collection','anniversary','partner_redemption','contributions')
  AND ((metric='partner_redemption')=(partner_reward_id IS NOT NULL))));

CREATE TABLE badge_editor_versions (
 rule_id uuid NOT NULL REFERENCES badge_rules(id),
 version integer NOT NULL CHECK (version>0),
 snapshot jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (rule_id,version)
);
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='krapiva_app') THEN
  REVOKE UPDATE,DELETE ON badge_editor_versions FROM krapiva_app;
 END IF;
END $$;

-- Built-in achievements retain their original rules and revocation behaviour.
CREATE OR REPLACE FUNCTION reconcile_badges(uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(uid::text,220027));
 WITH mine AS (
  SELECT c.*,r.style_id,b.id AS brewery_id
  FROM checkins c JOIN beer_positions bp ON bp.id=c.position_id
  JOIN beer_releases r ON r.id=bp.release_id JOIN breweries b ON b.id=r.brewery_id
  JOIN users u ON u.id=c.user_id
  WHERE c.user_id=uid AND c.deleted_at IS NULL AND c.hidden_at IS NULL
   AND u.status='active' AND bp.status='verified' AND b.verification_status='verified'
 ), metrics AS (
  SELECT jsonb_build_object(
   'checkins',count(*),'positions',count(DISTINCT position_id),'styles',count(DISTINCT style_id),
   'breweries',count(DISTINCT brewery_id),
   'notes',count(DISTINCT position_id) FILTER(WHERE length(btrim(body))>0),
   'photos',count(DISTINCT position_id) FILTER(WHERE EXISTS(SELECT 1 FROM checkin_media cm JOIN media_assets ma ON ma.id=cm.media_id WHERE cm.checkin_id=mine.id AND ma.deleted_at IS NULL AND ma.moderation_status<>'hidden')),
   'venues',count(DISTINCT venue_id) FILTER(WHERE EXISTS(SELECT 1 FROM venues v WHERE v.id=venue_id AND v.status='verified'))
  ) AS facts FROM mine
 ), progress AS (
  SELECT r.*,CASE WHEN r.metric='local_attendance' THEN
    CASE WHEN EXISTS (
     SELECT 1 FROM local_badge_attendance a JOIN eligible_local_badge_checkins e
      ON e.rule_id=a.rule_id AND e.checkin_id=a.checkin_id AND e.user_id=a.user_id
     WHERE a.user_id=uid AND a.rule_id=r.id
    ) THEN 1 ELSE 0 END
   ELSE least(r.target,coalesce((m.facts->>r.metric)::int,0)) END AS current
  FROM badge_rules r CROSS JOIN metrics m WHERE r.active AND NOT r.editor_rule
 )
 INSERT INTO user_badges(user_id,rule_id,progress,earned_at,rule_version)
 SELECT uid,id,current,CASE WHEN current>=target THEN now() ELSE NULL END,version FROM progress
 ON CONFLICT(user_id,rule_id) DO UPDATE SET progress=excluded.progress,
  earned_at=CASE WHEN excluded.earned_at IS NULL THEN NULL ELSE coalesce(user_badges.earned_at,excluded.earned_at) END,
  rule_version=excluded.rule_version,updated_at=now()
 WHERE user_badges.progress IS DISTINCT FROM excluded.progress
  OR (user_badges.earned_at IS NULL) IS DISTINCT FROM (excluded.earned_at IS NULL)
  OR user_badges.rule_version IS DISTINCT FROM excluded.rule_version;
 DELETE FROM badge_pins p USING user_badges b,badge_rules r
 WHERE p.user_id=uid AND b.user_id=p.user_id AND b.rule_id=p.rule_id AND r.id=b.rule_id AND NOT r.editor_rule AND (b.earned_at IS NULL OR NOT r.active);
END $$;

import type pg from 'pg';

export async function reconcileEditorBadges(db:pg.Pool|pg.PoolClient,user:string) {
 await db.query(`WITH rules AS (
  SELECT r.*,least(r.ends_at,now()) AS cutoff FROM badge_rules r
  WHERE r.editor_rule AND r.active AND r.starts_at<=now()
   AND NOT EXISTS(SELECT 1 FROM user_badges b WHERE b.user_id=$1 AND b.rule_id=r.id AND b.earned_at IS NOT NULL)
 ), progress AS (
  SELECT r.id,r.version,r.target,least(r.target,CASE r.metric
   WHEN 'friendships' THEN (SELECT count(*) FROM friendships f
    WHERE (f.user_low=$1 OR f.user_high=$1) AND f.accepted_at>=r.starts_at AND f.accepted_at<r.cutoff)
   WHEN 'breweries' THEN (SELECT count(DISTINCT b.id) FROM checkins c JOIN beer_positions p ON p.id=c.position_id AND p.status='verified'
    JOIN beer_releases rel ON rel.id=p.release_id JOIN breweries b ON b.id=rel.brewery_id AND b.verification_status='verified'
    WHERE c.user_id=$1 AND c.created_at>=r.starts_at AND c.created_at<r.cutoff AND c.deleted_at IS NULL AND c.hidden_at IS NULL)
   WHEN 'collection' THEN (SELECT count(DISTINCT i.definition_id) FROM kra_items i
    JOIN kra_item_definitions d ON d.id=i.definition_id AND d.kind IN ('wear','decor')
    WHERE i.user_id=$1 AND i.created_at>=r.starts_at AND i.created_at<r.cutoff)
   WHEN 'anniversary' THEN (SELECT greatest(0,floor(extract(epoch FROM r.cutoff-u.created_at)/86400))
    FROM users u WHERE u.id=$1)
   WHEN 'partner_redemption' THEN (SELECT count(*) FROM kra_redemptions rd
    WHERE rd.user_id=$1 AND rd.reward_id=r.partner_reward_id AND rd.redeemed_at>=r.starts_at AND rd.redeemed_at<r.cutoff)
   WHEN 'contributions' THEN (SELECT count(*) FROM (
    SELECT p.id FROM position_proposals p WHERE p.submitter_id=$1 AND p.status='accepted'
     AND p.decided_at>=r.starts_at AND p.decided_at<r.cutoff
    UNION ALL SELECT c.id FROM catalog_corrections c JOIN catalog_correction_history h ON h.correction_id=c.id AND h.version=c.version
     WHERE c.submitter_id=$1 AND c.status='accepted' AND h.created_at>=r.starts_at AND h.created_at<r.cutoff
   ) contributions)
   ELSE 0 END)::integer AS current
  FROM rules r
 )
 INSERT INTO user_badges(user_id,rule_id,progress,earned_at,rule_version)
 SELECT $1,id,current,CASE WHEN current>=target THEN now() END,version FROM progress
 ON CONFLICT(user_id,rule_id) DO UPDATE SET progress=excluded.progress,earned_at=excluded.earned_at,
  rule_version=excluded.rule_version,updated_at=now()
 WHERE user_badges.earned_at IS NULL AND
  (user_badges.progress IS DISTINCT FROM excluded.progress OR user_badges.earned_at IS DISTINCT FROM excluded.earned_at
   OR user_badges.rule_version IS DISTINCT FROM excluded.rule_version)`,[user]);
}

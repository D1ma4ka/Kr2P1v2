import type pg from 'pg';

type Range={from:string|null;to:string};

export async function operationalAnalytics(pool:pg.Pool,timezone:string,range:Range) {
 const {rows}=await pool.query(`
  WITH bounds AS (
   SELECT coalesce($2::date::timestamp AT TIME ZONE $1,'-infinity') AS start_at,
    least(($3::date+1)::timestamp AT TIME ZONE $1,now()) AS end_at,
    (SELECT applied_at FROM schema_migrations WHERE name='051_profile_invitations.sql') AS invitation_tracking_since
  ), positions AS MATERIALIZED (
   SELECT p.*,r.name,r.brewery_id,r.style_id,r.abv FROM beer_positions p
    JOIN beer_releases r ON r.id=p.release_id
    WHERE p.status='verified' AND p.duplicate_of IS NULL
  ), codes AS MATERIALIZED (
   SELECT m.gtin,m.position_id FROM barcode_mappings m JOIN positions p ON p.id=m.position_id WHERE m.status='verified'
  ), purchases AS (
   SELECT d.name,d.kind,count(*) AS value FROM kra_items i
    JOIN kra_item_definitions d ON d.id=i.definition_id,bounds b
    WHERE i.source='purchase' AND i.created_at>=b.start_at AND i.created_at<b.end_at GROUP BY d.id
  ), equipped AS (
   SELECT d.name,count(*) AS value FROM kra_equipped i
    JOIN kra_items item ON item.id=i.item_id JOIN kra_item_definitions d ON d.id=item.definition_id GROUP BY d.id
  ), rooms AS (
   SELECT d.name,count(*) AS value FROM kra_room_decor i
    JOIN kra_items item ON item.id=i.item_id JOIN kra_item_definitions d ON d.id=item.definition_id GROUP BY d.id
  ), decisions AS (
   SELECT created_at AS arrived,resolved_at AS resolved FROM reports WHERE resolved_at IS NOT NULL
   UNION ALL SELECT c.created_at,h.created_at FROM catalog_corrections c JOIN LATERAL (
    SELECT created_at FROM catalog_correction_history h WHERE h.correction_id=c.id
     AND h.action IN ('accepted','rejected') ORDER BY h.version DESC LIMIT 1
   ) h ON true
   UNION ALL SELECT created_at,decided_at FROM position_proposals WHERE decided_at IS NOT NULL
  ), telemetry AS MATERIALIZED (
   SELECT metric,sum(events)::bigint AS events,sum(failures)::bigint AS failures,
    round(sum(elapsed_ms)/sum(events)) AS average,max(max_ms) AS maximum
   FROM platform_hourly_metrics m,bounds b
   WHERE m.hour>=date_trunc('hour',b.start_at,'UTC') AND m.hour<b.end_at GROUP BY metric
  )
  SELECT jsonb_build_object(
   'accounts',jsonb_build_object(
    'blocked',(SELECT count(*) FROM users u WHERE (u.status='suspended' AND NOT EXISTS
      (SELECT 1 FROM account_deletion_requests x WHERE x.user_id=u.id AND x.completed_at IS NULL))
      OR (u.status='active' AND u.access_restricted_until>now())),
    'erased',CASE WHEN EXISTS(SELECT 1 FROM platform_job_status j WHERE j.finished_at<b.end_at AND j.result='success')
      OR EXISTS(SELECT 1 FROM telemetry WHERE metric='accounts_erased') THEN
      coalesce((SELECT events FROM telemetry WHERE metric='accounts_erased'),0) END),
   'catalog',jsonb_build_object(
    'canonical',(SELECT count(*) FROM beer_positions WHERE duplicate_of IS NULL AND status NOT IN ('merged','rejected')),
    'verified',(SELECT count(*) FROM positions),
    'withMissingFields',(SELECT count(*) FROM positions WHERE abv IS NULL OR style_id IS NULL
      OR nullif(btrim(packaging),'') IS NULL OR volume_ml IS NULL),
    'barcodes',(SELECT count(*) FROM codes),
    'withBarcodes',(SELECT count(DISTINCT position_id) FROM codes),
    'breweries',(SELECT count(*) FROM breweries WHERE verification_status='verified' AND duplicate_of IS NULL),
    'lastUpdate',(SELECT max(updated_at) FROM positions),
    'pendingProposals',(SELECT count(*) FROM position_proposals WHERE status='pending'),
    'rejected',(SELECT count(*) FROM beer_positions WHERE status='rejected'),
    'barcodeConflicts',(SELECT count(*) FROM (
      SELECT gtin FROM barcode_mappings WHERE status IN ('pending','verified')
      GROUP BY gtin HAVING count(DISTINCT position_id)>1) x),
    'topCountries',coalesce((SELECT jsonb_agg(x ORDER BY x.value DESC,x.name) FROM (
      SELECT coalesce(nullif(btrim(b.country),''),'Страна не указана') AS name,count(*) AS value
      FROM positions p JOIN breweries b ON b.id=p.brewery_id GROUP BY 1
      ORDER BY value DESC,name LIMIT 10) x),'[]'::jsonb),
    'topStyles',coalesce((SELECT jsonb_agg(x ORDER BY x.value DESC,x.name) FROM (
      SELECT coalesce(s.name,'Стиль не указан') AS name,count(*) AS value
      FROM positions p LEFT JOIN styles s ON s.id=p.style_id GROUP BY 1
      ORDER BY value DESC,name LIMIT 10) x),'[]'::jsonb),
    'missingImages',(SELECT count(*) FROM positions p WHERE NOT EXISTS(SELECT 1 FROM media_assets m
      WHERE m.id=p.image_asset_id AND m.deleted_at IS NULL AND m.moderation_status='approved')),
    'duplicateCandidates',(SELECT coalesce(sum(n-1),0) FROM (
      SELECT count(*) n FROM positions GROUP BY brewery_id,catalog_normalize(name),style_id,abv,volume_ml,
        catalog_normalize(coalesce(packaging,'')),catalog_normalize(coalesce(edition,'')),catalog_normalize(coalesce(variant,''))
        HAVING count(*)>1) x)),
   'social',jsonb_build_object(
    'publishedCheckins',(SELECT count(*) FROM checkins c WHERE c.visibility='public' AND c.hidden_at IS NULL
      AND c.deleted_at IS NULL AND c.created_at>=b.start_at AND c.created_at<b.end_at),
    'friendships',(SELECT count(*) FROM friendships f WHERE f.accepted_at>=b.start_at AND f.accepted_at<b.end_at),
    'invitationTrackingSince',b.invitation_tracking_since,
    'invitations',CASE WHEN b.end_at>b.invitation_tracking_since THEN
      (SELECT count(*) FROM profile_invitations i WHERE i.created_at>=b.start_at AND i.created_at<b.end_at) END,
    'invited',CASE WHEN b.end_at>b.invitation_tracking_since THEN
      (SELECT count(*) FROM users u WHERE u.registered_via_profile_invitation
        AND u.email_verified_at>=b.start_at AND u.email_verified_at<b.end_at) END),
   'pets',jsonb_build_object(
    'characters',(SELECT jsonb_agg(x ORDER BY x.value DESC,x.name) FROM (
      SELECT d.name,count(p.id) AS value FROM kra_pet_definitions d LEFT JOIN kra_pets p
      ON p.definition_id=d.id AND p.acquired_at>=b.start_at AND p.acquired_at<b.end_at GROUP BY d.id) x),
    'active',(SELECT CASE WHEN count(*)>0 THEN count(DISTINCT user_id) END FROM kra_active_days
      WHERE day>=(b.start_at AT TIME ZONE 'UTC')::date AND day<=((b.end_at-interval '1 microsecond') AT TIME ZONE 'UTC')::date),
    'received',(SELECT coalesce(sum(amount) FILTER(WHERE amount>0),0) FROM kra_wallet_entries
      WHERE created_at>=b.start_at AND created_at<b.end_at),
    'spent',(SELECT coalesce(-sum(amount) FILTER(WHERE amount<0),0) FROM kra_wallet_entries
      WHERE created_at>=b.start_at AND created_at<b.end_at),
    'wear',coalesce((SELECT jsonb_agg(x) FROM (SELECT * FROM equipped ORDER BY value DESC,name LIMIT 5) x),'[]'::jsonb),
    'decor',coalesce((SELECT jsonb_agg(x) FROM (SELECT * FROM rooms ORDER BY value DESC,name LIMIT 5) x),'[]'::jsonb),
    'purchases',coalesce((SELECT jsonb_agg(x) FROM (SELECT * FROM purchases ORDER BY value DESC,name LIMIT 10) x),'[]'::jsonb)),
   'moderation',jsonb_build_object(
    'reports',(SELECT count(*) FROM reports r WHERE r.created_at>=b.start_at AND r.created_at<b.end_at),
    'corrections',(SELECT count(*) FROM catalog_corrections c WHERE c.created_at>=b.start_at AND c.created_at<b.end_at),
    'pending',(SELECT count(*) FROM reports WHERE status='pending')
      +(SELECT count(*) FROM catalog_corrections WHERE status IN ('pending','needs_info'))
      +(SELECT count(*) FROM position_proposals WHERE status='pending'),
    'reviewed',(SELECT count(*) FROM decisions x WHERE x.resolved>=b.start_at AND x.resolved<b.end_at),
    'meanHours',(SELECT round(avg(extract(epoch FROM (x.resolved-x.arrived)))/3600,1)
      FROM decisions x WHERE x.resolved>=b.start_at AND x.resolved<b.end_at AND x.resolved>=x.arrived)),
   'measurements',coalesce((SELECT jsonb_object_agg(metric,to_jsonb(telemetry)-'metric') FROM telemetry
    WHERE metric<>'accounts_erased'),'{}'::jsonb)
  ) AS result FROM bounds b`,[timezone,range.from,range.to]);
 return rows[0].result;
}

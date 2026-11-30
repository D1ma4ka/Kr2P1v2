import type pg from 'pg';
import type {OrganizationType} from './business-review.js';

export async function organizationCard(pool:pg.Pool,kind:OrganizationType,id:string,allowTest:boolean) {
 const venue=kind==='venues';
 const column=venue?'venue_id':'brewery_id';
 const subject=venue?'venue':'brewery';
 const [stats,related,history,events]=await Promise.all([
  pool.query(`SELECT
   (SELECT state FROM business_verification_reviews b WHERE b.${column}=$1) AS "businessStatus",
   (SELECT count(*)::int FROM organization_subscriptions s JOIN users u ON u.id=s.user_id AND u.status='active'
      WHERE s.${column}=$1) AS followers,
   (SELECT avg(c.rating_quarters)::float8/4
    FROM checkins c JOIN users u ON u.id=c.user_id AND u.status='active'
    JOIN user_profiles p ON p.user_id=c.user_id AND p.profile_visibility='public'
    ${venue?'':'JOIN beer_positions bp ON bp.id=c.position_id JOIN beer_releases br ON br.id=bp.release_id'}
    WHERE ${venue?'c.venue_id':'br.brewery_id'}=$1 AND c.visibility='public' AND c.hidden_at IS NULL
     AND c.deleted_at IS NULL) AS rating`,[id]),
  venue?pool.query(`SELECT id,title AS name FROM discovery_events WHERE venue_id=$1
   ORDER BY starts_at DESC,id LIMIT 20`,[id]):pool.query(`SELECT p.id,r.name,p.packaging FROM beer_positions p
    JOIN beer_releases r ON p.release_id=r.id WHERE r.brewery_id=$1 AND p.status<>'merged'
    ORDER BY r.name,p.id LIMIT 20`,[id]),
  pool.query(`SELECT action,reason,created_at AS "createdAt" FROM audit_events
   WHERE entity_type=$1 AND entity_id=$2 ORDER BY created_at DESC,id LIMIT 20`,[subject,id]),
  venue?null:pool.query(`SELECT e.id,e.title AS name FROM discovery_events e LEFT JOIN venues v ON v.id=e.venue_id
   WHERE e.brewery_id=$1 AND (v.id IS NULL OR NOT v.is_test OR $2) ORDER BY e.starts_at DESC,e.id LIMIT 20`,[id,allowTest]),
 ]);
 return {...stats.rows[0],related:related.rows,history:history.rows,events:events?.rows??[]};
}

export async function catalogCardHistory(pool:pg.Pool,id:string) {
 const {rows}=await pool.query(`SELECT action,reason,created_at AS "createdAt" FROM audit_events
   WHERE entity_type='position' AND entity_id=$1 ORDER BY created_at DESC,id LIMIT 20`,[id]);
 return rows;
}

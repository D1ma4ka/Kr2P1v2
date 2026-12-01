import {businessPostJoins,businessPostVisible} from '../business/visibility.js';
import type pg from 'pg';
import {transaction} from '../db/pool.js';
import {notFound, ApiError} from '../http/errors.js';
import {cursor, encode, fingerprint} from '../checkins/queries.js';
import type {PageQuery} from '../social/repository.js';
import {publishedEvent} from '../discovery/visibility.js';
import {requirePlatformFeature} from '../admin/platform-settings.js';

export const kinds = ['venue', 'brewery'] as const;
export type Kind = typeof kinds[number];
export interface Preferences {news: boolean; events: boolean; updates: boolean}
export interface OrganizationPage extends PageQuery {kind: Kind}
export const venueVisible = "v.status='verified' AND v.duplicate_of IS NULL";
export const breweryVisible = "b.verification_status='verified' AND b.duplicate_of IS NULL";
const source = {
 venue: {table: 'venues v', alias: 'v', key: 'venue_id', where: `${venueVisible} AND (NOT v.is_test OR $3)`, type: 'v.type', info: 'v.address'},
 brewery: {table: 'breweries b', alias: 'b', key: 'brewery_id', where: breweryVisible, type: "'brewery'", info: 'b.description'},
} as const;
type Db = pg.Pool | pg.PoolClient;

async function status(db: Db, user: string, kind: Kind, id: string, allowTest: boolean) {
 const {table, alias, key, where} = source[kind];
 const visible = kind === 'venue' ? where : `(${where}) AND $3::boolean IS NOT NULL`;
 const {rows} = await db.query(`SELECT (SELECT count(*)::int FROM organization_subscriptions f
  JOIN users u ON u.id=f.user_id AND u.status='active' WHERE f.${key}=o.id) AS "followerCount",
  f.user_id IS NOT NULL AS following,
  EXISTS(SELECT 1 FROM business_verification_reviews r WHERE r.${key}=o.id AND r.state='verified') AS "verifiedOrganization",
  CASE WHEN f.user_id IS NOT NULL THEN json_build_object('news',f.news,'events',f.events,'updates',f.updates) END AS preferences
  FROM (SELECT ${alias}.id FROM ${table} WHERE ${alias}.id=$2 AND ${visible}) o
  LEFT JOIN organization_subscriptions f ON f.${key}=o.id AND f.user_id=$1`, [user,id,allowTest]);
 if (!rows[0]) throw notFound();
 return rows[0];
}
export {status as subscriptionStatus};

export async function change(pool: pg.Pool, user: string, kind: Kind, id: string, allowTest: boolean,
 action: 'follow' | 'unfollow' | Preferences) {
 const {table, alias, key, where} = source[kind];
 return transaction(pool, async db => {
  // Serialize writes for one follower/organization, including an absent row.
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,28))', [`${user}:${kind}:${id.toLowerCase()}`]);
  if (!(await db.query("SELECT 1 FROM users WHERE id=$1 AND status='active' FOR SHARE",[user])).rowCount) throw notFound();
  const argumentsForLock = kind === 'venue' ? [id,allowTest] : [id];
  const locked = await db.query(`SELECT ${alias}.id FROM ${table} WHERE ${alias}.id=$1 AND ${where.replace('$3','$2')} FOR SHARE`, argumentsForLock);
  if (!locked.rowCount) throw notFound();
  if (action === 'follow') {
   const existing=await db.query(`SELECT 1 FROM organization_subscriptions WHERE user_id=$1 AND ${key}=$2`,[user,id]);
   if(existing.rowCount) return status(db,user,kind,id,allowTest);
   await requirePlatformFeature(db,'organizationFollows');
   await db.query(`INSERT INTO organization_subscriptions(user_id,${key}) VALUES($1,$2)
    ON CONFLICT (user_id,${key}) DO NOTHING`, [user,id]);
  } else if (action === 'unfollow') {
   await db.query(`DELETE FROM organization_subscriptions WHERE user_id=$1 AND ${key}=$2`, [user,id]);
  } else {
   const changed = await db.query(`UPDATE organization_subscriptions SET news=$3,events=$4,updates=$5
    WHERE user_id=$1 AND ${key}=$2`, [user,id,action.news,action.events,action.updates]);
   if (!changed.rowCount) throw new ApiError(409,'SUBSCRIPTION_REQUIRED','Сначала подпишитесь на организацию');
  }
  return status(db,user,kind,id,allowTest);
 });
}

export async function subscriptions(pool: pg.Pool, user: string, q: OrganizationPage, allowTest: boolean) {
 const {table, alias, key, where, type, info} = source[q.kind];
 const visible = q.kind === 'venue' ? where : `(${where}) AND $3::boolean IS NOT NULL`;
 const search = q.q?.trim() ?? '';
 const hash = fingerprint({q:search}, `organizations:${user}:${q.kind}`);
 const after = cursor(q.cursor,hash,'date');
 const limit = Number(q.limit ?? 20);
 const {rows} = await pool.query(`SELECT ${alias}.id,${alias}.name,${alias}.city,${type} AS type,${info} AS description,
  CASE WHEN ma.moderation_status='approved' AND ma.deleted_at IS NULL THEN ma.id END AS "imageAssetId",
  to_char(f.followed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "followedAt"
  FROM organization_subscriptions f JOIN ${table} ON ${alias}.id=f.${key}
  LEFT JOIN media_assets ma ON ma.id=${alias}.image_asset_id
  WHERE f.user_id=$1 AND ${visible}
  AND ($2='' OR strpos(catalog_normalize(concat_ws(' ',${alias}.name,${alias}.city)),catalog_normalize($2))>0)
  AND ($4::timestamptz IS NULL OR (f.followed_at,${alias}.id)<($4,$5::uuid))
  ORDER BY f.followed_at DESC,${alias}.id DESC LIMIT $6`,
 [user,search,allowTest,after?.[0]??null,after?.[1]??null,limit+1]);
 const items = rows.slice(0,limit), last = items.at(-1);
 return {items,nextCursor: rows.length > limit ? encode(hash,last.followedAt,last.id) : null};
}

// Only current, visible sources. A menu is represented by its latest published revision.
// Keep the projection shared between the feed and inbox so moderation withdraws both.
export function publications(notifications: boolean, allowTest: string) {
 return `
 SELECT 1 AS rank,e.id,coalesce(e.published_at,e.starts_at) AS at,'venue' AS kind,v.id AS org_id,
  v.name AS org_name,e.title, e.description,e.starts_at AS starts_at,NULL::uuid AS image_id,
  EXISTS(SELECT 1 FROM business_verification_reviews r WHERE r.venue_id=v.id AND r.state='verified') AS verified
 FROM organization_subscriptions f JOIN venues v ON v.id=f.venue_id JOIN discovery_events e ON e.venue_id=v.id
 WHERE f.user_id=$1 AND ${venueVisible} AND (NOT v.is_test OR ${allowTest}) AND ${publishedEvent}
 ${notifications ? 'AND f.events AND e.published_at>=f.followed_at' : ''}
 UNION ALL
 SELECT 2,v.id,m.updated_at,'venue',v.id,v.name,'Обновилось меню',NULL,NULL,NULL,
  EXISTS(SELECT 1 FROM business_verification_reviews r WHERE r.venue_id=v.id AND r.state='verified')
 FROM organization_subscriptions f JOIN venues v ON v.id=f.venue_id JOIN venue_menus m ON m.venue_id=v.id AND m.state='published'
 WHERE f.user_id=$1 AND ${venueVisible} AND (NOT v.is_test OR ${allowTest})
 ${notifications ? 'AND f.updates AND m.updated_at>=f.followed_at' : ''}
 UNION ALL
 SELECT 3,bp.id,bp.verified_at,'brewery',b.id,b.name,r.name,NULL,NULL,NULL,
  EXISTS(SELECT 1 FROM business_verification_reviews x WHERE x.brewery_id=b.id AND x.state='verified')
 FROM organization_subscriptions f JOIN breweries b ON b.id=f.brewery_id JOIN beer_releases r ON r.brewery_id=b.id
 JOIN beer_positions bp ON bp.release_id=r.id
 WHERE f.user_id=$1 AND ${breweryVisible} AND bp.status='verified' AND bp.duplicate_of IS NULL
 AND bp.verified_at BETWEEN now()-interval '90 days' AND now()
 ${notifications ? 'AND f.updates AND bp.verified_at>=f.followed_at' : ''}
 UNION ALL
 SELECT CASE bpst.kind WHEN 'news' THEN 4 WHEN 'position_update' THEN 5 ELSE 6 END,bpst.id,bpst.published_at,
  CASE WHEN ow.venue_id IS NULL THEN 'brewery' ELSE 'venue' END,coalesce(ow.venue_id,ow.brewery_id),
  coalesce(bv.name,bb.name),bpst.title,bpst.body,NULL,ma.id,true
 FROM business_posts bpst ${businessPostJoins}
 JOIN organization_subscriptions f ON f.venue_id=ow.venue_id OR f.brewery_id=ow.brewery_id
 LEFT JOIN media_assets ma ON ma.id=bpst.image_id AND ma.deleted_at IS NULL AND ma.moderation_status='approved'
 WHERE f.user_id=$1 AND ${businessPostVisible(allowTest)}
 ${notifications ? "AND bpst.published_at>=f.followed_at AND CASE WHEN bpst.kind='news' THEN f.news ELSE f.updates END" : ''}
 UNION ALL
 SELECT 7,e.id,coalesce(e.published_at,e.starts_at),'brewery',b.id,b.name,e.title,e.description,e.starts_at,NULL,
  EXISTS(SELECT 1 FROM business_verification_reviews r WHERE r.brewery_id=b.id AND r.state='verified')
 FROM organization_subscriptions f JOIN breweries b ON b.id=f.brewery_id JOIN discovery_events e ON e.brewery_id=b.id
 LEFT JOIN venues v ON v.id=e.venue_id
 WHERE f.user_id=$1 AND ${breweryVisible} AND ${publishedEvent}
 AND (v.id IS NULL OR (${venueVisible} AND (NOT v.is_test OR ${allowTest})))
 ${notifications ? 'AND f.events AND e.published_at>=f.followed_at' : ''}`;
}

export const publicationJson = (row: string) => `jsonb_build_object(
 'id',${row}.id,'kind',${row}.kind,'organizationId',${row}.org_id,'organizationName',${row}.org_name,
 'type',CASE ${row}.rank WHEN 1 THEN 'event' WHEN 2 THEN 'menu' WHEN 3 THEN 'position' WHEN 4 THEN 'news'
  WHEN 5 THEN 'position_update' WHEN 6 THEN 'menu_update' ELSE 'event' END,
 'imageAssetId',${row}.image_id,'verifiedOrganization',${row}.verified,
 'title',${row}.title,'description',${row}.description,'startsAt',${row}.starts_at,'createdAt',${row}.at)`;

export async function inbox(pool: pg.Pool, user: string, allowTest: boolean) {
 const {rows} = await pool.query(`SELECT ${publicationJson('a')} AS item FROM (${publications(true,'$2')}) a
 WHERE EXISTS (SELECT 1 FROM user_profiles WHERE user_id=$1 AND organization_notifications)
 AND a.at>=now()-interval '30 days' ORDER BY at DESC,id DESC,rank DESC LIMIT 30`, [user,allowTest]);
 return {items: rows.map(row=>row.item)};
}

export async function notificationSetting(pool: pg.Pool, user: string, enabled?: boolean) {
 const {rows} = enabled === undefined
  ? await pool.query('SELECT organization_notifications AS enabled FROM user_profiles WHERE user_id=$1',[user])
  : await pool.query('UPDATE user_profiles SET organization_notifications=$2 WHERE user_id=$1 RETURNING organization_notifications AS enabled',[user,enabled]);
 if (!rows[0]) throw notFound();
 return rows[0];
}

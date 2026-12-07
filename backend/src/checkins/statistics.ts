import {creditActivity} from '../pets/repository.js';
import {reconcile} from '../badges/repository.js';
import type pg from 'pg';
import * as d from './queries.js';
import {ApiError,notFound} from '../http/errors.js';
import {position as catalogPosition} from '../catalog/repository.js';
export interface StatisticsQuery {
 period?: 'month' | 'year' | 'all';
 timeZone?: string;
 groupBy?: 'position' | 'release';
}

export async function statistics(pool:pg.Pool,user:string,options:StatisticsQuery={}) {
 const zone=options.timeZone??'UTC';
 if (!/^[A-Za-z0-9_+/-]+$/.test(zone) || !(await pool.query('SELECT 1 FROM pg_timezone_names WHERE name=$1',[zone])).rowCount) {
  throw new ApiError(400,'INVALID_TIME_ZONE','Укажите часовой пояс в формате IANA');
 }
 await reconcile(pool,user);
 const key=options.groupBy==='position'?'position_id':'release_id';
 const row=(await pool.query(`WITH calendar AS (
  SELECT CASE WHEN $2='all' THEN NULL ELSE date_trunc($2,now() AT TIME ZONE $3) END AS start_at,
         CASE WHEN $2='all' THEN NULL ELSE date_trunc($2,now() AT TIME ZONE $3) +
          CASE WHEN $2='month' THEN interval '1 month' ELSE interval '1 year' END END AS end_at
 ), mine AS (
  SELECT c.position_id,bp.release_id,c.rating_quarters,c.occurred_at,r.style_id,st.name AS style_name,b.id AS brewery_id,b.name AS brewery_name
  FROM checkins c ${d.joins} CROSS JOIN calendar
  WHERE c.user_id=$1 AND ${d.active} AND (calendar.start_at IS NULL OR
   c.occurred_at >= (calendar.start_at AT TIME ZONE $3) AND c.occurred_at < (calendar.end_at AT TIME ZONE $3))
 ), unique_beers AS (SELECT DISTINCT ${key},style_id,style_name,brewery_id,brewery_name FROM mine),
 styles AS (SELECT style_id AS id,style_name AS name,count(*)::int AS count FROM unique_beers GROUP BY style_id,style_name),
 breweries AS (SELECT brewery_id AS id,brewery_name AS name,count(*)::int AS count FROM unique_beers GROUP BY brewery_id,brewery_name),
 months AS (SELECT to_char(occurred_at AT TIME ZONE $3,'YYYY-MM') AS month,count(*)::int AS count FROM mine GROUP BY 1),
 ratings AS (SELECT rating_quarters,count(*)::int AS count FROM mine WHERE rating_quarters IS NOT NULL GROUP BY rating_quarters)
 SELECT count(*)::int AS "totalCheckins",count(DISTINCT ${key})::int AS "uniquePositions",count(rating_quarters)::int AS "ratedCheckins",
 count(*) FILTER(WHERE rating_quarters IS NULL)::int AS "unratedCheckins",coalesce(sum(rating_quarters),0)::bigint::text AS "ratingSumQuarters",
 (avg(rating_quarters)/4)::float8 AS "averageRating",
 (SELECT jsonb_agg(jsonb_build_object('ratingQuarters',n,'count',coalesce(ratings.count,0)) ORDER BY n)
  FROM generate_series(1,20)n LEFT JOIN ratings ON ratings.rating_quarters=n) AS histogram,
 (SELECT coalesce(jsonb_agg(styles ORDER BY count DESC,name NULLS LAST,id),'[]') FROM styles) AS styles,
 (SELECT coalesce(jsonb_agg(breweries ORDER BY count DESC,name,id),'[]') FROM breweries) AS breweries,
 (SELECT coalesce(jsonb_agg(months ORDER BY month),'[]') FROM months) AS months,
 (SELECT to_char(start_at AT TIME ZONE $3 AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') FROM calendar) AS "periodStart",
 (SELECT to_char((end_at AT TIME ZONE $3 AT TIME ZONE 'UTC') - interval '1 microsecond','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') FROM calendar) AS "periodEnd",
 (SELECT count(*)::int FROM friendships f JOIN users u ON u.id=CASE WHEN f.user_low=$1 THEN f.user_high ELSE f.user_low END
  JOIN user_profiles p ON p.user_id=u.id
  WHERE (f.user_low=$1 OR f.user_high=$1) AND u.status='active' AND NOT users_blocked(u.id,$1)) AS "friendsCount",
 (SELECT count(*)::int FROM user_badges ub JOIN badge_rules br ON br.id=ub.rule_id WHERE ub.user_id=$1 AND ub.earned_at IS NOT NULL AND br.active) AS "earnedBadges"
 FROM mine`,[user,options.period??'all',zone])).rows[0];
 return row;
}
export async function positionStatistics(pool:pg.Pool,user:string,id:string) {
 // Share the P4 visibility/alias policy; pending/rejected catalog IDs remain 404.
 const canonical=(await catalogPosition(pool,id)).id as string;
 const row=(await pool.query(`SELECT count(*)::int AS "totalCheckins",count(DISTINCT c.user_id)::int AS users,count(c.rating_quarters)::int AS "ratedCheckins",(avg(c.rating_quarters)/4)::float8 AS "averageRating",
 count(*) FILTER(WHERE c.user_id=$1)::int AS "personalCheckins",count(c.rating_quarters) FILTER(WHERE c.user_id=$1)::int AS "personalRatedCheckins",(avg(c.rating_quarters) FILTER(WHERE c.user_id=$1)/4)::float8 AS "personalAverageRating"
 FROM checkins c JOIN users u ON u.id=c.user_id JOIN user_profiles p ON p.user_id=u.id ${d.joins}
 WHERE c.position_id=$2 AND ${d.active} AND bp.status='verified' AND b.verification_status='verified' AND ${d.visible}`,[user,canonical])).rows[0];
 return {positionId:canonical,scope:'visible_to_viewer',...row};
}

export async function catalogCardSummaries(pool:pg.Pool,user:string,ids:string[]) {
 if (!ids.length) return new Map<string,{averageRating:number|null;wished:boolean}>();
 // Aggregate only the current page with the same visibility gates as positionStatistics.
 const {rows}=await pool.query<{id:string;averageRating:number|null;wished:boolean}>(`WITH ratings AS (
  SELECT c.position_id,(avg(c.rating_quarters)/4)::float8 AS average
  FROM checkins c JOIN users u ON u.id=c.user_id JOIN user_profiles p ON p.user_id=u.id ${d.joins}
  WHERE c.position_id=ANY($2::uuid[]) AND c.rating_quarters IS NOT NULL AND ${d.active} AND ${d.visible}
   AND bp.status='verified' AND b.verification_status='verified'
  GROUP BY c.position_id
 ) SELECT page.position_id AS id,ratings.average AS "averageRating",w.position_id IS NOT NULL AS wished
 FROM unnest($2::uuid[]) AS page(position_id) LEFT JOIN ratings USING(position_id)
 LEFT JOIN wishlist_items w ON w.user_id=$1 AND w.position_id=page.position_id`,[user,ids]);
 return new Map(rows.map(({id,...summary})=>[id,summary]));
}
export async function uniquePositions(pool:pg.Pool,user:string,q:d.DiaryQuery, wishlist=false) {
 const limit=Number(q.limit??20),hash=d.fingerprint(q,`${wishlist?'wishlist':'unique-releases'}:${user}`),sort=q.sort??'name',key=sort==='latest'?'last_seen':sort==='rating'?'coalesce(average_rating,-1)':'sort_name',text=sort==='name';
 const after=d.cursor(q.cursor,hash,text?'text':sort==='latest'?'date':'number');
 const args:unknown[]=[user],conditions:string[]=[];
 const add=(sql:string,v:unknown)=>{args.push(v);conditions.push(sql.replaceAll('?',`$${args.length}`));};
 if(q.q?.trim())for(const word of q.q.trim().split(/\s+/).slice(0,8))add(`catalog_normalize(name||' '||brewery_name||' '||coalesce(style_name,'')) LIKE '%'||catalog_normalize(?)||'%'`,word);
 if(q.styleId==='unknown')conditions.push('style_id IS NULL');else if(q.styleId)add('style_id=?::uuid',q.styleId);
 if(q.breweryId)add('brewery_id=?::uuid',q.breweryId);
 if(after){args.push(...after);conditions.push(`(${key},group_id)${text?'>':'<'}($${args.length-1}::${text?'text':sort==='latest'?'timestamptz':'float8'},$${args.length}::uuid)`);}
 const keyColumn=q.groupBy==='position'?'c.position_id':'bp.release_id';
 const eligible=d.where(user,q,true,args.length-1);
 if (!wishlist) args.push(...eligible.args.slice(1));
 args.push(limit+1);
 const base=wishlist?`SELECT w.position_id AS group_id,w.position_id,w.created_at AS last_seen,count(c.id)::int AS checkins,(avg(c.rating_quarters)/4)::float8 AS average_rating FROM wishlist_items w LEFT JOIN checkins c ON c.user_id=w.user_id AND c.position_id=w.position_id AND c.deleted_at IS NULL AND c.hidden_at IS NULL WHERE w.user_id=$1 GROUP BY w.position_id,w.created_at`:
 `SELECT DISTINCT ON (${keyColumn}) ${keyColumn} AS group_id,c.position_id,
   max(c.occurred_at) OVER release AS last_seen,(count(*) OVER release)::int AS checkins,
   ((avg(c.rating_quarters) OVER release)/4)::float8 AS average_rating
   FROM checkins c ${d.joins}
   WHERE ${eligible.sql}
   WINDOW release AS (PARTITION BY ${keyColumn})
   ORDER BY ${keyColumn},(bp.status='verified') DESC,c.occurred_at DESC,c.id DESC`;
 const rows=(await pool.query(`WITH base AS (${base}),items AS (SELECT base.group_id,bp.id,bp.release_id AS "releaseId",r.name,b.id AS brewery_id,b.name AS brewery_name,r.style_id,st.name AS style_name,bp.status,base.checkins,base.average_rating,base.last_seen,catalog_normalize(r.name) AS sort_name
 FROM base JOIN beer_positions bp ON bp.id=base.position_id JOIN beer_releases r ON r.id=bp.release_id JOIN breweries b ON b.id=r.brewery_id LEFT JOIN styles st ON st.id=r.style_id)
 SELECT group_id,id,"releaseId",name,brewery_id AS "breweryId",brewery_name AS "breweryName",style_id AS "styleId",style_name AS "styleName",status,checkins,average_rating AS "averageRating",sort_name AS "sortName",to_char(last_seen AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "lastSeen"
 FROM items ${conditions.length?'WHERE '+conditions.join(' AND '):''} ORDER BY ${key} ${text?'ASC':'DESC'},group_id ${text?'ASC':'DESC'} LIMIT $${args.length}`,args)).rows;
 const items=rows.slice(0,limit),last=items.at(-1);
 return{items,nextCursor:rows.length>limit?d.encode(hash,text?last!.sortName:sort==='latest'?last!.lastSeen:last!.averageRating??-1,last!.group_id):null};
}
export async function wishlistChange(pool:pg.Pool,user:string,id:string,add:boolean) {
 // The row share lock serializes canonical resolution with P4 merges.
 const {transaction}=await import('../db/pool.js');
 return transaction(pool,async client=>{
 await client.query('SELECT pg_advisory_xact_lock_shared(220024)');
 const source=(await client.query('SELECT id,status,merged_into_id FROM beer_positions WHERE id=$1 FOR SHARE',[id])).rows[0];
 if(!source)throw notFound();const canonical=source.status==='merged'?source.merged_into_id:id;
 if(add){const p=await client.query("SELECT id FROM beer_positions WHERE id=$1 AND status='verified' FOR SHARE",[canonical]);if(!p.rowCount)throw notFound();
 const inserted=await client.query('INSERT INTO wishlist_items(user_id,position_id)VALUES($1,$2) ON CONFLICT DO NOTHING',[user,canonical]);
 if(inserted.rowCount) await creditActivity(client,user,'wishlist',canonical);
 }
 else await client.query('DELETE FROM wishlist_items WHERE user_id=$1 AND position_id=$2',[user,canonical]);
 return{positionId:canonical,wished:add};
 });
}

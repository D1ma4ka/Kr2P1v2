import type pg from 'pg';
import {cursor,encode,fingerprint} from '../checkins/queries.js';
import type {PageQuery} from './repository.js';

// Compute the viewer's small sets once. Never expose a hidden intermediary's identity.
const network = `
 blocked AS (
   SELECT blocked_id AS id FROM user_blocks WHERE blocker_id=$1
   UNION ALL SELECT blocker_id FROM user_blocks WHERE blocked_id=$1
 ), mine AS MATERIALIZED (
   SELECT user_high AS id FROM friendships WHERE user_low=$1
   UNION ALL SELECT user_low FROM friendships WHERE user_high=$1
 ), mutual AS (
   SELECT other AS id,count(*)::int AS total FROM mine m
   JOIN users friend ON friend.id=m.id AND friend.status='active'
   JOIN user_profiles fp ON fp.user_id=m.id AND fp.searchable AND fp.profile_visibility='public'
   CROSS JOIN LATERAL (
     SELECT user_high AS other FROM friendships WHERE user_low=m.id
     UNION ALL SELECT user_low FROM friendships WHERE user_high=m.id
   ) links
   WHERE NOT EXISTS (SELECT FROM blocked WHERE id=m.id) AND NOT users_blocked(m.id,other)
   GROUP BY other
 )`;
const eligible = `u.status='active' AND u.id<>$1 AND p.searchable
 AND (u.access_restricted_until IS NULL OR u.access_restricted_until<=now())
 AND NOT EXISTS (SELECT FROM blocked WHERE id=u.id)`;

// Sample recent public activity, never private check-ins or a hidden taste profile.
const activity = `, recent AS MATERIALIZED (
  SELECT c.user_id,c.position_id FROM checkins c
  WHERE c.visibility='public' AND c.deleted_at IS NULL AND c.hidden_at IS NULL
    AND c.created_at>now()-interval '90 days'
  ORDER BY c.created_at DESC,c.id DESC LIMIT 2000
 ), interests AS (
  SELECT a.user_id,count(*) AS posts,bool_or(a.position_id IN (
    SELECT position_id FROM checkins WHERE user_id=$1 AND deleted_at IS NULL AND hidden_at IS NULL
  )) AS common FROM recent a GROUP BY a.user_id
 )`;
const recommendations = `SELECT u.id,
  16 - least(coalesce(m.total,0),3)*3 - CASE WHEN i.common THEN 3 ELSE 0 END
     - least(coalesce(i.posts,0),2) - (u.created_at>now()-interval '30 days')::int
     - (p.avatar_asset_id IS NOT NULL OR nullif(p.bio,'') IS NOT NULL)::int AS score
 FROM users u JOIN user_profiles p ON p.user_id=u.id
 LEFT JOIN mutual m ON m.id=u.id LEFT JOIN interests i ON i.user_id=u.id
 WHERE $2::text IS NULL AND ${eligible} AND p.profile_visibility='public' AND NOT EXISTS (SELECT FROM mine WHERE id=u.id)`;

function matches(short:boolean,fuzzy:boolean) {
 const name='catalog_normalize(u.display_name)';
 const label='catalog_normalize($2)';
 const contains=`(u.handle LIKE '%'||replace($2,'_',E'\\\\_')||'%'
    OR (length(${label})>=2 AND ${name} LIKE '%'||${label}||'%'))`;
 const filter=short ? `people_pairs(u.handle,u.display_name) @> ARRAY[$2] AND ${contains}`
   : fuzzy ? `(${contains} OR u.handle % $2 OR ${name} % ${label})` : contains;
 return `SELECT u.id,CASE WHEN u.handle=$2 THEN 0 WHEN starts_with(u.handle,$2) THEN 1
   WHEN length(${label})>=2 AND starts_with(${name},${label}) THEN 2
   WHEN ${contains} THEN 3 ELSE 4 END AS score
 FROM users u JOIN user_profiles p ON p.user_id=u.id
 WHERE ${eligible} AND (p.profile_visibility='public'
   OR p.profile_visibility='friends' AND EXISTS (SELECT FROM mine WHERE id=u.id))
 AND (${filter})`;
}

export async function discover(pool:pg.Pool,user:string,q:PageQuery) {
 const term=q.q?.normalize('NFKC').trim().replace(/^@\s*/,'').replace(/\s+/gu,' ').toLowerCase().replaceAll('ё','е');
 const suggest=term===undefined;
 if(!suggest && (term.length<2 || !/[\p{L}\p{N}]/u.test(term) || /[%\\\0]/.test(term))) return {items:[],nextCursor:null};
 const hash=fingerprint(q,`people-v2:${user}`), after=cursor(q.cursor,hash,'number',true);
 const limit=Number(q.limit??20);
 const result=await pool.query(`WITH ${network} ${suggest?activity:''},
   ranked AS (${suggest?recommendations:matches(term.length===2,term.length>=4)}),
   batch AS MATERIALIZED (
    SELECT * FROM ranked WHERE ($3::integer IS NULL OR (score,id)>($3,$4::uuid)) ORDER BY score,id LIMIT $5
   )
   SELECT b.score,u.id AS "userId",u.display_name AS "displayName",u.handle,
    to_char(u.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt",
    p.avatar_asset_id AS "avatarAssetId",coalesce(m.total,0) AS "mutualFriends",
    EXISTS(SELECT FROM mine WHERE id=b.id) AS friends,
    fr.id AS "incomingId",sent.id AS "outgoingId"
   FROM batch b JOIN users u ON u.id=b.id JOIN user_profiles p ON p.user_id=b.id
   LEFT JOIN mutual m ON m.id=b.id
   LEFT JOIN friend_requests fr ON fr.from_user_id=b.id AND fr.to_user_id=$1 AND fr.status='pending'
   LEFT JOIN friend_requests sent ON sent.to_user_id=b.id AND sent.from_user_id=$1 AND sent.status='pending'
   ORDER BY b.score,b.id`,[user,term??null,after?.[0]??null,after?.[1]??null,limit+1]);
 const rows=result.rows.slice(0,limit),last=rows.at(-1);
 return {items:rows.map(({score:_,...item})=>item),
  nextCursor:result.rows.length>limit?encode(hash,Number(last.score),last.userId):null};
}

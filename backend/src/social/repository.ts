import type pg from 'pg';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import {tokenHash} from '../identity/sessions.js';
import {publications, publicationJson} from '../organizations/repository.js';
import {requirePublishing} from '../moderation/restrictions.js';
import {requirePlatformFeature} from '../admin/platform-settings.js';
import * as d from '../checkins/queries.js';

type DB=pg.Pool|pg.PoolClient;
export interface PageQuery {limit?:string;cursor?:string;q?:string;}
const friends=`EXISTS(SELECT 1 FROM friendships f WHERE f.user_low=least(u.id,$1::uuid) AND f.user_high=greatest(u.id,$1::uuid))`;
const profileVisible=`u.status='active' AND NOT users_blocked(u.id,$1) AND (u.id=$1 OR p.profile_visibility='public' OR p.profile_visibility='friends' AND ${friends})`;
const person=`u.id AS "userId",u.display_name AS "displayName",u.handle`;
const time=(column:string)=>`to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const requestCols=`id,from_user_id AS "fromUserId",to_user_id AS "toUserId",status,${time('created_at')} AS "createdAt"`;
const commentCols=`co.id,co.author_user_id AS "userId",u.display_name AS "displayName",u.handle,co.checkin_id AS "checkinId",co.body,${time('co.created_at')} AS "createdAt"`;
export const reactionTypes = ['toast','fire','like','curious','laugh'] as const;
export type ReactionType = typeof reactionTypes[number];
const reactionStats = `
 SELECT rx.checkin_id,count(*)::int AS total,
   max(rx.type) FILTER (WHERE rx.actor_user_id=$1) AS own,
   jsonb_build_object(${reactionTypes.map(type=>`'${type}',count(*) FILTER (WHERE rx.type='${type}')::int`).join(',')}) AS counts
 FROM reaction_targets rt JOIN reactions rx ON rx.checkin_id=rt.id
 JOIN users ru ON ru.id=rx.actor_user_id AND ru.status='active'
 WHERE NOT users_blocked(ru.id,$1) AND NOT users_blocked(ru.id,rt.user_id)
 GROUP BY rx.checkin_id
`;
const emptyReactionCounts=`'${JSON.stringify(Object.fromEntries(reactionTypes.map(type=>[type,0])))}'::jsonb`;
const socialCols=`${d.cols},u.display_name AS "displayName",u.handle,p.avatar_asset_id AS "avatarAssetId",
 coalesce(rs.total,0) AS "likeCount",rs.own IS NOT NULL AS liked,
 coalesce(rs.total,0) AS "reactionCount",rs.own AS "ownReaction",coalesce(rs.counts,${emptyReactionCounts}) AS "reactionCounts",
 (SELECT count(*)::int FROM comments co JOIN users cu ON cu.id=co.author_user_id WHERE co.checkin_id=c.id AND co.deleted_at IS NULL AND co.hidden_at IS NULL AND cu.status='active' AND NOT users_blocked(cu.id,$1)) AS "commentCount",
 (SELECT jsonb_build_object('displayName',cu.display_name,'handle',cu.handle,'body',co.body) FROM comments co
  JOIN users cu ON cu.id=co.author_user_id AND cu.status='active'
  WHERE co.checkin_id=c.id AND co.deleted_at IS NULL AND co.hidden_at IS NULL
  AND NOT users_blocked(cu.id,$1) ORDER BY co.created_at DESC,co.id DESC LIMIT 1) AS "commentPreview"`;
const accessFrom=`FROM checkins c JOIN users u ON u.id=c.user_id JOIN user_profiles p ON p.user_id=u.id`;
const socialFrom=`${accessFrom} ${d.joins}`;
const socialVisible=`${d.active} AND ${d.visible}`;
function paging(q:PageQuery,scope:string) {
 const limit=Number(q.limit??20),hash=d.fingerprint(q,scope),after=d.cursor(q.cursor,hash,'date');
 return {limit,hash,after};
}
function page(rows:any[],limit:number,hash:string,key='createdAt',id='id') {
 const items=rows.slice(0,limit),last=items.at(-1);
 return {items,nextCursor:rows.length>limit?d.encode(hash,last[key],last[id]):null};
}
export async function search(pool:pg.Pool,user:string,q:PageQuery) {
 const {limit,hash,after}=paging(q,`people:${user}`);
 const rows=(await pool.query(`SELECT ${person},${time('u.created_at')} AS "createdAt" FROM users u JOIN user_profiles p ON p.user_id=u.id
 WHERE u.id<>$1 AND ${profileVisible} AND length(catalog_normalize($2))>=2 AND (catalog_normalize(u.display_name) LIKE '%'||catalog_normalize($2)||'%' OR strpos(coalesce(u.handle,''),lower(ltrim($2,'@')))>0)
 AND ($3::timestamptz IS NULL OR (u.created_at,u.id)<($3,$4::uuid)) ORDER BY u.created_at DESC,u.id DESC LIMIT $5`,[user,q.q??'',after?.[0]??null,after?.[1]??null,limit+1])).rows;
 return page(rows,limit,hash,'createdAt','userId');
}
export async function pairLock(client:pg.PoolClient,a:string,b:string) {
 await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,26))',[[a.toLowerCase(),b.toLowerCase()].sort().join(':')]);
}
export async function relationship(db:DB,user:string,target:string) {
 const result=await db.query(`SELECT EXISTS(SELECT 1 FROM friendships WHERE user_low=least($1::uuid,$2::uuid) AND user_high=greatest($1::uuid,$2::uuid)) AS friends,
 (SELECT id FROM friend_requests WHERE from_user_id=$1 AND to_user_id=$2 AND status='pending') AS "outgoingId",
 (SELECT id FROM friend_requests WHERE from_user_id=$2 AND to_user_id=$1 AND status='pending') AS "incomingId" WHERE NOT users_blocked($1,$2)`,[user,target]);
 if(!result.rowCount)throw notFound();
 return result.rows[0];
}
export async function requestFriend(pool:pg.Pool,user:string,id:string,target:string) {
 if(user===target.toLowerCase())throw new ApiError(400,'SELF_FRIEND','Нельзя добавить себя');
 return transaction(pool,async client=>{
 await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,28))',[id.toLowerCase()]);
 await pairLock(client,user,target);
 const rel=await relationship(client,user,target);
 const old=(await client.query(`SELECT ${requestCols} FROM friend_requests WHERE id=$1`,[id])).rows[0];
 if(old){if(old.fromUserId!==user||old.toUserId!==target.toLowerCase())throw conflict();return old;}
 await client.query('SELECT user_id FROM user_profiles WHERE user_id=$1 FOR SHARE',[target]);
 const participants=await client.query("SELECT id FROM users WHERE id=ANY($1::uuid[]) AND status='active' ORDER BY id FOR SHARE",[[user,target]]);
 if(participants.rowCount!==2)throw notFound();
 const allowed=await client.query(`SELECT u.id FROM users u JOIN user_profiles p ON p.user_id=u.id WHERE u.id=$2 AND ${profileVisible} FOR SHARE OF u,p`,[user,target]);
 if(!allowed.rowCount)throw notFound();
 if(rel.friends||rel.incomingId||rel.outgoingId)throw conflict();
 return (await client.query(`INSERT INTO friend_requests(id,from_user_id,to_user_id)VALUES($1,$2,$3) RETURNING ${requestCols}`,[id,user,target])).rows[0];
 });
}
export async function decide(pool:pg.Pool,user:string,id:string,status:'accepted'|'rejected'|'cancelled') {
 return transaction(pool,async client=>{
 const hint=(await client.query('SELECT from_user_id,to_user_id FROM friend_requests WHERE id=$1 AND (from_user_id=$2 OR to_user_id=$2)',[id,user])).rows[0];if(!hint)throw notFound();
 await pairLock(client,hint.from_user_id,hint.to_user_id);
 if((await client.query('SELECT users_blocked($1,$2) AS blocked',[hint.from_user_id,hint.to_user_id])).rows[0].blocked)throw notFound();
 const row=(await client.query(`SELECT ${requestCols} FROM friend_requests WHERE id=$1 FOR UPDATE`,[id])).rows[0];
 if((status==='cancelled'?row.fromUserId:row.toUserId)!==user)throw notFound();
 if(row.status===status)return row; // Replay never re-creates a removed friendship.
 if(row.status!=='pending')throw conflict();
 const users=await client.query("SELECT id FROM users WHERE id=ANY($1::uuid[]) AND status='active' ORDER BY id FOR SHARE",[[row.fromUserId,row.toUserId]]);
 if(users.rowCount!==2)throw notFound();
 if(status==='accepted')await client.query('INSERT INTO friendships(user_low,user_high)VALUES(least($1::uuid,$2::uuid),greatest($1::uuid,$2::uuid)) ON CONFLICT DO NOTHING',[row.fromUserId,row.toUserId]);
 return (await client.query(`UPDATE friend_requests SET status=$2,updated_at=now() WHERE id=$1 RETURNING ${requestCols}`,[id,status])).rows[0];
 });
}
export async function setBlock(pool:pg.Pool,user:string,target:string,blocked:boolean) {
 if(user===target.toLowerCase())throw new ApiError(400,'SELF_BLOCK','Нельзя заблокировать себя');
 await transaction(pool,async client=>{
  await pairLock(client,user,target);
  if(!blocked){
   await client.query('DELETE FROM user_blocks WHERE blocker_id=$1 AND blocked_id=$2',[user,target]);
   return;
  }
  const account=await client.query("SELECT id FROM users WHERE id=$1 AND status='active' FOR KEY SHARE",[target]);
  if(!account.rowCount)throw notFound();
  await client.query('INSERT INTO user_blocks(blocker_id,blocked_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[user,target]);
  await client.query('DELETE FROM friendships WHERE user_low=least($1::uuid,$2::uuid) AND user_high=greatest($1::uuid,$2::uuid)',[user,target]);
  await client.query(`UPDATE friend_requests SET status='cancelled',updated_at=now() WHERE status='pending'
   AND ((from_user_id=$1 AND to_user_id=$2) OR (from_user_id=$2 AND to_user_id=$1))`,[user,target]);
 });
}
export async function blockedUsers(pool:pg.Pool,user:string,q:PageQuery) {
 const {limit,hash,after}=paging(q,`blocks:${user}`);
 const rows=(await pool.query(`SELECT ${person},${time('b.created_at')} AS "createdAt"
  FROM user_blocks b JOIN users u ON u.id=b.blocked_id WHERE b.blocker_id=$1
  AND ($2::timestamptz IS NULL OR (b.created_at,b.blocked_id)<($2,$3::uuid))
  ORDER BY b.created_at DESC,b.blocked_id DESC LIMIT $4`,[user,after?.[0]??null,after?.[1]??null,limit+1])).rows;
 return page(rows,limit,hash,'createdAt','userId');
}
export async function removeFriend(pool:pg.Pool,user:string,target:string) {
 await transaction(pool,async client=>{await pairLock(client,user,target);await client.query('DELETE FROM friendships WHERE user_low=least($1::uuid,$2::uuid) AND user_high=greatest($1::uuid,$2::uuid)',[user,target]);});
}
export async function connections(pool:pg.Pool,user:string,q:PageQuery,requests=false) {
 const {limit,hash,after}=paging(q,`${requests?'requests':'friends'}:${user}`);
 if(requests){
 const rows=(await pool.query(`SELECT fr.id,fr.from_user_id AS "fromUserId",fr.to_user_id AS "toUserId",fr.status,${person},${time('fr.created_at')} AS "createdAt"
 FROM friend_requests fr JOIN users u ON u.id=CASE WHEN fr.from_user_id=$1 THEN fr.to_user_id ELSE fr.from_user_id END
 WHERE (fr.from_user_id=$1 OR fr.to_user_id=$1) AND fr.status='pending' AND u.status='active'
 AND ($2::timestamptz IS NULL OR (fr.created_at,fr.id)<($2,$3::uuid)) ORDER BY fr.created_at DESC,fr.id DESC LIMIT $4`,[user,after?.[0]??null,after?.[1]??null,limit+1])).rows;return page(rows,limit,hash);
 }
 // Membership reveals only identity needed to manage the relationship; no private profile fields.
 const rows=(await pool.query(`SELECT ${person},${time('f.accepted_at')} AS "createdAt",
 CASE WHEN p.profile_visibility IN ('public','friends') THEN p.avatar_asset_id END AS "avatarAssetId"
 FROM friendships f JOIN users u ON u.id=CASE WHEN f.user_low=$1 THEN f.user_high ELSE f.user_low END
 JOIN user_profiles p ON p.user_id=u.id
 WHERE (f.user_low=$1 OR f.user_high=$1) AND u.status='active' AND NOT users_blocked(u.id,$1)
 AND ($5='' OR strpos(catalog_normalize(u.display_name),catalog_normalize($5))>0 OR strpos(coalesce(u.handle,''),lower(ltrim($5,'@')))>0)
 AND ($2::timestamptz IS NULL OR (f.accepted_at,u.id)<($2,$3::uuid)) ORDER BY f.accepted_at DESC,u.id DESC LIMIT $4`,[user,after?.[0]??null,after?.[1]??null,limit+1,q.q?.trim()??''])).rows;
 return page(rows,limit,hash,'createdAt','userId');
}
export async function feed(pool:pg.Pool,user:string,q:PageQuery,owner?:string) {
 const {limit,hash,after}=paging(q,`feed:${user}:${owner??'friends'}`);
 const rows=(await pool.query(`WITH reaction_targets AS MATERIALIZED (
  SELECT c.id,c.user_id ${accessFrom} WHERE ${socialVisible}
  AND (${owner?'c.user_id=$5':friends}) AND ($2::timestamptz IS NULL OR (c.created_at,c.id)<($2,$3::uuid))
  ORDER BY c.created_at DESC,c.id DESC LIMIT $4
 ), summaries AS (${reactionStats})
 SELECT ${socialCols} ${socialFrom} JOIN reaction_targets rt ON rt.id=c.id
 LEFT JOIN summaries rs ON rs.checkin_id=c.id ORDER BY c.created_at DESC,c.id DESC`,
 [user,after?.[0]??null,after?.[1]??null,limit+1,...(owner?[owner]:[])])).rows;
 return page(rows,limit,hash);
}
export interface ActivityQuery extends PageQuery {scope?: 'all'|'friends'|'subscriptions'|'breweries'}
export async function activity(pool:pg.Pool,user:string,q:ActivityQuery,allowTest:boolean) {
 const scope=q.scope??'all',limit=Number(q.limit??20),hash=d.fingerprint({},`activity:${user}:${scope}`);
 const rank=q.cursor ? Number(q.cursor[0]) : null;
 if(q.cursor && (!/^[0-7]_/.test(q.cursor) || q.cursor.length<3))
  throw new ApiError(400,'INVALID_CURSOR','Некорректный курсор');
 const after=d.cursor(q.cursor?.slice(2),hash,'date');
 const {rows}=await pool.query(`WITH sources AS (
   SELECT 0 AS rank,c.id,c.created_at AS at,NULL::text AS kind,NULL::uuid AS org_id,
    NULL::text AS org_name,NULL::text AS title,NULL::text AS description,NULL::timestamptz AS starts_at,NULL::uuid AS image_id,NULL::boolean AS verified
   ${accessFrom} WHERE $6 IN ('all','friends') AND ${socialVisible} AND ${friends}
   UNION ALL
   SELECT * FROM (${publications(false,'$7')}) org WHERE $6<>'friends' AND ($6<>'breweries' OR org.kind='brewery')
 ), selected AS MATERIALIZED (
   SELECT * FROM sources WHERE ($2::timestamptz IS NULL OR (at,id,rank)<($2,$3::uuid,$4::int))
   ORDER BY at DESC,id DESC,rank DESC LIMIT $5
 ), reaction_targets AS (
   SELECT c.id,c.user_id FROM selected a JOIN checkins c ON a.id=c.id WHERE a.rank=0
 ), summaries AS (${reactionStats}), social_rows AS (
   SELECT ${socialCols} ${socialFrom} JOIN reaction_targets rt ON rt.id=c.id
   LEFT JOIN summaries rs ON rs.checkin_id=c.id
 )
 SELECT a.id,a.rank,${time('a.at')} AS at,
  to_jsonb(x) AS checkin,
  CASE WHEN a.rank<>0 THEN ${publicationJson('a')} END AS publication
 FROM selected a LEFT JOIN social_rows x ON a.rank=0 AND x.id=a.id ORDER BY a.at DESC,a.id DESC,a.rank DESC`,
 [user,after?.[0]??null,after?.[1]??null,rank,limit+1,scope,allowTest]);
 const items=rows.slice(0,limit),last=items.at(-1);
 return {items:items.map(({checkin,publication})=>({checkin,publication})),
  nextCursor:rows.length>limit?`${last.rank}_${d.encode(hash,last.at,last.id)}`:null};
}
export async function checkin(db:DB,user:string,id:string) {
 const {rows}=await db.query(`WITH reaction_targets AS (
  SELECT c.id,c.user_id ${accessFrom} WHERE c.id=$2 AND ${socialVisible}
 ), summaries AS (${reactionStats})
 SELECT ${socialCols} ${socialFrom} JOIN reaction_targets rt ON rt.id=c.id
 LEFT JOIN summaries rs ON rs.checkin_id=c.id`,[user,id]);
 if(!rows[0])throw notFound();
 return rows[0];
}
export async function publicStats(pool:pg.Pool,user:string,owner:string) {
 const row=(await pool.query(`SELECT count(c.id)::int AS "totalCheckins",count(DISTINCT bp.release_id)::int AS "uniquePositions",count(c.rating_quarters)::int AS "ratedCheckins",(avg(c.rating_quarters)/4)::float8 AS "averageRating"
 FROM users u JOIN user_profiles p ON p.user_id=u.id LEFT JOIN checkins c ON c.user_id=u.id AND ${d.active} AND ${d.visible}
 LEFT JOIN beer_positions bp ON bp.id=c.position_id
 WHERE u.id=$2 AND ${profileVisible} GROUP BY u.id`,[user,owner])).rows[0];if(!row)throw notFound();return {...row,scope:'visible_to_viewer'};
}
// Lock the actual ACL rows before testing visibility. Concurrent privacy changes,
// unfriend, checkin deletion and suspension wait until the write has committed.
async function lockCheckin(client:pg.PoolClient,user:string,id:string) {
 const c=(await client.query('SELECT user_id FROM checkins WHERE id=$1',[id])).rows[0];if(!c)throw notFound();
 await pairLock(client,user,c.user_id);
 await client.query('SELECT user_low FROM friendships WHERE user_low=least($1::uuid,$2::uuid) AND user_high=greatest($1::uuid,$2::uuid) FOR SHARE',[user,c.user_id]);
 // Profile updates lock profile before display-name user row: keep the same order.
 await client.query('SELECT user_id FROM user_profiles WHERE user_id=$1 FOR SHARE',[c.user_id]);
 const participants=await client.query("SELECT id FROM users WHERE id=ANY($1::uuid[]) AND status='active' ORDER BY id FOR SHARE",[[user,c.user_id]]);
 if(participants.rowCount!==new Set([user,c.user_id]).size)throw notFound();
 await client.query('SELECT id FROM checkins WHERE id=$1 FOR SHARE',[id]);
 if(!(await client.query(`SELECT 1 ${accessFrom} WHERE c.id=$2 AND ${socialVisible}`,[user,id])).rowCount)throw notFound();
 return c.user_id as string;
}

export async function react(pool:pg.Pool,user:string,id:string,type:ReactionType|null,replace=true) {
 return transaction(pool,async client=>{
  const owner=await lockCheckin(client,user,id);
  if(type===null) {
   await client.query('DELETE FROM reactions WHERE actor_user_id=$1 AND checkin_id=$2',[user,id]);
  } else {
   const args=[user,id,type];
   const inserted=await client.query(`INSERT INTO reactions(actor_user_id,checkin_id,type)
    VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,args);
   if(inserted.rowCount && user!==owner) {
    await client.query(`INSERT INTO checkin_reaction_notices(checkin_id,actor_user_id)
     SELECT $2,$1 WHERE EXISTS (SELECT 1 FROM user_profiles WHERE user_id=$3 AND reaction_notifications)
     ON CONFLICT DO NOTHING`,[user,id,owner]);
   } else if(!inserted.rowCount && replace) {
    await client.query('UPDATE reactions SET type=$3 WHERE actor_user_id=$1 AND checkin_id=$2 AND type<>$3',args);
   }
  }
  return checkin(client,user,id);
 });
}

export async function reactors(pool:pg.Pool,user:string,id:string,q:PageQuery) {
 const {limit,hash,after}=paging(q,`reactors:${user}:${id}`);
 const {rows}=await pool.query(`SELECT (${socialVisible}) AS allowed,
  coalesce((SELECT jsonb_agg(x ORDER BY x."createdAt" DESC,x."userId" DESC) FROM (
    SELECT ${person},rx.type,${time('rx.created_at')} AS "createdAt"
    FROM reactions rx JOIN users u ON u.id=rx.actor_user_id JOIN user_profiles p ON p.user_id=u.id
    WHERE rx.checkin_id=c.id AND ${profileVisible} AND NOT users_blocked(u.id,c.user_id)
    AND ($3::timestamptz IS NULL OR (rx.created_at,rx.actor_user_id)<($3,$4::uuid))
    ORDER BY rx.created_at DESC,rx.actor_user_id DESC LIMIT $5
   ) x),'[]'::jsonb) AS items
  ${accessFrom} WHERE c.id=$2`,[user,id,after?.[0]??null,after?.[1]??null,limit+1]);
 if(!rows[0]?.allowed)throw notFound();
 return page(rows[0].items,limit,hash,'createdAt','userId');
}

export async function reactionNotifications(pool:pg.Pool,user:string) {
 const {rows}=await pool.query(`SELECT c.id AS "checkinId",r.name AS "positionName",count(*)::int AS count,
  ${time('max(n.created_at)')} AS "createdAt"
  FROM checkins c JOIN user_profiles p ON p.user_id=c.user_id
  JOIN beer_positions bp ON bp.id=c.position_id JOIN beer_releases r ON r.id=bp.release_id
  JOIN checkin_reaction_notices n ON n.checkin_id=c.id
  JOIN reactions rx ON rx.checkin_id=n.checkin_id AND rx.actor_user_id=n.actor_user_id
  JOIN users u ON u.id=n.actor_user_id AND u.status='active'
  WHERE c.user_id=$1 AND ${d.active} AND p.reaction_notifications
   AND n.created_at>=now()-interval '30 days' AND NOT users_blocked(u.id,$1)
   AND (c.visibility='public' OR c.visibility='friends' AND ${friends})
   AND (p.profile_visibility='public' OR p.profile_visibility='friends' AND ${friends})
  GROUP BY c.id,r.name ORDER BY max(n.created_at) DESC,c.id DESC LIMIT 30`,[user]);
 return {items:rows};
}

export async function reactionNotificationSetting(pool:pg.Pool,user:string,enabled?:boolean) {
 const {rows}=enabled===undefined
  ? await pool.query('SELECT reaction_notifications AS enabled FROM user_profiles WHERE user_id=$1',[user])
  : await pool.query('UPDATE user_profiles SET reaction_notifications=$2 WHERE user_id=$1 RETURNING reaction_notifications AS enabled',[user,enabled]);
 if(!rows[0])throw notFound();
 return rows[0];
}

export async function comments(pool:pg.Pool,user:string,id:string,q:PageQuery) {
 const {limit,hash,after}=paging(q,`comments:${user}:${id}`);
 // One statement gates both existence and comments, preventing a split-read ACL race.
 const result=await pool.query(`SELECT (${socialVisible}) AS allowed,
 coalesce((SELECT jsonb_agg(x ORDER BY x."createdAt" DESC,x.id DESC) FROM (SELECT ${commentCols} FROM comments co JOIN users u ON u.id=co.author_user_id
 WHERE co.checkin_id=c.id AND co.deleted_at IS NULL AND co.hidden_at IS NULL AND u.status='active' AND NOT users_blocked(u.id,$1)
 AND ($3::timestamptz IS NULL OR (co.created_at,co.id)<($3,$4::uuid)) ORDER BY co.created_at DESC,co.id DESC LIMIT $5) x),'[]'::jsonb) AS items
 ${socialFrom} WHERE c.id=$2`,[user,id,after?.[0]??null,after?.[1]??null,limit+1]);
 const row=result.rows[0];if(!row?.allowed)throw notFound();return page(row.items,limit,hash);
}
export async function addComment(pool:pg.Pool,user:string,id:string,commentId:string,body:string) {
 const trimmed=body.trim();if(!trimmed)throw new ApiError(400,'EMPTY_COMMENT','Введите комментарий');
 return transaction(pool,async client=>{
 await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,27))',[commentId.toLowerCase()]);
 await lockCheckin(client,user,id);
 const hash=tokenHash(JSON.stringify([id.toLowerCase(),trimmed]));
 const old=(await client.query('SELECT * FROM comments WHERE id=$1',[commentId])).rows[0];
 if(old){if(old.author_user_id!==user||old.request_hash!==hash||old.deleted_at||old.hidden_at)throw conflict();}
 else {
  await requirePlatformFeature(client,'comments');
  await requirePublishing(client,user);
  await client.query('INSERT INTO comments(id,author_user_id,checkin_id,body,request_hash)VALUES($1,$2,$3,$4,$5)',[commentId,user,id,trimmed,hash]);
 }
 return (await client.query(`SELECT ${commentCols} FROM comments co JOIN users u ON u.id=co.author_user_id WHERE co.id=$1`,[commentId])).rows[0];
 });
}
export async function deleteComment(pool:pg.Pool,user:string,id:string,commentId:string) {
 await transaction(pool,async client=>{await lockCheckin(client,user,id);
 const result=await client.query('UPDATE comments SET deleted_at=coalesce(deleted_at,now()),updated_at=now() WHERE id=$1 AND checkin_id=$2 AND author_user_id=$3 RETURNING id',[commentId,id,user]);if(!result.rowCount)throw notFound();});
}

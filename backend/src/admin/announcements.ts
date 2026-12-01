import type pg from 'pg';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import type {AdminPrincipal} from './access.js';
import {authorizeOperator,auditOperator} from './operator.js';

export const announcementKinds=['custom','maintenance','release','rules','feature','event'] as const;
export type Announcement = {
 version:number; title:string; body:string; required:boolean; audience:'all'|'verified'|'recent';
 state:'draft'|'published'|'cancelled'; startsAt:string; endsAt:string|null;
 kind?:typeof announcementKinds[number];
};
const fields=`id,version,title,body,required,audience,state,kind,starts_at AS "startsAt",ends_at AS "endsAt"`;

export async function adminAnnouncements(pool:pg.Pool) {
 const {rows}=await pool.query(`SELECT ${fields} FROM platform_announcements ORDER BY created_at DESC,id LIMIT 100`);
 return {items:rows};
}

export async function announcementHistory(pool:pg.Pool,id:string) {
 const {rows}=await pool.query(`SELECT e.created_at AS "createdAt",e.action,u.login,
   (e.after_value->>'version')::integer AS version,e.after_value->>'state' AS state,
   e.after_value->>'startsAt' AS "startsAt",e.after_value->>'endsAt' AS "endsAt",delivered.count
  FROM audit_events e LEFT JOIN admin_accounts u ON u.id=e.admin_actor_id
  LEFT JOIN LATERAL (SELECT count(*)::integer AS count FROM platform_announcement_deliveries d
   WHERE d.announcement_id=e.entity_id AND d.version=(e.after_value->>'version')::integer HAVING count(*)>0) delivered ON true
  WHERE e.entity_type='announcement' AND e.entity_id=$1 AND e.admin_result='success'
  ORDER BY version DESC NULLS LAST,e.created_at DESC,e.id LIMIT 25`,[id]);
 return {items:rows};
}

export function saveAnnouncement(pool:pg.Pool,actor:AdminPrincipal,id:string,input:Announcement) {
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'announcements');
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,220034))',[id]);
  const prior=(await db.query(`SELECT ${fields} FROM platform_announcements WHERE id=$1 FOR UPDATE`,[id])).rows[0];
  if ((prior?.version??0)!==input.version) throw conflict();
  if (!input.title.trim()||!input.body.trim()||input.endsAt&&Date.parse(input.endsAt)<=Date.parse(input.startsAt))
   throw new ApiError(422,'ANNOUNCEMENT_DETAILS','Укажите заголовок, текст и корректное время показа');
  const {rows}=await db.query(`INSERT INTO platform_announcements(id,title,body,required,audience,state,starts_at,ends_at,kind)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(id) DO UPDATE SET title=excluded.title,body=excluded.body,
   required=excluded.required,audience=excluded.audience,state=excluded.state,starts_at=excluded.starts_at,ends_at=excluded.ends_at,
   kind=excluded.kind,version=platform_announcements.version+1 RETURNING ${fields}`,
  [id,input.title.trim(),input.body.trim(),input.required,input.audience,input.state,input.startsAt,input.endsAt,input.kind??prior?.kind??'custom']);
  const after=rows[0];
  await auditOperator(db,actor,{action:'announcement.'+input.state,type:'announcement',id,
   ...(prior?{before:prior}:{}),after});
  return after;
 });
}

export async function userAnnouncements(pool:pg.Pool,user:string) {
 const {rows}=await pool.query(`WITH selected AS (
  SELECT * FROM (SELECT a.id,a.title,a.body,a.required,a.starts_at AS "startsAt",a.version,
   CASE WHEN a.required THEN 0 ELSE 2 END AS priority FROM platform_announcements a
  JOIN users u ON u.id=$1 LEFT JOIN platform_announcement_preferences p ON p.user_id=u.id
  WHERE u.status='active' AND a.state='published' AND a.starts_at<=now() AND (a.ends_at IS NULL OR a.ends_at>now())
    AND (a.required OR p.enabled)
    AND (a.audience='all' OR a.audience='verified' AND u.email_verified_at IS NOT NULL
                          OR a.audience='recent' AND u.created_at>now()-interval '7 days')
  UNION ALL
  SELECT id,title,body,true,created_at,NULL,1 FROM moderation_notices
  WHERE user_id=$1 AND created_at>=now()-interval '90 days'
  ) notices ORDER BY priority,"startsAt" DESC,id LIMIT 30
 ), issued AS (
  INSERT INTO platform_announcement_deliveries(announcement_id,version,user_id)
  SELECT id,version,$1 FROM selected WHERE version IS NOT NULL
  ON CONFLICT DO NOTHING
 ) SELECT id,title,body,required,"startsAt" FROM selected ORDER BY priority,"startsAt" DESC,id`,[user]);
 return {items:rows};
}

export async function announcementPreference(pool:pg.Pool,user:string,enabled?:boolean) {
 if (enabled===undefined)
  return {enabled:(await pool.query('SELECT enabled FROM platform_announcement_preferences WHERE user_id=$1',[user])).rows[0]?.enabled??false};
 if (!(await pool.query(`INSERT INTO platform_announcement_preferences(user_id,enabled)
  SELECT id,$2 FROM users WHERE id=$1 AND status='active'
  ON CONFLICT(user_id) DO UPDATE SET enabled=excluded.enabled`,[user,enabled])).rowCount) throw notFound();
 return {enabled};
}

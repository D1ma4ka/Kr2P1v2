import type {FastifyInstance} from 'fastify';
import type pg from 'pg';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import * as s from '../http/schemas.js';
import {pairLock} from '../social/repository.js';
import * as d from './queries.js';
import {requirePlatformFeature} from '../admin/platform-settings.js';

type Decision = 'accepted'|'rejected'|'removed';
type Tagging = 'friends'|'none';
const friendship = (a:string,b:string) => `EXISTS (SELECT 1 FROM friendships f WHERE f.user_low=least(${a},${b}) AND f.user_high=greatest(${a},${b}))`;

export async function checkCompanionInvites(
  client:pg.PoolClient, author:string, ids:string[], visibility:string,
) {
  if (!ids.length) return;
  if (new Set(ids).size!==ids.length || ids.includes(author) || ids.length>10) {
    throw new ApiError(400,'INVALID_COMPANIONS','Выберите до десяти разных друзей');
  }
  if (visibility==='private') throw new ApiError(422,'COMPANION_CHECKIN_PRIVATE','Откройте чекин друзьям, чтобы отметить их');
  await requirePlatformFeature(client,'companionInvites');
  for (const id of ids) await pairLock(client,author,id);
  const profiles=await client.query(`SELECT p.user_id,p.profile_visibility FROM user_profiles p
    WHERE p.user_id=ANY($1::uuid[]) ORDER BY p.user_id FOR SHARE`,[[author,...ids]]);
  if (profiles.rows.find(row=>row.user_id===author)?.profile_visibility==='private') {
    throw new ApiError(422,'COMPANION_PROFILE_PRIVATE','Откройте профиль друзьям, чтобы отметить их');
  }
  const eligible=await client.query(`SELECT u.id FROM users u JOIN user_profiles p ON p.user_id=u.id
    WHERE u.id=ANY($2::uuid[]) AND u.status='active' AND p.checkin_tagging='friends'
    AND NOT users_blocked(u.id,$1) AND ${friendship('u.id','$1::uuid')}
    ORDER BY u.id FOR SHARE OF u`,[author,ids]);
  if (eligible.rowCount!==ids.length) throw new ApiError(422,'COMPANION_UNAVAILABLE','Одну или несколько отметок сейчас нельзя отправить');
}

const timestamp = `to_char(t.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const from = 'FROM checkin_companions t JOIN checkins c ON c.id=t.checkin_id JOIN users u ON u.id=c.user_id JOIN user_profiles p ON p.user_id=u.id';

async function inbox(pool:pg.Pool,user:string,limit:number,cursor?:string) {
  const hash=d.fingerprint({},`checkin-tags:${user}`);
  const after=d.cursor(cursor,hash,'date');
  const visible=`(${d.active} AND ${d.visible})`;
  const rows=(await pool.query(`SELECT t.id AS "tagId",t.checkin_id AS "checkinId",t.status,${timestamp} AS "createdAt",
    ${visible} AS "sourceVisible",CASE WHEN ${visible} THEN u.display_name END AS "displayName",
    CASE WHEN ${visible} THEN u.handle END AS handle ${from}
    WHERE t.user_id=$1 AND t.hidden_at IS NULL AND u.status='active' AND NOT users_blocked(c.user_id,$1)
    AND (t.status='accepted' OR (t.status='pending' AND ${visible} AND ${friendship('c.user_id','$1::uuid')}))
    AND ($2::timestamptz IS NULL OR (t.created_at,t.checkin_id)<($2,$3::uuid))
    ORDER BY t.created_at DESC,t.checkin_id DESC LIMIT $4`,[user,after?.[0]??null,after?.[1]??null,limit+1])).rows;
  const items=rows.slice(0,limit),last=items.at(-1);
  return {items,nextCursor:rows.length>limit?d.encode(hash,last.createdAt,last.checkinId):null};
}

async function decide(pool:pg.Pool,user:string,id:string,status:Decision) {
  return transaction(pool,async client=>{
    const hint=(await client.query('SELECT author_id FROM checkin_companions WHERE checkin_id=$1 AND user_id=$2',[id,user])).rows[0];
    if (!hint) throw notFound();
    await pairLock(client,user,hint.author_id);
    // Lock the checkin before locking the invitation so deletion follows the same lock order.
    if (!(await client.query('SELECT id FROM checkins WHERE id=$1 AND deleted_at IS NULL FOR SHARE',[id])).rowCount) {
      throw notFound();
    }
    await client.query('SELECT user_id FROM user_profiles WHERE user_id=$1 FOR SHARE',[hint.author_id]);
    const row=(await client.query(`SELECT t.status,(${d.active} AND ${d.visible} AND ${friendship('c.user_id','$1::uuid')}) AS visible
      ${from} WHERE t.user_id=$1 AND t.checkin_id=$2 AND NOT users_blocked(c.user_id,$1)
      AND (t.hidden_at IS NULL OR $3='removed') FOR UPDATE OF t`,[user,id,status])).rows[0];
    if (!row) throw notFound();
    if (row.status===status) return {status};
    if (status==='accepted' && !row.visible) throw notFound();
    if (status==='removed' ? row.status!=='accepted' : row.status!=='pending') throw conflict();
    await client.query('UPDATE checkin_companions SET status=$3,updated_at=now() WHERE checkin_id=$1 AND user_id=$2',[id,user,status]);
    return {status};
  });
}

export async function companionRoutes(app:FastifyInstance,pool:pg.Pool) {
  const secure={security:[{bearerAuth:[]}],response:s.errors};
  const settings=s.object({allow:{type:'string',enum:['friends','none']}});
  const decision=s.object({status:{type:'string',enum:['accepted','rejected','removed']}});
  app.get('/v1/me/checkin-tagging',{schema:{...secure,response:{...s.errors,200:settings}}},async req=>{
    const result=await pool.query('SELECT checkin_tagging AS allow FROM user_profiles WHERE user_id=$1',[req.userId]);
    if (!result.rowCount) throw notFound();
    return result.rows[0];
  });
  app.put<{Body:{allow:Tagging}}>('/v1/me/checkin-tagging',{schema:{...secure,body:settings,response:{...s.errors,200:settings}}},async req=>{
    const result=await pool.query('UPDATE user_profiles SET checkin_tagging=$2 WHERE user_id=$1 RETURNING checkin_tagging AS allow',[req.userId,req.body.allow]);
    if (!result.rowCount) throw notFound();
    return result.rows[0];
  });
  app.get<{Querystring:{limit?:string;cursor?:string}}>('/v1/me/checkin-tags',{schema:{
    ...secure,querystring:s.pageQuery,response:{...s.errors,200:s.page(s.object({
      tagId:s.uuid,checkinId:s.uuid,status:{type:'string',enum:['pending','accepted']},createdAt:s.timestamp,
      sourceVisible:{type:'boolean'},displayName:s.nullableText(160),handle:s.handle,
    }))},
  }},req=>inbox(pool,req.userId,Number(req.query.limit??20),req.query.cursor));
  app.put<{Params:{id:string};Body:{status:Decision}}>('/v1/me/checkin-tags/:id',{schema:{
    ...secure,params:s.idParams,body:decision,response:{...s.errors,200:decision},
  }},req=>decide(pool,req.userId,req.params.id,req.body.status));
}

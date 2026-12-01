import type pg from 'pg';
import type {FastifyInstance} from 'fastify';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import * as s from '../http/schemas.js';
import {requirePlatformFeature} from '../admin/platform-settings.js';
import {requirePublishing} from '../moderation/restrictions.js';
import {businessPostJoins,businessPostVisible} from './visibility.js';

export async function visiblePost(db:pg.Pool|pg.PoolClient,id:string,allowTest:boolean,lock=false) {
 const result=await db.query(`SELECT bpst.id FROM business_posts bpst ${businessPostJoins}
  WHERE bpst.id=$1 AND ${businessPostVisible('$2')}${lock?' FOR SHARE OF bpst,ow,policy':''}`,[id,allowTest]);
 if(!result.rowCount) throw notFound();
}
const commentsSql=`SELECT c.id,c.body,c.created_at AS "createdAt",
 CASE WHEN p.profile_visibility='public' OR c.user_id=$2 THEN u.display_name ELSE 'Пользователь KraPiva' END AS author,
 c.user_id=$2 AS mine FROM business_post_comments c JOIN users u ON u.id=c.user_id
 JOIN user_profiles p ON p.user_id=c.user_id WHERE c.post_id=$1 AND c.hidden_at IS NULL AND c.deleted_at IS NULL
 AND u.status='active' AND NOT users_blocked(c.user_id,$2)`;
export async function businessSocialRoutes(app:FastifyInstance,pool:pg.Pool,allowTest:boolean) {
 const url='/v1/social/organization-publications/:id';
 const schema={security:[{bearerAuth:[]}],params:s.idParams,response:s.errors};
 const comments=s.object({id:s.uuid,body:{type:'string'},createdAt:s.timestamp,author:{type:'string'},mine:{type:'boolean'}});
 const reaction={type:'string',enum:['like','cheers']};
 const nullableReaction={anyOf:[reaction,{type:'null'}]};
 app.get<{Params:{id:string}}>(url,{schema:{...schema,response:{...s.errors,200:s.object({
  comments:{type:'array',items:comments},likes:{type:'integer'},cheers:{type:'integer'},myReaction:nullableReaction,
 })}}},req=>transaction(pool,async db=>{
  const id=req.params.id,user=req.userId;
  await visiblePost(db,id,allowTest,true);
  const {rows}=await db.query(commentsSql+' ORDER BY c.created_at DESC,c.id DESC LIMIT 50',[id,user]);
  const {rows:[counts]}=await db.query(`SELECT count(*) FILTER(WHERE r.kind='like')::int AS likes,
   count(*) FILTER(WHERE r.kind='cheers')::int AS cheers,max(r.kind) FILTER(WHERE r.user_id=$2) AS "myReaction"
   FROM business_post_reactions r JOIN users u ON u.id=r.user_id AND u.status='active'
   WHERE r.post_id=$1 AND NOT users_blocked(r.user_id,$2)`,[id,user]);
  return {comments:rows,...counts};
 }));
 const params=s.object({id:s.uuid,commentId:s.uuid});
 app.put<{Params:{id:string;commentId:string};Body:{body:string}}>(url+'/comments/:commentId',{
  schema:{...schema,params,body:s.object({body:{type:'string',minLength:1,maxLength:2000,pattern:'\\S'}}),
   response:{...s.errors,200:comments}},
 },req=>transaction(pool,async db=>{
  const id=req.params.id,user=req.userId,comment=req.params.commentId,body=req.body.body.trim();
  await requirePublishing(db,user);
  await requirePlatformFeature(db,'comments');
  await visiblePost(db,id,allowTest,true);
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,220054))',[user]);
  const {rows:[previous]}=await db.query('SELECT post_id,user_id,body,hidden_at,deleted_at FROM business_post_comments WHERE id=$1',[comment]);
  if(previous&&(previous.post_id!==id||previous.user_id!==user||previous.body!==body||previous.hidden_at||previous.deleted_at)) throw conflict();
  if(!previous) {
   const {rows:[budget]}=await db.query("SELECT count(*)::int AS n FROM business_post_comments WHERE user_id=$1 AND created_at>=now()-interval '1 hour'",[user]);
   if(budget.n>=30) throw new ApiError(429,'COMMENT_LIMIT','Повторите позже');
   const inserted=await db.query('INSERT INTO business_post_comments(id,post_id,user_id,body) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
    [comment,id,user,body]);
   if(!inserted.rowCount) throw conflict();
  }
  return (await db.query(commentsSql+' AND c.id=$3',[id,user,comment])).rows[0];
 }));
 app.delete<{Params:{id:string;commentId:string}}>(url+'/comments/:commentId',{schema:{...schema,params}},async(req,reply)=>{
  const {id,commentId}=req.params;
  const result=await pool.query("UPDATE business_post_comments SET deleted_at=coalesce(deleted_at,now()),body='Удалён' WHERE id=$1 AND post_id=$2 AND user_id=$3",
   [commentId,id,req.userId]);
  if(!result.rowCount) throw notFound();
  return reply.code(204).send();
 });
 app.put<{Params:{id:string};Body:{kind:'like'|'cheers'|null}}>(url+'/reaction',{schema:{...schema,
  body:s.object({kind:nullableReaction}),response:{...s.errors,200:s.object({kind:nullableReaction})}},
 },req=>transaction(pool,async db=>{
  const id=req.params.id,user=req.userId,kind=req.body.kind;
  await requirePublishing(db,user);
  await visiblePost(db,id,allowTest,true);
  if(kind) await db.query(`INSERT INTO business_post_reactions(post_id,user_id,kind) VALUES($1,$2,$3)
   ON CONFLICT(post_id,user_id) DO UPDATE SET kind=excluded.kind`,[id,user,kind]);
  else await db.query('DELETE FROM business_post_reactions WHERE post_id=$1 AND user_id=$2',[id,user]);
  return {kind};
 }));
}

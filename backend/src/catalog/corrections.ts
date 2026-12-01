import {authorizeOperator,auditOperator,consumerActor,type PlatformOperator} from '../admin/operator.js';
import type {FastifyInstance} from 'fastify';
import type pg from 'pg';
import {requirePlatformFeature} from '../admin/platform-settings.js';
import {isDeepStrictEqual} from 'node:util';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import {decodeCursor,encodeCursor} from '../http/pagination.js';
import * as s from '../http/schemas.js';
import {tokenHash} from '../identity/sessions.js';
import {normalizeGtin} from './gtin.js';
import {requireModerator} from './proposals.js';
import {applyChanges,changesFor,correctionFields,evidenceLink,target,type Change,type CorrectionType} from './correction-fields.js';

const statuses=['pending','accepted','rejected','needs_info'] as const;
export type Decision='accepted'|'rejected'|'needs_info'|'restored';
interface Submission {
 id:string; targetType:CorrectionType; targetKey:string; field:string; proposedValue:string;
 comment?:string; sourceUrl?:string; evidenceId?:string; rightsConfirmed?:boolean;
}
const time=(col:string)=>`to_char(${col} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const columns=`id,submitter_id AS "submitterId",target_type AS "targetType",target_key AS "targetKey",target_label AS "targetLabel",
 field,before_value AS "beforeValue",proposed_value AS "proposedValue",comment,source_url AS "sourceUrl",
 evidence_id AS "evidenceId",rights_confirmed AS "rightsConfirmed",status,version,decision,
 ${time('created_at')} AS "createdAt",${time('updated_at')} AS "updatedAt"`;
const targetType={type:'string',enum:Object.keys(correctionFields)};
const nullableUuid={anyOf:[s.uuid,{type:'null'}]};
const jsonObject={type:'object',additionalProperties:true};
const correction=s.object({
 id:s.uuid,submitterId:nullableUuid,targetType,targetKey:{type:'string'},targetLabel:{type:'string'},field:{type:'string'},
 beforeValue:jsonObject,proposedValue:{type:'string'},comment:s.nullableText(1500),sourceUrl:s.nullableText(1000),
 evidenceId:nullableUuid,rightsConfirmed:{type:'boolean'},status:{type:'string',enum:statuses},version:s.version,
 decision:s.nullableText(1500),createdAt:s.timestamp,updatedAt:s.timestamp,
});

function text(value:string|undefined) {
 const trimmed=value?.trim();
 if(trimmed?.includes('\0')) throw new ApiError(422,'INVALID_CORRECTION','Проверьте текст предложения');
 return trimmed||null;
}
async function addHistory(db:pg.PoolClient,id:string,version:number,actor:string|null,action:string,note:string|null,changes:Change[]|null=null) {
 await db.query('INSERT INTO catalog_correction_history(correction_id,version,actor_id,action,note,changes) VALUES($1,$2,$3,$4,$5,$6)',
  [id,version,actor,action,note,changes===null?null:JSON.stringify(changes)]);
}

function ownerCorrection(row: Record<string,unknown>) {
 return ['image','logo'].includes(String(row.field)) ? {...row,beforeValue:{}} : row;
}

async function submit(pool:pg.Pool,user:string,data:Submission,allowTest:boolean) {
 return transaction(pool,db=>submitCorrection(db,user,data,allowTest));
}
export async function submitCorrection(db:pg.PoolClient,user:string,data:Submission,allowTest:boolean) {
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,71))',[user]);
  const value=text(data.proposedValue);
  const evidenceId=data.evidenceId?.toLowerCase()??null,comment=text(data.comment),source=data.sourceUrl?evidenceLink(data.sourceUrl):null;
  if(!value && (!evidenceId||!['image','logo'].includes(data.field))) throw new ApiError(422,'CORRECTION_VALUE_REQUIRED','Укажите правильное значение');
  const raw=data.targetType==='barcode'?normalizeGtin(data.targetKey.trim()):data.targetKey.trim().toLowerCase();
  const fingerprint=tokenHash(JSON.stringify([data.targetType,raw,data.field,value?.normalize('NFKC').toLocaleLowerCase('ru-RU')??'']));
  const id=data.id.toLowerCase();
  const prior=(await db.query(`SELECT ${columns},fingerprint FROM catalog_corrections WHERE id=$1 AND submitter_id=$2`,[id,user])).rows[0];
  if(prior) {
   if(prior.fingerprint!==fingerprint||prior.evidenceId!==evidenceId||prior.comment!==comment||prior.sourceUrl!==source||prior.rightsConfirmed!==!!data.rightsConfirmed) throw conflict();
   return ownerCorrection(prior);
  }
  await requirePlatformFeature(db,'catalogSubmissions');
  if((await db.query('SELECT 1 FROM catalog_corrections WHERE id=$1',[id])).rowCount) throw conflict();
  const budget=await db.query("SELECT count(*)::int AS n FROM catalog_corrections WHERE submitter_id=$1 AND created_at>now()-interval '24 hours'",[user]);
  if(budget.rows[0].n>=10) throw new ApiError(429,'CORRECTION_BUDGET','Дневной лимит предложений исчерпан');
  if((await db.query("SELECT 1 FROM catalog_corrections WHERE submitter_id=$1 AND fingerprint=$2 AND status IN ('pending','needs_info')",[user,fingerprint])).rowCount) {
   throw new ApiError(409,'DUPLICATE_CORRECTION','Такое предложение уже ожидает рассмотрения');
  }
  if(evidenceId&&!(await db.query(`SELECT id FROM media_assets WHERE id=$1 AND owner_id=$2
    AND deleted_at IS NULL AND moderation_status<>'hidden' FOR SHARE`,[evidenceId,user])).rowCount) throw notFound();
  const selection=await target(db,data.targetType,raw,data.field,allowTest);
  const row=(await db.query(`INSERT INTO catalog_corrections(id,submitter_id,target_type,target_key,target_label,field,before_value,
    proposed_value,comment,source_url,evidence_id,rights_confirmed,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
    RETURNING ${columns}`,[id,user,data.targetType,selection.key,selection.label,data.field,selection.value,value??'',comment,source,evidenceId,!!data.rightsConfirmed,fingerprint])).rows[0];
  await addHistory(db,id,1,user,'submitted',null);
  return ownerCorrection(row);
}

interface Page {limit?:string;cursor?:string;status?:string}
async function list(pool:pg.Pool,user:string,query:Page,moderator=false) {
 if(moderator) await requireModerator(pool,user);
 const cursor=decodeCursor(query.cursor),limit=Number(query.limit??20);
 const rows=(await pool.query(`SELECT ${columns} FROM catalog_corrections
   WHERE ($1::uuid IS NULL OR submitter_id=$1) AND ($2::text IS NULL OR status=$2)
   AND ($3::timestamptz IS NULL OR (created_at,id)<($3,$4::uuid))
   ORDER BY created_at DESC,id DESC LIMIT $5`,[moderator?null:user,query.status??null,cursor?.[0]??null,cursor?.[1]??null,limit+1])).rows;
 const items=rows.slice(0,limit);
 return {items:moderator?items:items.map(ownerCorrection),nextCursor:rows.length>limit?encodeCursor(items.at(-1)!):null};
}
async function history(pool:pg.Pool,actor:string,id:string,moderator=false) {
 if(moderator) await requireModerator(pool,actor);
 else if(!(await pool.query('SELECT 1 FROM catalog_corrections WHERE id=$1 AND submitter_id=$2',[id,actor])).rowCount) throw notFound();
 const rows=(await pool.query(`SELECT version,action,note,${time('created_at')} AS "createdAt"
  FROM catalog_correction_history WHERE correction_id=$1 ORDER BY version DESC`,[id])).rows;
 if(!rows.length) throw notFound();
 return {items:rows};
}

async function clarify(pool:pg.Pool,user:string,id:string,version:number,note:string) {
 return transaction(pool,async db=>{
  const row=(await db.query('SELECT status,version FROM catalog_corrections WHERE id=$1 AND submitter_id=$2 FOR UPDATE',[id,user])).rows[0];
  if(!row) throw notFound();
  if(row.status!=='needs_info'||row.version!==version||!text(note)) throw conflict();
  const updated=(await db.query(`UPDATE catalog_corrections SET status='pending',version=version+1,updated_at=now()
    WHERE id=$1 RETURNING ${columns}`,[id])).rows[0];
  await addHistory(db,id,updated.version,user,'clarified',text(note));
  return ownerCorrection(updated);
 });
}

export async function decide(
 pool:pg.Pool,actor:PlatformOperator,id:string,body:{version:number;action:Decision;reason:string;value?:string},allowTest:boolean,
) {
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'corrections');
  const row=(await db.query('SELECT * FROM catalog_corrections WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!row) throw notFound();
  const reason=text(body.reason);
  if(row.version!==body.version||!reason||(
    body.action==='restored'?row.status!=='accepted':!['pending','needs_info'].includes(row.status)
  )) throw conflict();
  let changes:Change[]|null=null;
  if(body.action==='accepted'||body.action==='restored') {
   await db.query('SELECT pg_advisory_xact_lock(220024)');
   if(body.action==='restored') {
    changes=row.applied_change as Change[];
    try {
     await applyChanges(db,changes,true);
    } catch(error) {
     const code=(error as {code?:string}).code;
     if(code==='23503'||code==='23505') throw new ApiError(409,'RESTORE_CONFLICT','Прежнее значение больше нельзя восстановить. Проверьте каталог.');
     throw error;
    }
   } else {
    const selection=await target(db,row.target_type,row.target_key,row.field,allowTest,true);
    if(!isDeepStrictEqual(selection.value,row.before_value)) throw new ApiError(409,'CATALOG_CHANGED','Значение уже изменилось. Запросите новое предложение.');
    changes=await changesFor(db,selection,row.target_type,row.field,body.value??row.proposed_value,{
     id:row.evidence_id,source:row.source_url,rights:row.rights_confirmed,
    });
    await applyChanges(db,changes);
   }
  }
  const updated=(await db.query(`UPDATE catalog_corrections SET status=$2,decision=$3,applied_change=$4,
    updated_at=now(),version=version+1 WHERE id=$1 RETURNING ${columns}`,
    [id,body.action==='restored'?'rejected':body.action,reason,body.action==='accepted'?JSON.stringify(changes):row.applied_change===null?null:JSON.stringify(row.applied_change)])).rows[0];
  await addHistory(db,id,updated.version,consumerActor(actor),body.action,reason,changes);
  await auditOperator(db,actor,{action:'catalog.correction.'+body.action,type:'catalog_correction',id,reason,
   before:{status:row.status,version:row.version},after:{status:updated.status,version:updated.version}});
  return updated;
 });
}

export async function correctionRoutes(app:FastifyInstance,pool:pg.Pool,allowTest:boolean) {
 const secure={security:[{bearerAuth:[]}],response:s.errors};
 const schema=(response:unknown)=>({...secure,response:{...s.errors,200:response}});
 const status={type:'string',enum:statuses};
 const page=s.object({...s.pageQuery.properties,status},[]);
 const reason={type:'string',minLength:1,maxLength:1500,pattern:'\\S'};
 app.put<{Params:{id:string};Body:Omit<Submission,'id'>}>('/v1/catalog-corrections/:id',{schema:{
  ...schema(correction),params:s.idParams,body:s.object({
   targetType,targetKey:{type:'string',minLength:1,maxLength:36},field:{type:'string',minLength:1,maxLength:32},
   proposedValue:{type:'string',maxLength:1000},comment:{type:'string',maxLength:1500},sourceUrl:{type:'string',maxLength:1000},
   evidenceId:s.uuid,rightsConfirmed:{type:'boolean'},
  },['targetType','targetKey','field','proposedValue']),
 }},req=>submit(pool,req.userId,{...req.body,id:req.params.id},allowTest));
 const historyResponse=s.object({items:{type:'array',items:s.object({
  version:s.version,action:{type:'string'},note:s.nullableText(1500),createdAt:s.timestamp,
 })}});
 for(const moderator of [false,true]) {
  const prefix=moderator?'/v1/moderation/catalog-corrections':'/v1/me/catalog-corrections';
  app.get<{Querystring:Page}>(prefix,{schema:{...schema(s.page(correction)),querystring:page}},req=>list(pool,req.userId,req.query,moderator));
  app.get<{Params:{id:string}}>(prefix+'/:id/history',{schema:{...schema(historyResponse),params:s.idParams}},req=>history(pool,req.userId,req.params.id,moderator));
 }
 app.get('/v1/me/catalog-correction-events',{schema:{...schema(s.object({items:{type:'array',items:s.object({
  correctionId:s.uuid,targetLabel:{type:'string'},version:s.version,action:{type:'string'},note:s.nullableText(1500),createdAt:s.timestamp,
 })}}))}},async req=>{
  const items=(await pool.query(`SELECT c.id AS "correctionId",c.target_label AS "targetLabel",h.version,h.action,h.note,${time('h.created_at')} AS "createdAt"
   FROM catalog_correction_history h JOIN catalog_corrections c ON c.id=h.correction_id WHERE c.submitter_id=$1
   AND h.action IN ('accepted','rejected','needs_info','restored') ORDER BY h.created_at DESC,c.id LIMIT 30`,[req.userId])).rows;
  return {items};
 });
 app.post<{Params:{id:string};Body:{version:number;note:string}}>('/v1/me/catalog-corrections/:id/clarification',{
  schema:{...schema(correction),params:s.idParams,body:s.object({version:s.version,note:reason})},
 },req=>clarify(pool,req.userId,req.params.id,req.body.version,req.body.note));
 app.post<{Params:{id:string};Body:{version:number;action:Decision;reason:string;value?:string}}>('/v1/moderation/catalog-corrections/:id/decision',{
  schema:{...schema(correction),params:s.idParams,body:s.object({version:s.version,action:{type:'string',enum:['accepted','rejected','needs_info','restored']},
   reason,value:{type:'string',maxLength:1000}},['version','action','reason'])},
 },req=>decide(pool,req.userId,req.params.id,req.body,allowTest));
}

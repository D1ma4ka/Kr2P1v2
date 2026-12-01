import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import type {FastifyInstance} from 'fastify';
import type pg from 'pg';
import {ApiError} from '../http/errors.js';
import * as s from '../http/schemas.js';

const ids=['terms','community','content','privacy','deletion','child-safety','support'];
const directory=new URL(import.meta.url.includes('/dist/')?'../../../legal/':'../../legal/',import.meta.url);
const documents=ids.map(id=>{
  const text=readFileSync(new URL(id+'.txt',directory),'utf8');
  return {id,title:text.split('\n')[0]!,text};
});
export const documentVersion=createHash('sha256').update(JSON.stringify(documents)).digest('hex');
export const versionSchema={type:'string',pattern:'^[0-9a-f]{64}$'};
export const acceptanceBody=s.object({version:versionSchema,terms:{type:'boolean',enum:[true]},communityAndContent:{type:'boolean',enum:[true]}});
const needsAcceptance=(approval?:string)=>approval===documentVersion;
export function publicDocuments(app:FastifyInstance,approval?:string) {
  app.get('/v1/legal/documents',{schema:{response:{200:s.object({
    version:versionSchema,approved:{type:'boolean'},documents:{type:'array',items:s.object({id:{type:'string'},title:{type:'string'},text:{type:'string'}})}
  })}}},async()=>({version:documentVersion,approved:needsAcceptance(approval),documents}));
}

const ugcRoutes=new Set([
  '/v1/checkins','/v1/checkins/:id','/v1/checkins/:id/media','/v1/media',
  '/v1/social/organization-publications/:id/comments/:commentId','/v1/social/organization-publications/:id/reaction',
  '/v1/social/checkins/:id/comments/:commentId','/v1/position-proposals','/v1/position-proposals/:id',
  '/v1/me/profile','/v1/me/handle','/v1/venues/:id/menu/draft','/v1/venues/:id/menu/draft/items/:positionId','/v1/venues/:id/menu/publish'
]);

export function accountDocuments(app:FastifyInstance,pool:pg.Pool,production:boolean,approval?:string) {
  const approved=needsAcceptance(approval);
  const accepted=async(user:string)=>!!(await pool.query('SELECT 1 FROM legal_acceptances WHERE user_id=$1 AND version=$2',[user,documentVersion])).rowCount;
  app.get('/v1/me/legal',{schema:{security:[{bearerAuth:[]}],response:{...s.errors,200:s.object({
    approved:{type:'boolean'},accepted:{type:'boolean'},version:versionSchema})}}},async req=>
    ({approved,version:documentVersion,accepted:approved && await accepted(req.userId)}));
  app.put<{Body:{version:string;terms:true;communityAndContent:true}}>('/v1/me/legal',{schema:{security:[{bearerAuth:[]}],
    body:acceptanceBody,response:{...s.errors,204:{type:'null'}}}},async(req,reply)=>{
    if(!approved || req.body.version!==documentVersion) throw new ApiError(409,'LEGAL_VERSION','Откройте текущую утверждённую редакцию документов');
    await pool.query('INSERT INTO legal_acceptances(user_id,version) VALUES($1,$2) ON CONFLICT DO NOTHING',[req.userId,documentVersion]);
    return reply.code(204).send();
  });
  app.addHook('preHandler',async req=>{
    if(!['POST','PUT','PATCH'].includes(req.method) || !ugcRoutes.has(req.routeOptions.url??'')) return;
    if(!approved) {
      if(production || approval) throw new ApiError(503,'LEGAL_UNPUBLISHED','Публикации откроются после утверждения правил');
      return; // Isolated pre-publication development instance, no effective agreement.
    }
    if(!await accepted(req.userId)) throw new ApiError(403,'LEGAL_REQUIRED','Примите текущие документы в настройках аккаунта');
  });
}

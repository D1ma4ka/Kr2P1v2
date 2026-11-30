import type pg from 'pg';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import * as s from '../http/schemas.js';
import {confirmAdmin,type Credentials} from './auth.js';
import {authorizeOperator} from './operator.js';
import type {AdminPrincipal} from './access.js';
import {proofFields} from './team-routes.js';
import {applyImport,importColumns,importHeaders,listImports,previewImport,rollbackImport,type Mapping,type Upload} from './catalog-import.js';

const fields = {format:{type:'string',enum:['csv','xlsx']},
 file:{type:'string',minLength:4,maxLength:5_592_408,pattern:'^[A-Za-z0-9+/]+={0,2}$'}};
const mapping = s.object(Object.fromEntries(importColumns.map(name=>[name,{type:'integer',minimum:0,maximum:79}])),
 ['name','brewery','source']);
const large = {bodyLimit:6*1024*1024};
export function importRoutes(app:FastifyInstance,path:string,pool:pg.Pool,key:Buffer,current:(request:FastifyRequest)=>Promise<AdminPrincipal>) {
 const prefix = path+'/catalog/imports';
 const schema = {hide:true};
 const editor = async (req:FastifyRequest) => {
  const actor = await current(req);
  await authorizeOperator(pool,actor,'catalog');
  return actor;
 };
 app.get(prefix,{schema},async req=>{await editor(req);return listImports(pool);});
 app.post<{Body:Upload}>(prefix+'/columns',{...large,schema:{...schema,body:s.object(fields)}},
  async req=>{await editor(req);return importHeaders(req.body);});
 app.post<{Body:Upload&{mapping:Mapping}}>(prefix+'/preview',{...large,schema:{...schema,body:s.object({...fields,mapping})}},
  async req=>{await editor(req);return previewImport(pool,req.body);});
 app.post<{Params:{id:string};Body:Credentials&Upload&{mapping:Mapping;checksum:string}}>(prefix+'/:id',{
  ...large,schema:{...schema,params:s.idParams,body:s.object({...fields,...proofFields,mapping,checksum:{type:'string',pattern:'^[a-f0-9]{64}$'}})}},
  async req=>{
   const actor = await editor(req);
   await confirmAdmin(pool,key,req.ip,actor,req.body);
   return applyImport(pool,actor,req.params.id,req.body,req.body.checksum);
  });
 app.post<{Params:{id:string};Body:Credentials}>(prefix+'/:id/rollback',{
  schema:{...schema,params:s.idParams,body:s.object(proofFields)}},async req=>{
  const actor = await editor(req);
  await confirmAdmin(pool,key,req.ip,actor,req.body);
  return rollbackImport(pool,actor,req.params.id);
 });
}

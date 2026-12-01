import {transaction} from '../db/pool.js';
import {authorizeOperator,auditOperator} from './operator.js';
import {adminProposals,decideProposal,type ProposalDecision} from '../business/communications.js';
import {adminClaims,decideClaim,type Decision} from '../business/claims.js';
import {nullable} from '../business/routes.js';
import type pg from 'pg';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import * as s from '../http/schemas.js';
import {requireSection,type AdminPrincipal} from './access.js';
import {ApiError} from '../http/errors.js';
import {confirmAdmin,type Credentials} from './auth.js';
import {proofFields} from './team-routes.js';
import {businessReview,changeBusinessReview,changeRepresentative,type OrganizationType,type Review,type Representative} from './business-review.js';

const policyId='00000000-0000-4000-8000-000000000054';
const kind={type:'string',enum:['venues','breweries']};
const version={...s.version,minimum:0};
const text=(maxLength:number)=>({type:'string',minLength:1,maxLength,pattern:'\\S'});
type Identity={kind:OrganizationType;id:string};

export function businessRoutes(app:FastifyInstance,path:string,pool:pg.Pool,key:Buffer,allowTest:boolean,
 current:(request:FastifyRequest)=>Promise<AdminPrincipal>) {
 const base=path+'/organizations/:kind/:id/review';
 const schema={hide:true,params:s.object({kind,id:s.uuid})};
 async function owner(req:FastifyRequest,body:Credentials) {
  const actor=await current(req);
  if(actor.role!=='super_admin') throw new ApiError(403,'FORBIDDEN','Требуется владелец панели');
  await confirmAdmin(pool,key,req.ip,actor,body);
  return actor;
 }
 app.get(path+'/business/claims',{schema:{hide:true}},async req=>{
  const actor=await current(req);
  if(!['super_admin','administrator'].includes(actor.role))
   throw new ApiError(403,'FORBIDDEN','Заявки доступны администраторам');
  return adminClaims(pool);
 });
 app.put<{Params:{id:string};Body:Decision&Credentials}>(path+'/business/claims/:id',{
  schema:{hide:true,params:s.idParams,body:s.object({...proofFields,approve:{type:'boolean'},organizationId:nullable(s.uuid),reason:text(1500)})},
 },async req=>decideClaim(pool,await owner(req,req.body),req.params.id,req.body,allowTest));
 app.get(path+'/business/proposals',{schema:{hide:true}},async req=>{
  requireSection(await current(req),'events');
  return adminProposals(pool);
 });
 app.put<{Params:{id:string};Body:ProposalDecision&Credentials}>(path+'/business/proposals/:id',{
  schema:{hide:true,params:s.idParams,body:s.object({...proofFields,approve:{type:'boolean'},campaignId:nullable(s.uuid),reason:text(1500)})},
 },async req=>decideProposal(pool,await owner(req,req.body),req.params.id,req.body,allowTest));
 app.get(path+'/business/policy',{schema:{hide:true}},async req=>{
  requireSection(await current(req),'events');
  return (await pool.query('SELECT news,marketing FROM business_communication_policy WHERE singleton')).rows[0];
 });
 app.put<{Body:Credentials&{news:boolean;marketing:boolean;reason:string}}>(path+'/business/policy',{
  schema:{hide:true,body:s.object({...proofFields,news:{type:'boolean'},marketing:{type:'boolean'},reason:text(1500)})},
 },async req=>{
  const actor=await owner(req,req.body);
  return transaction(pool,async db=>{
   await authorizeOperator(db,actor,'events');
   const {news,marketing,reason}=req.body;
   const clean={news,marketing};
   await db.query('UPDATE business_communication_policy SET news=$1,marketing=$2 WHERE singleton',[news,marketing]);
   await auditOperator(db,actor,{action:'business.communication_policy',type:'business_policy',id:policyId,reason,after:clean});
   return clean;
  });
 });
 app.get<{Params:Identity}>(base,{schema},async req=>{
  const actor=await current(req);
  requireSection(actor,req.params.kind);
  if (!['super_admin','administrator'].includes(actor.role))
   throw new ApiError(403,'FORBIDDEN','Проверки организаций доступны администраторам');
  return businessReview(pool,req.params.kind,req.params.id,allowTest);
 });
 app.put<{Params:Identity;Body:Review&Credentials}>(base,{schema:{...schema,
  body:s.object({...proofFields,version,state:{type:'string',enum:['pending','verified','rejected','archived']},source:text(1000),note:text(1500)})}},
  async req=>changeBusinessReview(pool,await owner(req,req.body),req.params.kind,req.params.id,req.body,allowTest));
 app.put<{Params:Identity&{userId:string};Body:Representative&Credentials}>(base+'/people/:userId',{schema:{hide:true,
  params:s.object({kind,id:s.uuid,userId:s.uuid}),body:s.object({...proofFields,version,
   state:{type:'string',enum:['pending','confirmed','rejected','revoked']},
   proposedRole:{type:'string',enum:['owner','manager','editor']},reason:text(1500)})}},async req=>
  changeRepresentative(pool,await owner(req,req.body),req.params.kind,req.params.id,req.params.userId,req.body,allowTest));
}

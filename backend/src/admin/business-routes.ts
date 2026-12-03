import {menuPresetId,menuStyleSchema,normalizedMenuStyle,type MenuStyle} from '../business/menu-design.js';
import {catalogUuid} from './pet-editor.js';
import type {MediaService} from '../media/service.js';
import {activateTrial,saveTrialPolicy,trialHistory,updateTrial} from '../business/trials.js';
import {adminPlans,assignTestPlan,savePlan} from '../business/plans.js';
import {lockOrganization,organizationFields,type Identity as BusinessIdentity} from '../business/access.js';
import {transaction} from '../db/pool.js';
import {authorizeOperator,auditOperator} from './operator.js';
import {adminProposals,decideProposal,type ProposalDecision} from '../business/communications.js';
import {adminClaims,decideClaim,type Decision} from '../business/claims.js';
import type pg from 'pg';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import * as s from '../http/schemas.js';
import {requireSection,type AdminPrincipal} from './access.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import {confirmAdmin,type Credentials} from './auth.js';
import {proofFields} from './team-routes.js';
import {businessReview,changeBusinessReview,changeRepresentative,type OrganizationType,type Review,type Representative} from './business-review.js';

const nullable=(item:object)=>({anyOf:[item,{type:'null'}]});
const policyId='00000000-0000-4000-8000-000000000054';
const kind={type:'string',enum:['venues','breweries']};
const version={...s.version,minimum:0};
const text=(maxLength:number)=>({type:'string',minLength:1,maxLength,pattern:'\\S'});
type Identity={kind:OrganizationType;id:string};

export function businessRoutes(app:FastifyInstance,path:string,pool:pg.Pool,key:Buffer,allowTest:boolean,
 current:(request:FastifyRequest)=>Promise<AdminPrincipal>,enableTestPlans:boolean,media?:MediaService) {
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
 if(media) app.get<{Params:{id:string}}>(path+'/business/claims/:id/evidence',{schema:{hide:true,params:s.idParams}},async(req,reply)=>{
  const actor=await current(req);
  if(!['super_admin','administrator'].includes(actor.role))
   throw new ApiError(403,'FORBIDDEN','Подтверждения доступны администраторам');
  return reply.type('image/jpeg').send(await media.getClaimEvidence(req.params.id));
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
 app.get(path+'/business/pos-status',{schema:{hide:true}},async req=>{
  requireSection(await current(req),'settings');
  const {rows}=await pool.query(`SELECT i.provider,i.enabled,count(DISTINCT i.id)::int AS integrations,
    count(r.id) FILTER(WHERE r.state='applied')::int AS applied,count(r.id) FILTER(WHERE r.state='conflict')::int AS conflicts,
    max(r.created_at) AS "latestRun"
    FROM business_pos_integrations i JOIN business_verification_reviews b ON b.id=i.business_id
    LEFT JOIN venues v ON v.id=b.venue_id LEFT JOIN business_pos_runs r ON r.integration_id=i.id
      AND r.created_at>=now()-interval '30 days'
    WHERE $1 OR (i.provider<>'fixture' AND NOT v.is_test) GROUP BY i.provider,i.enabled ORDER BY i.provider,i.enabled`,[allowTest]);
  return {items:rows};
 });
 app.get(path+'/business/report-operations',{schema:{hide:true}},async req=>{
  requireSection(await current(req),'settings');
  const [{rows:deliveries},{rows:[job]},{rows:[preferences]}]=await Promise.all([
   pool.query(`SELECT state,count(*)::int AS count FROM business_report_deliveries
     WHERE updated_at>=now()-interval '30 days' GROUP BY state ORDER BY state`),
   pool.query(`SELECT result,finished_at AS "finishedAt" FROM platform_job_status WHERE name='business_reports'`),
   pool.query('SELECT count(*)::int AS enabled FROM business_report_preferences WHERE enabled'),
  ]);
  return {deliveries,job:job??null,enabled:preferences.enabled};
 });
 app.get(path+'/business/menu-presets',{schema:{hide:true}},async req=>{
  requireSection(await current(req),'venues');
  return {items:(await pool.query('SELECT id,name,version,published,style FROM business_menu_design_presets ORDER BY name,id')).rows};
 });
 app.put<{Params:{id:string};Body:Credentials&{name:string;version:number;published:boolean;style:MenuStyle;reason:string}}>(
  path+'/business/menu-presets/:id',{
   schema:{hide:true,params:s.object({id:menuPresetId}),body:s.object({...proofFields,name:text(100),version,
     published:{type:'boolean'},style:menuStyleSchema,reason:text(1500)})},
  },async req=>{
   const actor=await owner(req,req.body);
   return transaction(pool,async db=>{
    await authorizeOperator(db,actor,'venues');
    const {id}=req.params;
    const {name,published,style,reason}=req.body;
    if(name.includes('\0')) throw new ApiError(422,'INVALID_TEXT','Проверьте название шаблона');
    const {rows:[before]}=await db.query('SELECT id,name,version,published,style FROM business_menu_design_presets WHERE id=$1 FOR UPDATE',[id]);
    if((before?.version??0)!==req.body.version) throw conflict();
    const {rows:[after]}=await db.query(`INSERT INTO business_menu_design_presets(id,name,published,style) VALUES($1,$2,$3,$4)
      ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name,published=EXCLUDED.published,style=EXCLUDED.style,
        version=business_menu_design_presets.version+1 WHERE business_menu_design_presets.version=$5
      RETURNING id,name,version,published,style`,[id,name.trim(),published,JSON.stringify(normalizedMenuStyle(style)),req.body.version]);
    if(!after) throw conflict();
    await auditOperator(db,actor,{action:'business.menu_preset.save',type:'business_menu_preset',id:catalogUuid(id),reason:reason.trim(),before,after});
    return after;
   });
  });
 app.get(path+'/business/publication-queue',{schema:{hide:true}},async req=>{
  requireSection(await current(req),'events');
  const [{rows:items},{rows:[job]}]=await Promise.all([
   pool.query(`SELECT q.post_id AS id,q.state,q.timezone,q.due_at AS "dueAt",q.version,q.attempts,q.last_error AS "lastError",
     p.title,p.body,p.kind,coalesce(v.name,br.name) AS organization
     FROM business_scheduled_posts q JOIN business_posts p ON p.id=q.post_id
     JOIN business_verification_reviews b ON b.id=q.business_id LEFT JOIN venues v ON v.id=b.venue_id
     LEFT JOIN breweries br ON br.id=b.brewery_id WHERE $1 OR v.is_test IS DISTINCT FROM true
     ORDER BY CASE q.state WHEN 'pending_review' THEN 0 WHEN 'failed' THEN 1 ELSE 2 END,q.due_at DESC LIMIT 100`,[allowTest]),
   pool.query(`SELECT result,finished_at AS "finishedAt" FROM platform_job_status WHERE name='business_publications'`),
  ]);
  return {items,job:job??null};
 });
 app.put<{Params:{id:string};Body:Credentials&{approve:boolean;version:number;reason:string}}>(path+'/business/publication-queue/:id',{
  schema:{hide:true,params:s.idParams,body:s.object({...proofFields,approve:{type:'boolean'},version:s.version,reason:text(1500)})},
 },async req=>{
  const actor=await owner(req,req.body);
  return transaction(pool,async db=>{
   await authorizeOperator(db,actor,'events');
   const {id}=req.params;
   const {rows:[owner]}=await db.query(`SELECT b.venue_id,b.brewery_id FROM business_scheduled_posts q
     JOIN business_verification_reviews b ON b.id=q.business_id WHERE q.post_id=$1`,[id]);
   if(!owner) throw notFound();
   const org:BusinessIdentity=owner.venue_id?{kind:'venue',id:owner.venue_id}:{kind:'brewery',id:owner.brewery_id};
   await lockOrganization(db,org);
   const fields=organizationFields[org.kind];
   if(!(await db.query(`SELECT 1 FROM ${fields.table} WHERE ${fields.alias}.id=$1 AND ${fields.visible}`,[org.id,allowTest])).rowCount) throw notFound();
   const {approve,version,reason}=req.body;
   const {rows:[after]}=await db.query(`UPDATE business_scheduled_posts q SET state=CASE WHEN $3 THEN 'scheduled' ELSE 'cancelled' END,
     version=q.version+1,last_error=CASE WHEN $3 THEN NULL ELSE 'REJECTED' END,updated_at=now()
     FROM business_posts p WHERE q.post_id=$1 AND q.version=$2 AND q.state='pending_review' AND p.id=q.post_id
       AND p.state='draft' AND p.hidden_at IS NULL AND p.version=q.post_version RETURNING q.state,q.version`,[id,version,approve]);
   if(!after) throw conflict();
   await auditOperator(db,actor,{action:'business.scheduled_post.review',type:'business_post',id,reason:reason.trim(),after});
   return after;
  });
 });
 app.get(path+'/business/networks',{schema:{hide:true}},async req=>{
  requireSection(await current(req),'venues');
  const {rows}=await pool.query(`SELECT n.id,n.name,n.active,n.tier,n.version,t.max_branches AS "maxBranches",
    count(b.business_id) FILTER(WHERE b.state='approved')::int AS branches
    FROM business_networks n JOIN business_network_tiers t ON t.code=n.tier
    LEFT JOIN business_network_branches b ON b.network_id=n.id
    GROUP BY n.id,t.max_branches ORDER BY n.created_at DESC LIMIT 100`);
  return {items:rows};
 });
 app.put<{Params:{id:string};Body:Credentials&{active:boolean;tier:string;version:number;reason:string}}>(path+'/business/networks/:id',{
  schema:{hide:true,params:s.idParams,body:s.object({...proofFields,active:{type:'boolean'},
    tier:{type:'string',enum:['free','network_preview']},version:s.version,reason:text(1500)})},
 },async req=>{
  const actor=await owner(req,req.body);
  return transaction(pool,async db=>{
   await authorizeOperator(db,actor,'venues');
   const {active,tier,version,reason}=req.body,id=req.params.id;
   const {rows:[before]}=await db.query('SELECT active,tier,version FROM business_networks WHERE id=$1 FOR UPDATE',[id]);
   if(!before) throw notFound();
   if(before.version!==version) throw conflict();
   const {rows:branches}=await db.query(`SELECT r.venue_id FROM business_network_branches b JOIN business_verification_reviews r ON r.id=b.business_id
    WHERE b.network_id=$1 AND b.state='approved' ORDER BY r.venue_id`,[id]);
   for(const branch of branches) await lockOrganization(db,{kind:'venue',id:branch.venue_id});
   const {rows:[plan]}=await db.query('SELECT max_branches FROM business_network_tiers WHERE code=$1',[tier]);
   if(tier!==before.tier&&branches.length>plan.max_branches)
    throw new ApiError(409,'NETWORK_BRANCH_LIMIT','Сначала согласуйте новый лимит действующих филиалов');
   const {rows:[after]}=await db.query(`UPDATE business_networks SET active=$2,tier=$3,version=version+1
    WHERE id=$1 RETURNING active,tier,version`,[id,active,tier]);
   await auditOperator(db,actor,{action:'business.network.update',type:'business_network',id,reason:reason.trim(),before,after});
   return after;
  });
 });
 const planCode={type:'string',pattern:'^[a-z][a-z0-9_]{1,39}$'};
 const businessParams=s.object({kind:{type:'string',enum:['venue','brewery']},id:s.uuid});
 const trialDays={type:'integer',minimum:1,maximum:180};
 app.get(path+'/business/trials',{schema:{hide:true}},async req=>{
  requireSection(await current(req),'settings');
  return trialHistory(pool,allowTest);
 });
 app.put<{Body:Credentials&{defaultDays:number;version:number;reason:string}}>(path+'/business/trial-policy',{
  schema:{hide:true,body:s.object({...proofFields,defaultDays:trialDays,version:s.version,reason:text(1500)})},
 },async req=>{
  const actor=await owner(req,req.body);
  return saveTrialPolicy(pool,actor,req.body,req.body.reason.trim());
 });
 app.post<{Params:BusinessIdentity;Body:Credentials&{durationDays?:number;reason:string}}>(path+'/business/:kind/:id/trial',{
  schema:{hide:true,params:businessParams,body:s.object({...proofFields,durationDays:trialDays,reason:text(1500)},
    ['password','code','reason'])},
 },async req=>{
  const actor=await owner(req,req.body);
  return activateTrial(pool,actor,req.params,allowTest,req.body.durationDays,req.body.reason.trim());
 });
 app.put<{Params:{id:string};Body:Credentials&{version:number;action:'extend'|'change'|'end';endsAt?:string;reason:string}}>(
  path+'/business/trials/:id',{schema:{hide:true,params:s.object({id:{type:'string',pattern:'^[1-9][0-9]{0,17}$'}}),
   body:s.object({...proofFields,version:s.version,action:{type:'string',enum:['extend','change','end']},
    endsAt:s.timestamp,reason:text(1500)},['password','code','version','action','reason'])}},
  async req=>{
   const actor=await owner(req,req.body);
   return updateTrial(pool,actor,req.params.id,req.body,allowTest,req.body.reason.trim());
  });
 app.get(path+'/business/plans',{schema:{hide:true}},async req=>{
  requireSection(await current(req),'settings');
  return {...await adminPlans(pool),testAssignments:enableTestPlans};
 });
 app.put<{Body:Omit<Parameters<typeof savePlan>[2],'code'>&Credentials&{reason:string;planCode:string}}>(path+'/business/plans',{
  schema:{hide:true,body:s.object({...proofFields,planCode,version,name:text(80),publications:{type:'boolean'},analyticsExport:{type:'boolean'},
   postsPerDay:{type:'integer',minimum:0,maximum:100},pendingProposals:{type:'integer',minimum:0,maximum:100},
   posSync:{type:'boolean'},reason:text(1500)},['password','code','planCode','version','name','publications','analyticsExport',
   'postsPerDay','pendingProposals','reason'])},
 },async req=>{
  const actor=await owner(req,req.body);
  const {planCode:code,version,name,publications,analyticsExport,postsPerDay,pendingProposals,posSync,reason}=req.body;
  return savePlan(pool,actor,{code,version,name,publications,analyticsExport,postsPerDay,pendingProposals,...(posSync===undefined?{}:{posSync})},reason.trim());
 });
 app.put<{Params:BusinessIdentity;Body:Credentials&{planCode:string;version:number;endsAt:string;reason:string} }>(path+'/business/:kind/:id/plan',{
  schema:{hide:true,params:businessParams,body:s.object({...proofFields,planCode,version:s.version,endsAt:s.timestamp,reason:text(1500)})},
 },async req=>{
  if(!enableTestPlans) throw notFound();
  const actor=await owner(req,req.body);
  const {planCode:code,version,endsAt,reason}=req.body;
  return assignTestPlan(pool,actor,req.params,{code,version,endsAt},reason.trim());
 });
 app.get<{Params:BusinessIdentity}>(path+'/business/:kind/:id/history',{schema:{hide:true,params:businessParams}},async req=>{
  const actor=await current(req),org=req.params,{key,admin}=organizationFields[org.kind];
  requireSection(actor,admin);
  if(!['super_admin','administrator'].includes(actor.role))
   throw new ApiError(403,'FORBIDDEN','Журнал бизнеса доступен администраторам');
  const {rows}=await pool.query(`SELECT a.action,a.details,a.created_at AS "createdAt" FROM business_audit a
   JOIN business_verification_reviews b ON b.id=a.business_id WHERE b.${key}=$1 ORDER BY a.id DESC LIMIT 100`,[org.id]);
  return {items:rows};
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

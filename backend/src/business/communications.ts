import {platformState} from '../admin/platform-settings.js';
import {activePlan,requirePlanFeature} from './plans.js';
import type pg from 'pg';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import {randomUUID} from 'node:crypto';
import * as s from '../http/schemas.js';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import {validDate} from '../checkins/queries.js';
import {requirePublishing} from '../moderation/restrictions.js';
import {authorizeOperator,auditOperator} from '../admin/operator.js';
import type {AdminPrincipal} from '../admin/access.js';
import {saveEventIn} from '../discovery/repository.js';
import {audit,card,lockOrganization,organizationFields,roles,workspace,type Identity} from './access.js';

const text=(maxLength:number)=>({type:'string',minLength:1,maxLength,pattern:'\\S'});
const nullable=(item:object)=>({anyOf:[item,{type:'null'}]});
const postKinds=['news','position_update','menu_update'] as const;
const rewardKinds=['medal','pet_shirt','glass','mascot','poster','decoration'] as const;
const params={kind:{type:'string',enum:['venue','brewery']},id:s.uuid};
const managers=['owner','manager'] as const;
const postColumns='id,kind,title,body,image_id AS "imageId",state,version,published_at AS "publishedAt",hidden_at AS "hiddenAt",created_at AS "createdAt"';
const proposalColumns='id,kind,title,description,specification,image_id AS "imageId",state,decision,event_id AS "eventId",campaign_id AS "campaignId",created_at AS "createdAt"';
type PostKind=typeof postKinds[number];
export type Post={id:string;kind:PostKind;title:string;body:string;imageId:string|null;publish:boolean};
type Event={id:string;title:string;description:string;imageId:string|null;startsAt:string;endsAt:string;address:string;organizer:string;minimumAge:number|null};
type Reward={id:string;title:string;description:string;kind:typeof rewardKinds[number];eventId:string|null};
export type ProposalDecision={approve:boolean;reason:string;campaignId:string|null};

async function verifyImage(db:pg.PoolClient,business:string,image:string|null) {
 if(image&&!(await db.query(`SELECT 1 FROM media_assets WHERE business_owner_id=$1 AND id=$2 AND deleted_at IS NULL
  AND moderation_status<>'hidden' FOR SHARE`,[business,image])).rowCount) throw notFound();
}
export async function checkPostPolicy(db:pg.PoolClient,business:string,kind:PostKind,user:string) {
 requirePlanFeature(await activePlan(db,business),'publications');
 await requirePublishing(db,user);
 const {rows:[policy]}=await db.query('SELECT news,marketing FROM business_communication_policy WHERE singleton FOR SHARE');
 if(!(kind==='news'?policy.news:policy.marketing))
  throw new ApiError(403,'PUBLICATIONS_PAUSED','Публикации этой категории временно отключены');
}
export async function createPost(db:pg.PoolClient,business:string,org:Identity,user:string,input:Post) {
 if((input.kind==='position_update'&&org.kind!=='brewery')||(input.kind==='menu_update'&&org.kind!=='venue')) throw notFound();
 await verifyImage(db,business,input.imageId);
 const {rows:[previous]}=await db.query(`SELECT ${postColumns} FROM business_posts WHERE id=$1 AND business_id=$2`,[input.id,business]);
 if(previous) {
  if(previous.kind===input.kind&&previous.title===input.title.trim()&&previous.body===input.body.trim()&&previous.imageId===input.imageId)
   return previous;
  throw conflict();
 }
 if(input.publish) {
  if(input.kind!=='news'&&(await platformState(db)).businessScheduling)
   throw new ApiError(409,'SCHEDULED_POST','Используйте планировщик публикаций');
  await checkPostPolicy(db,business,input.kind,user);
 }
 const recent=await db.query("SELECT count(*)::int AS n FROM business_posts WHERE business_id=$1 AND created_at>=now()-interval '24 hours'",[business]);
 if(recent.rows[0].n>=(await activePlan(db,business)).postsPerDay) throw new ApiError(429,'POST_LIMIT','Дневной лимит публикаций исчерпан');
 const {rows:[post]}=await db.query(`INSERT INTO business_posts(id,business_id,author_id,kind,title,body,image_id,state,published_at)
  VALUES($1,$2,$3,$4,$5,$6,$7,CASE WHEN $8 THEN 'published' ELSE 'draft' END,CASE WHEN $8 THEN now() END)
  ON CONFLICT DO NOTHING RETURNING ${postColumns}`,[input.id,business,user,input.kind,input.title.trim(),input.body.trim(),input.imageId,input.publish]);
 if(!post) throw conflict();
 if(input.publish&&input.imageId) await db.query("UPDATE media_assets SET moderation_status='approved' WHERE id=$1 AND moderation_status='pending'",[input.imageId]);
 await audit(db,business,user,input.publish?'post.published':'post.drafted',{postId:post.id});
 return post;
}

export async function changePost(db:pg.PoolClient,business:string,user:string,id:string,input:{version:number;publish:boolean},scheduled=false) {
 const {rows:[previous]}=await db.query(`SELECT ${postColumns} FROM business_posts WHERE id=$1 AND business_id=$2 FOR UPDATE`,[id,business]);
 if(!previous) throw notFound();
 if(previous.version!==input.version||previous.hiddenAt||previous.state!==(input.publish?'draft':'published')) throw conflict();
 if(input.publish) {
  if(!scheduled) {
   const scheduledPost=await db.query('SELECT 1 FROM business_scheduled_posts WHERE post_id=$1',[id]);
   if(scheduledPost.rowCount||previous.kind!=='news'&&(await platformState(db)).businessScheduling)
    throw new ApiError(409,'SCHEDULED_POST','Используйте планировщик публикаций');
  }
  await checkPostPolicy(db,business,previous.kind,user);
  await verifyImage(db,business,previous.imageId);
  if(previous.imageId) await db.query("UPDATE media_assets SET moderation_status='approved' WHERE id=$1 AND moderation_status='pending'",[previous.imageId]);
 }
 const {rows:[post]}=await db.query(`UPDATE business_posts SET version=version+1,state=CASE WHEN $2 THEN 'published' ELSE 'withdrawn' END,
  published_at=CASE WHEN $2 THEN now() ELSE published_at END WHERE id=$1 RETURNING ${postColumns}`,[id,input.publish]);
 await audit(db,business,user,input.publish?'post.published':'post.withdrawn',{postId:id});
 return post;
}

async function addProposal(db:pg.PoolClient,business:string,user:string,kind:'event'|'reward',
 input:{id:string;title:string;description:string;imageId:string|null;specification:object}) {
 await verifyImage(db,business,input.imageId);
 const budget=await db.query("SELECT count(*)::int AS n FROM business_proposals WHERE business_id=$1 AND state='pending'",[business]);
 if(budget.rows[0].n>=(await activePlan(db,business)).pendingProposals) throw new ApiError(429,'PROPOSALS_LIMIT','Слишком много предложений на рассмотрении');
 const {rows:[row]}=await db.query(`INSERT INTO business_proposals(id,business_id,kind,title,description,specification,image_id)
  VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING ${proposalColumns}`,
 [input.id,business,kind,input.title.trim(),input.description.trim(),input.specification,input.imageId]);
 if(!row) throw conflict();
 await audit(db,business,user,kind+'.proposed',{proposalId:row.id});
 return row;
}

export function communicationRoutes(app:FastifyInstance,pool:pg.Pool,allowTest:boolean,
 current:(req:FastifyRequest)=>Promise<string>,path:string) {
 const schema={hide:true,params:s.object(params)};
 app.get<{Params:Identity}>(path+'/publications',{schema},async req=>
  workspace(pool,req.params,await current(req),allowTest,roles,async(db,id)=>{
   const {rows}=await db.query(`SELECT ${postColumns} FROM business_posts WHERE business_id=$1 ORDER BY created_at DESC LIMIT 100`,[id]);
   return {items:rows};
  }));
 app.post<{Params:Identity;Body:Post}>(path+'/publications',{schema:{...schema,body:s.object({id:s.uuid,
  kind:{type:'string',enum:postKinds},title:text(160),body:text(4000),imageId:nullable(s.uuid),publish:{type:'boolean'},
 })}},async req=>{
  const user=await current(req);
  return workspace(pool,req.params,user,allowTest,req.body.publish?managers:roles,(db,id)=>createPost(db,id,req.params,user,req.body));
 });
 app.put<{Params:Identity&{postId:string};Body:{version:number;publish:boolean}}>(path+'/publications/:postId',{
  schema:{hide:true,params:s.object({...params,postId:s.uuid}),body:s.object({version:s.version,publish:{type:'boolean'}})},
 },async req=>{
  const user=await current(req);
  return workspace(pool,req.params,user,allowTest,managers,(db,id)=>changePost(db,id,user,req.params.postId,req.body));
 });
 app.get<{Params:Identity}>(path+'/proposals',{schema},async req=>
  workspace(pool,req.params,await current(req),allowTest,roles,async(db,id)=>{
   const {rows}=await db.query(`SELECT ${proposalColumns} FROM business_proposals WHERE business_id=$1 ORDER BY created_at DESC LIMIT 100`,[id]);
   const kind=req.params.kind;
   const {rows:events}=await db.query(`SELECT id,title,starts_at AS "startsAt" FROM discovery_events
    WHERE ${organizationFields[kind].key}=$1 AND published AND ends_at>now() ORDER BY starts_at LIMIT 50`,[req.params.id]);
   return {items:rows,events};
  }));
 app.post<{Params:Identity;Body:Event}>(path+'/events',{schema:{...schema,body:s.object({
  id:s.uuid,title:text(120),description:text(4000),imageId:nullable(s.uuid),startsAt:s.timestamp,endsAt:s.timestamp,
  address:text(1000),organizer:text(300),minimumAge:nullable({type:'integer',minimum:18,maximum:99}),
 })}},async req=>{
  const user=await current(req),{id,title,description,imageId,startsAt,endsAt,address,organizer,minimumAge}=req.body;
  if(!validDate(startsAt)||!validDate(endsAt)||Date.parse(startsAt)>=Date.parse(endsAt)||Date.parse(endsAt)<=Date.now())
   throw new ApiError(422,'INVALID_WINDOW','Укажите действующий период мероприятия');
  return workspace(pool,req.params,user,allowTest,managers,(db,business)=>addProposal(db,business,user,'event',{
   id,title,description,imageId,specification:{startsAt,endsAt,address:address.trim(),organizer:organizer.trim(),minimumAge},
  }));
 });
 app.post<{Params:Identity;Body:Reward}>(path+'/rewards',{schema:{...schema,body:s.object({
  id:s.uuid,title:text(120),description:text(4000),kind:{type:'string',enum:rewardKinds},eventId:nullable(s.uuid),
 })}},async req=>{
  const user=await current(req),org=req.params,{id,title,description,kind,eventId}=req.body;
  return workspace(pool,org,user,allowTest,managers,async(db,business)=>{
   if(eventId&&!(await db.query(`SELECT 1 FROM discovery_events WHERE id=$1 AND ${organizationFields[org.kind].key}=$2 AND published`,
    [eventId,org.id])).rowCount) throw notFound();
   return addProposal(db,business,user,'reward',{id,title,description,imageId:null,specification:{kind,eventId,eligibility:'event_attendance'}});
  });
 });
}

export async function adminProposals(pool:pg.Pool) {
 const {rows}=await pool.query(`SELECT p.*,coalesce(v.name,b.name) AS organization
  FROM business_proposals p JOIN business_verification_reviews o ON o.id=p.business_id
  LEFT JOIN venues v ON v.id=o.venue_id LEFT JOIN breweries b ON b.id=o.brewery_id
  ORDER BY (p.state='pending') DESC,p.created_at DESC LIMIT 100`);
 return {items:rows};
}

export function decideProposal(pool:pg.Pool,actor:AdminPrincipal,id:string,input:ProposalDecision,allowTest:boolean) {
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'events');
  const {rows:[row]}=await db.query(`SELECT p.*,r.state AS organization_state,r.venue_id,r.brewery_id
   FROM business_proposals p JOIN business_verification_reviews r ON r.id=p.business_id WHERE p.id=$1 FOR UPDATE OF p`,[id]);
  if(!row) throw notFound();
  if(row.state!=='pending') throw conflict();
  const org:Identity=row.venue_id?{kind:'venue',id:row.venue_id}:{kind:'brewery',id:row.brewery_id};
  await lockOrganization(db,org);
  const review=(await db.query('SELECT state FROM business_verification_reviews WHERE id=$1',[row.business_id])).rows[0];
  const reason=input.reason.trim();
  let eventId=null,campaignId=null;
  if(input.approve) {
   await card(db,org,allowTest);
   if(review.state!=='verified') throw conflict();
   if(row.kind==='event') {
    eventId=randomUUID();
    const {startsAt,endsAt,address,organizer,minimumAge}=row.specification;
    if(Date.parse(endsAt)<=Date.now()) throw new ApiError(422,'EVENT_ENDED','Мероприятие уже завершилось');
    await saveEventIn(db,actor,eventId,{version:0,venueId:row.venue_id,breweryId:row.brewery_id,title:row.title,
     description:row.description,source:'Заявка KraPiva for Business',startsAt,endsAt,organizer,address,minimumAge,
     adminState:'published',published:true},allowTest);
    if(row.image_id) {
     await verifyImage(db,row.business_id,row.image_id);
     await db.query("UPDATE media_assets SET moderation_status='approved' WHERE id=$1 AND moderation_status='pending'",[row.image_id]);
     await db.query("UPDATE discovery_events SET image_asset_id=$2,image_source='Представитель организации' WHERE id=$1",[eventId,row.image_id]);
    }
   } else {
    const {rows:[campaign]}=await db.query(`SELECT c.id,c.event_id FROM admin_partner_campaigns c
     JOIN discovery_events e ON e.id=c.event_id AND e.published JOIN kra_partner_rewards r ON r.id=c.reward_id AND r.enabled
     WHERE c.id=$1 AND c.${organizationFields[org.kind].key}=$2 AND ($3::uuid IS NULL OR c.event_id=$3)`,
    [input.campaignId,org.id,row.specification.eventId]);
    if(!campaign) throw new ApiError(422,'CAMPAIGN_REQUIRED','Укажите действующую кампанию этой организации');
    eventId=campaign.event_id;campaignId=campaign.id;
   }
  }
  const state=input.approve?'approved':'rejected';
  await db.query('UPDATE business_proposals SET state=$2,decision=$3,event_id=$4,campaign_id=$5 WHERE id=$1',
   [id,state,reason,eventId,campaignId]);
  await audit(db,row.business_id,null,row.kind+'.'+state,{proposalId:id,eventId,campaignId},actor.id);
  await auditOperator(db,actor,{action:'business.proposal_decision',type:'business_proposal',id,reason,after:{state}});
  return {state,eventId,campaignId};
 });
}
